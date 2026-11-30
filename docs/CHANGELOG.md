# Change Log

All notable changes to the "raw-image-viewer" extension will be documented in this file.

Check [Keep a Changelog](http://keepachangelog.com/) for recommendations on how to structure this file.

## [0.1.0]

The viewer was rebuilt around a new workspace. This release replaces the webview
entirely while keeping the extension's identity, so existing `.raw` and `.bin`
associations keep working.

### Added
- **Full RAW decoding**, replacing the earlier mono/Bayer-only reader: 8/10/12/14/16 bit samples in an 8-bit container, a 16-bit container in either byte order, or MIPI RAW10/12/14 packing, with all four Bayer phases
- **YUV**: 4:4:4, 4:2:2 and 4:2:0, planar, semi-planar and packed byte orders (I420, YV12, NV12, NV21, YUYV, UYVY, YVYU, VYUY, YUV, YVU, UYV, VUY), BT.601/BT.709 and limited/full range
- **Ordinary images** (PNG, JPEG, BMP, GIF, WebP, AVIF) open in the same viewer
- **Byte-layout diagram**: a bit grid showing which byte carries which pixel bit, including MIPI groups and padding
- **File sequence**: the open file's folder is listed; arrow keys walk it
- **A/B comparison**: a second frame beside the first, fitted independently or locked to the same position and zoom
- **Display controls**: automatic level detection, exposure, gamma, white balance, four false-colour palettes, demosaicing modes, over/under-exposure highlighting
- **English and Chinese** interface, following the editor's display language
- **Unit tests** for the file filter the sequence list uses

### Changed
- The webview is now a React application rendered with WebGL2 instead of a canvas-drawn Vue panel
- Files are fetched from their webview URIs instead of being copied through the message channel, so multi-megabyte frames no longer cross `postMessage`
- Filename inference is stricter: candidates are cross-checked against the file size, and the panel explains which reading was chosen
- The repo toolchain moved to Vite 8, React 19 and Node 22 in CI

### Removed
- The `raw-image-viewer.helloWorld` command
- The Vue webview, its shared decoding module and the tests written against them

## [0.0.6]

### Added
- **Selectable storage layouts**: `packed bitstream` and `16-bit container` (little-endian, high-bit aligned) instead of a single fixed byte layout
- **Shared decoding module**: size validation, resolution recommendation, and rendering now live in `src/shared/` and are reused by the extension and the webview
- **Unit test suite** (`npm run test:unit`) covering validation, resolution recommendation, and sample decoding
- **Webview end-to-end suite** (`npm run test:e2e:webview`): Playwright drives the production webview build in a real browser, covering boot, message protocol, zoom, controls, resolution/bit-depth/storage/format selection, file-name hints, hover readout, error states, and every pixel format
- **VS Code end-to-end suite** (`npm run test:e2e:vscode`): `vscode-extension-tester` launches a real VS Code window, opens `.raw` and `.bin` files in the custom editor, exercises the zoom controls, and verifies that the webview keeps its state while its tab is hidden
- **Host integration suite** (`npm run test:integration`) now covers activation, command registration, and custom-editor document loading, including the `enableBinSupport` gate

### Fixed
- **GBRG and BGGR Bayer patterns now render correctly**: both formats were selectable but produced black pixels; all four Bayer patterns share a single demosaic lookup table
- **Default storage layout aligned with previous releases**: 10/12/14/16 bpp files open as `16-bit container` again, so existing files render as before
- **File size validation restored to a tolerant range**: files up to 50% larger than the exact frame size are accepted again, covering line padding and appended metadata
- **`1:1` zoom did nothing**: the reset handler set the zoom to 100% and then immediately overrode it with the fit-to-window scale, so the button appeared dead
- **Fit-to-window could clamp below 100%**: the zoom range is now always guaranteed to contain `1:1`, so tiny images no longer get stuck at a fractional scale
- **`Fit to window` and `1:1` ignored the image on screen**: both centred on the pending control values instead of the rendered bitmap, so the image drifted out of view after editing the resolution without applying it
- **Hover readout used the pending resolution**: the pixel probe indexed the decoded frame with the unapplied width/height, reporting unrelated samples and `NaN` outside the buffer
- **Failed renders were silent**: a decode error such as the 50-megapixel guard now reports the message in the status bar instead of leaving an empty canvas

### Changed
- File size mismatch errors now report the accepted range instead of a single exact size
- `npm test` runs compile, lint, and unit tests; the VS Code host integration tests are available via `npm run test:integration`
- CI and the release workflow also run the webview end-to-end suite on a virtual display

## [0.0.3] - 2025-01-27

### Added
- **Photoshop-like Transparent Background**: Added checkerboard pattern background similar to Photoshop to clearly distinguish image from background
- **Pixel-Perfect Zoom**: Implemented pixel-level zoom functionality (0.1x to 32x) without smoothing, allowing users to see individual pixels clearly
- **Image Dragging**: Added drag functionality for panning around zoomed images using mouse
- **Enhanced Zoom Controls**:
  - Zoom in/out buttons with tooltips
  - 1:1 reset zoom button
  - Fit to window button
  - Ctrl+Mouse wheel zoom support
  - Keyboard shortcuts (Ctrl+Plus, Ctrl+Minus, Ctrl+0)
- **Accurate Mouse Coordinates**: Precise pixel coordinate tracking that works correctly at all zoom levels
- **Smart Minimum Zoom**: Dynamic minimum zoom calculation (50% of fit-to-window scale)

### Enhanced
- **Improved Status Bar**: Fixed status bar to always remain visible and not be affected by other controls
- **Better Image Processing**: Complete implementation of grayscale, RGB, and Bayer image processing functions
- **Responsive Layout**: Fixed layout issues to prevent status bar from being pushed off screen
- **User Experience**: Added proper cursor styles (grab/grabbing) and drag constraints

### Fixed
- Status bar disappearing when image is zoomed in
- Mouse coordinate calculation accuracy at different zoom levels
- Layout stability with proper flex box implementation
- Image positioning and offset calculations

### Technical Improvements
- Complete Vue.js component implementation with all missing functions
- Proper event handling for mouse interactions
- Optimized rendering with pixel-perfect display
- Better memory management for image data

## [0.0.2] - 2025-06-11

### Added
- **Smart Resolution Recommendations**: Automatically analyzes file size and suggests the most likely resolution and bit depth combinations
- **Common Resolution Presets**: Quick access to standard resolutions including:
  - Standard resolutions (VGA, HD, Full HD, 4K UHD, 8K UHD)
  - Camera resolutions (5MP, 8MP, 12MP, 16MP, 20MP)
  - Industrial camera resolutions (IMX290, IMX385, IMX462, IMX464, IMX678)
- **Multiple Pixel Format Support**:
  - Grayscale images
  - RGB images
  - Bayer pattern images (RGGB, GRBG, GBRG, BGGR) with basic demosaicing
- **Enhanced User Interface**:
  - Organized control panels with sections for presets, recommendations, and manual settings
  - Loading indicators during image processing
  - Better visual feedback and hover states
- **File Size Analysis**: Display file size information and use it for intelligent recommendations
- **Improved Error Handling**: Better error messages and user feedback

### Changed
- Completely redesigned user interface with better organization
- Improved image processing with support for different pixel formats
- Enhanced status bar with more information
- Better responsive design for different screen sizes

### Fixed
- Better error handling for insufficient data
- Improved performance for large images
- More accurate bit depth handling

## [0.0.1]

### Added
- Initial release
- Basic RAW image viewing functionality
- Customizable width, height, and bit depth
- Grayscale visualization of RAW data