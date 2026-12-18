# Working on PNGvoxel

- Read [SPEC.md](SPEC.md) before changing codecs. Treat it as the normative v1 draft. Preserve compatibility with the checked-in examples. Incompatible changes require an explicit new version and corresponding tests.
- Keep the Node.js 24 reference implementation independent of the CLI and extension, with no runtime dependencies. Run `node --test formats.test.mjs` from the repository root. When updating the CLI, convert a fixture to a fresh path and back, and verify the output refuses overwrites.
- Preserve every cell index, explicit pivot and ordered RGBA entry. Never round-trip through canvas pixels or auto-optimize fixtures. Keep validation strict, check both PNG CRCs in the prefix, and bound full image inflation by the expected row size.
- Keep VNG interoperability aligned with [the companion repository](https://github.com/BrazilianJoe/vng). Compare exact VNG bytes and logical PNGvoxel contents. Different conforming PNG layouts may encode identical models.
- For each new rule, add a valid fixture or generated case and a rejection case. Keep README commands and the worked vector in sync. Separate renderer experiments and transport-specific behavior from the file specification.
- Publish only intentionally reviewed, redistributable examples. Keep credentials, local paths, unrelated projects and machine-specific logs out of changes.

## Tool checks

- For the standalone Go CLI, run `go test ./...` and `go vet ./...` inside `cmd/pngvoxel`. Keep both filename forms, metadata JSON, safety checks and VNG bytes aligned with the Node reference. Publish compiled binaries as release assets only.
- For the Aseprite extension, follow [the batch test](aseprite/README.md#test-the-exporter). Verify exported models against the VNG fixtures. Keep the extension independent of external runtimes and avoid changing the working sprite.
