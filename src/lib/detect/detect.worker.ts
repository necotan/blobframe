import type { DetectSettings } from '../settings'
import type { BlobRegion } from '../types'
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

// 保存データや読み込んだプリセットの method は、文字列かどうかしか確かめていない。
// オブジェクトで引くと "toString" などで Object.prototype の関数を拾って呼んでしまうので、登録したものだけを返す Map にする
const methods = new Map<string, typeof detectThreshold>([
  ['threshold', detectThreshold],
  ['quadtree', detectQuadtree],
] satisfies [DetectSettings['method'], typeof detectThreshold][])

self.onmessage = (e: MessageEvent<DetectRequest>) => {
  const { requestId, pixels, srcWidth, srcHeight, settings } = e.data
  const gray = toGray(pixels.data, pixels.width, pixels.height)
  const src = { scale: srcWidth / pixels.width, width: srcWidth, height: srcHeight }
  // 未知の method は threshold として扱う
  const detect = methods.get(settings.method) ?? detectThreshold
  self.postMessage({ requestId, regions: detect(gray, src, settings) } satisfies DetectResponse)
}
