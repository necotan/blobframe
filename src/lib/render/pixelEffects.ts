import type { Settings } from '../settings'

type PixelEffects = Pick<Settings['effect'], 'posterize' | 'threshold' | 'thermal' | 'rgbShift'>

/** 画素ごとの処理が要るエフェクトがどれかオンなら true */
export function hasPixelEffects(e: PixelEffects): boolean {
  return e.posterize >= 2 || e.threshold > 0 || e.thermal > 0 || e.rgbShift > 0
}

/**
 * img に posterize -> threshold -> thermal -> RGB shift の順で掛ける。
 * RGB shift のずらす量は e.rgbShift(u)ではなく、img の画素数に直した shift で渡すこと。
 */
export function applyPixelEffects(img: ImageData, e: PixelEffects, shift: number): void {
  // 保存データは型しか確かめていないので、範囲外の値をここで丸める
  const levels = Math.min(16, Math.round(e.posterize))
  const threshold = Math.min(255, e.threshold)
  const thermal = Math.min(1, e.thermal)
  if (levels >= 2 || threshold > 0 || thermal > 0) {
    const steps = levels >= 2 ? posterizeTable(levels) : null
    const table = thermal > 0 ? thermalColors() : null
    const d = img.data
    for (let i = 0; i < d.length; i += 4) {
      let r = d[i]!
      let g = d[i + 1]!
      let b = d[i + 2]!
      if (steps) {
        r = steps[r]!
        g = steps[g]!
        b = steps[b]!
      }
      if (threshold > 0) r = g = b = luma(r, g, b) >= threshold ? 255 : 0
      if (table) {
        const j = luma(r, g, b) * 3
        r += (table[j]! - r) * thermal
        g += (table[j + 1]! - g) * thermal
        b += (table[j + 2]! - b) * thermal
      }
      d[i] = r
      d[i + 1] = g
      d[i + 2] = b
    }
  }
  const s = Math.round(shift)
  if (s > 0) shiftChannels(img, s)
}

// 検出の明るさ(detect/common.ts)の係数 0.2126, 0.7152, 0.0722 を 256 倍した整数で近似し、threshold の値とラベルの {lum} を同じ尺度にする。
// 整数にするのは速さのためと、小数のままだと白が 254.99... になって threshold 255 で黒になるため。係数の和が 256 なので白はちょうど 255
function luma(r: number, g: number, b: number): number {
  return (54 * r + 183 * g + 19 * b + 128) >> 8
}

// 0-255 を levels 段階に丸めた値の表。画素ごとに割り算と四捨五入をしない
function posterizeTable(levels: number): Uint8ClampedArray {
  const step = 255 / (levels - 1)
  return Uint8ClampedArray.from({ length: 256 }, (_, v) => Math.round(v / step) * step)
}

// 黒 -> 紫 -> 赤 -> 橙 -> 黄 -> 白
const THERMAL_STOPS = [
  [0x00, 0x00, 0x00],
  [0x3b, 0x0f, 0x70],
  [0xc0, 0x27, 0x2d],
  [0xf2, 0x8c, 0x28],
  [0xfd, 0xe7, 0x4c],
  [0xff, 0xff, 0xff],
] as const

let thermalTable: Uint8ClampedArray | null = null

// 明るさ 0-255 ごとの RGB を並べた表。描くたびに補間しないよう、最初の1回だけ作る
function thermalColors(): Uint8ClampedArray {
  if (thermalTable) return thermalTable
  const table = new Uint8ClampedArray(256 * 3)
  const last = THERMAL_STOPS.length - 1
  for (let v = 0; v < 256; v++) {
    const t = (v / 255) * last
    const k = Math.min(Math.floor(t), last - 1)
    const f = t - k
    for (let c = 0; c < 3; c++) table[v * 3 + c] = THERMAL_STOPS[k]![c]! + (THERMAL_STOPS[k + 1]![c]! - THERMAL_STOPS[k]![c]!) * f
  }
  thermalTable = table
  return table
}

// 赤を右へ、青を左へ s 画素ずらす。箱の外の画素は無いので、端の画素を延ばして埋める
function shiftChannels(img: ImageData, s: number) {
  const { width: w, height: h, data: d } = img
  const src = d.slice()
  for (let y = 0; y < h; y++) {
    const row = y * w * 4
    for (let x = 0; x < w; x++) {
      const i = row + x * 4
      d[i] = src[row + Math.max(0, x - s) * 4]!
      d[i + 2] = src[row + Math.min(w - 1, x + s) * 4 + 2]!
    }
  }
}
