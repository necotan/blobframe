import type { Settings } from '../settings'
import type { BlobRegion } from '../types'
import { monoFontFamily } from '../fonts'
import { connectionSegments, type Point } from './connections'
import { trimLine, type Curve } from './lineEnds'
import { formatLabel } from './label'
import { applyPixelEffects, hasPixelEffects } from './pixelEffects'

type Source = CanvasImageSource & { width: number; height: number }

export type RenderOptions = {
  /**
   * 画素ごとの箱のエフェクト(posterize など)を処理する解像度の上限。画像の長辺の px。
   * プレビューは縮めて表示するので、指定して処理を軽くする。書き出しでは指定しない
   */
  effectSize?: number
  /** false で元画像と背景の dim、mono を描かず、透明の上に重ねる部分だけを描く。省略すると true */
  background?: boolean
  /** background が false のとき、箱の中のエフェクトを描くか。省略すると true */
  boxEffects?: boolean
}

/**
 * source に検出結果を重ねて ctx に描く。ctx の canvas は source と同じサイズにしておくこと。
 * 線幅や文字サイズの設定値は「長辺1000pxの画像での px」として扱い、画像サイズに比例させる。
 * 画素ごとのエフェクトを effectSize に合わせて縮めて処理したときは true を返す。そのときの絵は書き出しに使わず、描き直すこと。
 */
export function render(
  ctx: CanvasRenderingContext2D,
  source: Source,
  regions: BlobRegion[],
  s: Settings,
  options: RenderOptions = {},
): boolean {
  const W = source.width
  const H = source.height
  const u = Math.max(W, H) / 1000
  const effectScale = options.effectSize ? Math.min(1, options.effectSize / Math.max(W, H)) : 1

  const background = options.background !== false

  ctx.save()
  ctx.clearRect(0, 0, W, H)
  if (background) {
    ctx.drawImage(source, 0, 0)
    const bg = s.background
    if (bg.mono) desaturate(ctx, 0, 0, W, H)
    if (bg.dim > 0) {
      ctx.fillStyle = `rgba(0,0,0,${bg.dim})`
      ctx.fillRect(0, 0, W, H)
    }
    if (bg.noise > 0) drawNoise(ctx, W, H, u, Math.min(1, bg.noise))
    if (bg.scanlines > 0) drawScanlines(ctx, W, H, Math.max(1, bg.scanlineSpacing) * u, Math.min(1, bg.scanlines))
    // 線の太さが 1u なので、細かすぎると線で埋まって線の数も増えすぎる。パネルの最小の刻みの 5u より詰めない
    if (bg.grid > 0) drawGrid(ctx, W, H, u, Math.max(5, bg.grid) * u, bg.gridColor, Math.min(1, bg.gridOpacity))
    if (bg.vignette > 0) drawVignette(ctx, W, H, Math.min(1, bg.vignette))
    // 背景を変えたときは、箱の中を元画像から描き直して、背景の分を箱の中から消す
    const backgroundChanged = bg.mono || bg.dim > 0 || bg.noise > 0 || bg.scanlines > 0 || bg.grid > 0 || bg.vignette > 0
    for (const r of regions) drawEffects(ctx, source, r, s, u, backgroundChanged, effectScale)
  } else if (options.boxEffects !== false && boxEffectsActive(s.effect)) {
    // 下に写真が無いので、箱の中は必ず元画像から描き直してからエフェクトを掛ける。
    // エフェクトが1つも無いときに描き直すと、ただの写真が箱に入るだけなので描かない
    for (const r of regions) drawEffects(ctx, source, r, s, u, true, effectScale)
  }
  for (const r of regions) drawFill(ctx, r, s.fill, u)
  drawConnections(ctx, regions, s.lines, u, W, H)
  if (s.stroke.enabled) for (const r of regions) drawStroke(ctx, r, s.stroke, u)
  for (const r of regions) drawMarker(ctx, r, s.marker, u)
  if (s.label.enabled) drawLabels(ctx, regions, s.label, u, W, H)
  ctx.restore()
  return effectScale < 1 && regions.length > 0 && hasPixelEffects(s.effect)
}

