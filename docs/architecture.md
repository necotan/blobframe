# Architecture

How blobframe is built and how to extend it. Features and roadmap are in `docs/requirements.md`; settings keys and units are in `docs/settings.md`.

## Stack

| Role | Choice | Why |
|---|---|---|
| Build | Vite | No server rendering is needed; the app is a static SPA. |
| UI | React, Tailwind CSS v4 | Layout around the canvas and the panel. |
| Settings panel | Tweakpane v4 | Sliders, color pickers, lists, and folders with little code. Bindings mutate a plain object. |
| Icons | Lucide (`lucide`, the framework-free package) | Tweakpane builds plain DOM, so React icon components do not fit. |
| Font | Roboto Mono, bundled with `@fontsource-variable/roboto-mono` | One font for the panel, the page, and canvas labels on every device. Bundled instead of a font CDN so the app makes no third-party requests. |
| Detection | Web Worker, own TypeScript | Keeps the UI responsive. Simple methods do not need a library. |
| Drawing | Canvas 2D | Enough for images. WebGL2 is an option when video needs more speed. |
| Hosting | Vercel (Hobby), `blobframe.vercel.app` | Static files only, so the free plan is enough. Pull requests get preview URLs, and response headers (e.g. COOP/COEP that WASM threads may need for video) can be set in `vercel.json`. The Hobby plan is non-commercial only. |

Possible later additions: OpenCV.js loaded on demand for heavy methods (about 10 MB, so never in the main bundle), Rust compiled to WASM for speed, WebCodecs and Mediabunny for video.

## Pipeline

```
image (ImageBitmap; image.ts shrinks it if the device cannot draw it on a canvas)
  -> detector.ts: downscale to processSize on the main thread
  -> detect.worker.ts: grayscale -> blur -> method (threshold.ts, quadtree.ts, or color.ts; color.ts reads RGBA and blurs its mask instead) -> size filter, max count
  -> BlobRegion[] in source pixels
  -> App.tsx: applyEdits (edits.ts) applies the manual edits
  -> render.ts: draw layers onto the preview canvas (long side at most 2048 px)
  -> export: redraw with render() from the full-size source onto a new canvas at the export scale (without the background for a transparent PNG), as JPEG / PNG / WebP
```

- `App.tsx` re-runs detection only when `settings.detect` changes (compared as a JSON string) or the image changes, after an 80 ms debounce. Every other change only redraws.
- The preview draws from a copy of the image shrunk to a long side of 2048 px (`previewOf` in `image.ts`), onto a canvas of that size. Redrawing a 12-24 MP phone photo at full size on every slider move was too slow on phones, and the screen shows no more detail than this. Coordinates stay in source pixels: `App.tsx` sets `ctx.setTransform` to the preview scale and passes the copy as `preview` to `render()`, which reads pixels from it. Boxes, labels, `u`, and the mosaic grid are therefore the same as in the export.
- The shrunk copy is a canvas created with `willReadFrequently`, not an `ImageBitmap`. Box effects copy pixels from it into the CPU-side scratch canvas; from a GPU-side image, each box read back the whole image, and blur and mosaic became more than 10 times slower in Chrome.
- Export always redraws from the full-size source onto a new canvas and sets its size to 0 after `toBlob`, so the memory is returned on iOS.
- Export image, Share image, and Copy image all use `renderExport` in `App.tsx`, and the panel disables all three while one runs, so iOS never holds two full-size canvases at once. Helpers are in `shareImage.ts`.
  - Copy always writes PNG, the only image type browser clipboards accept. Like Copy link, it passes a `Promise<Blob>` to `ClipboardItem` before the first `await`: iOS Safari refuses a clipboard write after an `await`, because it no longer counts as part of the tap.
  - Share calls `navigator.share` only after the render. When the render takes too long, the browser no longer counts the call as part of the tap and rejects it with `NotAllowedError`. The file is then kept and the button reads Tap to share, so the next tap opens the share sheet at once. The kept file is dropped when the image, boxes, look settings, or export settings change. If the immediate retry is refused too, the cause is not time, so it reports failure instead of asking again.
