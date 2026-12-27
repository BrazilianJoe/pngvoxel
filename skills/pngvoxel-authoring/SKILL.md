---
name: pngvoxel-authoring
description: Extract six rendered orthographic views from PNG reference sheets or design original voxel props, architecture and characters from pixel art. Carve and refine bottom-up indexed layers, export PNGvoxel or .voxel.png with voXL metadata, and verify the finished asset against the drawings. Use for sprite-stack authoring and six-view reconstruction.
---

# Author a PNGvoxel model

Pixel art is the only style requirement. Follow the brief and supplied references for proportions, palette, shading, outlines and level of detail. When these are open, choose what suits the subject and its intended display size. Treat example plans as demonstrations of the workflow. Leave their visual style and layer counts optional.

Use the six drawings as an independent design contract. Keep them separate from the generated volume so the model can actually fail the comparison.

Use Node.js 24 and the PNGvoxel reference checkout. Commands below run from its root. For a separately installed skill set `PNGVOXEL_ROOT` to that trusted checkout and substitute the installed script path. See [the v1 spec](https://github.com/BrazilianJoe/pngvoxel/blob/main/SPEC.md) for the file format. The JSON plan is a working document for this skill.

## 1. Draw and render the six views first

Choose the intended display scale and identify any landmarks that help align the silhouette across views. Use a single palette, pose, ground plane and pixel grid. Pick a pivot such as a wheel axle, hinge or the space between the feet. For a sequence keep the same canvas, palette order and pivot across poses.

For a rendered PNG sheet, [extract an editable plan](references/extraction.md) first. Preserve an existing PNGvoxel directly when exact interior data matters. The six views cannot encode hidden cells.

For new art, make a fresh plan using [lantern](assets/lantern.json) for fully painted faces, [arch](assets/arch.json) for negative space or [robot](assets/robot.json) for asymmetric details. Draw the requested subject anew. For supplied art, map the contours and landmarks to indexed rows, keeping the original intact. Use JSON pixel drawings for individual views or missing sides. State any invented details.

* Set `w,h,d` to X width, Y footprint depth and Z height, each 1–64. Set `origin` to an in-bounds [x,y,z]. Optional `columns` sets the sheet width in tiles, 1 through d.
* List 1–255 eight-digit straight RGBA hex strings in `colors`, starting at slot 1. Alpha must be nonzero. Air is implicit. Pick a solid `fill` index for unseen material, default 1. Extracted sheets use `nearest` to propagate surface materials through connected solids.
* In `views`, draw rows from the top of each image. Use `.` for air, `1…9`, `A…Z`, `a…z` for slots 1–61, or arrays of integers 0–255. A `?` requires solid geometry but leaves the material open. Reserve it for genuinely unspecified colors. No automatic trimming or antialiasing.

| Sheet order | Size | Image right | Image down | Nearest plane |
|---|---|---|---|---|
| front | W × D | +X | −Z | Y = H−1 |
| right | H × D | −Y | −Z | X = W−1 |
| back | W × D | −X | −Z | Y = 0 |
| left | H × D | +Y | −Z | X = 0 |
| top | W × H | +X | +Y | Z = D−1 |
| bottom | W × H | +X | −Y | Z = 0 |

```sh
node skills/pngvoxel-authoring/scripts/author.mjs views plan.json six.png
```

Inspect the 3 × 2 sheet before building. Gray marks unspecified paint. Check opposite silhouettes after mirroring horizontally for upright pairs and vertically for top/bottom. Paint can differ across opposing faces. Check that an off-center landmark changes sides correctly. Align the same lintel, shoulder or wheel height across all four upright views. Separate view-dependent effects from the orthographic masks. Keep painted shading and outlines when they belong to the surface.

## 2. Carve and refine the layers

```sh
node skills/pngvoxel-authoring/scripts/author.mjs build plan.json draft
```

Use a fresh output directory for each iteration. The helper intersects all six masks. This creates the largest volume consistent with the silhouettes. It preserves visible gaps but can bridge two legs in depth, bury an opening or fill a lamp with solid glass.

Inspect `draft/layers.json` as [z][y][x] starting on the ground. Identify cross-sections at changes in shape. For a building follow an opening all the way through. For a character check limb attachments and gaps. For a vehicle check both axles and wheel clearance. Keep a stable footprint across slices, including completely empty slices. Adding an outline to every slice can introduce unintended bands on the assembled model.

Refine with optional `edits` in the plan. Each inclusive box is [x0,y0,z0,x1,y1,z1,slot]. Later boxes win. Zero removes material. The lantern clears [2,2,3,6,4,6,0] and then adds a wick. After edits, the first occupied voxel on each ray receives its specified material. A shared edge has a single palette index. Reconcile conflicting colors in the drawings. Glass counts as occupied even at low alpha.

## 3. Verify the actual export

```sh
node skills/pngvoxel-authoring/scripts/author.mjs check plan.json draft/model.pngvoxel
```

The build checks the encoded file before writing. Run check again on the final delivery copy. The decoder verifies the format. Independent ray walks compare every silhouette and specified material. The helper also compares dimensions, pivot, ordered palette and every cell, including hidden ones. A different legal column count is acceptable.

* Missing pixels indicate a blocked ray in another reference or an excessive cut. Extra pixels usually mean an edit filled a gap. Inspect the first reported zero-based image coordinate. Keep the original references as evidence when fixing errors.
* Compare `references.png` with `projections.png` and inspect all four oblique renders in `angles.png`. These previews use diagnostic shading. Look for floating pieces, unintended bridges and unreadable details. Inspect hidden cells separately. Six views cannot uniquely determine the interior.
* Deliver the checked model, editable plan, layer data and previews. Both filename suffixes use identical bytes. Preserve the plan and pivot if editing elsewhere. Report dimensions, occupied count and any assumptions about concealed geometry.

The workflow builds on [SpriteCook’s sprite stacking guide](https://www.spritecook.ai/blog/sprite-stacking-pixel-art). Here the views constrain actual indexed cells, including a separate underside and both side faces.
