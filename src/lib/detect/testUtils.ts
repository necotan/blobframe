import { DEFAULT_SETTINGS, type DetectSettings } from '../settings.ts'
import type { GrayImage, SourceFrame } from './common.ts'

// 既定値は大きな写真向けなので、小さな合成画像の箱が落ちないよう大きさと余白の制限を外す
export function detectSettings(overrides: Partial<DetectSettings> = {}): DetectSettings {
  return { ...DEFAULT_SETTINGS.detect, blur: 0, padding: 0, minSize: 1, maxSize: 10000, ...overrides }
}

/** 縮小なし(元画像と同じ大きさ)の SourceFrame */
export function frameOf(img: { width: number; height: number }, scale = 1): SourceFrame {
  return { scale, width: img.width * scale, height: img.height * scale }
}

/** background の明るさで塗り、rects の矩形(x1, y1 は含まない)を value で塗ったグレー画像 */
export function grayImage(
  width: number,
  height: number,
  background: number,
  rects: { x0: number; y0: number; x1: number; y1: number; value: number }[] = [],
): GrayImage {
  const data = new Uint8ClampedArray(width * height).fill(background)
  for (const r of rects) {
    for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) data[y * width + x] = r.value
  }
  return { data, width, height }
}

type Rgb = [number, number, number]

/** background の色で塗り、rects の矩形を color で塗った RGBA */
export function rgbaImage(
  width: number,
  height: number,
  background: Rgb,
  rects: { x0: number; y0: number; x1: number; y1: number; color: Rgb }[] = [],
): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4)
  const put = (p: number, [r, g, b]: Rgb) => data.set([r, g, b, 255], p * 4)
  for (let p = 0; p < width * height; p++) put(p, background)
  for (const r of rects) {
    for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) put(y * width + x, r.color)
  }
  return data
}
