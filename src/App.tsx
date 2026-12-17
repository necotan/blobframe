import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { ControlPane, type ControlPaneHandle } from './components/ControlPane'
import { useBoxEditor } from './components/useBoxEditor'
import { useHoldCompare } from './components/useHoldCompare'
import { createDetector } from './lib/detect/detector'
import { downloadBlob, pickFile, timestamp } from './lib/download'
import { applyEdits, manualRegion, type BoxEdit } from './lib/edits'
import { extensionOf, mergeExportSettings, type ExportSettings } from './lib/exportSettings'
import { loadMonoFont } from './lib/fonts'
import { commit, createHistory, redo, undo, type History } from './lib/history'
import { canvasFits, loadImage, meanLuminance, previewOf, SAFE_CANVAS_PIXELS } from './lib/image'
import { render } from './lib/render/render'
import { DEFAULT_SETTINGS, mergeSettings, type Settings } from './lib/settings'
import { copyImageBlob, shareFile, type ShareResult } from './lib/shareImage'
import { readShareLink } from './lib/shareLink'
import type { BlobRegion } from './lib/types'

const STORAGE_KEY = 'blobframe:settings'
const EXPORT_STORAGE_KEY = 'blobframe:export'
// スライダーを動かしている間に検出が詰まらないよう、止まってから走らせる
const DETECT_DEBOUNCE_MS = 80
// プレビューを描く長辺の上限。スマホの写真(12-24MP)を元の大きさで描き直すと、エフェクトのスライダーが指に付いてこない。
// 画面に出る大きさならこれで足りるので、縮めた画像と canvas で描き、書き出しだけ元の大きさで描く
const PREVIEW_SIZE = 2048

function loadSettings(): Settings {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    return saved ? mergeSettings(DEFAULT_SETTINGS, JSON.parse(saved)) : DEFAULT_SETTINGS
  } catch {
    return DEFAULT_SETTINGS
  }
}

function loadExportSettings(): ExportSettings {
  try {
    return mergeExportSettings(JSON.parse(localStorage.getItem(EXPORT_STORAGE_KEY) ?? 'null'))
  } catch {
    return mergeExportSettings(null)
  }
}

// Settings は小さいので、文字列にして比べれば足りる
function sameSettings(a: Settings, b: Settings): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

function saveToStorage(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // プライベートブラウズ等で保存できなくても編集は続けられる
  }
}

// main の左右の余白 (p-4) を引いた幅で画像の高さを出し、上下の余白を足す。
// 高すぎるとパネルが使えないので画面の 60% までにする
function stackHeight(image: { width: number; height: number }): string {
  return `min(calc((100vw - 2rem) * ${image.height / image.width} + 2rem), 60dvh)`
}

// ラベルのテンプレートなどの入力欄では、キーを文字の入力と取り消しに使う
function isTyping(e: KeyboardEvent): boolean {
  return e.target instanceof Element && e.target.closest('input, textarea, [contenteditable]') !== null
}

// 色は付け足して上書きできない(Tailwind は書いた順ではなく CSS の順で決まる)ので、形と色を分ける
// 横の文字に合わせて低く(28px)し、指で押せる範囲だけを上下に 8px ずつ広げて 44px にする。
// 疑似要素は枠線の内側を基準に置かれるので、枠線の 1px を足す。
// 広げた分はボタンの行の上の間隔と main の下の余白(どちらも 8px 以上)に収まるので、画像やほかの操作には重ならない
const BAR_BUTTON_SHAPE =
  "relative min-h-7 rounded-md border px-3 after:absolute after:inset-x-0 after:-inset-y-[calc(0.5rem+1px)] after:content-['']"
const BAR_BUTTON = `${BAR_BUTTON_SHAPE} border-neutral-700 hover:bg-neutral-800 disabled:opacity-40 disabled:hover:bg-transparent`
const BAR_BUTTON_PRIMARY = `${BAR_BUTTON_SHAPE} border-neutral-200 bg-neutral-200 text-neutral-900 hover:bg-neutral-300`

