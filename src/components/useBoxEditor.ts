import { useCallback, useRef, useState, type CSSProperties, type PointerEvent, type RefObject } from 'react'
import { clamp } from '../lib/detect/common'
import { regionAt } from '../lib/edits'
import type { BlobRegion } from '../lib/types'

type Size = { width: number; height: number }
type Rect = { x: number; y: number; w: number; h: number }

/** キャンバスの上に重ねて表示する枠。drag は足そうとしている箱、hover は押すと消える箱 */
export type EditOverlay = { kind: 'drag'; style: CSSProperties } | { kind: 'hover'; region: BlobRegion; style: CSSProperties }

/** 指は押した瞬間にも少し動くので、これより短い動きはタップとみなす(CSS px) */
export const DRAG_THRESHOLD = { mouse: 4, touch: 10 }

type Press = { pointerId: number; clientX: number; clientY: number; start: Point; dragging: boolean }
type Point = { x: number; y: number }

/**
 * キャンバスのタップで箱を消し、ドラッグで箱を足す操作を扱う。座標はすべて元画像(image)の px で渡す。
 * canvas は object-contain で表示し、親要素を position: relative にして、overlay をその親の中に絶対配置で置くこと。
 * enabled が false の間は何もせず、overlay も null を返す。
 */
export function useBoxEditor({
  canvasRef,
  image,
  regions,
  enabled,
  onAdd,
  onRemove,
}: {
  canvasRef: RefObject<HTMLCanvasElement | null>
  image: Size | null
  regions: BlobRegion[]
  enabled: boolean
  onAdd: (rect: Rect) => void
  onRemove: (region: BlobRegion) => void
}) {
  const [overlay, setOverlay] = useState<EditOverlay | null>(null)
  const pressRef = useRef<Press | null>(null)

  // 無効にしたときに残った枠を、次に有効にしたときに出さないよう、切り替わった描画のうちに消す
  const [prevEnabled, setPrevEnabled] = useState(enabled)
  if (prevEnabled !== enabled) {
    setPrevEnabled(enabled)
    setOverlay(null)
  }

  // object-contain なので、要素の中で画像が描かれる範囲は縦横比を保って中央に寄る。
  // 要素の大きさは画面の回転や幅の変更、Edit モードの出入りで変わるので、毎回測る
  const layout = useCallback(() => {
    const canvas = canvasRef.current
    const parent = canvas?.parentElement
    if (!canvas || !parent || !image) return null
    const rect = canvas.getBoundingClientRect()
    const k = Math.min(rect.width / image.width, rect.height / image.height)
    if (!(k > 0)) return null
    const left = rect.left + (rect.width - image.width * k) / 2
    const top = rect.top + (rect.height - image.height * k) / 2
    const parentRect = parent.getBoundingClientRect()
    const toImage = (clientX: number, clientY: number): Point => ({ x: (clientX - left) / k, y: (clientY - top) / k })
    const toStyle = (r: Rect): CSSProperties => ({
      left: left - parentRect.left + r.x * k,
      top: top - parentRect.top + r.y * k,
      width: r.w * k,
      height: r.h * k,
    })
    return { toImage, toStyle, image }
  }, [canvasRef, image])

  const clear = useCallback(() => {
    pressRef.current = null
    setOverlay(null)
  }, [])

  const onPointerDown = useCallback(
    (e: PointerEvent<HTMLCanvasElement>) => {
      if (!enabled || e.button !== 0 || pressRef.current) return
      const l = layout()
      if (!l) return
      e.currentTarget.setPointerCapture(e.pointerId)
      const start = l.toImage(e.clientX, e.clientY)
      pressRef.current = { pointerId: e.pointerId, clientX: e.clientX, clientY: e.clientY, start, dragging: false }
    },
    [enabled, layout],
  )

  const onPointerMove = useCallback(
    (e: PointerEvent<HTMLCanvasElement>) => {
      if (!enabled) return
      const l = layout()
      if (!l) return
      const press = pressRef.current
      if (!press) {
        // タッチには押す前の位置が無いので、どの箱が消えるかはマウスのときだけ示す
        if (e.pointerType !== 'mouse') return
        const p = l.toImage(e.clientX, e.clientY)
        const hit = regionAt(regions, p.x, p.y)
        // 同じ箱の上で動いている間は state を変えず、描き直さない
        setOverlay((prev) => {
          if (prev?.kind === 'hover' && prev.region === hit) return prev
          return hit ? { kind: 'hover', region: hit, style: l.toStyle(hit) } : null
        })
        return
      }
      if (press.pointerId !== e.pointerId) return
      const threshold = e.pointerType === 'mouse' ? DRAG_THRESHOLD.mouse : DRAG_THRESHOLD.touch
      if (!press.dragging && Math.hypot(e.clientX - press.clientX, e.clientY - press.clientY) < threshold) return
      press.dragging = true
      setOverlay({ kind: 'drag', style: l.toStyle(dragRect(press.start, l.toImage(e.clientX, e.clientY), l.image)) })
    },
    [enabled, layout, regions],
  )

  const onPointerUp = useCallback(
    (e: PointerEvent<HTMLCanvasElement>) => {
      const press = pressRef.current
      if (!press || press.pointerId !== e.pointerId) return
      clear()
      // 押している間に Done や Esc で抜けたときは、離しても何もしない
      if (!enabled) return
      const l = layout()
      if (!l) return
      if (press.dragging) {
        const r = dragRect(press.start, l.toImage(e.clientX, e.clientY), l.image)
        if (r.w > 0 && r.h > 0) onAdd(r)
        return
      }
      const hit = regionAt(regions, press.start.x, press.start.y)
      if (hit) onRemove(hit)
    },
    [enabled, layout, regions, onAdd, onRemove, clear],
  )

  const onPointerLeave = useCallback(() => {
    if (!pressRef.current) setOverlay(null)
  }, [])

  return {
    overlay: enabled ? overlay : null,
    // 2本目の指でピンチを始めると、ブラウザが拡大に切り替えて cancel が来る。そのときは何もしない
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: clear, onPointerLeave },
  }
}

// 画像の外まで引いた分を残すと、中心とラベルの座標が見えない部分に引っぱられるので、画像の内側で切る
function dragRect(a: Point, b: Point, image: Size): Rect {
  const x0 = clamp(Math.min(a.x, b.x), 0, image.width)
  const y0 = clamp(Math.min(a.y, b.y), 0, image.height)
  const x1 = clamp(Math.max(a.x, b.x), 0, image.width)
  const y1 = clamp(Math.max(a.y, b.y), 0, image.height)
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}