- The preview redraws in `requestAnimationFrame`, and a newer change cancels the pending frame. Sliders fire a change on every pointer move, and drawing each one made input pile up behind slow redraws on phones; now there is at most one redraw per frame, always with the latest settings.
- `detector.ts` gives each request an id and drops results that are not the latest, so a slow old result never overwrites a newer one.
- `App.tsx` keeps the image a result belongs to and ignores results for a previous image.
- Manual edits are a list of `BoxEdit` operations (add a box, remove a box) in source pixels, kept in `App.tsx` apart from `Settings`. `applyEdits` replays them on every detection result on the main thread, sorts the boxes by area, and renumbers the ids, so the lines and labels treat added boxes like detected ones. A remove operation keeps the removed box and, on replay, removes the box with the highest IoU (0.5 or more), because detection with other settings shifts boxes by a few pixels. Undo and redo use a history (`history.ts`) of whole lists rather than dropping the last operation, so Clear can be undone. Opening another image starts a new history.
- Settings undo: `ControlPane` passes Tweakpane's `last` flag to `onChange` as `commit`. `App.tsx` keeps `settings`, which follows every change so the preview moves with a drag, apart from a history whose present value is the last committed one, so one drag is one step. Undo and redo put the value into the panel with `ControlPane`'s `apply` (through `ref`), which refreshes the bindings without calling `onChange`: calling it would commit the restored value as a new step and drop the redo entries. `apply` also updates the existing panel instead of rebuilding it from `initial`, so open folders and the scroll position stay.
- `useBoxEditor.ts` maps pointer positions to source pixels through the `object-contain` letterbox of the canvas. The box being dragged and the box under the mouse are shown as a DOM element over the canvas, not drawn by `render()`, so a pointer move never redraws the image. It does nothing outside edit mode. The canvas has `touch-action: pinch-zoom`: one finger drags a box in edit mode and holds to compare outside it, and two fingers still zoom the page. With the default `touch-action`, the browser took over a finger that moved while comparing and sent `pointercancel`.
- Hold to compare (`useHoldCompare.ts`) shows a second canvas over the preview, drawn from the preview copy without `render()`. Redrawing the preview canvas instead would make release wait for a full redraw with effects, which is slow on phones with heavy settings; with a second canvas both directions are only a visibility change. The second canvas is drawn on the first hold of each image and set to size 0 when the image changes, so iOS returns its memory. It appears after a 200 ms hold, so a light touch or the start of a pinch does not flash the original; a move past the tap threshold of `useBoxEditor.ts` before then cancels it.

## Layout

- The panel sits to the right of the image only when the window is at least Tailwind's `md` width and landscape (`md:landscape:`). Otherwise the image is on top and the panel below; a portrait tablet gets the full width for the image this way.
- Stacked, the image area is sized to the image's aspect ratio (at most 60% of the screen height), so a wide photo leaves no empty band and the panel gets the rest.
- The image area holds only the image. The Undo, Redo, and Edit buttons sit in one row above the File folder and scroll with the panel. Below it, a line appears only when there is something to report: loading, a read or export error, or the original size of an image shrunk on load. The size and box count are not shown. `App.tsx` passes this block as `header` to `ControlPane`, which renders it with a portal into the Tweakpane root element: Tweakpane's colors, row height, and font size are CSS variables set on that element, and the `bf-hd` classes in `pane.css` use them, so the block looks like part of the panel and grows on touch devices with the rest of it.
- In edit mode, a bar with the hint and the Undo, Redo, Clear, and Done buttons appears below the canvas, in the normal flow, not over the image. When it wraps on a narrow phone, it takes height from the canvas instead of covering the bottom of the image.
- The buttons in the edit-mode bar are 28 px high to match the text next to them; a pseudo-element extends their touch area to 44 px, into the space around them. The Undo, Redo, and Edit buttons in the panel are Tweakpane-style buttons in a row as wide as Open image (Edit takes half of it) and as high as a panel row (20 px, 32 px on touch devices).
- In edit mode the panel (`<aside>`) is hidden with `display: none` and the image area takes the whole window. The panel stays mounted: `ControlPane` builds Tweakpane once from `initial`, so remounting it would show the settings from page load instead of the current ones.
- The canvas fills the image area with `object-contain` (`h-full w-full`), not `max-h-full max-w-full`: the preview canvas is at most 2048 px, so on a screen wider than that it would otherwise stay smaller than the area.
- On touch devices (`pointer: coarse`), `pane.css` raises Tweakpane's row height to 32 px and the font to 13 px. Text inputs use 16 px because iOS Safari zooms in on focus below that.
- iOS Safari draws nothing on a canvas over its size limit, reported as 4096 x 4096 up to iOS 17 and 8192 x 8192 from iOS 18 (not documented by Apple). `loadImage` in `image.ts` checks images over 4096 x 4096 pixels by drawing one pixel at the far corner and reading it back; if it fails, the image is shrunk to 4096 x 4096 pixels and the panel shows the original size above the File folder. Desktop browsers and iOS 18 with photos up to about 67 MP pass the check and keep the full size.

