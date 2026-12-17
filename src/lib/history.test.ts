import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { HISTORY_LIMIT, commit, createHistory, redo, undo } from './history.ts'

describe('history', () => {
  test('undo and redo move between committed values', () => {
    let h = createHistory(0)
    h = commit(h, 1)
    h = commit(h, 2)
    h = undo(h)
    assert.equal(h.present, 1)
    h = undo(h)
    assert.equal(h.present, 0)
    h = redo(h)
    assert.equal(h.present, 1)
    h = redo(h)
    assert.equal(h.present, 2)
  })

  test('returns the same history when there is nothing to undo or redo', () => {
    const h = createHistory(0)
    assert.equal(undo(h), h)
    assert.equal(redo(h), h)
  })

  test('commit after undo drops the redo entries', () => {
    let h = commit(commit(createHistory(0), 1), 2)
    h = commit(undo(h), 3)
    assert.deepEqual(h, { past: [0, 1], present: 3, future: [] })
  })

  test('does not record a value that equals the present one', () => {
    const h = commit(createHistory({ a: 1 }), { a: 2 })
    const same = (a: { a: number }, b: { a: number }) => a.a === b.a
    assert.equal(commit(h, { a: 2 }, same), h)
  })

  test('keeps at most HISTORY_LIMIT entries, dropping the oldest', () => {
    let h = createHistory(0)
    for (let i = 1; i <= HISTORY_LIMIT + 5; i++) h = commit(h, i)
    assert.equal(h.past.length, HISTORY_LIMIT)
    assert.equal(h.past[0], 5)
  })
})