type Detection = { source: ImageBitmap; regions: BlobRegion[] }

// 元画像とプレビュー用に縮めた画像。片方だけが新しい画像になる瞬間を作らないよう、1つの state で持つ
type Picture = { bitmap: ImageBitmap; preview: ImageBitmap | HTMLCanvasElement }

function closePicture(p: Picture | null) {
  p?.bitmap.close()
  // 縮めていない画像では preview は bitmap と同じもの。canvas は大きさを 0 にしないと iOS がメモリを返さない
  if (p?.preview instanceof HTMLCanvasElement) p.preview.width = p.preview.height = 0
}

export default function App() {
  const [initialSettings, setInitialSettings] = useState(loadSettings)
  // settings はスライダーを動かしている途中の値も持つ。元に戻す先は、離したときに確定した値だけを積んだ履歴から選ぶ
  const [settings, setSettings] = useState(initialSettings)
  const [settingsHistory, setSettingsHistory] = useState(() => createHistory(initialSettings))
  const paneRef = useRef<ControlPaneHandle>(null)
  const [initialExport] = useState(loadExportSettings)
  // 書き出しの設定は描画に使わないので、state にして再描画させない
  const exportSettingsRef = useRef(initialExport)
  const [picture, setPicture] = useState<Picture | null>(null)
  const image = picture?.bitmap ?? null
  const [originalSize, setOriginalSize] = useState<{ width: number; height: number } | null>(null)
  const [detection, setDetection] = useState<Detection | null>(null)
  // 画像ごとの手直しなので Settings には入れず、プリセットや共有リンクにも含めない。画像を開き直すと空に戻す。
  // 操作のリストから最後を落とすだけでは Clear を取り消せないので、リスト全体を履歴に積む
  const [editHistory, setEditHistory] = useState<History<BoxEdit[]>>(() => createHistory([]))
  const edits = editHistory.present
  // 画像の上のフリックでパネルをスクロールしようとして箱を足してしまわないよう、編集はこのモードの間だけ受け付ける
  const [editing, setEditing] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState(false)
  const [loading, setLoading] = useState(false)
  const [exportError, setExportError] = useState(false)
  const [fontReady, setFontReady] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const detectorRef = useRef<ReturnType<typeof createDetector> | null>(null)
  const loadIdRef = useRef(0)

  useEffect(() => {
    let active = true
    loadMonoFont().then(() => active && setFontReady(true))
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    const detector = createDetector()
    detectorRef.current = detector
    return () => {
      detectorRef.current = null
      detector.dispose()
    }
  }, [])

  // 見た目だけの変更で再検出しないよう、検出設定は文字列化して比較する
  const detectKey = JSON.stringify(settings.detect)
  useEffect(() => {
    if (!image) return
    const detectSettings = JSON.parse(detectKey) as Settings['detect']
    const timer = setTimeout(() => {
      detectorRef.current?.detect(image, detectSettings).then((regions) => setDetection({ source: image, regions }))
    }, DETECT_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [image, detectKey])

  // 画像を差し替えた直後は前の画像の検出結果を使わない。
  // 手直しは検出のたびに適用し直すので、検出の設定を変えても消した箱は消えたまま、足した箱は残る
  const regions = useMemo(
    () => (detection && detection.source === image ? applyEdits(detection.regions, edits) : []),
    [detection, image, edits],
  )

  const addBox = useCallback(
    (r: { x: number; y: number; w: number; h: number }) => {
      if (!picture) return
      const { bitmap, preview } = picture
      const k = preview.width / bitmap.width
      const luminance = meanLuminance(preview, r.x * k, r.y * k, r.w * k, r.h * k)
      const edit: BoxEdit = { type: 'add', box: manualRegion(r.x, r.y, r.w, r.h, luminance) }
      setEditHistory((h) => commit(h, [...h.present, edit]))
    },
    [picture],
  )
  const removeBox = useCallback(
    (box: BlobRegion) => setEditHistory((h) => commit(h, [...h.present, { type: 'remove', box }])),
    [],
  )
  const undoEdit = useCallback(() => setEditHistory(undo), [])
  const redoEdit = useCallback(() => setEditHistory(redo), [])
  const clearEdits = useCallback(() => setEditHistory((h) => commit(h, [])), [])
  const editMode = editing && image !== null
  const editor = useBoxEditor({ canvasRef, image, regions, enabled: editMode, onAdd: addBox, onRemove: removeBox })

  // 画面の canvas に元画像を描き直すと、離したときにエフェクト込みで描き直すのを待つことになり、スマホの重い設定では戻りが遅れる。
  // 元画像は別の canvas に描いて重ね、出し入れは表示の切り替えだけにする
  const compareRef = useRef<HTMLCanvasElement>(null)
  const compareDrawnRef = useRef<Picture | null>(null)
  const showOriginal = useCallback(() => {
    const canvas = compareRef.current
    if (!canvas || !picture || compareDrawnRef.current === picture) return
    const { preview } = picture
    canvas.width = preview.width
    canvas.height = preview.height
    canvas.getContext('2d')?.drawImage(preview, 0, 0)
    compareDrawnRef.current = picture
  }, [picture])
  useEffect(() => {
    const canvas = compareRef.current
    return () => {
      // 次の画像で押されるまで描かないので、前の画像の分は iOS がメモリを返すよう大きさを 0 にして手放す
      if (canvas) canvas.width = canvas.height = 0
      compareDrawnRef.current = null
    }
  }, [picture])
  const compare = useHoldCompare({ enabled: image !== null && !editMode, onShow: showOriginal })

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !picture) return
    const { bitmap: image, preview } = picture
    // スライダーの change は指が動くたびに来る。そのたびに描くと、描画が1フレームより長いときに入力が溜まり、指に遅れて付いてくる。
    // 次のフレームまで待ち、その間に来た変更は前の予約を取り消して、最新の設定で1回だけ描く
    const frame = requestAnimationFrame(() => {
      if (canvas.width !== preview.width || canvas.height !== preview.height) {
        canvas.width = preview.width
        canvas.height = preview.height
      }
      const ctx = canvas.getContext('2d')
      // iOS は canvas のメモリ上限を超えると null を返す。例外にすると React が画面全体を外して真っ白になる
      if (!ctx) return
      // 検出結果やラベルの座標は元画像の px なので、変形で canvas の大きさに合わせて描く
      ctx.setTransform(preview.width / image.width, 0, 0, preview.height / image.height, 0, 0)
      render(ctx, image, regions, settings, { preview })
    })
    return () => cancelAnimationFrame(frame)
    // fontReady は描画には使わないが、フォント読み込み後にラベルを描き直すために依存に入れる
  }, [picture, regions, settings, fontReady])

  const handleSettingsChange = useCallback((next: Settings, last: boolean) => {
    setSettings(next)
    saveToStorage(STORAGE_KEY, next)
    if (last) setSettingsHistory((h) => commit(h, next, sameSettings))
  }, [])

  const moveSettings = useCallback(
    (move: (h: History<Settings>) => History<Settings>) => {
      const h = move(settingsHistory)
      if (h === settingsHistory) return
      setSettingsHistory(h)
      setSettings(h.present)
      saveToStorage(STORAGE_KEY, h.present)
      paneRef.current?.apply(h.present)
    },
    [settingsHistory],
  )
  const undoSettings = useCallback(() => moveSettings(undo), [moveSettings])
  const redoSettings = useCallback(() => moveSettings(redo), [moveSettings])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTyping(e)) return
      const key = e.key.toLowerCase()
      if (e.ctrlKey || e.metaKey || e.altKey) {
        if (e.altKey) return
        const isUndo = key === 'z' && !e.shiftKey
        // Mac の Cmd+Y はブラウザの履歴を開くので、Y でのやり直しは Ctrl だけにする
        const isRedo = (key === 'z' && e.shiftKey) || (key === 'y' && e.ctrlKey && !e.shiftKey)
        if (!isUndo && !isRedo) return
        e.preventDefault()
        // Edit モードの間はパネルを隠しているので、見えている箱の手直しを動かす
        if (editMode) (isUndo ? undoEdit : redoEdit)()
        else (isUndo ? undoSettings : redoSettings)()
        return
      }
      // 画像が無いときに入ると、次に開いた画像がいきなり Edit モードで始まる
      if (key === 'e' && !e.repeat && image) setEditing((v) => !v)
      else if (key === 'escape') setEditing(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [editMode, undoEdit, redoEdit, undoSettings, redoSettings, image])

  // 開いているタブに共有リンクを貼ったときは再読み込みされず hashchange だけが来るので、両方で読む
  useEffect(() => {
    const applyShareLink = async () => {
      const shared = await readShareLink(location.hash)
      if (!shared) return
      // ハッシュを残すと、再読み込みのたびに編集した設定がリンクの設定に戻る
      history.replaceState(null, '', location.pathname + location.search)
      // パネルは initial が変わると作り直されて、その値を表示する
      setInitialSettings(shared)
      handleSettingsChange(shared, true)
    }
    applyShareLink()
    window.addEventListener('hashchange', applyShareLink)
    return () => window.removeEventListener('hashchange', applyShareLink)
  }, [handleSettingsChange])

  // iOS は描き終わるまでに時間がかかると共有を拒否するので、そのときは描いた画像を取っておき、次の押下ですぐ共有シートを開く。
  // 画像、箱、設定が変わったら、取っておいた画像は今の見た目と違うので捨てる。描いている間に変わったものは世代で見分ける
  const pendingShareRef = useRef<File | null>(null)
  const shareGenRef = useRef(0)
  const dropPendingShare = useCallback(() => {
    pendingShareRef.current = null
    shareGenRef.current++
  }, [])
  useEffect(dropPendingShare, [picture, regions, settings, dropPendingShare])

  const handleExportChange = useCallback((next: ExportSettings) => {
    exportSettingsRef.current = next
    saveToStorage(EXPORT_STORAGE_KEY, next)
    dropPendingShare()
  }, [dropPendingShare])

  const loadFile = useCallback(async (file: File | null | undefined) => {
    // file.type は端末や選び方によって空や想定外の値になるので、種類では弾かずに読み込めるかで判断する
    if (!file) return
    const id = ++loadIdRef.current
    setLoading(true)
    setError(false)
    setExportError(false)
    try {
      const { bitmap, original } = await loadImage(file)
      let preview: Picture['preview']
      try {
        preview = previewOf(bitmap, PREVIEW_SIZE)
      } catch (e) {
        bitmap.close()
        throw e
      }
      // 大きな画像の読み込み中に次の画像が選ばれたら、遅れて終わった古いほうは捨てる
      if (id !== loadIdRef.current) return closePicture({ bitmap, preview })
      setOriginalSize(original)
      setEditHistory(createHistory([]))
      setPicture((prev) => {
        closePicture(prev)
        return { bitmap, preview }
      })
    } catch {
      if (id === loadIdRef.current) setError(true)
    } finally {
      if (id === loadIdRef.current) setLoading(false)
    }
  }, [])

  const openImage = useCallback(async () => loadFile(await pickFile('image/*')), [loadFile])

  // Export、Share、Copy で共有する。type を省くと書き出しの設定の形式にする。描けなければエラーを出して null を返す
  const renderExport = useCallback(async (forceType?: string): Promise<Blob | null> => {
    if (!image) return null
    setExportError(false)
    const { format, quality, scale, background, boxEffects } = exportSettingsRef.current
    // JPEG は透明を持てず、Safari は WebP を書き出せずに PNG にするので、透過のときは PNG に決める
    const type = forceType ?? (background ? `image/${format}` : 'image/png')
    const width = Math.max(1, Math.round(image.width * scale))
    const height = Math.max(1, Math.round(image.height * scale))
    // 2 倍では端末の canvas の上限を超えることがある。超えた canvas は何も描かれず空の画像が書き出されるので、先に確かめる
    if (width * height > SAFE_CANVAS_PIXELS && !canvasFits(width, height)) {
      setExportError(true)
      return null
    }
    // プレビューは縮めた画像で描いているので、元画像から描き直す。拡大縮小も描き直すほうが、線や文字がにじまない
    const target = document.createElement('canvas')
    target.width = width
    target.height = height
    const ctx = target.getContext('2d')
    let blob: Blob | null = null
    if (ctx) {
      ctx.imageSmoothingQuality = 'high'
      ctx.scale(width / image.width, height / image.height)
      render(ctx, image, regions, settings, { background, boxEffects })
      blob = await new Promise<Blob | null>((resolve) => target.toBlob(resolve, type, quality))
    }
    // iOS は canvas のメモリをすぐには返さず上限に数えたままにするので、大きさを0にして手放す
    target.width = target.height = 0
    if (!blob) setExportError(true)
    return blob
  }, [image, regions, settings])

  const exportImage = useCallback(async () => {
    const blob = await renderExport()
    if (blob) downloadBlob(blob, `blobframe-${timestamp()}.${extensionOf(blob)}`)
  }, [renderExport])

  const shareImage = useCallback(async (): Promise<ShareResult> => {
    const pending = pendingShareRef.current
    pendingShareRef.current = null
    // 取っておいた画像があれば、await を挟まずに共有シートを開く
    if (pending) {
      const result = await shareFile(pending)
      // すぐ押し直しても拒否されるなら、時間ではなく端末の設定で拒否されているので、押し直しを促さない
      return result === 'needs-tap' ? 'failed' : result
    }
    const gen = shareGenRef.current
    const blob = await renderExport()
    if (!blob) return 'failed'
    const file = new File([blob], `blobframe-${timestamp()}.${extensionOf(blob)}`, { type: blob.type })
    const result = await shareFile(file)
    if (result === 'needs-tap' && gen === shareGenRef.current) pendingShareRef.current = file
    return result
  }, [renderExport])

  const copyImage = useCallback(() => copyImageBlob(renderExport('image/png')), [renderExport])

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'))
      if (file) loadFile(file)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [loadFile])

  const statusMessages = (
    <>
      {loading && <span>Loading...</span>}
      {error && <span className="text-red-400">Could not read this image</span>}
      {exportError && <span className="text-red-400">Could not export at this size</span>}
    </>
  )

  return (
    // 縦長の画面では画像を上、パネルを下に重ね、画像の欄は画像の縦横比に合わせて余白を作らない。
    // 横長で十分な幅があるときだけパネルを右に並べる
    <div className="flex h-dvh flex-col bg-neutral-950 text-neutral-200 md:landscape:flex-row">
      <main
        style={image ? ({ '--stack-height': stackHeight(image) } as CSSProperties) : undefined}
        className={`flex min-h-0 flex-col p-4 md:landscape:h-auto md:landscape:flex-1 ${editMode ? 'flex-1 pb-2' : image ? 'h-(--stack-height) shrink-0' : 'flex-1'} ${dragging ? 'bg-neutral-900' : ''}`}
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragging(false)
          loadFile(e.dataTransfer.files[0])
        }}
      >
        <div className="relative flex min-h-0 flex-1 items-center justify-center">
          {/* 1本指の動きは Edit モードでは箱を足すのに、それ以外では長押しの比較に使い、2本指の拡大だけをブラウザに任せる。
              ブラウザに渡すと、比べている途中で指がずれたときにスクロールとみなされ、cancel が来て戻ってしまう。
              長押しで iOS の拡大鏡や選択が出ると、比べている画像に重なる */}
          <canvas
            ref={canvasRef}
            {...(editMode ? editor.handlers : compare.handlers)}
            title={image && !editMode ? 'Hold to compare' : undefined}
            className={`h-full w-full touch-pinch-zoom object-contain select-none [-webkit-touch-callout:none] ${image ? '' : 'hidden'} ${editMode ? 'cursor-crosshair' : ''}`}
          />
          <canvas
            ref={compareRef}
            className={`pointer-events-none absolute inset-0 h-full w-full object-contain ${compare.comparing ? '' : 'hidden'}`}
          />
          {editor.overlay && (
            <div
              style={editor.overlay.style}
              className={`pointer-events-none absolute border ${editor.overlay.kind === 'drag' ? 'border-dashed border-white bg-white/10' : 'border-red-400 bg-red-400/20'}`}
            />
          )}
          {!image && (
            <div className="flex flex-col items-center gap-4 text-center">
              <p className="text-sm text-neutral-400">
                <span className="pointer-coarse:hidden">Drop, paste, or open an image</span>
                <span className="hidden pointer-coarse:inline">Choose an image to start</span>
              </p>
              <button
                type="button"
                onClick={openImage}
                className="rounded-md border border-neutral-700 px-4 py-2 text-sm hover:bg-neutral-800 pointer-coarse:px-6 pointer-coarse:py-3"
              >
                Open image
              </button>
              {loading && <p className="text-sm text-neutral-400">Loading...</p>}
              {error && <p className="text-sm text-red-400">Could not read this image</p>}
            </div>
          )}
        </div>
        {/* パネルを隠している間だけ出す。画像に重ねず流れの中に置くので、折り返して高くなっても画像が縮むだけで重ならない */}
        {editMode && (
          <div className="flex shrink-0 flex-col items-center gap-3 pt-2 font-mono text-xs text-neutral-400">
            <p className="flex flex-wrap justify-center gap-x-3">
              <span>
                <span className="pointer-coarse:hidden">Click a box to remove, drag to add</span>
                <span className="hidden pointer-coarse:inline">Tap a box to remove, drag to add</span>
              </span>
              {edits.length > 0 && <span>edits {edits.length}</span>}
              {statusMessages}
            </p>
            <div className="flex gap-2">
              <button type="button" onClick={undoEdit} disabled={editHistory.past.length === 0} className={BAR_BUTTON}>
                Undo
              </button>
              <button type="button" onClick={redoEdit} disabled={editHistory.future.length === 0} className={BAR_BUTTON}>
                Redo
              </button>
              <button type="button" onClick={clearEdits} disabled={edits.length === 0} className={BAR_BUTTON}>
                Clear
              </button>
              <button type="button" onClick={() => setEditing(false)} className={BAR_BUTTON_PRIMARY}>
                Done
              </button>
            </div>
          </div>
        )}
      </main>
      {/* Edit モード中は隠すだけでアンマウントしない。ControlPane は作り直すと読み込み時の設定に戻る */}
      <aside
        className={`min-h-0 flex-1 overflow-y-auto border-t border-neutral-800 md:landscape:w-80 md:landscape:flex-none md:landscape:border-t-0 md:landscape:border-l ${editMode ? 'hidden' : ''}`}
      >
        <ControlPane
          ref={paneRef}
          initial={initialSettings}
          onChange={handleSettingsChange}
          initialExport={initialExport}
          onExportChange={handleExportChange}
          onOpenImage={openImage}
          onExportImage={exportImage}
          onShareImage={shareImage}
          onCopyImage={copyImage}
          canExport={image !== null}
          // 画像の欄には画像だけを置く。読み込みと書き出しの失敗は File フォルダの操作の結果なので、そのすぐ上に出す
          header={
            image && (
              <>
                <div className="bf-hd_r">
                  <button type="button" onClick={undoSettings} disabled={settingsHistory.past.length === 0} className="bf-hd_b">
                    Undo
                  </button>
                  <button type="button" onClick={redoSettings} disabled={settingsHistory.future.length === 0} className="bf-hd_b">
                    Redo
                  </button>
                  <button type="button" onClick={() => setEditing(true)} className="bf-hd_b">
                    Edit
                  </button>
                </div>
                {/* 書き出しも縮めた大きさになるので、縮めたときだけ知らせる */}
                {originalSize && (
                  <span>
                    Shrunk from {originalSize.width}x{originalSize.height}
                  </span>
                )}
                {statusMessages}
              </>
            )
          }
        />
      </aside>
    </div>
  )
}