## Coordinate systems and units

- `BlobRegion` coordinates are in source image pixels. Detection works on a downscaled copy and scales boxes back by `source width / processed width`.
- Detection sizes (`minSize`, `maxSize`, `padding`, `margin`) are in source pixels, because they describe what to find in that image.
- Style sizes (line width, mesh spacing, marker size, font size) are in the size unit `u = max(width, height) / 1000`, so a preset looks the same on a 800 px and a 6000 px image.
- Label coordinates are converted at draw time: pixels, or 0-100 of the image width and height.

## Render order

`render.ts` draws in this order; later layers cover earlier ones.

1. Source image.
2. Background: monochrome, then dim, over the whole image.
3. In-box effects per region: redraw the source inside the box (zoomed, blurred, or as a mosaic when set), then monochrome, tint, invert.
4. Fill.
5. Lines.
6. Stroke.
7. Markers.
8. Labels (kept inside the image so export does not cut them). With overlap avoidance, each label is placed in id order at the first candidate position that does not overlap a label already placed.

## Effects

- Monochrome: fill gray with `globalCompositeOperation = 'saturation'`.
- Invert: fill white with `'difference'`.
- Zoom: `drawImage` from a smaller source rectangle centered on the region.
- Mosaic and blur: draw the region shrunk into a small scratch canvas, then stretch it back, without smoothing for mosaic and with smoothing for blur. Mosaic cells are aligned to one grid over the whole image so overlapping boxes match.
- Tint: fill the color with `'color'`, which keeps the brightness underneath and replaces hue and saturation.
- Background effects (vignette, noise, scanlines, grid) are drawn over the whole background, and the boxes are then redrawn from the source, like dim and mono. Vignette is a radial gradient scaled into an ellipse. Noise is a 256 x 256 tile made once from a seeded random generator, so it is the same on every redraw and in the export; it is laid as a pattern scaled by `u` with `'overlay'`, which keeps the average brightness.
- `ctx.filter` is avoided because browser support differs.
- Posterize, threshold, thermal, and RGB shift need pixel access (`pixelEffects.ts`). Each box is drawn from the source into the scratch canvas, processed with `getImageData` / `putImageData` there, and drawn back with `drawImage`, so the export scale and the box clip still apply. With mosaic or blur they run on the shrunk image, which is cheap. Boxes are always redrawn from the source first, so a nested box is not processed twice.
- Pixel effects are processed at the resolution of the image they read from: the 2048 px preview copy in the preview, the source in the export. A 40 MP photo processed at full size takes about a second per redraw, so the preview never does that. Without zoom, the copy into the scratch canvas is about 1:1, so it is drawn without smoothing; `imageSmoothingQuality = 'high'` there took longer than the pixel loop itself in Chrome.

## Adding a detection method