function clipRect(ctx: CanvasRenderingContext2D, r: BlobRegion) {
  ctx.beginPath()
  ctx.rect(r.x, r.y, r.w, r.h)
  ctx.clip()
}

// ctx.filter はブラウザ間で対応差があるため使わず、合成モードで代用する。
// 'saturation' で彩度0のグレーを重ねると、下地の色相と輝度を保ったまま彩度だけ0になる
function desaturate(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  ctx.save()
  ctx.globalCompositeOperation = 'saturation'
  ctx.fillStyle = '#808080'
  ctx.fillRect(x, y, w, h)
  ctx.restore()
}

// 'color' は下地の明るさを残して色相と彩度だけを塗った色にするので、写真の陰影を保ったまま色が付く
function colorize(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string, amount: number) {
  ctx.save()
  ctx.globalCompositeOperation = 'color'
  ctx.globalAlpha = amount
  ctx.fillStyle = color
  ctx.fillRect(x, y, w, h)
  ctx.restore()
}

// 白と 'difference' で合成すると 255 - 下地 になり、色反転と同じ結果になる
function invert(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  ctx.save()
  ctx.globalCompositeOperation = 'difference'
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(x, y, w, h)
  ctx.restore()
}

// 楕円にした放射グラデーション。半径 0.5 までは暗くせず、四隅(半径 sqrt(2))で amount になる
function drawVignette(ctx: CanvasRenderingContext2D, W: number, H: number, amount: number) {
  ctx.save()
  ctx.translate(W / 2, H / 2)
  ctx.scale(W / 2, H / 2)
  const g = ctx.createRadialGradient(0, 0, 0.5, 0, 0, Math.SQRT2)
  g.addColorStop(0, 'rgba(0,0,0,0)')
  g.addColorStop(1, `rgba(0,0,0,${amount})`)
  ctx.fillStyle = g
  ctx.fillRect(-1, -1, 2, 2)
  ctx.restore()
}

function drawScanlines(ctx: CanvasRenderingContext2D, W: number, H: number, spacing: number, amount: number) {
  ctx.save()
  ctx.fillStyle = `rgba(0,0,0,${amount})`
  ctx.beginPath()
  for (let y = 0; y < H; y += spacing) ctx.rect(0, y, W, spacing / 2)
  ctx.fill()
  ctx.restore()
}

// 画像の中心に線が来るようにそろえ、左右と上下の余りを同じにする
function drawGrid(ctx: CanvasRenderingContext2D, W: number, H: number, u: number, spacing: number, color: string, opacity: number) {
  ctx.save()
  ctx.globalAlpha = opacity
  ctx.strokeStyle = color
  ctx.lineWidth = u
  ctx.beginPath()
  for (let x = (W / 2) % spacing; x < W; x += spacing) {
    ctx.moveTo(x, 0)
    ctx.lineTo(x, H)
  }
  for (let y = (H / 2) % spacing; y < H; y += spacing) {
    ctx.moveTo(0, y)
    ctx.lineTo(W, y)
  }
  ctx.stroke()
  ctx.restore()
}

const NOISE_SIZE = 256
let noiseTile: HTMLCanvasElement | null = null

// 'overlay' は 128 の灰色で下地を変えないので、平均 128 のノイズを重ねると明るさを保ったまま粒だけが乗る
function drawNoise(ctx: CanvasRenderingContext2D, W: number, H: number, u: number, amount: number) {
  noiseTile ??= createNoiseTile()
  const pattern = noiseTile && ctx.createPattern(noiseTile, 'repeat')
  if (!pattern) return
  ctx.save()
  ctx.globalCompositeOperation = 'overlay'
  ctx.globalAlpha = amount
  // 粒を 1u の大きさにする。元画像の 1px だと、大きな写真を縮めて表示したときに見えなくなる
  ctx.scale(u, u)
  ctx.imageSmoothingEnabled = false
  ctx.fillStyle = pattern
  ctx.fillRect(0, 0, W / u, H / u)
  ctx.restore()
}

