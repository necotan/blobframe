import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { createPortal } from 'react-dom'
import { Pane, type ButtonApi } from 'tweakpane'
import { downloadBlob, pickFile, timestamp } from '../lib/download'
import type { ExportSettings } from '../lib/exportSettings'
import { PRESETS, matchPreset } from '../lib/presets'
import { DEFAULT_SETTINGS, cloneSettings, mergeSettings, type Settings } from '../lib/settings'
import { canCopyImage, canShareFiles, type ShareResult } from '../lib/shareImage'
import { copyShareLink } from '../lib/shareLink'
import { DropdownPlugin } from './pane/dropdownPlugin'
import { replaceFolderMarks } from './pane/folderIcons'
import './pane/pane.css'

const CUSTOM = 'custom'
const EXPORT_TITLE = 'Export image'
const SHARE_TITLE = 'Share image'
const COPY_IMAGE_TITLE = 'Copy image'
const COPY_LINK_TITLE = 'Copy link'
const PRESET_OPTIONS = Object.fromEntries([...PRESETS.map((p) => [p.name, p.id]), ['Custom', CUSTOM]])

export type ControlPaneHandle = {
  /** パネルの表示を settings に合わせる。onChange は呼ばないので、呼び出し側で state と保存を合わせること */
  apply: (settings: Settings) => void
}

type Props = {
  /** パネル生成時の初期値。変わるとパネルを作り直すので、呼び出し側で固定した値を渡すこと */
  initial: Settings
  /** commit はスライダーや色を動かしている途中なら false、離したときやプリセットの適用なら true */
  onChange: (settings: Settings, commit: boolean) => void
  /** 書き出し設定の初期値。initial と同じく固定した値を渡すこと */
  initialExport: ExportSettings
  onExportChange: (settings: ExportSettings) => void
  onOpenImage: () => void
  /** 書き出しが終わるまでボタンを押せなくするので、終わったら解決する Promise を返すこと */
  onExportImage: () => Promise<void>
  /** 共有シートの結果を返す。共有シートは押した直後でないと開けないので、await より前に共有を始めること */
  onShareImage: () => Promise<ShareResult>
  /** コピーできたかを返す。onShareImage と同じく、await より前に書き込みを始めること */
  onCopyImage: () => Promise<boolean>
  canExport: boolean
  /** File フォルダの上に出す中身。ほかの行と一緒にスクロールする。pane.css の bf-hd_* のクラスでパネルと同じ見た目になる。空なら何も出さない */
  header?: ReactNode
  ref?: Ref<ControlPaneHandle>
}

