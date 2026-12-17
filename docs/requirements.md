# Requirements

What blobframe does and what is planned. How the code is organized is in `docs/architecture.md`; settings keys and units are in `docs/settings.md`.

## Glossary

| Term | Code | Meaning |
|---|---|---|
| Region | `BlobRegion` | One detected area: bounding box, center, pixel count, mean luminance. Named `BlobRegion` because `Blob` is a DOM type. |
| Detection | `lib/detect/` | Turning an image into `BlobRegion[]`. |
| Detection method | `DetectSettings.method` | The algorithm used for detection: `threshold`, `quadtree`, or `color`. |
| Level | `DetectSettings.levels` | One threshold step. Several levels give nested boxes of different sizes. |
| Depth | `DetectSettings.quadDepth`, `quadMinDepth` | How many times a quadtree cell was split. Each split halves the side. |
| Detail | `DetectSettings.quadDetail` | Standard deviation of brightness inside a quadtree cell. |
| Style | every `Settings` group except `detect` | How regions are drawn. Changing it does not re-run detection. |
| Preset | `Settings` with a name | Built-in ones are in `presets.ts`. A preset file is `Settings` as JSON, saved and loaded from the Preset folder of the panel. |
| Size unit | `u` in `render.ts` | 1/1000 of the image's long side. Style sizes are in this unit. |

## Overview

- A web app that draws a "blob tracking" look over an image: boxes around detected regions, lines connecting them, center markers, coordinate labels, and effects inside the boxes.
- Everything runs in the browser. Images are never uploaded, and there is no account or server.
- Users choose the detection method and customize every visual element; the result is exported as an image.

## Input

- Images the browser can decode (PNG, JPEG, WebP, AVIF, etc.), opened from a file picker, drag and drop, or paste.
- Video (MP4, etc.) is not supported yet; see Roadmap.

## Current features

- Detection, threshold: brightness threshold with connected-component labeling.
  - Parameters: target (bright or dark), threshold range, levels.
  - Boxes that overlap heavily or share almost the same center are merged, so levels do not stack identical labels.
- Detection, quadtree: split cells into four while their detail is above a limit.
  - Parameters: detail, min depth, max depth.
  - Only cells with at least half the detail limit become boxes, so flat areas stay empty. Cells larger than min depth are skipped.
  - `minSize` also stops splitting, so detailed areas are not lost as boxes too small to keep.
- Detection, color: pixels whose hue is near a picked color, with enough saturation and brightness, joined with connected-component labeling.
  - Parameters: color (only its hue is used), hue range, min saturation, min brightness.
  - Blur is applied to the mask of matching pixels, which is then cut at half, so small holes close and single stray pixels drop out.
