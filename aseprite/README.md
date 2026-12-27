# PNGvoxel for Aseprite

[Download the extension](https://github.com/BrazilianJoe/pngvoxel/releases/download/aseprite-v0.2.0/pngvoxel-0.2.0.aseprite-extension) and select it in **Edit → Preferences → Extensions → Add Extension**. The extension runs inside Aseprite with its built-in Lua and PNG encoder. You can use it independently of the command-line tool.

## Preview while painting

![Castle rendered from the indexed sheet by the extension](../assets/castle-preview.png)

Choose **View → PNGvoxel Preview…** with an indexed sheet open. Move the floating preview beside your canvas and edit as usual. The view follows the active frame, visible layers and edits. Switching to a different sprite closes the window.

- **Drag** to orbit. **Scroll** to zoom. **Double-click** or choose **Reset** to restore the camera.
- **W / H / D** sets one tile's width and height and the number of slices. For the [castle](../examples/castle.pngvoxel), open a copy named `castle.voxel.png`. It has 52 × 61 × 54 cells in six columns, with origin (26, 26, 0).
- **X / Y / Z** sets the origin. **Mark origin** draws a crosshair over the projected center of that cell, even when hidden.
- **Refresh** rebuilds the preview from the current frame. **Export…** opens the export dialog with your preview settings. Changes to these controls leave the working image untouched.

The orthographic preview traces rays through the palette indices, skips air and blends translucent cells. It uses a lower resolution during rotation and restores full resolution on release. The preview's shading, background and marker stay out of the export.

## Export a sheet

1. Open [torch.voxel.png](../examples/torch.voxel.png), or create an indexed sprite. Set the transparent index to 0 for air. Give every other palette slot a nonzero alpha.
2. Paint one horizontal slice per tile, starting at the bottom of the model. Fill the sheet left to right, then down. Leave unused tiles at the end transparent. Put every slice in the same frame.
3. Choose **File → Export → Export PNGvoxel…**. The exporter uses the visible layers of the current frame.
4. Enter the width and height of one tile and the number of slices (depth). Each value must be 1–64. The sheet width determines the number of columns.
5. Enter the origin cell, counting from zero. For the 45 × 5 torch sheet, use **5 × 5 × 9** and origin **(2, 2, 0)**.
6. Choose a new filename ending in `.voxel.png` or `.pngvoxel` and click **Export**. Existing files are protected. Keep your layered Aseprite project as the editable source.

Opening a `.voxel.png` with embedded metadata prefills the controls. Otherwise, the exporter uses the sprite grid as a starting point. Check the settings after resizing a sheet. Ordinary PNG saves can drop the metadata, so use the export command to produce the final file.

Aseprite may ask permission to read the source header, write and remove a temporary PNG, and save the destination. The exporter works locally. It copies the compressed image data into the [PNGvoxel profile](../SPEC.md) and writes the ordered palette, transparency and origin.

## Test the exporter

From the repository root, choose a new, empty output directory. With Aseprite 1.3.18.7 on the command path, run

```sh
mkdir export-test
aseprite --batch --script-param out=export-test --script aseprite/test.lua
```

The batch test compares preview grid bytes with the reference VNG files and checks rotation, origin markers, the source bytes and overwrite protection for all example pairs, including the Mooncap characters and both fairy scales. For an independent check, convert a result to VNG and compare it with the corresponding `.vng` fixture.

To package the extension, put `package.json`, `pngvoxel.lua`, this README and the repository LICENSE at the root of a ZIP archive. Use the `.aseprite-extension` suffix.
