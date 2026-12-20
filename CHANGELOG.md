# Changelog

## 0.3.0
- `import 'xatlasjs'` is now the main thread API (`dist/xatlas.mjs`, `dist/node/index.mjs`); the web worker script is `xatlasjs/worker` (`main` still points to it). TypeScript types and an `exports` map (#1).
- Fixes: Uint32 indices and meshes with more than 65,535 vertices (#3); output indices past 65,535; `subMeshes` with more than one atlas; `createAtlas` twice crashed; a refused mesh shifted the next meshes' results.
- `faceIndexes` per mesh; `subMeshes[].atlasIndex` is -1 for faces xatlas ignored.
- Errors are `Error` objects; `onError` constructor argument; each instance has its own `onLoad`; `getAtlas()` throws until `generateAtlas()` ran after the last `addMesh()` (it read past the end of the atlas).
- xatlas upstream f700c77 (heap buffer overflow fix, jpcy/xatlas#96). Built with emscripten 7.0.5, `-O2 -flto`, closure. Compared with 0.2.0: the same output, 6-12% faster in Node.js and 6% end to end in Chromium (geometric mean, 17 tests); the JS is 39% smaller (web worker, 53 → 33 KB) and 68% smaller (node, 75 → 24 KB), the wasm 13% larger (145 → 163 KB).
- The worker transfers the result arrays instead of copying them.

## 0.2.0
- emscripten 3, webpack 5; Node.js build in `dist/node`; `getAtlas()`; `generateAtlas()` returns the atlas with the meshes; sub meshes for multiple atlases.

## 0.1.0
- First release on npm.
