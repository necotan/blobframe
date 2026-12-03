import type { DetectSettings } from '../settings'
import type { BlobRegion } from '../types'
import { detectColor } from './color'
import { toGray } from './common'
import { detectQuadtree } from './quadtree'
import { detectThreshold } from './threshold'

export type DetectRequest = {
  requestId: number
  pixels: ImageData
  srcWidth: number
  srcHeight: number
  settings: DetectSettings
}

export type DetectResponse = { requestId: number; regions: BlobRegion[] }

self.onmessage = (e: MessageEvent<DetectRequest>) => {
  const { requestId, pixels, srcWidth, srcHeight, settings } = e.data
  const gray = toGray(pixels.data, pixels.width, pixels.height)
  const src = { scale: srcWidth / pixels.width, width: srcWidth, height: srcHeight }
  // 保存データや読み込んだプリセットの method は、文字列かどうかしか確かめていない。
  // 名前で関数を引くと、Map にして ?? で既定に戻しても CodeQL は undefined を呼びうると判定する(js/unvalidated-dynamic-method-call)。
  // 比べて選び、未知の method は threshold として扱う
  const regions =
    settings.method === 'quadtree'
      ? detectQuadtree(gray, src, settings)
      : settings.method === 'color'
        ? detectColor(pixels.data, gray, src, settings)
        : detectThreshold(gray, src, settings)
  self.postMessage({ requestId, regions } satisfies DetectResponse)
}
