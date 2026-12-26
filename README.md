# Meshy AI Downloader

A Chrome extension that finds Meshy AI model files loaded by the current browser tab and downloads them locally: binary STL for 3D printing, OBJ + MTL + textures in one ZIP for 3D editors, or the original GLB with textures, skeleton (rig) and animations.

## Where this comes from

Forked from [ChesterTheCatt/meshy-ai-to-stl](https://github.com/ChesterTheCatt/meshy-ai-to-stl). The original scans page traffic for Meshy's encrypted `.meshy` files and converts them to STL/OBJ/GLB.

This fork extends it with:

- **Plain GLB detection** — rigged/animated models (Meshy "animate" mode) have no `.meshy` file at all; they ship regular `*_withSkin*.glb` files on `assets.meshy.ai`. The scanner now finds and ranks them: `_withSkin.glb` (mesh + textures + skeleton + animation) first and selected by default, `_armature.glb` (skeleton only) last with a "skip" label.
- **EXT_texture_webp / KHR_texture_transform support** — Meshy GLBs store textures behind `EXT_texture_webp`; the original converter looked only at `texture.source` and silently dropped materials. Now materials, UVs (`TEXCOORD_n`), normal maps and texture transforms are exported into the OBJ package.
- **Single-file OBJ download** — OBJ + MTL + all textures are packed into one ZIP (a built-in store-only ZIP writer), avoiding Chrome's "multiple automatic downloads" block.
- **Reliable filenames** — downloads go through `<a download>` so files keep proper names and extensions (`model.glb`, not a blob UUID).
- **Conversion diagnostics** — the popup status reports triangle/UV/texture counts and warnings (e.g. a textured primitive without UVs).

As in the original, decryption of `.meshy` files runs locally in the browser via Meshy's own loader (downloaded by the setup script; never committed here).

<img width="718" height="508" alt="image" src="https://github.com/user-attachments/assets/96ae1a54-ca81-4194-8535-821d64173e7b" />


## Installation

1. Download or clone this repository.
2. Get the local decoder files (needed only for `.meshy` files; GLB files work without them):
   - Windows: `powershell -ExecutionPolicy Bypass -File .\setup-vendor.ps1`
   - macOS / Linux: `sh ./setup-vendor.sh`
3. Open `chrome://extensions`, enable **Developer mode**.
4. Click **Load unpacked** and select the `chrome-extension` folder.

## Usage

1. Open the Meshy model page (e.g. a `meshy.ai/3d-models/...` share link) and reload it so the extension can capture network requests.
2. Click the extension icon. It lists every model file found, sorted with the best one selected by default:
   - `✔ FULL MODEL (mesh+textures+skeleton) — ..._withSkin.glb`
   - `⚠ SKELETON ONLY, skip — ..._armature.glb`
   - `SOURCE — ....meshy` (encrypted source; GLB output of it equals the model without skin work)
3. Pick the format:
   - **GLB** — everything included (textures, rig, animations); import in Blender via *File → Import → glTF 2.0*. Use this if you need the skeleton.
   - **OBJ** — geometry + UVs + materials + textures as a single ZIP. Note: OBJ cannot store a skeleton.
   - **STL** — triangle soup for 3D printing, no colors/textures.
4. Download. The status line reports the saved file name and conversion stats.

## Notes

- Conversion runs locally in your browser; no data leaves the machine except the model files the page itself already loads.
- `chrome-extension/vendor/mesh_loader.js` and `mesh_loader.wasm` are downloaded by the setup script and intentionally not versioned.
- Sites with login or temporary signed URLs may require you to be logged in to Meshy in the same Chrome session.
- Requires Chrome or a compatible Chromium browser.
