# Settings

The `Settings` object (`src/lib/settings.ts`) is the app state, what is saved in the browser, and the content of preset files. Its keys and slugs are therefore a stored format: changing them affects users' saved data.

## Where it is stored

| Place | Key or name | Written by |
|---|---|---|
| `localStorage` | `blobframe:settings` | `App.tsx`, on every change |
| Preset file | `blobframe-preset-<timestamp>.json` | Save file button in the Preset folder of `ControlPane.tsx` |
| Share link | URL hash `#s=1.<data>` | Copy link button in the Preset folder of `ControlPane.tsx` |

The first two are plain `JSON.stringify(settings)` with no version field.

A share link holds the whole `Settings`, not the difference from `DEFAULT_SETTINGS`, so a shared look does not change when a default changes later. `<data>` is the JSON compressed with `deflate-raw` and written in base64url; `1.` is the format version, so a later format can be told apart from links already shared. `App.tsx` reads the hash on load and on `hashchange` (a link pasted into an open tab does not reload the page), applies it with `mergeSettings`, saves it to `localStorage`, and removes the hash so a reload does not undo later edits. A broken link, or data over 64 KB after decompression, is ignored. Links cannot be updated once shared, so treat the loading rules below as binding for them too.

Export settings are not part of `Settings`: presets would otherwise change the export format, and changing the format would make the preset list show Custom. They are stored separately and are not in preset files.

Manual box edits (`BoxEdit` in `src/lib/edits.ts`) are not part of `Settings` either: they are tied to one image. They are kept only in memory and cleared when another image is opened.

| Place | Key | Written by |
|---|---|---|
| `localStorage` | `blobframe:export` | `App.tsx`, on every change |

`mergeExportSettings` in `src/lib/exportSettings.ts` reads it; an unknown format or an out-of-range number falls back to the default.

| Key | Type | Meaning |
|---|---|---|
| `format` | `jpeg` / `png` / `webp` | Default `jpeg`. A browser that cannot encode the format returns PNG (Safari with WebP); the file extension follows the actual type. |
| `quality` | 0-1 | JPEG and WebP only. Default 0.92. |
| `scale` | 0.1-2 | Output size relative to the source. Other than 1 the image is redrawn at that size, not resampled from the full-size canvas. A size the device cannot draw on a canvas shows "Could not export at this size". |
| `background` | boolean | Default true. False leaves out the photo and the background dim and monochrome, and exports only the overlay as a transparent PNG; `format` and `quality` are ignored. |
| `boxEffects` | boolean | Default true. With `background` false, draws the photo with the box effects inside boxes when any box effect is on. Without box effects the inside of the boxes stays transparent. |

The selected built-in preset is not stored. The panel finds it by comparing the settings with each preset (`matchPreset` in `presets.ts`), and shows Custom when none matches.

## Loading rules

`mergeSettings(DEFAULT_SETTINGS, input)` reads both places:

- Keys missing from the input keep their default. Adding a key is safe.
- Unknown keys are dropped.
- A value whose JSON type differs from the default (e.g. a string where a number is expected) is dropped.
- String slugs (e.g. `fill.mode`) are not checked against the allowed list. An unknown slug reaches the renderer as is.

## Changing keys

- Add: add the key with a default to `Settings` and `DEFAULT_SETTINGS`. Nothing else is needed.
- Rename or move to another group: old saved data loses that value and falls back to the default. If the value matters, map the old key in `mergeSettings` before dropping it.
- Change a value's type or unit: treat it as a rename.
- Remove or rename a slug: map the old slug in `mergeSettings`, or saved data keeps a slug the renderer no longer handles.
- Never reuse an old key name with a different meaning.

## Units

- Detection sizes are in source image pixels.
- Style sizes are in the size unit `u` = 1/1000 of the image's long side (`docs/architecture.md`).
- Opacity and dim are 0 to 1. Thresholds and luminance are 0 to 255.

## Keys

### detect

| Key | Type | Meaning |
|---|---|---|
| `method` | `threshold` / `quadtree` / `color` | Detection method. An unknown value is treated as `threshold`. |
| `target` | `bright` / `dark` | threshold: which side of the threshold forms regions. |
| `thresholdMin`, `thresholdMax` | 0-255 | threshold: range split into `levels` steps. |
| `levels` | 1-8 | threshold: number of steps. 1 uses `thresholdMin` only. |
| `quadDetail` | 0-255 | quadtree: a cell is split while the standard deviation of its brightness is above this. Cells below half of it are not boxed. |
| `quadMinDepth` | count | quadtree: cells split fewer times than this are not boxed. 1 split = half the image side. |
| `quadDepth` | count | quadtree: maximum number of splits. |
| `colorTarget` | `#rrggbb` | color: the color to find. Only its hue is used; a gray or unreadable color counts as red (hue 0). |
| `colorHueRange` | degrees, 0-180 | color: a pixel matches when its hue is within this many degrees of `colorTarget`'s hue, on either side. |
| `colorSatMin` | 0-255 | color: pixels with a lower HSV saturation are skipped. Gray pixels (no hue) never match. |
| `colorValMin` | 0-255 | color: pixels with a lower HSV value (brightness) are skipped, since the hue of dark pixels is unstable. |
| `blur` | px of the processed image | Box blur radius before detection. color blurs the mask of matching pixels and cuts it at half. |
| `processSize` | px | Long side of the downscaled copy used for detection. |
| `minSize`, `maxSize` | source px | Both box width and height must be within this range. quadtree also stops splitting when a cell would get smaller than `minSize`. |
| `maxCount` | count | Largest regions kept, after merging for threshold and removing overlaps. |
| `maxOverlap` | 0-1 | Going from the largest region, a box is dropped when its overlap with a kept box is more than this share of the smaller box's area (padding included). Nested boxes count as 1. 1 turns it off, 0 drops any overlap. Boxes that only touch are kept. |
| `padding` | source px | Added on every side of each box. |
| `margin` | source px | Boxes that reach into this band along the image edges, even partly, are dropped. Padding is cut at the band. 0 turns it off. |

