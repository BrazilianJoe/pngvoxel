# PNGvoxel command-line tool

[Download a binary](https://github.com/BrazilianJoe/pngvoxel/releases/tag/v0.1.0) for Windows, Linux or macOS. Choose x64 for Intel or AMD and ARM64 for Apple silicon or other 64-bit ARM systems. Extract the ZIP. The executable runs on its own. No package manager, Node.js or Go installation is required.

From the extracted directory, try the included sheet. On Windows use `.\pngvoxel.exe` in place of `./pngvoxel`.

```sh
./pngvoxel export torch.voxel.png
./pngvoxel strip torch.voxel.png
./pngvoxel torch.voxel.png torch.vng
./pngvoxel torch.vng roundtrip.voxel.png
```

| Operation | Result |
| --- | --- |
| `export` | Reads only the first 57 bytes, validates both header CRCs and writes `torch.metadata` as UTF-8 JSON. |
| `strip` | Validates the sheet and writes `torch.png` with exactly the 24-byte voXL chunk removed. |
| Sheet → VNG | Writes the indexed grid, palette and pivot as a raw [VNG](https://github.com/BrazilianJoe/vng) file. |
| VNG → sheet | Arranges slices in `ceil(sqrt(depth))` columns and embeds the pivot and layout. |

Both `.pngvoxel` and `.voxel.png` work. Paths are relative to the current directory. Each output must be new. Use `--help` for usage. Failures exit with a nonzero status.

The CLI accepts one v1 brick at a time. Full reads are capped at 8 MiB for PNGvoxel and 263,175 bytes for VNG. Decoding keeps two scanlines for filter reversal and checks the exact inflated length. A round trip preserves all indices, RGBA entries and the origin. PNG layout and compressed bytes can change.

The binaries have no publisher signature. Compare the archive's SHA-256 digest with the release checksums. If your platform requires a trusted signature, build locally from source.

## Build from source

From `cmd/pngvoxel` with Go 1.22 or newer, run

```sh
go test ./...
go vet ./...
go build -trimpath -buildvcs=false -ldflags="-s -w" -o pngvoxel .
```

Release builds use Go 1.26.12 with `CGO_ENABLED=0`. Select `GOOS` from `windows`, `linux`, `darwin` and `GOARCH` from `amd64`, `arm64`. Use `pngvoxel.exe` for Windows. Include the project license and the Go distribution license with binaries.