1. Add the slug to `DetectSettings['method']` and its parameters to `DetectSettings` with defaults (`docs/settings.md`).
2. Write the method as a pure function in `src/lib/detect/<method>.ts` that takes the downscaled grayscale (or RGBA) image and returns `BlobRegion[]` in source pixels. Use `toRegion` in `common.ts` to convert a rectangle to source pixels, add padding, and drop boxes that are out of the size range or reach into the edge margin, so `minSize`, `maxSize`, `padding`, and `margin` mean the same in every method. Pass the candidates to `pickRegions`, which sorts them by area (largest first: the `chain` line rule starts from the first region), drops overlaps by `maxOverlap` and any method-specific duplicates, applies `maxCount`, and numbers the ids. Size, margin, and overlap checks must all happen before `maxCount`, or they would lower the box count.
3. Dispatch on `settings.method` in `detect.worker.ts`.
4. Add the bindings in the Detect folder of `ControlPane.tsx` and hide the parameters of other methods in `syncVisibility`.
5. Add tests to `methods.test.ts` with small synthetic images from `testUtils.ts`. Import other modules' code with the `.ts` extension, since `node --test` runs the files without a bundler.

## Adding a style option

1. Add the key and default to `Settings` (`docs/settings.md`).
2. Add the binding in `ControlPane.tsx`; hide it in `syncVisibility` when it has no effect.
3. Draw it in `render.ts` in the right layer, using `u` for sizes.

## Adding a built-in preset

1. Add an entry to `PRESETS` in `src/lib/presets.ts` with only the keys that differ from `DEFAULT_SETTINGS`.
2. Keep every value on the slider's step and inside its range in `ControlPane.tsx`, and write colors as lowercase `#rrggbb`. The panel writes back rounded values, and a preset that changes when applied shows as Custom.
3. When a new settings key is added, check whether existing presets should set it.
4. Do not set `detect.margin`. It is in source pixels, so the same value cuts a much wider share of a small image than of a large one.

Presets inherit every key they do not set from `DEFAULT_SETTINGS`, so changing a default changes those presets too. When changing `DEFAULT_SETTINGS`, compare the values of all presets before and after, and set the old value explicitly in each preset whose look would change.

## Settings panel customizations

Tweakpane is used as is from npm. Its look is changed only from `src/components/pane/`:

- `dropdownPlugin.ts`: an input binding plugin that replaces Tweakpane's `<select>`, whose opened list is drawn by the OS and cannot be styled. Plugins registered with `pane.registerPlugin` are tried before the built-in ones, so every string binding with `options` uses it; `ControlPane.tsx` keeps calling `addBinding(..., { options })`.
  - The list is appended to the pane root (`.tp-rotv`) so it inherits Tweakpane's CSS variables, and uses `position: fixed` so the scrolling panel does not clip it. It opens upward when there is more room above.
  - Focus stays on the button; the list is driven by `aria-activedescendant`. Keys: ArrowUp / ArrowDown / Enter / Space open; ArrowUp / ArrowDown / Home / End move; Enter / Space select; Escape and Tab close.
  - It closes on an outside pointer down, blur, window resize, and any scroll outside the list, because a fixed list would otherwise stay behind when the button moves.
- `folderIcons.ts` and `pane.css`: replace the folder open/close mark (two CSS bars) with a Lucide chevron. Tweakpane injects its `<style>` at runtime after ours, so overrides need a more specific selector than Tweakpane's rule.
- `@tweakpane/core` is a runtime dependency because the plugin uses its helpers. Keep its major version equal to the one bundled in `tweakpane`; `registerPlugin` rejects a plugin built for another major version.

## Font

- The font family is written only once, as Tailwind's `--font-mono` in `index.css`, which also imports the font package. `--default-font-family` points to it, so it is the page default.
- `pane.css` passes `var(--font-mono)` to Tweakpane (`--tp-base-font-family`).
- A canvas does not inherit CSS, so `render.ts` reads the variable through `monoFontFamily()` in `src/lib/fonts.ts`.
- A canvas draws with whatever font is available at that moment and keeps it. `App.tsx` waits for `loadMonoFont()` and redraws, so labels drawn before the font loaded are replaced.

## Toward video

- `render()` takes any `CanvasImageSource`, so a video frame can be passed as is.
- Detection would run per frame in the worker; a tracker between detection and rendering would assign stable ids and smooth boxes. Keep that tracker outside `lib/detect/` so image mode does not depend on it.
- Export would draw each frame with `render()` and encode it with WebCodecs.
