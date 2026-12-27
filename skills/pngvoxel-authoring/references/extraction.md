# Recover an editable plan from a PNG sheet

Use Node.js 24 and run the commands from the PNGvoxel checkout. Keep the source image intact. Start with an empty output path for each command.

```sh
node skills/pngvoxel-authoring/scripts/author.mjs extract six.png design.json
node skills/pngvoxel-authoring/scripts/author.mjs views design.json recovered.png
node skills/pngvoxel-authoring/scripts/author.mjs build design.json draft
node skills/pngvoxel-authoring/scripts/author.mjs check design.json draft/model.pngvoxel
```

Compare the recovered views against the input before refining the model. Preserve an unedited copy of the extracted plan. Check the silhouettes, side orientation, reported pitch, scale and origin. Inspect the oblique renders and the actual cross sections before delivery.

## Rendering contract

Use one orthographic view per equal-size panel, at one integer zoom. Arrange front, right, back above left, top, bottom. Follow the [camera directions](../SKILL.md). Separate objects from their background with alpha or one unused flat color. Export the exact surface colors, including intentional pixel art shading and painted outlines. Remove camera effects, labels, cast shadows and screen-space outlines from the extraction sheet. They can create false voxels or conflicting colors. Use orthographic projection without antialiasing. A nonzero alpha counts as a hit even for glass. Render the nearest material on each ray without blending through layers.

The reader accepts non-interlaced PNGs up to 8 bits per channel, including indexed, grayscale, RGB and RGBA. The limits are 32 MiB of input, 8192 per side, 16 megapixels (16,777,216 pixels) and 255 solid colors. Indexed input preserves non-air palette entries in order, including unused and duplicate slots. Transparent slots and keyed colors collapse to air. True-color input builds a shared palette from exact straight RGBA samples.

To make a clean transparent indexed sheet from an existing model for reference or tests, use the following command. It contains no embedded model, pivot or depth data. Keep the original model for lossless edits.

```sh
node skills/pngvoxel-authoring/scripts/author.mjs sheet examples/castle.pngvoxel castle.png --scale 4
node skills/pngvoxel-authoring/scripts/author.mjs extract castle.png castle.json --size 52,61,54 --origin 26,26,0
```

## Adjust extraction

| Flag | Use |
|---|---|
| `--columns 2` | Select 1, 2, 3 (default) or 6 equal panels per row. |
| `--order top,front,back,right,bottom,left` | Give all six names in row-major order. Reorder panels without rotating the drawings. |
| `--scale 2` | Set pixels per voxel if the coarsest shared pixel pitch is ambiguous, especially on symmetric or solid objects. The helper checks uniform blocks. |
| `--size 43,43,40` | Retain deliberate blank margins on centered W,H,D drawings. Default extraction crops each view to visible bounds. With odd spare pixels place the extra pixel at right or bottom. |
| `--origin 21,21,0` | Set the pivot on the extracted grid. Default is floor(W/2), floor(H/2), 0. Use fixed size, scale and origin across animation frames. |
| `--background ff00ff` | Key this opaque RGB as air. Use `transparent` for alpha only. Auto uses alpha if any pixel is clear, otherwise the common corner color. Inspect opaque sheets where the object touches the corners. |
| `--shaded` | Opt into a silhouette-only hull when face lighting conflicts. This disables color carving. On shared voxels, priority is front, top, right, left, back, bottom. Review the reported count of conflicting pixels changed to `?` in the plan. |

The diagnostic checker used in this skill's previews is recognized in auto mode. It has reserved gray for unspecified material. Baked colors and partial alpha cannot be separated reliably from a matte. Prefer a clean sheet. For labeled or uneven layouts, arrange six clean panels first. Avoid guessing the view order or stretching individual faces to force a fit.

## What the helper can recover

The silhouettes determine a maximum solid volume. If two first-hit rays require distinct slots at the same voxel, that voxel cannot exist in any exact model under flat lighting. The extractor removes such cells, then checks the newly exposed surfaces. It saves these cuts as inclusive air boxes in `edits`. If any ray loses its last solid, fix the drawings, alignment or lighting. A failed exact extraction does not write a plan.

Extracted plans use `"fill": "nearest"`. Hidden material spreads from the visible surfaces through face-connected solid neighbors. Isolated unseen solids fall back to slot 1. Set a numeric fill before applying custom internal materials. Matching every view still permits hidden extra volume, especially behind a cape, under an eave or inside an arch. Check those areas manually. The final check verifies the decoded model against the edited plan, including hidden cells. It cannot prove the original hidden geometry.
