import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { applyEdits, manualRegion, regionAt, type BoxEdit } from './edits.ts'
import type { BlobRegion } from './types.ts'

function region(id: number, x: number, y: number, w: number, h: number): BlobRegion {
  return { ...manualRegion(x, y, w, h, 0), id }
}

const big = region(1, 0, 0, 100, 100)
const small = region(2, 10, 10, 20, 20)
const other = region(3, 200, 200, 10, 10)

describe('applyEdits', () => {
  test('returns the detected regions as is without edits', () => {
    const detected = [big, small]
    assert.equal(applyEdits(detected, []), detected)
  })

  test('removes the box that matches a removed one', () => {
    const out = applyEdits([big, small, other], [{ type: 'remove', box: small }])
    assert.deepEqual(
      out.map((r) => [r.x, r.y, r.id]),
      [
        [0, 0, 1],
        [200, 200, 2],
      ],
    )
  })

  test('still removes the box after detection shifts it by a few pixels', () => {
    const shifted = region(2, 12, 11, 20, 20)
    const out = applyEdits([big, shifted], [{ type: 'remove', box: small }])
    assert.deepEqual(
      out.map((r) => r.x),
      [0],
    )
  })

  test('keeps boxes that overlap the removed one only a little', () => {
    const neighbor = region(2, 25, 25, 20, 20)
    const out = applyEdits([big, neighbor], [{ type: 'remove', box: small }])
    assert.equal(out.length, 2)
  })

  test('removes only one box per edit', () => {
    const twin = region(3, 10, 10, 20, 20)
    const out = applyEdits([big, small, twin], [{ type: 'remove', box: small }])
    assert.equal(out.length, 2)
  })

  test('adds boxes in area order and renumbers the ids', () => {
    const added = manualRegion(300, 300, 50, 50, 128)
    const out = applyEdits([big, small], [{ type: 'add', box: added }])
    assert.deepEqual(
      out.map((r) => [r.w, r.id]),
      [
        [100, 1],
        [50, 2],
        [20, 3],
      ],
    )
  })

  test('a later remove takes back an added box', () => {
    const added = manualRegion(300, 300, 50, 50, 128)
    const edits: BoxEdit[] = [
      { type: 'add', box: added },
      { type: 'remove', box: added },
    ]
    assert.equal(applyEdits([big], edits).length, 1)
  })

  test('does not change the detected regions', () => {
    const detected = [big, small]
    applyEdits(detected, [{ type: 'add', box: manualRegion(0, 0, 500, 500, 0) }])
    assert.deepEqual(
      detected.map((r) => r.id),
      [1, 2],
    )
  })
})

describe('regionAt', () => {
  test('picks the innermost box when boxes are nested', () => {
    assert.equal(regionAt([big, small], 15, 15), small)
    assert.equal(regionAt([big, small], 50, 50), big)
  })

  test('counts the outline as inside', () => {
    assert.equal(regionAt([small], 30, 30), small)
  })

  test('returns null outside every box', () => {
    assert.equal(regionAt([big, small], 150, 150), null)
  })
})
