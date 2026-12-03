import type { DetectSettings } from '../settings'
import type { BlobRegion } from '../types'
import { boxBlur, connectedComponents, iou, pickRegions, toRegion, type GrayImage, type SourceFrame } from './common.ts'

function sameCenter(a: BlobRegion, b: BlobRegion): boolean {
  const limit = 0.15 * Math.max(a.w, a.h, b.w, b.h)
  return Math.abs(a.cx - b.cx) < limit && Math.abs(a.cy - b.cy) < limit
}

/** 縮小済みのグレー画像から明るさのしきい値で領域を検出し、面積の大きい順に返す。 */
export function detectThreshold(gray: GrayImage, src: SourceFrame, s: DetectSettings): BlobRegion[] {
  const img = boxBlur(gray, s.blur)
  const levels = Math.max(1, Math.round(s.levels))
  const mask = new Uint8Array(img.width * img.height)
  const candidates: BlobRegion[] = []

  for (let l = 0; l < levels; l++) {
    const t = levels === 1 ? s.thresholdMin : s.thresholdMin + ((s.thresholdMax - s.thresholdMin) * l) / (levels - 1)
    for (let i = 0; i < mask.length; i++) {
      const v = img.data[i]!
      mask[i] = s.target === 'bright' ? (v >= t ? 1 : 0) : v <= t ? 1 : 0
    }
    for (const c of connectedComponents(img, mask)) {
      const region = toRegion(c.minX, c.minY, c.maxX + 1, c.maxY + 1, c.count, c.lumSum / c.count, src, s)
      if (region) candidates.push(region)
    }
  }

  // 段階が隣り合うと同じ領域が同じ中心の入れ子の箱として何度も出て、ラベルが重なる。
  // 重なりが大きいか、中心がほぼ同じ箱は1つにまとめ、段階ごとに分かれた別の領域だけを残す
  return pickRegions(candidates, s, (p, c) => iou(p, c) >= 0.85 || sameCenter(p, c))
}