### background

| Key | Type | Meaning |
|---|---|---|
| `dim` | 0-1 | Black overlay outside the boxes. |
| `mono` | boolean | Monochrome outside the boxes. |
| `vignette` | 0-1 | Darkens toward the corners. 0 means off. |
| `noise` | 0-1 | Film-like grain, 1 u per grain, the same on every redraw. 0 means off. |
| `scanlines` | 0-1 | Darkness of horizontal scanlines. 0 means off. |
| `scanlineSpacing` | u | Distance between scanlines; each line is half of it. |
| `grid` | u | Grid spacing, centered on the image, 1 u lines. 0 means off; values below 5 count as 5. |
| `gridColor` | `#rrggbb` | |
| `gridOpacity` | 0-1 | |

All background keys apply outside the boxes only, in this order: mono, dim, noise, scanlines, grid, vignette. A transparent export draws none of them.

### effect

| Key | Type | Meaning |
|---|---|---|
| `invert` | boolean | Invert colors inside boxes. |
| `mono` | boolean | Monochrome inside boxes. |
| `zoom` | 1-4 | Magnification inside boxes, centered on the region. 1 means off. |
| `blur` | u | Blur strength (size of the shrunk cells before smoothing back). 0 means off. |
| `mosaic` | u | Mosaic cell size. 0 means off. Overrides `blur` when both are above 0. |
| `posterize` | 2-16 | Number of levels per color channel. Below 2 means off. |
| `threshold` | 0-255 | Pixels at or above this brightness turn white, the rest black. Same brightness scale as the label's `{lum}`. 0 means off. |
| `thermal` | 0-1 | Strength of the thermal color map (black, purple, red, orange, yellow, white by brightness), mixed with the original colors. 0 means off. |
| `rgbShift` | u | Red moves right and blue moves left by this distance. With mosaic it moves in whole cells. 0 means off. |
| `tint` | 0-1 | Strength of `tintColor`. Keeps brightness, replaces hue and saturation. 0 means off. |
| `tintColor` | `#rrggbb` | |

### fill

| Key | Type | Meaning |
|---|---|---|
| `mode` | `none` / `solid` / `mesh` | Fill style. |
| `color` | `#rrggbb` | |
| `opacity` | 0-1 | |
| `meshSpacing`, `meshWidth` | u | Grid spacing and line width for `mesh`. |

### stroke

| Key | Type | Meaning |
|---|---|---|
| `enabled` | boolean | |
| `style` | `solid` / `dashed` / `corners` | `corners` draws brackets a quarter of the shorter side long. |
| `color` | `#rrggbb` | |
| `width` | u | |

### lines

| Key | Type | Meaning |
|---|---|---|
| `rule` | `none` / `chain` / `nearest` / `mst` / `delaunay` / `radius` / `snapline` | `chain`: greedy nearest path from the largest region. `nearest`: each region to its `neighbors` nearest. `mst`: minimum spanning tree, all regions joined with the shortest total length. `delaunay`: Delaunay triangulation of the centers. `radius`: every pair closer than `radius`. `snapline`: one line per region from `origin`. |
| `neighbors` | 1-5 | Used by `nearest`. |
| `radius` | u | Used by `radius`. Distance between box centers. |
| `origin` | `bottom` / `center` / `top` | Used by `snapline`. `bottom`: from the middle of the bottom edge to the middle of the box's bottom edge. `top`: the same with top edges. `center`: image center to box center. |
| `shape` | `straight` / `curve` | |
| `curvature` | -1 to 1 | Control point offset as a ratio of the line length. Sign picks the side. |
| `dashed` | boolean | |
| `color` | `#rrggbb` | |
| `width` | u | |
| `opacity` | 0-1 | |
| `ends` | `center` / `edge` | `center`: lines end at the box center (`snapline`: at the point set by `origin`). `edge`: lines are cut where they leave the box. A line between overlapping or nested boxes has nothing left and is not drawn. |
| `gap` | u | Stops each box end this far before the `ends` point. With `edge`, the box is grown by `gap`. The image end of a `snapline` is never cut. |

### marker

| Key | Type | Meaning |
|---|---|---|
| `shape` | `none` / `cross` / `dot` / `circle` | Drawn at the region center. |
| `size` | u | |
| `color` | `#rrggbb` | |

### label

| Key | Type | Meaning |
|---|---|---|
| `enabled` | boolean | |
| `template` | string | Placeholders `{id}` `{x}` `{y}` (center) `{left}` `{top}` `{w}` `{h}` `{area}` `{lum}`. `{x:03}` pads with zeros to 3 digits, `{x:3}` with spaces. Unknown placeholders stay as text. |
| `coordScale` | `pixel` / `percent` | `percent` is 0-100 of the image width (x) and height (y). `area` and `lum` are never scaled. |
| `position` | `top-left` / `inside` / `center` / `bottom-left` | `top-left` is above the box and falls back to inside at the top edge. |
| `overlap` | `allow` / `move` / `hide` | When a label would overlap one already drawn. Labels are placed in id order, so larger boxes keep their position. `move` tries above, below, right-aligned, and inside positions and overlaps if none is free; `hide` skips the label instead. An unknown value is treated as `allow`. |
| `size` | u | Font size. |
| `color` | `#rrggbb` | Text color. |
| `background` | boolean | Draw a band behind the text. |
| `backgroundColor` | `#rrggbb` | |
