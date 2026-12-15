import { iou } from './detect/common.ts'
import type { BlobRegion } from './types'

/**
 * 手で行った箱の編集1回分。box は元画像の px。
 * remove は消した箱そのものを持ち、検出をやり直した後は box と最も重なる箱を消す。
 */
export type BoxEdit = { type: 'add' | 'remove'; box: BlobRegion }

// 検出をやり直すと箱は数 px ずれるので、完全一致ではなく重なりで同じ箱とみなす。
// 小さすぎると、消した箱がなくなったときに隣の別の箱を消してしまう
const SAME_BOX_IOU = 0.5

/**
 * 検出結果に edits を順に適用し、面積の大きい順に並べ直して id を 1 から振り直した新しい配列を返す。
 * detected は変更しない。足した箱は maxCount などの検出の制限を受けない。
 */
export function applyEdits(detected: BlobRegion[], edits: BoxEdit[]): BlobRegion[] {
  if (!edits.length) return detected
  const regions = detected.map((r) => ({ ...r }))
  for (const e of edits) {
    if (e.type === 'add') {
      regions.push({ ...e.box })
      continue
    }
    // 1回の操作で消すのは1つだけ。入れ子の箱がほぼ同じ大きさでも、押した回数だけ消える
    let best = -1
    let bestIou = SAME_BOX_IOU
    regions.forEach((r, i) => {
      const v = iou(r, e.box)
      if (v >= bestIou) {
        best = i
        bestIou = v
      }
    })
    if (best >= 0) regions.splice(best, 1)
  }
  // chain の線は先頭の箱から始まり、ラベルも先頭から置くので、検出結果と同じ並びにそろえる
  regions.sort((a, b) => b.area - a.area)
  regions.forEach((r, i) => (r.id = i + 1))
  return regions
}

/** 点 (x, y) を含む箱のうち最も小さいものを返す。入れ子のときは内側の箱を押したとみなす。なければ null */
export function regionAt(regions: BlobRegion[], x: number, y: number): BlobRegion | null {
  let hit: BlobRegion | null = null
  for (const r of regions) {
    if (x < r.x || x > r.x + r.w || y < r.y || y > r.y + r.h) continue
    if (!hit || r.w * r.h < hit.w * hit.h) hit = r
  }
  return hit
}

/** 手で足す箱を作る。area は外接矩形の面積にする。luminance は呼び出し側で測った 0-255 の値 */
export function manualRegion(x: number, y: number, w: number, h: number, luminance: number): BlobRegion {
  return { id: 0, x, y, w, h, cx: x + w / 2, cy: y + h / 2, area: w * h, luminance }
}
