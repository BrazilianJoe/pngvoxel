# PNGvoxel v1 · Draft specification

**Status** · Proposed interchange profile for a single voxel brick. **Filenames** · `.pngvoxel` or `.voxel.png`. **Suggested media type** · `image/png`.

A PNGvoxel file represents one voxel brick. It MUST conform to the [PNG standard](https://www.w3.org/TR/png-3/) and the additional constraints below. Offsets and coordinates start at zero. Readers MUST reject violations of either specification.

Both suffixes identify the same byte layout. Use `.voxel.png` for compatibility with tools that expect `.png`. Readers MUST validate the contents regardless of filename.

## 1. Define the brick with voXL

The case-sensitive private ancillary chunk `voXL` MUST immediately follow `IHDR`. It spans file bytes **33–56** inclusive. Its length, type and checksum use standard PNG framing.

### Where the metadata starts and ends

| File bytes | Size | Meaning | [Torch](examples/torch.voxel.png) bytes (hex) |
| --- | ---: | --- | --- |
| 0–7 | 8 | PNG signature | `89 50 4E 47 0D 0A 1A 0A` |
| 8–32 | 25 | PNG `IHDR` chunk | … |
| 33–36 | 4 | PNG length field, counting only the payload | `00 00 00 0C` |
| 37–40 | 4 | PNG type field, ASCII `voXL` | `76 6F 58 4C` |
| **41–52** | **12** | **PNGvoxel metadata** | `01 05 05 09 09 00 02 02 00 00 00 00` |
| 53–56 | 4 | PNG CRC-32 over bytes 37–52 (type and payload) | `CD A0 9E 5F` |
| 57 onward | Variable | PNG `PLTE` chunk and the rest of the sheet | … |

### The 12-byte payload

Each field is an unsigned byte. In JavaScript, `bytes.subarray(41, 53)` selects exactly the payload. The end offset is exclusive.

| Payload byte | File byte | Field | Required value |
| --- | --- | --- | --- |
| 0 | 41 | Version | 1 |
| 1–3 | 42–44 | W, H, D | Each 1–64 |
| 4 | 45 | C, number of slice columns | 1–D |
| 5 | 46 | Flags | 0 |
| 6–8 | 47–49 | Ox, Oy, Oz | In bounds |
| 9–11 | 50–52 | Reserved | All zero |

Choose W and H for the size of one XY slice, D for the number of slices and C for the number of slices per row. Set the origin explicitly. The center of cell (Ox, Oy, Oz) is the pivot, even if that cell is air. The center of cell (x, y, z) relative to the pivot is (x − Ox, y − Oy, z − Oz) in voxel units.

A writer MUST keep the metadata consistent with the sheet after an edit. Changing C requires rearranging the tiles. Changing only the pivot leaves the pixels untouched. Recompute the chunk CRC whenever the payload changes. Incompatible revisions require a new version byte.

## 2. Read the metadata

1. Read the first 57 bytes. Verify the PNG signature, `IHDR` and `voXL`, including both chunk lengths and CRCs.
2. Check every field against the table. Require Ox < W, Oy < H and Oz < D. Reject missing metadata, unsupported versions and nonzero flags or reserved bytes.
3. Check the image dimensions against the formulas below. At this point the reader knows the layout, pivot and bit depth. The rest of the file still requires validation before use.

### Optional text export

A tool can keep a plain sheet and its metadata together using the same base name. For example, either `torch.pngvoxel` or `torch.voxel.png` yields [torch.metadata](examples/paired/torch.metadata) with `export` and [torch.png](examples/paired/torch.png) with `strip`. This convention leaves the embedded v1 format unchanged.

The UTF-8 JSON object represents the complete `voXL` payload. To recover the byte order, take `version`, `width`, `height`, `depth`, `columns`, `flags`, the three `origin` values in XYZ order and the three `reserved` values. All values follow section 1. PNG framing, palette and pixel data stay out of the text file.

The reference API exposes `readPngvoxelMetadata(bytes)` for the JSON-compatible object and `stripPngvoxelMetadata(bytes)` for a separate PNG buffer. The latter copies bytes 0–32 followed by bytes 57 onward after full validation.

## 3. Map pixels to voxels

X increases rightward, Y downward and Z upward. Each tile holds one XY plane of exactly W × H pixels. There is no gap, border or rotation. Store the lowest slice at the upper left, followed by increasing Z from left to right, then top to bottom.

```text
atlasWidth  = W × C
atlasHeight = H × ceil(D / C)
u = (z mod C) × W + x
v = floor(z / C) × H + y
```

Conversely, for atlas pixel (u, v),

```text
x = u mod W
y = v mod H
z = floor(v / H) × C + floor(u / W)
```

When z ≥ D the pixel belongs to an unused tile at the end of the last row and MUST have index zero.

The reference reader stores the palette index at `indices[x + W * (y + H * z)]`. Its palette omits air, so slot i > 0 begins at byte `4 * (i - 1)`.

## 4. PNGvoxel profile

The only permitted chunk sequence is

```text
IHDR | voXL | PLTE | tRNS | IDAT [IDAT …] | IEND
```

- Use non-interlaced indexed color (type 3) at 1, 2, 4 or 8 bits per sample. No other chunks or trailing bytes are allowed.
- Slot 0 MUST be transparent black and represents air. Store 0–255 additional colors as straight RGBA8 with sRGB color channels and linear opacity. Nonzero slots MUST have alpha 1–255. Duplicate and unused entries are valid.
- `tRNS` MUST start with zero. Writers SHOULD omit trailing opaque entries. Every pixel MUST reference an existing palette slot.
- Decode palette indices directly. Preserve all cells, including air and hidden cells. Bound inflation to exactly `atlasHeight × (1 + ceil(atlasWidth × bitDepth / 8))` bytes and reject invalid, truncated or excess data. Limit input size separately for untrusted files.

## 5. Interchange

Lossless conversion MUST preserve dimensions, origin, palette length, palette order, RGBA bytes and every cell index. Do not silently crop, quantize, premultiply, merge colors or remove hidden cells. Bit depth, C, filtering, compressed bytes and IDAT chunk boundaries may change.

## 6. Worked example

[glass.pngvoxel](examples/glass.pngvoxel) contains a 2 × 2 × 2 brick with C = 2, a 4 × 2 atlas at 2 bits per sample, and origin (1, 0, 0). Slots 1 and 2 share RGB (32, 160, 240). Their opacities are respectively 128 and 255.

```text
Z = 0    Z = 1    atlas indices
0 2      1 1      0 2 1 1
2 0      1 1      2 0 1 1

voXL payload   01 02 02 02 02 00 01 00 00 00 00 00
PLTE payload   00 00 00  20 A0 F0  20 A0 F0
tRNS payload   00 80

linear indices 00 02 02 00 01 01 01 01
```

The pivot cell selects slot 2, so it is opaque. The [corresponding VNG file](examples/glass.vng) gives an independent byte vector for checking conversion.
