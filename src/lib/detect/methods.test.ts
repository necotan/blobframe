import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { BlobRegion } from '../types.ts'
import { detectColor } from './color.ts'
import { toGray } from './common.ts'
import { detectQuadtree } from './quadtree.ts'
import { detectThreshold } from './threshold.ts'
import { detectSettings, frameOf, grayImage, rgbaImage } from './testUtils.ts'

const boxOf = (r: BlobRegion) => [r.x, r.y, r.w, r.h]

describe('detectThreshold', () => {
  const img = grayImage(40, 30, 20, [
    { x0: 2, y0: 3, x1: 12, y1: 9, value: 230 },
    { x0: 25, y0: 15, x1: 31, y1: 25, value: 150 },
  ])

  test('finds bright regions in source pixels, largest first', () => {
    const regions = detectThreshold(img, frameOf(img, 2), detectSettings({ thresholdMin: 100, levels: 1 }))
    assert.deepEqual(regions.map(boxOf), [
      [4, 6, 20, 12],
      [50, 30, 12, 20],
    ])
    assert.deepEqual(
      regions.map((r) => [r.id, r.area, r.luminance]),
      [
        [1, 240, 230],
        [2, 240, 150],
      ],
    )
  })

  test('higher levels keep only the brighter region', () => {
    const regions = detectThreshold(img, frameOf(img), detectSettings({ thresholdMin: 200, levels: 1 }))
    assert.deepEqual(regions.map(boxOf), [[2, 3, 10, 6]])
  })

  test('dark target finds the background around the bright regions', () => {
    const regions = detectThreshold(img, frameOf(img), detectSettings({ target: 'dark', thresholdMin: 100, levels: 1 }))
    assert.deepEqual(regions.map(boxOf), [[0, 0, 40, 30]])
  })

  test('levels that find the same region do not stack duplicate boxes', () => {
    const regions = detectThreshold(img, frameOf(img), detectSettings({ thresholdMin: 160, thresholdMax: 220, levels: 4 }))
    assert.deepEqual(regions.map(boxOf), [[2, 3, 10, 6]])
  })
})

describe('detectQuadtree', () => {
  test('a flat image has no boxes', () => {
    const img = grayImage(64, 64, 128)
    assert.deepEqual(detectQuadtree(img, frameOf(img), detectSettings({ quadMinDepth: 1 })), [])
  })

  test('boxes gather around the detailed area', () => {
    // 左上の 16x16 だけ市松模様にする
    const img = grayImage(64, 64, 128)
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) img.data[y * 64 + x] = (x + y) % 2 ? 0 : 255
    const regions = detectQuadtree(img, frameOf(img), detectSettings({ quadDetail: 20, quadMinDepth: 2, quadDepth: 3 }))
    assert.ok(regions.length > 0)
    for (const r of regions) assert.ok(r.x + r.w <= 16 && r.y + r.h <= 16, `box outside the detailed area: ${boxOf(r)}`)
  })

  test('minSize stops splitting', () => {
    const img = grayImage(64, 64, 0)
    for (let i = 0; i < img.data.length; i++) img.data[i] = i % 2 ? 0 : 255
    const regions = detectQuadtree(img, frameOf(img), detectSettings({ quadMinDepth: 1, quadDepth: 10, minSize: 16, maxCount: 300 }))
    assert.ok(regions.length > 0)
    for (const r of regions) assert.ok(r.w >= 16 && r.h >= 16, `box smaller than minSize: ${boxOf(r)}`)
  })
})

describe('detectColor', () => {
  const GRAY: [number, number, number] = [128, 128, 128]
  const RED: [number, number, number] = [220, 30, 30]
  const BLUE: [number, number, number] = [30, 60, 220]
  const detect = (rgba: Uint8ClampedArray, w: number, h: number, overrides: Parameters<typeof detectSettings>[0]) => {
    const gray = toGray(rgba, w, h)
    return detectColor(rgba, gray, frameOf(gray), detectSettings({ method: 'color', ...overrides }))
  }
  const scene = rgbaImage(40, 30, GRAY, [
    { x0: 2, y0: 2, x1: 12, y1: 10, color: RED },
    { x0: 20, y0: 15, x1: 35, y1: 25, color: BLUE },
  ])

  test('finds only the picked color', () => {
    assert.deepEqual(detect(scene, 40, 30, { colorTarget: '#ff0000' }).map(boxOf), [[2, 2, 10, 8]])
    assert.deepEqual(detect(scene, 40, 30, { colorTarget: '#0000ff' }).map(boxOf), [[20, 15, 15, 10]])
  })

  test('hue range wraps around red', () => {
    // #ff0040 の色相は約 345 度で、RED(0 度)との差は 360 をまたいで 15 度
    assert.equal(detect(scene, 40, 30, { colorTarget: '#ff0040', colorHueRange: 20 }).length, 1)
    assert.equal(detect(scene, 40, 30, { colorTarget: '#ff0040', colorHueRange: 10 }).length, 0)
  })

  test('gray pixels never match, even with no saturation limit', () => {
    const regions = detect(scene, 40, 30, { colorTarget: '#ff0000', colorHueRange: 180, colorSatMin: 0, colorValMin: 0 })
    assert.deepEqual(regions.map(boxOf), [
      [20, 15, 15, 10],
      [2, 2, 10, 8],
    ])
  })

  test('dark and pale pixels are skipped by the brightness and saturation limits', () => {
    const dark = rgbaImage(10, 10, GRAY, [{ x0: 0, y0: 0, x1: 5, y1: 5, color: [40, 5, 5] }])
    assert.equal(detect(dark, 10, 10, { colorTarget: '#ff0000', colorValMin: 60 }).length, 0)
    assert.equal(detect(dark, 10, 10, { colorTarget: '#ff0000', colorValMin: 30 }).length, 1)
    const pale = rgbaImage(10, 10, GRAY, [{ x0: 0, y0: 0, x1: 5, y1: 5, color: [230, 190, 190] }])
    assert.equal(detect(pale, 10, 10, { colorTarget: '#ff0000', colorSatMin: 100 }).length, 0)
  })

  test('an unreadable color is treated as red', () => {
    assert.deepEqual(detect(scene, 40, 30, { colorTarget: 'red' }).map(boxOf), [[2, 2, 10, 8]])
  })

  test('blur closes small holes and removes stray pixels', () => {
    const img = rgbaImage(30, 30, GRAY, [
      { x0: 5, y0: 5, x1: 20, y1: 20, color: RED },
      { x0: 12, y0: 5, x1: 13, y1: 20, color: GRAY },
      { x0: 26, y0: 26, x1: 27, y1: 27, color: RED },
    ])
    assert.equal(detect(img, 30, 30, { colorTarget: '#ff0000', blur: 0 }).length, 3)
    assert.deepEqual(detect(img, 30, 30, { colorTarget: '#ff0000', blur: 1 }).map(boxOf), [[5, 5, 15, 15]])
  })
})