// 描き直すたびや書き出しで粒が変わらないよう、シード付きの乱数(mulberry32)で一度だけ作る
function createNoiseTile(): HTMLCanvasElement | null {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = NOISE_SIZE
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const img = ctx.createImageData(NOISE_SIZE, NOISE_SIZE)
  let seed = 0x2f6b1a3d
  for (let i = 0; i < img.data.length; i += 4) {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    const v = ((t ^ (t >>> 14)) >>> 0) & 255
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v
    img.data[i + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  return canvas
}

// モザイクとぼかしで縮小した画像や、画素ごとに処理する箱の画像を置く作業用の canvas。箱ごとに要素を作らないよう使い回す
let scratch: HTMLCanvasElement | null = null

// 大きさを毎回合わせる。前の箱の画素が残ると、ぼかしの補間で端に混ざる
function scratchContext(w: number, h: number): CanvasRenderingContext2D | null {
  scratch ??= document.createElement('canvas')
  scratch.width = w
  scratch.height = h
  // 画素を読み戻すので CPU 側に置かせる。属性は最初の getContext で決まるので、どの経路でも同じ指定で取る
  return scratch.getContext('2d', { willReadFrequently: true })
}

function processPixels(sctx: CanvasRenderingContext2D, w: number, h: number, e: Settings['effect'], shift: number) {
  const img = sctx.getImageData(0, 0, w, h)
  applyPixelEffects(img, e, shift)
  sctx.putImageData(img, 0, 0)
}

function boxEffectsActive(e: Settings['effect']): boolean {
  return e.zoom > 1 || e.blur > 0 || e.mosaic > 0 || hasPixelEffects(e) || e.mono || e.tint > 0 || e.invert
}

function drawEffects(
  ctx: CanvasRenderingContext2D,
  source: Source,
  r: BlobRegion,
  s: Settings,
  u: number,
  backgroundChanged: boolean,
  effectScale: number,
) {
  const { zoom, mono, invert: inv, blur, mosaic, tint, tintColor } = s.effect
  const cell = (mosaic > 0 ? mosaic : blur) * u
  if (!backgroundChanged && !boxEffectsActive(s.effect)) return
  const pixel = hasPixelEffects(s.effect)
  ctx.save()
  clipRect(ctx, r)
  // 背景を暗く/モノクロにした分も、箱の中は元画像から描き直す
  const z = Math.max(1, zoom)
  const sw = r.w / z
  const sh = r.h / z
  const sx = r.cx - sw / 2
  const sy = r.cy - sh / 2
  if (cell > 0) {
    // 画素を1つずつ処理せず、縮めてから引き伸ばす。補間なしで引き伸ばすとモザイク、補間ありだとぼかしになる。
    // マス目は画像全体の格子にそろえ、重なった箱どうしでずれないようにする。はみ出した分は clip で切れる
    const x0 = Math.floor(r.x / cell) * cell
    const y0 = Math.floor(r.y / cell) * cell
    const w = Math.max(1, Math.ceil((r.x + r.w - x0) / cell))
    const h = Math.max(1, Math.ceil((r.y + r.h - y0) / cell))
    const sctx = scratchContext(w, h)
    // iOS で canvas のメモリ上限を超えると null になる。例外で描画全体を止めないよう、ぼかしとモザイク(と画素の処理)だけ諦める
    if (sctx) {
      sctx.imageSmoothingQuality = 'high'
      // 格子にそろえて広げた範囲に対応する元画像の範囲。ズーム中は箱の中心を基準に 1/zoom に縮める
      sctx.drawImage(source, sx + (x0 - r.x) / z, sy + (y0 - r.y) / z, (w * cell) / z, (h * cell) / z, 0, 0, w, h)
      // 縮めた画像に掛けるので、画素が少なく速い。1画素が cell 分なので、RGB shift もマス単位でずれる
      if (pixel) processPixels(sctx, w, h, s.effect, (s.effect.rgbShift * u) / cell)
      ctx.imageSmoothingEnabled = mosaic <= 0
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(sctx.canvas, x0, y0, w * cell, h * cell)
    }
  } else {
    // 入れ子の箱では、外側の箱で処理済みの画素に重ねがけしないよう、元画像から描き直して処理する
    // 画素ごとの処理は大きな画像だと箱1つで数百 ms かかる。effectScale で縮めた画像に掛けてから引き伸ばす
    const sctx = pixel ? scratchContext(Math.max(1, Math.ceil(r.w * effectScale)), Math.max(1, Math.ceil(r.h * effectScale))) : null
    if (sctx) {
      const { width: w, height: h } = sctx.canvas
      sctx.imageSmoothingQuality = 'high'
      sctx.drawImage(source, sx, sy, sw, sh, 0, 0, w, h)
      processPixels(sctx, w, h, s.effect, (s.effect.rgbShift * u * w) / r.w)
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(sctx.canvas, r.x, r.y, r.w, r.h)
    } else if (zoom > 1 || backgroundChanged) {
      ctx.drawImage(source, sx, sy, sw, sh, r.x, r.y, r.w, r.h)
    }
  }
  if (mono) desaturate(ctx, r.x, r.y, r.w, r.h)
  if (tint > 0) colorize(ctx, r.x, r.y, r.w, r.h, tintColor, tint)
  if (inv) invert(ctx, r.x, r.y, r.w, r.h)
  ctx.restore()
}

function drawFill(ctx: CanvasRenderingContext2D, r: BlobRegion, s: Settings['fill'], u: number) {
  if (s.mode === 'none' || s.opacity <= 0) return
  ctx.save()
  ctx.globalAlpha = s.opacity
  if (s.mode === 'solid') {
    ctx.fillStyle = s.color
    ctx.fillRect(r.x, r.y, r.w, r.h)
  } else {
    clipRect(ctx, r)
    const step = Math.max(1, s.meshSpacing * u)
    ctx.beginPath()
    for (let x = r.x; x <= r.x + r.w; x += step) {
      ctx.moveTo(x, r.y)
      ctx.lineTo(x, r.y + r.h)
    }
    for (let y = r.y; y <= r.y + r.h; y += step) {
      ctx.moveTo(r.x, y)
      ctx.lineTo(r.x + r.w, y)
    }
    ctx.strokeStyle = s.color
    ctx.lineWidth = s.meshWidth * u
    ctx.stroke()
  }
  ctx.restore()
}

function drawConnections(
  ctx: CanvasRenderingContext2D,
  regions: BlobRegion[],
  s: Settings['lines'],
  u: number,
  W: number,
  H: number,
) {
  const segments = connectionSegments(regions, s, W, H)
  if (!segments.length) return
  const gap = Math.max(0, s.gap) * u
  const curves: Curve[] = []
  for (const seg of segments) {
    // 曲がり方が ends や gap で変わらないよう、制御点は切る前の両端から決める
    const control = s.shape === 'curve' ? curveControl(seg.from, seg.to, s.curvature) : null
    const curve = trimLine(seg, control, s.ends === 'edge', gap)
    if (curve) curves.push(curve)
  }

  ctx.save()
  ctx.globalAlpha = s.opacity
  ctx.strokeStyle = s.color
  ctx.lineWidth = s.width * u
  ctx.setLineDash(s.dashed ? [4 * u, 4 * u] : [])
  ctx.beginPath()
  for (const c of curves) {
    ctx.moveTo(c.start.x, c.start.y)
    if (c.control) ctx.quadraticCurveTo(c.control.x, c.control.y, c.end.x, c.end.y)
    else ctx.lineTo(c.end.x, c.end.y)
  }
  ctx.stroke()
  ctx.restore()
}

// 中点から線分に垂直な方向へずらした点を制御点にする。curvature は線分の長さに対する比率
function curveControl(a: Point, b: Point, curvature: number): Point {
  return { x: (a.x + b.x) / 2 - (b.y - a.y) * curvature, y: (a.y + b.y) / 2 + (b.x - a.x) * curvature }
}

function drawStroke(ctx: CanvasRenderingContext2D, r: BlobRegion, s: Settings['stroke'], u: number) {
  ctx.save()
  ctx.strokeStyle = s.color
  ctx.lineWidth = s.width * u
  if (s.style === 'corners') {
    const len = Math.min(r.w, r.h) * 0.25
    const { x, y, w, h } = r
    ctx.beginPath()
    for (const [px, py, dx, dy] of [
      [x, y, 1, 1],
      [x + w, y, -1, 1],
      [x, y + h, 1, -1],
      [x + w, y + h, -1, -1],
    ] as const) {
      ctx.moveTo(px + dx * len, py)
      ctx.lineTo(px, py)
      ctx.lineTo(px, py + dy * len)
    }
    ctx.stroke()
  } else {
    ctx.setLineDash(s.style === 'dashed' ? [4 * u, 3 * u] : [])
    ctx.strokeRect(r.x, r.y, r.w, r.h)
  }
  ctx.restore()
}

function drawMarker(ctx: CanvasRenderingContext2D, r: BlobRegion, s: Settings['marker'], u: number) {
  if (s.shape === 'none') return
  const size = (s.size * u) / 2
  ctx.save()
  ctx.strokeStyle = s.color
  ctx.fillStyle = s.color
  ctx.lineWidth = Math.max(1, u)
  ctx.beginPath()
  if (s.shape === 'cross') {
    ctx.moveTo(r.cx - size, r.cy)
    ctx.lineTo(r.cx + size, r.cy)
    ctx.moveTo(r.cx, r.cy - size)
    ctx.lineTo(r.cx, r.cy + size)
    ctx.stroke()
  } else if (s.shape === 'dot') {
    ctx.arc(r.cx, r.cy, size / 2, 0, Math.PI * 2)
    ctx.fill()
  } else {
    ctx.arc(r.cx, r.cy, size, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.restore()
}

type Rect = { x: number; y: number; w: number; h: number }

function drawLabels(ctx: CanvasRenderingContext2D, regions: BlobRegion[], s: Settings['label'], u: number, W: number, H: number) {
  const fontSize = s.size * u
  const pad = fontSize * 0.2
  const h = fontSize + pad * 2
  // 保存データの overlap は値を確かめていないので、未知の値は今までどおり重ねて描く
  const avoid = s.overlap === 'move' || s.overlap === 'hide'
  ctx.save()
  ctx.font = `${fontSize}px ${monoFontFamily()}`
  ctx.textBaseline = 'top'
  // regions は面積の大きい順なので、先に置く大きい箱のラベルほど指定の位置に残る
  const placed: Rect[] = []
  for (const r of regions) {
    const text = formatLabel(s.template, r, W, H, s.coordScale)
    if (!text) continue
    const w = ctx.measureText(text).width + pad * 2
    const candidates = labelCandidates(r, s.position, w, h, W, H, avoid)
    const free = candidates.find((c) => !placed.some((p) => intersects(p, c)))
    const rect = free ?? (s.overlap === 'hide' ? null : candidates[0]!)
    if (!rect) continue
    placed.push(rect)
    if (s.background) {
      ctx.fillStyle = s.backgroundColor
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h)
    }
    ctx.fillStyle = s.color
    ctx.fillText(text, rect.x + pad, rect.y + pad)
  }
  ctx.restore()
}

/** 先頭が指定の位置。avoid のときは、重なったときに順に試す箱の上下、右寄せ、内側の位置を後ろに足す。 */
function labelCandidates(
  r: BlobRegion,
  position: Settings['label']['position'],
  w: number,
  h: number,
  W: number,
  H: number,
  avoid: boolean,
): Rect[] {
  let x = r.x
  let y = r.y - h
  if (position === 'inside' || (position === 'top-left' && y < 0)) y = r.y
  else if (position === 'center') {
    x = r.cx - w / 2
    y = r.cy - h / 2
  } else if (position === 'bottom-left') y = r.y + r.h
  const points = [[x, y]]
  if (avoid) {
    const right = r.x + r.w - w
    const bottom = r.y + r.h
    points.push(
      [r.x, r.y - h],
      [r.x, bottom],
      [right, r.y - h],
      [right, bottom],
      [r.x, r.y],
      [right, r.y],
      [r.x, bottom - h],
      [right, bottom - h],
    )
  }
  // 画像の外にはみ出すと書き出し時に切れるので内側へ寄せる
  return points.map(([px, py]) => ({
    x: Math.min(Math.max(0, px!), W - w),
    y: Math.min(Math.max(0, py!), H - h),
    w,
    h,
  }))
}

// 辺が接しているだけなら重なりとみなさない
function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}
