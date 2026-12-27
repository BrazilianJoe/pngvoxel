# PNGvoxel

**PNGvoxel puts a voxel model in a single, compact image you can edit with familiar pixel art tools and serve directly on the web.** Each layer occupies one tile of an indexed PNG.

![A highlight moves across the PNG sheet as 54 slices stack from the drawbridge to the flagpole. The finished castle rotates beside them.](assets/castle-stack.gif)

Follow the highlighted tile from left to right, one row at a time. Each tile adds one layer to the castle. The entire model fits in a **5,207-byte PNG**.

[View a still](assets/hero.png) · [Open the original PNG sheet](assets/castle.png) · [Download the castle](examples/castle.pngvoxel) · [Compare the VNG bytes](examples/castle.vng)

[Draft v1 specification](SPEC.md) · [Example files](examples/) · [Reference codec](pngvoxel.mjs) · [VNG for delivery](https://github.com/BrazilianJoe/vng)

## But, why?

I’m making tiny browser games, and I wanted a simple way to send voxel models to the browser without making players wait for a big download. I also wanted to draw them in the same tools I use for pixel art.

I’d been playing with [sprite stacking](https://www.spritecook.ai/blog/sprite-stacking-pixel-art) ever since I saw a demo of a little blue car. On an animation sheet, the next frame takes you forward in time. On this sheet, it takes you one layer higher. I can open the castle in Aseprite, fix a crooked battlement a pixel at a time, and send the same file to the game.

## But you are breaking the PNG format!

**No, I’m not. Here’s why.**

The [PNG specification](https://www.w3.org/TR/png-3/) explicitly allows applications to add their own optional blocks of data (see §12.10.1). PNGvoxel adds one such *private ancillary chunk* called `voXL`. Its 12 bytes of metadata tell the game how big each slice is, how the slices fit together and where the model’s pivot is.

Try [opening the castle in your browser](assets/castle.png). Your browser can ignore `voXL` and show you a perfectly ordinary sprite sheet. The game reads those same pixels, uses `voXL` to stack the slices, and gets a castle.

## Get the tools

- **[Download the standalone CLI](https://github.com/BrazilianJoe/pngvoxel/releases/tag/v0.1.0)** for Windows, Linux or macOS on x64 and ARM64. [Export, strip or convert a model](cmd/pngvoxel/README.md) without installing a runtime.
- **[Download the Aseprite extension](https://github.com/BrazilianJoe/pngvoxel/releases/download/aseprite-v0.2.0/pngvoxel-0.2.0.aseprite-extension)** to rotate a live voxel preview while you paint. Choose **View → PNGvoxel Preview…** and export directly from the preview. [Installation and controls](aseprite/README.md).
- **[Use the Node.js reference API](#read-and-write-the-metadata)** directly from this repository. No dependencies are required.

## Two filenames, one format

Use `.pngvoxel` by default. Choose **`.voxel.png`** when an editor, file picker or web host recognizes images by the final `.png` extension. [torch.pngvoxel](examples/torch.pngvoxel) and [torch.voxel.png](examples/torch.voxel.png) are byte-for-byte identical. Rename the file without re-exporting it. Serve either as `image/png`.

The suffix helps tools recognize the image. Some editors and image optimizers still strip `voXL` or reorder the palette, so keep the original and validate the file after saving.

## Export metadata and strip a copy

Before editing in a tool that discards `voXL`, save the metadata alongside a plain PNG. The examples below use Node.js 24 from the repository root. With the standalone tool, replace `node convert.mjs` with the path to the executable.

```sh
node convert.mjs export examples/torch.voxel.png
node convert.mjs strip examples/torch.voxel.png
```

| Command | Output beside the source | What it does |
| --- | --- | --- |
| `export` | [torch.metadata](examples/paired/torch.metadata) | Reads and checks the first 57 bytes, then writes the 12-byte payload as plain UTF-8 JSON. |
| `strip` | [torch.png](examples/paired/torch.png) | Validates the whole file and removes only the 24-byte `voXL` chunk. The palette and compressed pixels stay byte-for-byte identical. |

Both commands replace the entire `.voxel.png` or `.pngvoxel` suffix. They leave the original untouched and refuse to overwrite an existing output. The links above show a [sample pair](examples/paired/) in a separate folder.

Keep the two files together and match them by name. A tool can read `torch.metadata` with `JSON.parse` and use [the slice formulas](SPEC.md#3-map-pixels-to-voxels) to interpret `torch.png`. Check the layout again if you move or resize tiles. The standalone PNGvoxel reader still requires embedded `voXL`.

## How the sheet defines a model

One `voXL` chunk immediately after `IHDR` tells a reader how to stack the slices and where to place the model. Its 12-byte payload is enough to describe the layout without a separate manifest.

The complete chunk occupies **24 bytes**. PNG supplies the framing. Only **bytes 41–52** contain the voxel metadata. These offsets start at zero.

```text
PNG signature + IHDR  |        voXL chunk (33–56)           |  PLTE and remaining PNG chunks
                      | length | type |   metadata   | CRC  |
File bytes      0–32  | 33–36  |37–40 |    41–52     |53–56 |  57 onward
```

Here are just the 12 metadata bytes from the [torch](examples/torch.voxel.png), in hexadecimal.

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

## Draw a model from six views

The [PNGvoxel authoring skill](skills/pngvoxel-authoring/SKILL.md) starts with six pixel drawings. Try the [lantern plan](skills/pngvoxel-authoring/assets/lantern.json). Its brass frame surrounds a hollow glass chamber and a four-cell flame.

| Six drawings | Four views of the decoded model |
| --- | --- |
| ![Front, right, back, left, top and underside](assets/lantern-views.png) | ![Lantern from four corners](assets/lantern-angles.png) |

From this checkout with Node.js 24, run each command with a fresh output path.

```sh
node skills/pngvoxel-authoring/scripts/author.mjs views skills/pngvoxel-authoring/assets/lantern.json six.png
node skills/pngvoxel-authoring/scripts/author.mjs build skills/pngvoxel-authoring/assets/lantern.json lamp
node skills/pngvoxel-authoring/scripts/author.mjs check skills/pngvoxel-authoring/assets/lantern.json lamp/model.pngvoxel
```

Open `six.png` first. The top row shows front, right and back. The lower row shows left, top and bottom. The build writes indexed layers, the model, reference and decoded views, oblique previews and a report. Try the arch and robot plans in the same folder. Run `node --test formats.test.mjs authoring.test.mjs extraction.test.mjs` to check the examples and codec.

To use the skill outside this repository, copy `skills/pngvoxel-authoring` into your Codex skills directory and set `PNGVOXEL_ROOT` to the full path of the trusted checkout containing `pngvoxel.mjs` and `vng.mjs`.

### Already have a rendered PNG?

Use a transparent or flat-background sheet with six equal panels and a shared pixel scale. The [extraction guide](skills/pngvoxel-authoring/references/extraction.md) covers camera order, other layouts, shaded art and padding. Try the castle from a plain indexed reference sheet.

```sh
node skills/pngvoxel-authoring/scripts/author.mjs sheet examples/castle.pngvoxel castle.png
node skills/pngvoxel-authoring/scripts/author.mjs extract castle.png castle.json --origin 26,26,0
node skills/pngvoxel-authoring/scripts/author.mjs build castle.json rebuilt
```

The extractor carves conflicting surface colors out of the silhouette hull and checks all six views. Even an exact visual match can leave extra material inside. Use the editable plan to refine hidden areas. Keep your source model for lossless conversion.

## Examples

![Castle, tower, soldier and skeleton rendered from the voxel files](assets/medieval.png)

| Source | Dimensions | Pivot | What to look for |
| --- | --- | --- | --- |
| [Torch](examples/torch.pngvoxel) | 5 × 5 × 9 | (2, 2, 0) | Nine slices laid out in one row |
| [Glass](examples/glass.pngvoxel) | 2 × 2 × 2 | (1, 0, 0) | Two identical RGB colors with different alpha |
| Castle ([PNGvoxel](examples/castle.pngvoxel) · [VNG](examples/castle.vng)) | 52 × 61 × 54 | (26, 26, 0) | Six columns of slices from drawbridge to pennant |
| Tower ([PNGvoxel](examples/tower.pngvoxel) · [VNG](examples/tower.vng)) | 28 × 38 × 64 | (15, 15, 0) | Stone stairs and a timber gallery under a teal spire |
| Soldier ([PNGvoxel](examples/soldier.pngvoxel) · [VNG](examples/soldier.vng)) | 49 × 38 × 63 | (22, 23, 0) | Plumed helmet, sword and kite shield |

### Mooncap characters

These examples explore how much character fits into 6 to 14 layers. The authoring skill supports any pixel art style within the format limits.

![The Hollow King, Sunwarden and Starweaver rendered from the example files](assets/mooncap-guard.png)

![Poppy and Luna beside the mushroom cottage](assets/mooncap-cottage.png)

| Model | Dimensions | Pivot | Details |
| --- | --- | --- | --- |
| The Hollow King ([PNGvoxel](examples/skeleton.pngvoxel) · [VNG](examples/skeleton.vng)) | 13 × 6 × 14 | (8, 3, 0) | Crown, axe and amethyst cloak |
| Sunwarden ([PNGvoxel](examples/warrior.pngvoxel) · [VNG](examples/warrior.vng)) | 15 × 8 × 14 | (8, 4, 0) | Winged helm and sun shield |
| Starweaver ([PNGvoxel](examples/wizard.pngvoxel) · [VNG](examples/wizard.vng)) | 15 × 5 × 14 | (6, 2, 0) | Crystal staff, curled hat and floating spell |
| Poppy ([PNGvoxel](examples/fairy-poppy.pngvoxel) · [VNG](examples/fairy-poppy.vng)) | 13 × 5 × 10 | (6, 2, 0) | Sprouting mushroom cap and spring-green wings |
| Luna ([PNGvoxel](examples/fairy-moon.pngvoxel) · [VNG](examples/fairy-moon.vng)) | 13 × 5 × 10 | (6, 2, 0) | Indigo nightcap and ice-blue wings |
| Poppy, miniature ([PNGvoxel](examples/pixie-poppy.pngvoxel) · [VNG](examples/pixie-poppy.vng)) | 9 × 3 × 6 | (4, 1, 0) | Cottage scale |
| Luna, miniature ([PNGvoxel](examples/pixie-moon.pngvoxel) · [VNG](examples/pixie-moon.vng)) | 9 × 3 × 6 | (4, 1, 0) | Cottage scale |
| Mooncap Cottage ([PNGvoxel](examples/fairy-cottage.pngvoxel) · [VNG](examples/fairy-cottage.vng)) | 59 × 41 × 40 | (29, 20, 0) | Both miniature fairies and the original cottage in one brick |

![Poppy and Luna at ten layers each](assets/mooncap-fairies.png)

## Delivery

The converter accepts both filenames in either direction. You can also [convert to VNG for Brotli delivery](https://github.com/BrazilianJoe/vng/blob/main/DELIVERY.md). The converter preserves the voxel indices, ordered palette and pivot.

```sh
node --test formats.test.mjs
node convert.mjs examples/torch.voxel.png torch.vng
node convert.mjs torch.vng roundtrip.voxel.png
```

[Draft specification](SPEC.md) · [Tests](formats.test.mjs) · [Agent instructions](AGENTS.md)

## License

The [MIT License](LICENSE) covers the entire repository, including the specification, code, examples and artwork. You can use them in commercial products. Keep the copyright and permission notice with copies or substantial portions.
