import { DEFAULT_SETTINGS, mergeSettings, type Settings } from './settings'

type Overrides = { [G in keyof Settings]?: Partial<Settings[G]> }

export type Preset = { id: string; name: string; settings: Settings }

// 既定値との差分だけを書き、残りは mergeSettings で埋める
function preset(id: string, name: string, overrides: Overrides): Preset {
  return { id, name, settings: mergeSettings(DEFAULT_SETTINGS, overrides) }
}

const GREEN = '#3dff3d'
const WHITE = '#ffffff'
const AMBER = '#ffc23d'
const RED = '#ff3b3b'
const CYAN = '#3dd8ff'
const ORANGE = '#ff5a1f'
const BLACK = '#000000'
const MINT = '#3dffc2'

/**
 * 標準プリセット。適用すると検出も含めて設定全体を置き換える。
 * 値はパネルの範囲と刻み幅に合わせ、色は小文字の #rrggbb で書くこと。パネルが丸めて書き戻すと、適用直後から Custom と表示される。
 */
export const PRESETS: Preset[] = [
  preset('default', 'Default', {}),
  // 0470964 で既定を白に変える前の既定値
  preset('classic', 'Classic', {
    effect: { mono: true },
    fill: { mode: 'mesh', color: GREEN },
    stroke: { color: GREEN, width: 1.5 },
    lines: { shape: 'curve', dashed: true, color: GREEN, opacity: 0.8 },
    marker: { color: GREEN },
    label: { backgroundColor: GREEN },
  }),
  preset('tracker', 'Tracker', {
    background: { dim: 0.35, mono: true, vignette: 0.3 },
    effect: { mono: false },
    fill: { mode: 'none' },
    stroke: { style: 'corners', color: WHITE, width: 1.5 },
    lines: { rule: 'nearest', neighbors: 2, shape: 'straight', dashed: false, color: WHITE, width: 0.5, opacity: 0.5, ends: 'edge' },
    marker: { shape: 'cross', size: 6, color: WHITE },
    label: { template: 'ID{id:02} {x:03},{y:03}', size: 10, color: WHITE, background: false, overlap: 'move' },
  }),
  preset('quadtree-mesh', 'Quadtree Mesh', {
    detect: { method: 'quadtree', maxCount: 120, padding: 0 },
    background: { dim: 0.45, mono: true },
    effect: { mono: true },
    fill: { mode: 'mesh', color: AMBER, opacity: 0.4 },
    stroke: { color: AMBER, width: 1 },
    lines: { rule: 'none' },
    marker: { shape: 'none' },
    label: { enabled: false },
  }),
  preset('invert', 'Invert', {
    background: { dim: 0, mono: true },
    effect: { invert: true, mono: false },
    fill: { mode: 'none' },
    stroke: { color: RED, width: 2 },
    lines: { rule: 'chain', shape: 'straight', dashed: false, color: RED, width: 1, opacity: 1 },
    marker: { shape: 'dot', size: 6, color: RED },
    label: { template: '{id:02}', position: 'inside', color: BLACK, backgroundColor: RED, overlap: 'move' },
  }),
  preset('blueprint', 'Blueprint', {
    background: { dim: 0.5, mono: true, grid: 50, gridColor: CYAN, gridOpacity: 0.15 },
    effect: { mono: true },
    fill: { mode: 'solid', color: CYAN, opacity: 0.1 },
    stroke: { style: 'dashed', color: CYAN, width: 1 },
    lines: { rule: 'chain', shape: 'curve', curvature: 0.4, dashed: false, color: CYAN, width: 1, opacity: 0.7, ends: 'edge', gap: 2 },
    marker: { shape: 'circle', size: 10, color: CYAN },
    label: { template: 'x={x} y={y}', coordScale: 'pixel', position: 'bottom-left', size: 11, color: CYAN, background: false, overlap: 'hide' },
  }),
  preset('hacker', 'Hacker', {
    background: { dim: 0.6, mono: true, vignette: 0.4, scanlines: 0.3, scanlineSpacing: 3 },
    effect: { mono: true, tint: 0.6, tintColor: GREEN },
    fill: { mode: 'mesh', color: GREEN, meshSpacing: 2, opacity: 0.25 },
    stroke: { color: GREEN, width: 1 },
    lines: { rule: 'chain', shape: 'straight', dashed: true, color: GREEN, width: 0.5, opacity: 0.6 },
    marker: { shape: 'dot', size: 4, color: GREEN },
    label: { template: '> PROC_{id:03} {x:03}:{y:03}', position: 'bottom-left', size: 10, color: GREEN, background: false, overlap: 'hide' },
  }),
  preset('esp', 'ESP', {
    detect: { maxCount: 15 },
    background: { dim: 0 },
    effect: { mono: false },
    fill: { mode: 'none' },
    stroke: { color: GREEN, width: 1.5 },
    lines: { rule: 'snapline', origin: 'bottom', shape: 'straight', dashed: false, color: GREEN, opacity: 0.8 },
    marker: { shape: 'none' },
    label: { template: '[{id:02}] {w}x{h}', coordScale: 'pixel', size: 10, backgroundColor: GREEN, overlap: 'move' },
  }),
  preset('aimbot', 'Aimbot', {
    detect: { maxCount: 8 },
    background: { dim: 0.3, vignette: 0.4 },
    effect: { mono: false, zoom: 1.5 },
    fill: { mode: 'none' },
    stroke: { style: 'corners', color: GREEN, width: 2 },
    lines: { rule: 'snapline', origin: 'center', shape: 'straight', dashed: true, color: GREEN, opacity: 0.8 },
    marker: { shape: 'circle', size: 16, color: GREEN },
    label: { template: 'LOCK {id:02}', size: 10, backgroundColor: GREEN, overlap: 'move' },
  }),
  preset('censor', 'Censor', {
    detect: { maxCount: 12 },
    background: { dim: 0 },
    effect: { mosaic: 14 },
    stroke: { color: WHITE, width: 1 },
    lines: { rule: 'none' },
    marker: { shape: 'none' },
    label: { template: 'CENSORED', size: 9, color: WHITE, backgroundColor: BLACK, overlap: 'move' },
  }),
  preset('heat', 'Heat', {
    background: { dim: 0.5, mono: true },
    effect: { thermal: 1 },
    stroke: { color: ORANGE, width: 1 },
    lines: { rule: 'nearest', color: ORANGE, opacity: 0.5 },
    marker: { shape: 'cross', color: ORANGE },
    label: { template: 'T{lum:03}', size: 10, color: BLACK, backgroundColor: ORANGE, overlap: 'move' },
  }),
  preset('frosted', 'Frosted', {
    background: { dim: 0 },
    effect: { blur: 12 },
    fill: { mode: 'solid', color: WHITE, opacity: 0.15 },
    stroke: { color: WHITE, width: 1 },
    lines: { rule: 'none' },
    marker: { shape: 'none' },
    label: { enabled: false },
  }),
  preset('constellation', 'Constellation', {
    detect: { maxCount: 60, maxOverlap: 0.5 },
    background: { dim: 0.6, mono: true, vignette: 0.4, noise: 0.1 },
    effect: { mono: false },
    fill: { mode: 'none' },
    stroke: { enabled: false },
    lines: { rule: 'delaunay', ends: 'center', color: WHITE, width: 0.5, opacity: 0.6 },
    marker: { shape: 'dot', size: 6, color: WHITE },
    label: { template: '{id:02}', size: 9, color: WHITE, background: false, overlap: 'hide' },
  }),
  preset('network', 'Network', {
    detect: { maxOverlap: 0.3 },
    background: { dim: 0.45, mono: true },
    fill: { mode: 'solid', color: CYAN, opacity: 0.1 },
    stroke: { color: CYAN, width: 1 },
    lines: { rule: 'mst', ends: 'edge', gap: 4, shape: 'curve', curvature: 0.2, color: CYAN, width: 1, opacity: 0.8 },
    marker: { shape: 'none' },
    label: { template: 'N{id:02}', size: 10, color: BLACK, backgroundColor: CYAN, overlap: 'move' },
  }),
  preset('radar', 'Radar', {
    detect: { maxCount: 30, maxOverlap: 0.3 },
    background: { dim: 0.5, mono: true, vignette: 0.5, grid: 60, gridColor: MINT, gridOpacity: 0.1 },
    effect: { tint: 0.2, tintColor: MINT },
    stroke: { style: 'corners', color: MINT, width: 1.5 },
    lines: { rule: 'radius', radius: 150, ends: 'edge', gap: 3, dashed: true, color: MINT, width: 1, opacity: 0.8 },
    marker: { shape: 'circle', size: 10, color: MINT },
    label: { template: '{lum:03}', position: 'bottom-left', size: 10, color: MINT, background: false, overlap: 'hide' },
  }),
  preset('clean', 'Clean', {
    detect: { maxCount: 12, maxOverlap: 0 },
    background: { dim: 0.15 },
    fill: { mode: 'none' },
    stroke: { color: WHITE, width: 1 },
    lines: { rule: 'none' },
    marker: { shape: 'none' },
    label: { template: '{id:02}', size: 11, color: BLACK, backgroundColor: WHITE, overlap: 'hide' },
  }),
]

/** 設定がどれかのプリセットと一致すればその id、そうでなければ null。 */
export function matchPreset(settings: Settings): string | null {
  return PRESETS.find((p) => sameSettings(p.settings, settings))?.id ?? null
}

function sameSettings(a: Settings, b: Settings): boolean {
  return (Object.keys(a) as (keyof Settings)[]).every((group) => {
    const ga = a[group] as Record<string, unknown>
    const gb = b[group] as Record<string, unknown>
    return Object.keys(ga).every((key) => {
      const va = ga[key]
      const vb = gb[key]
      // パネルは刻み幅で丸めるときに 0.35 を 0.35000000000000003 のように書き戻すので、数値は誤差を許す
      return typeof va === 'number' && typeof vb === 'number' ? Math.abs(va - vb) < 1e-9 : va === vb
    })
  })
}
