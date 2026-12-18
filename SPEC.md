# PNGvoxel v1 · Draft specification

**Status** · Proposed interchange profile for a single voxel brick. **Extension** · `.pngvoxel`. **Suggested media type** · `image/png`.

The terms MUST, MUST NOT and SHOULD indicate requirements, prohibitions and recommendations. Byte offsets are zero-based. PNGvoxel v1 follows [PNG](https://www.w3.org/TR/png-3/) with the restrictions below. A conforming writer MUST emit this profile. A conforming reader MUST reject violations of its structural, version and data constraints. A reader with a separate general PNG importer may offer explicit conversion.

## 1. Voxel model

A brick contains a dense grid of palette indices, dimensions, an origin cell and an ordered palette. All cells are present, including air and hidden interior cells. World placement, scale, scene hierarchy, material behavior, collision, animation and rendering are outside the format.

| Quantity | Required meaning |
| --- | --- |
| W, H, D | Independent integer dimensions along X, Y, Z. Each ranges from 1 to 64 inclusive. |
| x, y, z | Integer cell coordinates. Each starts at zero and ends one below the corresponding dimension. X increases rightward on the sheet, Y downward and Z upward from the bottom slice. |
| Ox, Oy, Oz | Explicit coordinates of one in-bounds cell, possibly air. That cell's center is the pivot. |
| N | Number of stored non-air palette entries, from 0 to 255 inclusive. |
| Index | An integer from 0 through N. Zero denotes air. Every nonzero index denotes an occupied cell. |

In voxel units the center of cell (x, y, z) is (x − Ox, y − Oy, z − Oz). Its faces lie half a unit away along each axis. When changing coordinate systems, apply the same transform to the grid and pivot. A suggested initial pivot for a new model is (floor(W/2), floor(H/2), 0).

Palette entries are straight (unassociated) RGBA8 with sRGB color channels and linear opacity. The logical slot zero is transparent black. Stored non-air entries have opacity 1–255. An empty brick with N = 0 is valid. Identical entries, unused entries and repeated RGB with different alpha are valid.

## 2. File structure

The signature MUST be the eight bytes `89 50 4E 47 0D 0A 1A 0A`. The following sequence is exhaustive.

```text
signature | IHDR | voXL | PLTE | tRNS | IDAT [IDAT …] | IEND
```

Every chunk except IDAT MUST occur exactly once. One or more contiguous IDAT chunks MUST form one PNG image stream. IEND MUST be empty and final. No additional chunks or trailing bytes are allowed in this version.

A chunk consists of a four-byte big-endian data length, four type bytes, the data, then a four-byte big-endian PNG CRC-32 over type and data. Check lengths before reading the data and verify every CRC. The maximum chunk length is 2³¹ − 1.

IHDR MUST have length 13. Its width and height are big-endian unsigned integers and MUST match section 3. Use PNG indexed color type 3 at bit depth 1, 2, 4 or 8. Compression method, filter method and interlace method MUST all be zero. All five PNG scanline filter types remain valid.

### The voXL chunk

The case-sensitive private ancillary chunk `voXL` MUST immediately follow IHDR and carry exactly twelve bytes. Each field is an unsigned byte, even when several fields appear together below.

| Payload byte | File byte | Field | Required value |
| --- | --- | --- | --- |
| 0 | 41 | Version | 1 |
| 1–3 | 42–44 | W, H, D | Each 1–64 |
| 4 | 45 | C, number of slice columns | 1–D |
| 5 | 46 | Flags | 0 |
| 6–8 | 47–49 | Ox, Oy, Oz | In bounds |
| 9–11 | 50–52 | Reserved | All zero |

Including the CRC ending at offset 56, the first 57 bytes suffice to inspect the grid, pivot, layout and bit depth. A header-only inspection cannot establish validity of the remaining bytes. Readers MUST reject unknown versions and nonzero flags or reserved bytes. Future incompatible changes require a different version byte.

The final uppercase L marks `voXL` as unsafe to copy through unrecognized critical image edits. A generic PNG editor may correctly discard it. A PNGvoxel-aware editor MUST keep the output metadata consistent with the edited pixels.

## 3. Slice layout

Each tile holds one XY plane of exactly W × H pixels. There is no gap, border or rotation. Store the lowest slice at the upper left, followed by increasing Z from left to right, then top to bottom.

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

When z ≥ D the pixel belongs to an unused tile at the end of the last row and MUST have index zero. Sub-byte samples are packed most significant bits first across the entire scanline. Only the end of the scanline can contain unused bits. They do not represent pixels. Each scanline starts on a byte boundary.

## 4. Palette and opacity

- PLTE MUST contain N+1 consecutive RGB triples beginning with `00 00 00` for slot zero. Its byte length is 3 × (N+1), and N+1 MUST fit within 2 raised to the bit depth.
- tRNS MUST contain 1 through N+1 alpha bytes in palette order starting with `00` for air. Any following bytes MUST be nonzero. Omitted trailing entries have opacity 255. Writers SHOULD omit trailing 255 bytes.
- Every pixel MUST reference an existing slot, including pixels in unused tiles.

## 5. Decoding and validation

Concatenate the IDAT payloads. Inflate a single PNG zlib stream. The exact decoded byte count, including one filter byte per row, MUST be

```text
atlasHeight × (1 + ceil(atlasWidth × bitDepth / 8))
```

Bound decompression to this count before decoding. Reject short or excess output, truncated or extra compressed data, invalid checksums and unknown filters. Reverse each PNG filter on the packed row bytes with one byte per prediction step. Unpack samples only after reversing filters. Implementations handling untrusted files should also set a separate limit on input bytes before loading them.

## 6. Interchange

Lossless conversion MUST preserve dimensions, origin, palette length, palette order, RGBA bytes and every cell index. Do not silently crop, quantize, premultiply, merge colors or remove hidden cells. Bit depth, C, filtering, compressed bytes and IDAT chunk boundaries may change.

The companion [VNG draft](https://github.com/BrazilianJoe/vng) stores the same grid as a linear array. The reference API uses `indices[x + W * (y + H * z)]`. Its palette array excludes air, so non-air slot i begins at byte `4 * (i - 1)`. Neither a companion file nor a manifest is required for interpreting a PNGvoxel brick.

## 7. Worked example

[glass.pngvoxel](examples/glass.pngvoxel) contains a 2 × 2 × 2 brick with C = 2, a 4 × 2 atlas at 2 bits per sample, and origin (1, 0, 0). Slots 1 and 2 share RGB (32, 160, 240). Their opacities are respectively 128 and 255.

```text
Z = 0    Z = 1    atlas indices     packed row (hex)
0 2      1 1      0 2 1 1           25
2 0      1 1      2 0 1 1           85

voXL payload   01 02 02 02 02 00 01 00 00 00 00 00
PLTE payload   00 00 00  20 A0 F0  20 A0 F0
tRNS payload   00 80

linear indices 00 02 02 00 01 01 01 01
```

The pivot cell selects slot 2, so it is opaque. The [corresponding VNG file](examples/glass.vng) gives an independent byte vector for checking conversion.
