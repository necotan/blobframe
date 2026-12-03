import { DEFAULT_SETTINGS, mergeSettings, type Settings } from './settings'

// 形式を変えたときに古いリンクを見分けられるよう、データの前に版を付ける
const HASH_PREFIX = '#s=1.'
// 設定の JSON は数 KB なので、これを超えるものは壊れているか、展開すると膨らむよう作られたデータとして読まない
const MAX_JSON_BYTES = 64 * 1024

/** 設定を URL のハッシュ(`#s=1....`)に入れたリンクを作る。既定値が後で変わっても見た目が変わらないよう、設定全体を入れる */
export async function createShareLink(settings: Settings): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(settings))
  const compressed = await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()
  const url = new URL(location.href)
  url.hash = HASH_PREFIX.slice(1) + toBase64Url(new Uint8Array(compressed))
  return url.href
}

/** 共有リンクをクリップボードに書く。クリックの処理の中で、await より前に呼ぶこと。書けなければ reject する */
export async function copyShareLink(settings: Settings): Promise<void> {
  const link = createShareLink(settings)
  // iOS Safari は await を挟んだ後の writeText をユーザー操作の外とみなして拒否する。
  // ClipboardItem に Promise を渡せば、クリック中に書き込みを始めて、中身は後から渡せる
  if (typeof ClipboardItem !== 'undefined') {
    try {
      const blob = link.then((text) => new Blob([text], { type: 'text/plain' }))
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })])
      return
    } catch {
      // Promise を受け付けない古いブラウザは writeText に回す
    }
  }
  await navigator.clipboard.writeText(await link)
}

/** ハッシュが共有リンクの形式なら設定を返す。それ以外や壊れたデータは null */
export async function readShareLink(hash: string): Promise<Settings | null> {
  if (!hash.startsWith(HASH_PREFIX)) return null
  try {
    const compressed = fromBase64Url(hash.slice(HASH_PREFIX.length))
    const json = await inflateWithLimit(compressed, MAX_JSON_BYTES)
    return json === null ? null : mergeSettings(DEFAULT_SETTINGS, JSON.parse(json))
  } catch {
    return null
  }
}

async function inflateWithLimit(data: Uint8Array<ArrayBuffer>, limit: number): Promise<string | null> {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const c of chunks) {
    bytes.set(c, offset)
    offset += c.byteLength
  }
  return new TextDecoder().decode(bytes)
}

// Uint8Array.toBase64 はまだ対応していないブラウザがあるので btoa で変換する
function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(binary, (c) => c.charCodeAt(0))
}
