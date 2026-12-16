/** 共有シートの結果。needs-tap は押してから時間がたち、ブラウザがユーザーの操作の外とみなして拒否したとき */
export type ShareResult = 'shared' | 'cancelled' | 'needs-tap' | 'failed'

/** 画像ファイルを共有シートに渡せるか。http の LAN IP など安全でない接続では false になる */
export function canShareFiles(): boolean {
  try {
    return typeof navigator.canShare === 'function' && navigator.canShare({ files: [new File([], 'blobframe.png', { type: 'image/png' })] })
  } catch {
    return false
  }
}

/** 画像をクリップボードに書けるか */
export function canCopyImage(): boolean {
  if (typeof ClipboardItem === 'undefined' || typeof navigator.clipboard?.write !== 'function') return false
  // supports が無いブラウザでも PNG は受け付けるので、ある場合だけ確かめる
  return typeof ClipboardItem.supports !== 'function' || ClipboardItem.supports('image/png')
}

/**
 * PNG の画像をクリップボードに書く。クリックの処理の中で、await より前に呼ぶこと。
 * blob が null になったときや書けなかったときは false を返す
 */
export async function copyImageBlob(blob: Promise<Blob | null>): Promise<boolean> {
  const png = blob.then((b) => {
    if (!b) throw new Error('no image')
    return b
  })
  // iOS Safari は await を挟んだ後の書き込みを拒否するので、描き終わる前に Promise を渡して書き込みを始める。
  // ブラウザのクリップボードは画像を PNG でしか受け付けない
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
    return true
  } catch {
    // Promise を受け付けない古いブラウザは、できあがった Blob で書き直す
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': await png })])
      return true
    } catch {
      return false
    }
  }
}

/** ファイルを共有シートに渡す。クリックの処理の中で呼ぶこと */
export async function shareFile(file: File): Promise<ShareResult> {
  if (!navigator.canShare?.({ files: [file] })) return 'failed'
  try {
    await navigator.share({ files: [file] })
    return 'shared'
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled'
    if (e instanceof DOMException && e.name === 'NotAllowedError') return 'needs-tap'
    return 'failed'
  }
}