- Shared detection parameters: blur, processing resolution, min and max box size, max count, max overlap (drop smaller boxes that overlap a larger one by more than this share), padding, edge margin (no boxes within this distance of the image edges).
- Manual edits: the Edit button at the top of the settings panel (or the E key) enters edit mode, which hides the settings panel and gives the image the whole window. In edit mode, click or tap a box to remove it (the innermost box when boxes are nested), and drag on the image to add one; outside edit mode the image ignores taps and drags, so a flick meant to scroll the panel adds nothing. Undo, Redo, Clear, and Done are in the bar below the image, and Clear can be undone too (in edit mode, Ctrl+Z / Cmd+Z undoes and Ctrl+Shift+Z / Cmd+Shift+Z / Ctrl+Y redoes edits, and Esc leaves edit mode; keys are ignored in text fields). Edits are applied again after every detection, so a removed box stays removed when detection settings change, as long as detection still finds a box that overlaps it by an IoU of 0.5 or more. Added boxes are not limited by max count. Edits belong to the image: opening another image clears them, and they are not part of presets, saved settings, or share links.
- Compare: outside edit mode, pressing and holding the image for 0.2 s shows the original image (no boxes or effects) until release. A finger that moves more than 10 px (4 px for a mouse) before then, or a second finger, cancels it; once shown, it stays while the finger moves. On PC the image has a "Hold to compare" tooltip.
- Background (outside the boxes only, in this order): monochrome, dim, noise, scanlines, grid, vignette.
- In-box effects, applied in this order and combinable: zoom, blur or mosaic (mosaic wins when both are set; mosaic cells align to one grid over the whole image), posterize, threshold, thermal color map, RGB shift, monochrome, tint (keeps brightness, replaces hue and saturation), invert.
- Fill: none, solid, mesh (spacing and line width).
- Stroke: on or off, solid, dashed, or corners only.
- Lines: none, chain (greedy nearest path from the largest region), nearest k, minimum spanning tree, Delaunay triangulation, all pairs within a radius, snapline (from the bottom, center, or top of the image to each region); straight or curved (curvature); dashed; color, width, opacity; ends at the box center or cut at the box edge, with a gap.
- Marker: none, cross, dot, circle.
- Label: template (`{x:03}` style placeholders), coordinates in pixels or 0-100, position, overlap handling (allow, move to a free position, or move and hide when none is free), font size, colors, background band.
- Output: JPEG (default), PNG, or WebP; quality for JPEG and WebP; scale 0.1-2 of the source resolution, redrawn at that size so lines and labels stay sharp; optionally without the photo as a transparent PNG overlay for compositing, with or without the box effects. Export settings are kept in the browser apart from the look settings, so presets do not change them.
- Share and copy: Share image opens the device's share sheet with the exported file (save to Photos, send to a chat or social app), and Copy image puts it on the clipboard as PNG; both use the export settings. Each button is shown only when the browser supports it (both need HTTPS or localhost). If a slow render makes the browser refuse the share sheet, the button turns into Tap to share and the next tap opens the sheet with the image already made.
- Presets: sixteen built-in looks (Default, Classic, Tracker, Quadtree Mesh, Invert, Blueprint, Hacker, ESP, Aimbot, Censor, Heat, Frosted, Constellation, Network, Radar, Clean). Applying one replaces all settings, detection included. The list shows Custom when the settings match no preset.
- Settings: saved automatically in the browser; saved and loaded as JSON files; shared as a link that carries the settings in the URL hash (Copy link in the Preset folder). Choosing the Default preset resets to defaults.
- Undo and redo: outside edit mode, Undo and Redo at the top of the settings panel (or Ctrl+Z / Cmd+Z and Ctrl+Shift+Z / Cmd+Shift+Z / Ctrl+Y) step back and forward through the look and detection settings. A slider or color drag counts as one step when released, and applying a preset, loading a settings file, or opening a share link counts as one step. Export settings are not part of it. Up to 100 steps are kept, and the history is not kept across reloads. In edit mode the same keys undo and redo box edits instead.
- UI text is English.
- Layout: works on PC, tablets, and smartphones in both orientations, with touch-sized controls on touch devices. Images too large for the device canvas (iOS Safari) are shrunk on load.

## Roadmap

### Phase 2: more methods and styles

- Detection methods: adaptive threshold, edges and contours (Sobel, Canny), scale-space blobs (LoG, DoG), feature-point clusters (FAST), seeded random weighted by brightness.
- Detection options: aspect ratio limit, sort order (area, brightness, position).
- In-box effects: edge; a random effect per box.
- Fill: hatching, dots, scanlines; blend mode.
- Lines: random; elbow and arc shapes.
- Marker: crosshair.
- Label: more values (color hex, score), more positions.
- Presets: a named list stored in the browser.
- Layer order: let users reorder fill, lines, stroke, markers, and labels.
- UI text in Japanese and English.

### Phase 3: video

- Input MP4 and other browser-decodable video; process frame by frame.
- Tracking: keep the same id for the same region across frames (IoU or center distance matching) and smooth positions.
- Output MP4 with WebCodecs and Mediabunny.
- Motion difference as a detection method.

## Non-goals

- Server-side processing or image upload.
- Accounts or cloud storage.
- Machine-learning object detection is not planned for now; reconsider only if a lightweight in-browser model fits the "no upload" rule.
