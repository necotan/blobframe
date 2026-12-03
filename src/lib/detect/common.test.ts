import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { BlobRegion } from '../types.ts'
import { boxBlur, connectedComponents, pickRegions, toGray, toRegion } from './common.ts'
import { detectSettings, frameOf, grayImage } from './testUtils.ts'

function region(x: number, y: number, w: number, h: number): BlobRegion {
  return { id: 0, x, y, w, h, cx: x + w / 2, cy: y + h / 2, area: w * h, luminance: 0 }
}

describe('toGray', () => {
  test('uses Rec.709 weights', () => {
    const rgba = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255])
    assert.deepEqual([...toGray(rgba, 4, 1).data], [54, 182, 18, 255])
  })
})

describe('boxBlur', () => {
  test('radius 0 returns the image as is', () => {
    const img = grayImage(4, 4, 10)
    assert.equal(boxBlur(img, 0), img)
  })

  test('keeps a flat image flat, including the edges', () => {
    const out = boxBlur(grayImage(8, 6, 77), 2)
    assert.ok(out.data.every((v) => v === 77))
  })

  test('spreads a bright pixel to its neighbors only', () => {
    const img = grayImage(9, 9, 0, [{ x0: 4, y0: 4, x1: 5, y1: 5, value: 255 }])
    const out = boxBlur(img, 1)
    // 3x3 の平均なので 255 / 9
    assert.equal(out.data[4 * 9 + 4], 28)
    assert.equal(out.data[3 * 9 + 3], 28)
    assert.equal(out.data[2 * 9 + 2], 0)
  })
})

describe('connectedComponents', () => {
  test('separates blobs and measures their bounds, size, and brightness', () => {
    const img = grayImage(10, 10, 0, [
      { x0: 1, y0: 1, x1: 3, y1: 4, value: 100 },
      { x0: 6, y0: 5, x1: 9, y1: 7, value: 200 },
    ])
    const mask = Uint8Array.from(img.data, (v) => (v > 0 ? 1 : 0))
    const comps = connectedComponents(img, mask).sort((a, b) => a.minX - b.minX)
    assert.deepEqual(comps, [
      { minX: 1, minY: 1, maxX: 2, maxY: 3, count: 6, lumSum: 600 },
      { minX: 6, minY: 5, maxX: 8, maxY: 6, count: 6, lumSum: 1200 },
    ])
  })

  test('joins a U shape whose arms get different labels first', () => {
    // 左右の腕は上の行で別々のラベルになり、下の横棒で1つにまとまる
    const img = grayImage(5, 4, 0, [
      { x0: 0, y0: 0, x1: 1, y1: 4, value: 1 },
      { x0: 4, y0: 0, x1: 5, y1: 4, value: 1 },
      { x0: 0, y0: 3, x1: 5, y1: 4, value: 1 },
    ])
    const comps = connectedComponents(img, Uint8Array.from(img.data))
    assert.equal(comps.length, 1)
    assert.deepEqual(comps[0], { minX: 0, minY: 0, maxX: 4, maxY: 3, count: 11, lumSum: 11 })
  })

  test('does not join pixels that touch only at a corner', () => {
    const img = grayImage(2, 2, 0, [
      { x0: 0, y0: 0, x1: 1, y1: 1, value: 1 },
      { x0: 1, y0: 1, x1: 2, y1: 2, value: 1 },
    ])
    assert.equal(connectedComponents(img, Uint8Array.from(img.data)).length, 2)
  })
})

describe('toRegion', () => {
  const src = frameOf({ width: 100, height: 50 }, 2)

  test('scales to source pixels and adds padding', () => {
    const r = toRegion(10, 10, 20, 15, 30, 128, src, detectSettings({ padding: 3 }))
    assert.deepEqual(r, { id: 0, x: 17, y: 17, w: 26, h: 16, cx: 30, cy: 25, area: 120, luminance: 128 })
  })

  test('cuts padding at the image edges', () => {
    const r = toRegion(0, 0, 10, 10, 100, 0, src, detectSettings({ padding: 5 }))
    assert.equal(r?.x, 0)
    assert.equal(r?.y, 0)
    assert.equal(r?.w, 25)
  })

  test('drops boxes outside the size range', () => {
    assert.equal(toRegion(0, 0, 2, 20, 1, 0, src, detectSettings({ minSize: 5 })), null)
    assert.equal(toRegion(0, 0, 60, 10, 1, 0, src, detectSettings({ maxSize: 100 })), null)
  })

  test('drops boxes that reach into the edge margin and cuts padding at the margin', () => {
    const s = detectSettings({ margin: 10, padding: 20 })
    assert.equal(toRegion(4, 20, 30, 30, 1, 0, src, s), null)
    const r = toRegion(10, 10, 20, 20, 1, 0, src, s)
    assert.deepEqual([r?.x, r?.y], [10, 10])
  })
})

describe('pickRegions', () => {
  test('sorts by area, applies maxCount after the other checks, and numbers ids from 1', () => {
    const picked = pickRegions([region(0, 0, 10, 10), region(50, 0, 30, 30), region(0, 50, 20, 20)], detectSettings({ maxCount: 2 }))
    assert.deepEqual(
      picked.map((r) => [r.id, r.w]),
      [
        [1, 30],
        [2, 20],
      ],
    )
  })

  test('maxOverlap 1 keeps nested boxes, lower values drop them', () => {
    const boxes = () => [region(0, 0, 40, 40), region(10, 10, 10, 10)]
    assert.equal(pickRegions(boxes(), detectSettings({ maxOverlap: 1 })).length, 2)
    assert.equal(pickRegions(boxes(), detectSettings({ maxOverlap: 0.9 })).length, 1)
  })

  test('maxOverlap 0 keeps boxes that only touch', () => {
    const picked = pickRegions([region(0, 0, 10, 10), region(10, 0, 10, 10)], detectSettings({ maxOverlap: 0 }))
    assert.equal(picked.length, 2)
  })

  test('a dropped overlap does not use up maxCount', () => {
    const picked = pickRegions(
      [region(0, 0, 40, 40), region(5, 5, 30, 30), region(60, 60, 10, 10)],
      detectSettings({ maxOverlap: 0.5, maxCount: 2 }),
    )
    assert.deepEqual(
      picked.map((r) => r.x),
      [0, 60],
    )
  })

  test('skips candidates the method marks as duplicates', () => {
    const picked = pickRegions([region(0, 0, 20, 20), region(1, 1, 18, 18)], detectSettings(), () => true)
    assert.equal(picked.length, 1)
  })
})