// ref を props に残すと、props を読むたびに ref を描画中に読んだとみなされるので分けて受け取る
export function ControlPane({ ref, ...props }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const propsRef = useRef(props)
  const fileButtonsRef = useRef<ButtonApi[]>([])
  const busyRef = useRef(false)
  const applyRef = useRef<ControlPaneHandle['apply']>(() => {})
  // Tweakpane の色や行の高さの CSS 変数はパネルの要素に付いているので、行をその中に置いて使えるようにする。
  // パネルを作り直したときは同じ要素を入れ直すので、中身は消えない
  const [headerEl] = useState(() => {
    const el = document.createElement('div')
    el.className = 'bf-hd'
    return el
  })

  // パネルは一度だけ作り、最新のコールバックは ref 経由で呼ぶ
  useLayoutEffect(() => {
    propsRef.current = props
    for (const b of fileButtonsRef.current) b.disabled = !props.canExport || busyRef.current
  })

  useImperativeHandle(ref, () => ({ apply: (s) => applyRef.current(s) }), [])

  useEffect(() => {
    const params = cloneSettings(props.initial)
    const pane = new Pane({ container: containerRef.current! })
    pane.element.insertBefore(headerEl, pane.element.querySelector('.tp-rotv_c'))
    pane.registerPlugin({ id: 'blobframe', plugins: [DropdownPlugin] })
    const emit = (commit: boolean) => propsRef.current.onChange(cloneSettings(params), commit)

    // pane.refresh() は値の変わったバインディングごとに change を出すので、その間は個別の処理を止めて最後に1回だけ行う
    let replacing = false
    const setAll = (next: Settings) => {
      for (const group of Object.keys(params) as (keyof Settings)[]) Object.assign(params[group], next[group])
      replacing = true
      pane.refresh()
      replacing = false
      syncVisibility()
      syncPreset()
    }
    const replaceAll = (next: Settings) => {
      setAll(next)
      emit(true)
    }
    applyRef.current = setAll

    const exportParams = { ...props.initialExport }
    const file = pane.addFolder({ title: 'File' })
    file.addButton({ title: 'Open image' }).on('click', () => propsRef.current.onOpenImage())
    const format = file.addBinding(exportParams, 'format', { options: { PNG: 'png', JPEG: 'jpeg', WebP: 'webp' } })
    const quality = file.addBinding(exportParams, 'quality', { min: 0.5, max: 1, step: 0.01 })
    const scale = file.addBinding(exportParams, 'scale', { min: 0.1, max: 2, step: 0.05 })
    const background = file.addBinding(exportParams, 'background')
    const boxEffects = file.addBinding(exportParams, 'boxEffects', { label: 'box effects' })
    // 書き出しの設定は Settings に含めないので、パネル全体の change では扱わない
    const fileBindings = [format, quality, scale, background, boxEffects]
    const exportBindings = new Set<unknown>(fileBindings)
    for (const b of fileBindings) {
      b.on('change', () => {
        syncVisibility()
        propsRef.current.onExportChange({ ...exportParams })
      })
    }
    // Export、Share、Copy はどれも元の大きさの canvas を作る。iOS で2枚を同時に持つとメモリの上限に当たるので、1つずつにする
    const fileButtons: ButtonApi[] = []
    const setBusy = (busy: boolean) => {
      busyRef.current = busy
      for (const b of fileButtons) b.disabled = busy || !propsRef.current.canExport
    }
    const exportButton = file.addButton({ title: EXPORT_TITLE })
    // 大きな画像の WebP は書き出しに数十秒かかるので、その間は押せなくして進行中と分かるようにする
    exportButton.on('click', async () => {
      setBusy(true)
      exportButton.title = 'Exporting...'
      try {
        await propsRef.current.onExportImage()
      } finally {
        exportButton.title = EXPORT_TITLE
        setBusy(false)
      }
    })
    const shareButton = file.addButton({ title: SHARE_TITLE, hidden: !canShareFiles() })
    let shareTimer = 0
    shareButton.on('click', async () => {
      clearTimeout(shareTimer)
      const result = propsRef.current.onShareImage()
      setBusy(true)
      shareButton.title = 'Sharing...'
      let next = SHARE_TITLE
      try {
        const r = await result
        if (r === 'needs-tap') next = 'Tap to share'
        else if (r === 'failed') next = 'Could not share'
      } finally {
        shareButton.title = next
        setBusy(false)
      }
      if (next === 'Could not share') shareTimer = window.setTimeout(() => (shareButton.title = SHARE_TITLE), 1500)
    })
    const copyImageButton = file.addButton({ title: COPY_IMAGE_TITLE, hidden: !canCopyImage() })
    let copyImageTimer = 0
    copyImageButton.on('click', async () => {
      clearTimeout(copyImageTimer)
      const result = propsRef.current.onCopyImage()
      setBusy(true)
      copyImageButton.title = 'Copying...'
      let copied = false
      try {
        copied = await result
      } finally {
        copyImageButton.title = copied ? 'Copied' : 'Could not copy'
        setBusy(false)
      }
      copyImageTimer = window.setTimeout(() => (copyImageButton.title = COPY_IMAGE_TITLE), 1500)
    })
    fileButtons.push(exportButton, shareButton, copyImageButton)
    setBusy(busyRef.current)
    fileButtonsRef.current = fileButtons

    // 一覧の表示は設定から導く。どのプリセットとも一致しなければ Custom
    const presetState = { preset: matchPreset(params) ?? CUSTOM }
    const presetFolder = pane.addFolder({ title: 'Preset' })
    const presetBinding = presetFolder.addBinding(presetState, 'preset', { options: PRESET_OPTIONS })
    presetBinding.on('change', (e) => {
      const preset = PRESETS.find((p) => p.id === e.value)
      // Custom を選んでも適用するものはないので、表示を設定に合わせ直す
      if (!preset) return syncPreset()
      // 一覧の表示を合わせるための書き換えでも change が来るので、すでに一致しているときは何もしない
      if (matchPreset(params) !== preset.id) replaceAll(preset.settings)
    })
    presetFolder.addButton({ title: 'Save file' }).on('click', () => {
      const json = JSON.stringify(params, null, 2)
      downloadBlob(new Blob([json], { type: 'application/json' }), `blobframe-preset-${timestamp()}.json`)
    })
    presetFolder.addButton({ title: 'Load file' }).on('click', async () => {
      const f = await pickFile('application/json,.json')
      if (!f) return
      try {
        replaceAll(mergeSettings(DEFAULT_SETTINGS, JSON.parse(await f.text())))
      } catch {
        // 壊れた JSON は読み込まずに今の設定を保つ
      }
    })
    const copyLinkButton = presetFolder.addButton({ title: COPY_LINK_TITLE })
    let copyLinkTimer = 0
    copyLinkButton.on('click', async () => {
      clearTimeout(copyLinkTimer)
      try {
        await copyShareLink(cloneSettings(params))
        copyLinkButton.title = 'Copied'
      } catch {
        copyLinkButton.title = 'Could not copy'
      }
      copyLinkTimer = window.setTimeout(() => (copyLinkButton.title = COPY_LINK_TITLE), 1500)
    })

    const d = pane.addFolder({ title: 'Detect' })
    d.addBinding(params.detect, 'method', { options: { Threshold: 'threshold', Quadtree: 'quadtree', Color: 'color' } })
    const thresholdBindings = [
      d.addBinding(params.detect, 'target', { options: { Bright: 'bright', Dark: 'dark' } }),
      d.addBinding(params.detect, 'thresholdMin', { label: 'threshold min', min: 0, max: 255, step: 1 }),
      d.addBinding(params.detect, 'thresholdMax', { label: 'threshold max', min: 0, max: 255, step: 1 }),
      d.addBinding(params.detect, 'levels', { min: 1, max: 8, step: 1 }),
    ]
    const quadtreeBindings = [
      d.addBinding(params.detect, 'quadDetail', { label: 'detail', min: 1, max: 80, step: 1 }),
      d.addBinding(params.detect, 'quadMinDepth', { label: 'min depth', min: 1, max: 10, step: 1 }),
      d.addBinding(params.detect, 'quadDepth', { label: 'max depth', min: 1, max: 10, step: 1 }),
    ]
    const colorBindings = [
      d.addBinding(params.detect, 'colorTarget', { label: 'color' }),
      d.addBinding(params.detect, 'colorHueRange', { label: 'hue range', min: 1, max: 180, step: 1 }),
      d.addBinding(params.detect, 'colorSatMin', { label: 'min saturation', min: 0, max: 255, step: 1 }),
      d.addBinding(params.detect, 'colorValMin', { label: 'min brightness', min: 0, max: 255, step: 1 }),
    ]
    d.addBinding(params.detect, 'blur', { min: 0, max: 10, step: 1 })
    d.addBinding(params.detect, 'processSize', { label: 'resolution', min: 128, max: 1024, step: 32 })
    d.addBinding(params.detect, 'minSize', { label: 'min size', min: 1, max: 1000, step: 1 })
    d.addBinding(params.detect, 'maxSize', { label: 'max size', min: 10, max: 8000, step: 10 })
    d.addBinding(params.detect, 'maxCount', { label: 'max count', min: 1, max: 300, step: 1 })
    d.addBinding(params.detect, 'maxOverlap', { label: 'max overlap', min: 0, max: 1, step: 0.05 })
    d.addBinding(params.detect, 'padding', { min: 0, max: 100, step: 1 })
    d.addBinding(params.detect, 'margin', { label: 'edge margin', min: 0, max: 2000, step: 1 })

    const bg = pane.addFolder({ title: 'Background' })
    bg.addBinding(params.background, 'dim', { min: 0, max: 1, step: 0.05 })
    bg.addBinding(params.background, 'mono')
    bg.addBinding(params.background, 'vignette', { min: 0, max: 1, step: 0.05 })
    bg.addBinding(params.background, 'noise', { min: 0, max: 1, step: 0.05 })
    bg.addBinding(params.background, 'scanlines', { min: 0, max: 1, step: 0.05 })
    const scanlineSpacing = bg.addBinding(params.background, 'scanlineSpacing', { label: 'scanline spacing', min: 1, max: 20, step: 0.5 })
    bg.addBinding(params.background, 'grid', { min: 0, max: 200, step: 5 })
    const gridColor = bg.addBinding(params.background, 'gridColor', { label: 'grid color' })
    const gridOpacity = bg.addBinding(params.background, 'gridOpacity', { label: 'grid opacity', min: 0, max: 1, step: 0.05 })

    // 描く順(ズーム、ぼかしかモザイク、ポスタライズ、2値化、サーモ、色ずれ、モノクロ、色付け、反転)に並べる
    const fx = pane.addFolder({ title: 'Box effect' })
    fx.addBinding(params.effect, 'zoom', { min: 1, max: 4, step: 0.1 })
    fx.addBinding(params.effect, 'blur', { min: 0, max: 30, step: 0.5 })
    fx.addBinding(params.effect, 'mosaic', { min: 0, max: 60, step: 1 })
    fx.addBinding(params.effect, 'posterize', { min: 0, max: 16, step: 1 })
    fx.addBinding(params.effect, 'threshold', { min: 0, max: 255, step: 1 })
    fx.addBinding(params.effect, 'thermal', { min: 0, max: 1, step: 0.05 })
    fx.addBinding(params.effect, 'rgbShift', { label: 'rgb shift', min: 0, max: 30, step: 0.5 })
    fx.addBinding(params.effect, 'mono')
    fx.addBinding(params.effect, 'tint', { min: 0, max: 1, step: 0.05 })
    const tintColor = fx.addBinding(params.effect, 'tintColor', { label: 'tint color' })
    fx.addBinding(params.effect, 'invert')

    const fill = pane.addFolder({ title: 'Fill' })
    fill.addBinding(params.fill, 'mode', { options: { None: 'none', Solid: 'solid', Mesh: 'mesh' } })
    fill.addBinding(params.fill, 'color')
    fill.addBinding(params.fill, 'opacity', { min: 0, max: 1, step: 0.05 })
    const meshSpacing = fill.addBinding(params.fill, 'meshSpacing', { label: 'mesh spacing', min: 1, max: 20, step: 0.5 })
    const meshWidth = fill.addBinding(params.fill, 'meshWidth', { label: 'mesh width', min: 0.1, max: 4, step: 0.1 })

    const stroke = pane.addFolder({ title: 'Stroke' })
    stroke.addBinding(params.stroke, 'enabled')
    stroke.addBinding(params.stroke, 'style', { options: { Solid: 'solid', Dashed: 'dashed', Corners: 'corners' } })
    stroke.addBinding(params.stroke, 'color')
    stroke.addBinding(params.stroke, 'width', { min: 0.5, max: 10, step: 0.5 })

    const lines = pane.addFolder({ title: 'Lines' })
    lines.addBinding(params.lines, 'rule', {
      options: {
        None: 'none',
        Chain: 'chain',
        Nearest: 'nearest',
        MST: 'mst',
        Delaunay: 'delaunay',
        Radius: 'radius',
        Snapline: 'snapline',
      },
    })
    const neighbors = lines.addBinding(params.lines, 'neighbors', { min: 1, max: 5, step: 1 })
    const radius = lines.addBinding(params.lines, 'radius', { min: 10, max: 1000, step: 10 })
    const origin = lines.addBinding(params.lines, 'origin', { options: { Bottom: 'bottom', Center: 'center', Top: 'top' } })
    lines.addBinding(params.lines, 'shape', { options: { Straight: 'straight', Curve: 'curve' } })
    const curvature = lines.addBinding(params.lines, 'curvature', { min: -1, max: 1, step: 0.05 })
    lines.addBinding(params.lines, 'dashed')
    lines.addBinding(params.lines, 'color')
    lines.addBinding(params.lines, 'width', { min: 0.5, max: 10, step: 0.5 })
    lines.addBinding(params.lines, 'opacity', { min: 0, max: 1, step: 0.05 })
    lines.addBinding(params.lines, 'ends', { options: { Center: 'center', Edge: 'edge' } })
    lines.addBinding(params.lines, 'gap', { min: 0, max: 50, step: 1 })

    const marker = pane.addFolder({ title: 'Marker' })
    marker.addBinding(params.marker, 'shape', {
      options: { None: 'none', Cross: 'cross', Dot: 'dot', Circle: 'circle' },
    })
    marker.addBinding(params.marker, 'size', { min: 2, max: 40, step: 1 })
    marker.addBinding(params.marker, 'color')

    const label = pane.addFolder({ title: 'Label' })
    label.addBinding(params.label, 'enabled')
    label.addBinding(params.label, 'template')
    label.addBinding(params.label, 'coordScale', { label: 'coords', options: { Pixel: 'pixel', 'Percent (0-100)': 'percent' } })
    label.addBinding(params.label, 'position', {
      options: { 'Top left': 'top-left', Inside: 'inside', Center: 'center', 'Bottom left': 'bottom-left' },
    })
    label.addBinding(params.label, 'overlap', { options: { Allow: 'allow', Move: 'move', 'Move or hide': 'hide' } })
    label.addBinding(params.label, 'size', { min: 4, max: 48, step: 1 })
    label.addBinding(params.label, 'color')
    label.addBinding(params.label, 'background')
    label.addBinding(params.label, 'backgroundColor', { label: 'bg color' })

    function syncVisibility() {
      scanlineSpacing.hidden = params.background.scanlines <= 0
      gridColor.hidden = params.background.grid <= 0
      gridOpacity.hidden = params.background.grid <= 0
      // 背景を透過するときは PNG に決まるので、形式と品質は使わない
      format.hidden = !exportParams.background
      quality.hidden = !exportParams.background || exportParams.format === 'png'
      boxEffects.hidden = exportParams.background
      // 未知の method は Worker が threshold として扱うので、それに合わせる
      const method = params.detect.method
      for (const b of thresholdBindings) b.hidden = method === 'quadtree' || method === 'color'
      for (const b of quadtreeBindings) b.hidden = method !== 'quadtree'
      for (const b of colorBindings) b.hidden = method !== 'color'
      tintColor.hidden = params.effect.tint <= 0
      meshSpacing.hidden = params.fill.mode !== 'mesh'
      meshWidth.hidden = params.fill.mode !== 'mesh'
      neighbors.hidden = params.lines.rule !== 'nearest'
      radius.hidden = params.lines.rule !== 'radius'
      origin.hidden = params.lines.rule !== 'snapline'
      curvature.hidden = params.lines.shape !== 'curve'
    }
    function syncPreset() {
      const id = matchPreset(params) ?? CUSTOM
      if (presetState.preset === id) return
      presetState.preset = id
      presetBinding.refresh()
    }

    function afterChange(commit: boolean) {
      syncVisibility()
      syncPreset()
      emit(commit)
    }

    syncVisibility()
    replaceFolderMarks(pane.element)

    pane.on('change', (e) => {
      if (replacing || e.target === presetBinding || exportBindings.has(e.target)) return
      // スライダーや色はドラッグ中にも change が来るので、離したとき (last) だけを履歴の1つと数えさせる
      afterChange(e.last)
    })

    return () => {
      clearTimeout(copyLinkTimer)
      clearTimeout(shareTimer)
      clearTimeout(copyImageTimer)
      fileButtonsRef.current = []
      applyRef.current = () => {}
      pane.dispose()
    }
  }, [props.initial, props.initialExport, headerEl])

  return (
    <>
      <div ref={containerRef} />
      {createPortal(props.header, headerEl)}
    </>
  )
}
