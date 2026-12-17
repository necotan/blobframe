/** 元に戻す・やり直すための履歴。present は今の値で、past の最後が1つ前、future の最後が1つ先 */
export type History<T> = { past: T[]; present: T; future: T[] }

// 設定は小さいが、長く遊ぶと際限なく積まれるので古いものから捨てる
export const HISTORY_LIMIT = 100

export function createHistory<T>(value: T): History<T> {
  return { past: [], present: value, future: [] }
}

/** next を今の値にする。same で present と同じとみなせるときは何も積まず h をそのまま返す。やり直しの分は捨てる */
export function commit<T>(h: History<T>, next: T, same: (a: T, b: T) => boolean = Object.is): History<T> {
  if (same(h.present, next)) return h
  return { past: [...h.past, h.present].slice(-HISTORY_LIMIT), present: next, future: [] }
}

/** 戻せないときは h をそのまま返す */
export function undo<T>(h: History<T>): History<T> {
  if (h.past.length === 0) return h
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1] as T, future: [...h.future, h.present] }
}

/** やり直せないときは h をそのまま返す */
export function redo<T>(h: History<T>): History<T> {
  if (h.future.length === 0) return h
  return { past: [...h.past, h.present], present: h.future[h.future.length - 1] as T, future: h.future.slice(0, -1) }
}
