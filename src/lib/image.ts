// iOS Safari の canvas は上限を超えると何も描かれない。上限は iOS 17 までは 4096x4096、iOS 18 からは 8192x8192 と報告されている。
// この画素数以下はどの端末でも描けるので確かめず、超えるときだけ実際に描けるかを試す
export const SAFE_CANVAS_PIXELS = 4096 * 4096

export type LoadedImage = {
  bitmap: ImageBitmap
  /** 端末の canvas に収まらず縮小したときの元の大きさ。縮小していなければ null */
  original: { width: number; height: number } | null
}

/** 画像を読み込み、この端末の canvas に描けない大きさなら描ける大きさまで縮める。 */
export async function loadImage(file: Blob): Promise<LoadedImage> {
  const bitmap = await createImageBitmap(file)
  const { width, height } = bitmap
  if (width * height <= SAFE_CANVAS_PIXELS || canvasFits(width, height)) return { bitmap, original: null }

  const scale = Math.sqrt(SAFE_CANVAS_PIXELS / (width * height))
  const canvas = resizedCanvas(bitmap, Math.floor(width * scale), Math.floor(height * scale))
  bitmap.close()
  const resized = await createImageBitmap(canvas)
  canvas.width = canvas.height = 0
  return { bitmap: resized, original: { width, height } }
}

/**
 * 長辺が maxSize を超えるときは縮めて描いた canvas を返し、超えなければ bitmap をそのまま返す。bitmap は閉じない。
 * 返した canvas は、使い終わったら幅と高さを 0 にしてメモリを手放すこと。
 */
export function previewOf(bitmap: ImageBitmap, maxSize: number): ImageBitmap | HTMLCanvasElement {
  const scale = maxSize / Math.max(bitmap.width, bitmap.height)
  if (scale >= 1) return bitmap
  // 箱のエフェクトは、この画像から CPU 側の作業用 canvas へ読んで処理する。GPU 側の画像だと箱ごとに全体を読み戻すことになり、
  // Chrome では blur と mosaic が 10 倍以上遅くなった。ImageBitmap にすると GPU 側に移ることがあるので、canvas のまま使う
  return resizedCanvas(bitmap, Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)), {
    willReadFrequently: true,
  })
}

/**
 * image の矩形(image の px)の平均の明るさ(0-255, Rec.709)。canvas を確保できなければ 0。
 * 縮めて描いた画素の平均なので、検出が出す luminance と同じく目安の値。
 */
export function meanLuminance(image: CanvasImageSource, x: number, y: number, w: number, h: number): number {
  const canvas = document.createElement('canvas')
  // 大きな箱でも読む画素を増やさないよう、補間で平均してから読む
  canvas.width = Math.max(1, Math.min(32, Math.round(w)))
  canvas.height = Math.max(1, Math.min(32, Math.round(h)))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  let sum = 0
  let count = 0
  if (ctx) {
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image, x, y, w, h, 0, 0, canvas.width, canvas.height)
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
    for (let i = 0; i < data.length; i += 4, count++) sum += 0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!
  }
  canvas.width = canvas.height = 0
  return count ? sum / count : 0
}

// createImageBitmap の resizeWidth は Safari での対応がはっきりしないので、canvas に描いて縮める
function resizedCanvas(
  bitmap: ImageBitmap,
  width: number,
  height: number,
  settings?: CanvasRenderingContext2DSettings,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', settings)
  // iOS は canvas 全体のメモリ上限を超えると null を返す。例外にして読み込み失敗として表示させる
  if (!ctx) throw new Error('canvas memory limit')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, width, height)
  return canvas
}

/** この大きさの canvas にこの端末で描けるかを返す。実際に確保して確かめるので、SAFE_CANVAS_PIXELS 以下では呼ばなくてよい。 */
export function canvasFits(width: number, height: number): boolean {
  // 上限を超えた canvas は例外を出さずに空のまま描画を無視するので、右下の1画素を描いて読み戻せるかで確かめる
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  let fits = false
  if (ctx) {
    ctx.fillRect(width - 1, height - 1, 1, 1)
    fits = ctx.getImageData(width - 1, height - 1, 1, 1).data[3] !== 0
  }
  // 確かめるためだけに確保した大きなメモリをすぐ手放す
  canvas.width = canvas.height = 0
  return fits
}
