# PNGvoxel

**PNGvoxel puts a voxel model in a single, compact image you can edit with familiar pixel art tools and serve directly on the web.** Each layer occupies one tile of an indexed PNG.

![Forty horizontal slices stacked into a mushroom cottage](assets/hero.png)

[Open the original PNG sheet](assets/cottage.png) · [Download the cottage](examples/cottage.pngvoxel) · [Compare the VNG bytes](examples/cottage.vng)

[Draft v1 specification](SPEC.md) · [Example files](examples/) · [Reference codec](pngvoxel.mjs) · [VNG for delivery](https://github.com/BrazilianJoe/vng)

## How the sheet defines a model

One `voXL` chunk immediately after `IHDR` tells a reader how to stack the slices and where to place the model. Its 12-byte payload is enough to describe the layout without a separate manifest.

The [torch](examples/torch.pngvoxel) has this metadata, shown in hexadecimal.

```text
01       05 05 09    09        00      02 02 00    00 00 00
version  W  H  D     columns   flags   origin XYZ  reserved
```

- **Shape** — Each slice is 5 × 5 pixels. Stack nine slices from the base upward. Each dimension can range independently from 1 to 64.
- **Layout** — Nine columns put all nine slices in one row on a 45 × 5 sheet. Read left to right, then continue on the next row.
- **Origin** — The center of voxel (2, 2, 0) anchors the torch at its base. Coordinates start at zero.

## Read and write the metadata

Run this example as an `.mjs` file in the repository root with Node.js 24. It reads the torch, moves the pivot up three cells and rearranges the same nine slices into a 3 × 3 grid of tiles.

```js
import { readFileSync } from "node:fs";
import { readPngvoxelHeader, readPngvoxel, writePngvoxel } from "./pngvoxel.mjs";

const bytes = readFileSync("examples/torch.pngvoxel");
const header = readPngvoxelHeader(bytes.subarray(0, 57));
console.log(header); // w: 5, h: 5, d: 9, cols: 9, origin: [2, 2, 0], bits: 4

const model = readPngvoxel(bytes);
const [x, y, z] = [2, 2, 4];
const slot = model.indices[x + model.w * (y + model.h * z)];
console.log(slot); // 4

model.origin = [2, 2, 3];
const edited = writePngvoxel(model, 3);
console.log(readPngvoxelHeader(edited)); // cols: 3, origin: [2, 2, 3]
```

The first **57 bytes** let you inspect the layout and origin without decoding pixels. Use `readPngvoxel` to validate the complete file and get the voxel indices. Slot 0 is air. For any other slot, its RGBA bytes start at `4 * (slot - 1)` in `model.palette`.

On the original sheet, voxel (2, 2, 4) is at pixel (22, 2). With three columns it moves to pixel (7, 7). Its palette index stays 4. [See the coordinate formulas and validation rules](SPEC.md).

**Editing tip.** Some editors and image optimizers strip `voXL` or reorder the palette. Keep the original, update the metadata when the layout changes and validate the exported file before serving it.

## Examples

| Source | Dimensions | Pivot | What to look for |
| --- | --- | --- | --- |
| [Torch](examples/torch.pngvoxel) | 5 × 5 × 9 | (2, 2, 0) | Nine slices laid out in one row |
| [Glass](examples/glass.pngvoxel) | 2 × 2 × 2 | (1, 0, 0) | Two identical RGB colors with different alpha |
| [Mushroom cottage](examples/cottage.pngvoxel) | 43 × 43 × 40 | (21, 21, 0) | Five slices across and eight rows, from the garden base to the chimney |

## Delivery

Serve the original file as `image/png`, or [convert to VNG for Brotli delivery](https://github.com/BrazilianJoe/vng/blob/main/DELIVERY.md). The converter preserves the voxel indices, ordered palette and pivot.

```sh
node --test formats.test.mjs
node convert.mjs examples/torch.pngvoxel torch.vng
node convert.mjs torch.vng roundtrip.pngvoxel
```

[Draft specification](SPEC.md) · [Tests](formats.test.mjs) · [Agent instructions](AGENTS.md)

## License

The [MIT License](LICENSE) covers the entire repository, including the specification, code, examples and artwork. You can use them in commercial products. Keep the copyright and permission notice with copies or substantial portions.
