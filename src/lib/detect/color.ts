import type { DetectSettings } from '../settings'
import type { BlobRegion } from '../types'
import { boxBlur, connectedComponents, pickRegions, toRegion, type GrayImage, type SourceFrame } from './common.ts'

/**
 * 色相が colorTarget に近く、彩度と明るさが下限以上の画素を領域として検出し、面積の大きい順に返す。
 * rgba は縮小済みの画像、gray は同じ大きさのグレー画像(ラベルの {lum} に使う)。
 */
export function detectColor(rgba: Uint8ClampedArray, gray: GrayImage, src: SourceFrame, s: DetectSettings): BlobRegion[] {
  const targetHue = hueOf(s.colorTarget)
  const range = s.colorHueRange
  const mask = new Uint8ClampedArray(gray.width * gray.height)
  for (let i = 0, p = 0; p < mask.length; i += 4, p++) {
    const r = rgba[i]!
    const g = rgba[i + 1]!
    const b = rgba[i + 2]!
    const max = Math.max(r, g, b)
    const chroma = max - Math.min(r, g, b)
    // 彩度は HSV の S を 0-255 にしたもの。無彩色(chroma 0)は色相が決まらないので、下限が 0 でも拾わない
    if (chroma === 0 || max < s.colorValMin || (chroma * 255) / max < s.colorSatMin) continue
    const d = Math.abs(hue(r, g, b, max, chroma) - targetHue)
    if (Math.min(d, 360 - d) <= range) mask[p] = 255
  }

  // 色のマスクをぼかして半分で切ると、小さな穴や細い切れ目がふさがり、ノイズの点は消える。
  // ぼかしをマスクに掛けるのは、RGB の3チャンネルをぼかすより安く、しきい値方式の blur と同じ感覚で効くため
  const blurred = boxBlur({ data: mask, width: gray.width, height: gray.height }, s.blur)
  const binary = new Uint8Array(mask.length)
  for (let p = 0; p < binary.length; p++) binary[p] = blurred.data[p]! >= 128 ? 1 : 0

  const candidates: BlobRegion[] = []
  for (const c of connectedComponents(gray, binary)) {
    const region = toRegion(c.minX, c.minY, c.maxX + 1, c.maxY + 1, c.count, c.lumSum / c.count, src, s)
    if (region) candidates.push(region)
  }
  return pickRegions(candidates, s)
}

// 0 以上 360 未満の度
function hue(r: number, g: number, b: number, max: number, chroma: number): number {
  const h = max === r ? (g - b) / chroma : max === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4
  return ((h * 60) % 360 + 360) % 360
}

// 保存データは文字列かどうかしか確かめていないので、読めない色は赤(0 度)として扱う
function hueOf(color: string): number {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color)
  if (!m) return 0
  const [r, g, b] = [m[1]!, m[2]!, m[3]!].map((x) => parseInt(x, 16)) as [number, number, number]
  const max = Math.max(r, g, b)
  const chroma = max - Math.min(r, g, b)
  return chroma === 0 ? 0 : hue(r, g, b, max, chroma)
}
