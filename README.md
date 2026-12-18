# PNGvoxel

**Draw a voxel model as a sheet of pixel art.** One indexed PNG carries the slices, the RGBA palette and the pivot that tells a game where to place the model.

![Forty horizontal slices stacked into a mushroom cottage](assets/hero.png)

[Open the original PNG sheet](assets/cottage.png) · [Download the cottage](examples/cottage.pngvoxel) · [Compare the VNG bytes](examples/cottage.vng)

[Draft v1 specification](SPEC.md) · [Example files](examples/) · [Reference codec](pngvoxel.mjs) · [VNG for delivery](https://github.com/BrazilianJoe/vng)

## Why put voxels in a PNG?

In sprite stacking, a small pile of flat images becomes a three-dimensional object. Each image is a horizontal cut through the object. Put those slices on one sheet and you can inspect, draw and share the entire model as pixel art.

The missing information is where each slice starts and which voxel acts as the pivot. PNGvoxel stores that in a 12-byte private PNG chunk called `voXL`. A tool can read the first 57 bytes to plan the model before decompressing the image. A regular PNG decoder can still display the sheet.

- **As small as one cell.** Width, height and depth each range from 1 to 64. A 5 × 5 × 9 torch occupies exactly 225 cells.
- **One palette per brick.** Slot zero is air. Up to 255 additional slots carry color and opacity, including translucent glass.
- **A built-in pivot.** Place a torch by its base or a sword by its grip. The origin can even lie in air.
- **One portable file.** A manifest, companion asset and specific engine are all optional.

## Try it

Use Node.js 24. There are no packages to install. Run these commands from the repository root. The converter creates new files and refuses to overwrite existing ones.

```sh
node --test formats.test.mjs
node convert.mjs examples/torch.pngvoxel torch.vng
node convert.mjs torch.vng roundtrip.pngvoxel
```

The two PNG files may have different layouts and byte sizes. Converting to VNG and back preserves the model, pivot, ordered palette and exact index of every voxel.

### Inspect the header or edit a voxel

Save this as an `.mjs` file in the repository root and run it with Node.

```js
import { readFileSync, writeFileSync } from "node:fs";
import { readPngvoxelHeader, readPngvoxel, writePngvoxel } from "./pngvoxel.mjs";

const source = readFileSync("examples/torch.pngvoxel");
const header = readPngvoxelHeader(source.subarray(0, 57));
console.log(header); // 5 × 5 × 9, origin [2, 2, 0], 9 columns, 4 bits

const model = readPngvoxel(source);
const [x, y, z] = model.origin;
model.indices[x + model.w * (y + model.h * z)] = 1;
const edited = writePngvoxel(model, header.cols);
writeFileSync("edited.pngvoxel", edited, { flag: "wx" });
```

The full reader validates the entire file. It returns `{ w, h, d, origin, palette, indices }`. The two byte arrays are `Uint8Array` values. Slot zero is implicit in this API, so the first four bytes of `palette` represent slot 1. The writer picks the smallest supported bit depth and defaults to `ceil(sqrt(d))` columns.

## Example models

| Source | Dimensions | Pivot | What to look for |
| --- | --- | --- | --- |
| [Torch](examples/torch.pngvoxel) | 5 × 5 × 9 | (2, 2, 0) | Nine slices laid out in one row |
| [Glass](examples/glass.pngvoxel) | 2 × 2 × 2 | (1, 0, 0) | Two identical RGB colors with different alpha |
| [Mushroom cottage](examples/cottage.pngvoxel) | 43 × 43 × 40 | (21, 21, 0) | Five slices across and eight rows, from the garden base to the chimney |

**Editing tip.** To preview a sheet in an image editor, open a copy with a `.png` extension. Keep the original. Some editors remove private chunks, reorder the palette or convert the image to truecolor. An authoring tool must preserve index identity and write updated metadata when the layout changes. Run `readPngvoxel` on the export to check the profile, and compare the resulting model with the expected edits.

## Serving assets on the web

You can serve a `.pngvoxel` directly as `image/png`. Skip image optimization that could rewrite the file. Sample the atlas with nearest filtering for crisp voxel edges. For a lossless conversion, use indexed samples from the file instead of canvas RGBA output, which can merge palette entries.

For runtime delivery, [VNG](https://github.com/BrazilianJoe/vng) places one index per cell in a contiguous array. **Brotli** is a lossless compression method that an HTTP server can apply to those bytes. When the server sends `Content-Encoding: br`, a supporting browser handles decompression before your loader reads the response. Check the response headers and actual transfer size for your assets. Small files may travel uncompressed. PNGvoxel already uses PNG's built-in zlib compression.

Both formats describe the same data. Meshing, raycasting, lighting and blending are renderer decisions.

---

[Read the byte layout and worked example](SPEC.md) · [Check the tests](formats.test.mjs) · [Project instructions for coding agents](AGENTS.md)


## License

The [MIT License](LICENSE) covers the entire repository, including the specification, code, examples and artwork. You can use them in commercial products. Keep the copyright and permission notice with copies or substantial portions.
