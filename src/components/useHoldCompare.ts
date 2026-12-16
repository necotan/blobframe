import { useCallback, useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react'
import { DRAG_THRESHOLD } from './useBoxEditor'

// 軽く触れただけやピンチのしかけで画面がちらつかないよう、少し押し続けてから切り替える
const HOLD_DELAY_MS = 200

type Press = { pointerId: number; clientX: number; clientY: number; timer: number | undefined }

/**
 * キャンバスを押し続けている間だけ comparing を true にする。
 * onShow は comparing が true になる直前に呼ぶので、比べる画像はそこで描いておくこと。
 * enabled が false になると押した状態を捨てて comparing を false に戻す。
 */
export function useHoldCompare({ enabled, onShow }: { enabled: boolean; onShow: () => void }) {
  const [comparing, setComparing] = useState(false)
  const pressRef = useRef<Press | null>(null)

  const end = useCallback(() => {
    clearTimeout(pressRef.current?.timer)
    pressRef.current = null
    setComparing(false)
  }, [])

  // 押したまま E キーで Edit モードに入ったときや画像が無くなったときに、元画像を出したままにしない
  const [prevEnabled, setPrevEnabled] = useState(enabled)
  if (prevEnabled !== enabled) {
    setPrevEnabled(enabled)
    setComparing(false)
  }
  useEffect(() => {
    if (enabled) return
    clearTimeout(pressRef.current?.timer)
    pressRef.current = null
  }, [enabled])
  useEffect(() => () => clearTimeout(pressRef.current?.timer), [])

  const onPointerDown = useCallback(
    (e: PointerEvent<HTMLCanvasElement>) => {
      if (!enabled) return
      // 2本目の指はピンチで拡大しようとしているので、比べるのをやめる
      if (pressRef.current) return end()
      if (e.button !== 0) return
      // マウスが canvas の外に出ても、離すまで比べ続けられるようにする
      e.currentTarget.setPointerCapture(e.pointerId)
      const press: Press = { pointerId: e.pointerId, clientX: e.clientX, clientY: e.clientY, timer: undefined }
      press.timer = window.setTimeout(() => {
        press.timer = undefined
        onShow()
        setComparing(true)
      }, HOLD_DELAY_MS)
      pressRef.current = press
    },
    [enabled, onShow, end],
  )

  const onPointerMove = useCallback((e: PointerEvent<HTMLCanvasElement>) => {
    const press = pressRef.current
    // 出したあとは指がずれても離すまで出し続ける
    if (!press || press.pointerId !== e.pointerId || press.timer === undefined) return
    const threshold = e.pointerType === 'mouse' ? DRAG_THRESHOLD.mouse : DRAG_THRESHOLD.touch
    // 出す前に動いたのはスクロールやピンチのつもりなので、取りやめる
    if (Math.hypot(e.clientX - press.clientX, e.clientY - press.clientY) >= threshold) {
      clearTimeout(press.timer)
      pressRef.current = null
    }
  }, [])

  const onPointerEnd = useCallback(
    (e: PointerEvent<HTMLCanvasElement>) => {
      if (pressRef.current?.pointerId === e.pointerId) end()
    },
    [end],
  )

  // Android は長押しでメニューを出す。右クリックは押した状態を作らないので、今までどおりメニューが出る
  const onContextMenu = useCallback((e: MouseEvent<HTMLCanvasElement>) => {
    if (pressRef.current) e.preventDefault()
  }, [])

  return {
    comparing: enabled && comparing,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: onPointerEnd,
      onPointerCancel: onPointerEnd,
      onLostPointerCapture: onPointerEnd,
      onContextMenu,
    },
  }
}
