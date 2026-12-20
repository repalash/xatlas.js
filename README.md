# xatlas.js

[xatlas](https://github.com/jpcy/xatlas) compiled to WebAssembly, with a small JavaScript API, for browsers and Node.js. npm: [`xatlasjs`](https://www.npmjs.com/package/xatlasjs).

xatlas is a C++ library that generates unique texture coordinates for meshes: it cuts a mesh into charts, flattens each chart and packs them into an atlas. The result is a UV set where no two triangles overlap, as needed for lightmaps, AO and other baked textures, or for texture painting. It is an independent fork of [thekla_atlas](https://github.com/Thekla/thekla_atlas), used by [The Witness](https://en.wikipedia.org/wiki/The_Witness_(2016_video_game)).

xatlas.js takes plain typed arrays (positions, indices, optional normals and uvs) and returns new vertex and index buffers with the atlas UVs. For three.js geometries use [xatlas-three](https://github.com/repalash/xatlas-three), which is built on it.

- One API on the main thread, in a web worker or in a Node.js worker thread ([comlink](https://github.com/GoogleChromeLabs/comlink)).
- Uint16 and Uint32 indices (meshes with more than 65,535 vertices), several meshes per atlas, several atlases.
- TypeScript types included.

## Install

```sh
npm install xatlasjs
```

## Example

```js
import XAtlasAPI from 'xatlasjs'; // dist/xatlas.mjs in browsers and bundlers, dist/node/index.mjs in Node.js

// Load the wasm (it sits next to the module; pass locateFile as the 2nd argument to load it from elsewhere).
const xatlas = await new Promise((resolve, reject) => {
    const api = new XAtlasAPI(() => resolve(api), undefined, undefined, reject);
});

xatlas.createAtlas();
xatlas.addMesh(indices, positions);  // Uint16Array | Uint32Array, Float32Array (xyz per vertex)
const atlas = xatlas.generateAtlas({}, {resolution: 1024, padding: 2});
xatlas.destroyAtlas();

const {index, vertex, oldIndexes} = atlas.meshes[0];
// index: the new index buffer. vertex.vertices: positions, vertex.coords1: the atlas uvs in [0, 1].
// oldIndexes[i]: the input vertex of output vertex i; use it to copy any other vertex data.
```

Bundlers (webpack 5, vite) copy `xatlas.wasm` next to the bundle by themselves.

### In a web worker

`xatlasjs/worker` (`dist/xatlas.js`) is a worker script that exposes the same class with comlink. Copy `dist/xatlas.js` and `dist/xatlas.wasm` to your site (a worker script must be same-origin), then:

```js
import {wrap, proxy} from 'comlink';

const worker = new Worker('/libs/xatlas.js', {type: 'module'});
const XAtlas = wrap(worker);
let ready;
const loaded = new Promise(r => ready = r);
const xatlas = await new XAtlas(proxy(() => ready()), proxy((file, dir) => file === 'xatlas.wasm' ? '/libs/xatlas.wasm' : dir + file));
await loaded;

await xatlas.createAtlas();
await xatlas.addMesh(indices, positions);
const atlas = await xatlas.generateAtlas({}, {resolution: 1024});
await xatlas.destroyAtlas();
```

The result arrays are transferred from the worker, not copied. In Node.js the worker script is `xatlasjs/node/worker` (`worker_threads` with comlink's node adapter).

## API

`new XAtlasAPI(onLoad?, locateFile?, onAtlasProgress?, onError?)`; wait for `onLoad`. One atlas at a time per instance.

| Method | Does |
|---|---|
| `createAtlas()` | Starts a new atlas. |
| `addMesh(indexes, vertices, normals?, coords?, meshObj?, useNormals = false, useCoords = false, scale = 1)` | Adds a mesh. `normals`/`coords` are used when `useNormals`/`useCoords` is true; `meshObj` comes back as `mesh`; `scale` (number or `[x, y, z]`) scales the positions xatlas sees. Returns null if xatlas refuses the mesh. |
| `generateAtlas(chartOptions?, packOptions?)` | Computes charts and packs them. Returns the atlas. |
| `destroyAtlas()` | Frees it. |
| `defaultChartOptions()`, `defaultPackOptions()` | xatlas's defaults. |

The atlas: `width`, `height`, `atlasCount`, `texelsPerUnit`, and per mesh `index`, `vertex` (`vertices`, `coords1` = atlas uvs, `coords`, `normals` remapped), `oldIndexes`, `faceIndexes` (the input triangle of each output triangle) and, with more than one atlas, `subMeshes` (`{start, count, atlasIndex}` ranges of the index, which is grouped by atlas).

Options are xatlas's [ChartOptions and PackOptions](https://github.com/jpcy/xatlas/blob/master/source/xatlas/xatlas.h). The ones used most: `packOptions.resolution` (atlas size; alone it only guides the density, so the atlas can be a bit larger or smaller), `packOptions.texelsPerUnit` (with `resolution`, an exact size and more atlases when needed), `packOptions.padding`, `chartOptions.useInputMeshUvs`.

| Import | File | For |
|---|---|---|
| `xatlasjs` | `dist/xatlas.mjs`, `dist/node/index.mjs` (node) | main thread |
| `xatlasjs/worker` | `dist/xatlas.js` | web worker script |
| `xatlasjs/node/worker` | `dist/node/worker.mjs` | Node.js worker thread |
| `xatlasjs/xatlas.wasm` | `dist/xatlas.wasm` | the wasm, to copy or link |

## xatlas.js, xatlas-three and three.js unwrapUVs

- **xatlas-three** wraps this package for three.js: it takes `BufferGeometry`, writes the uvs to `uv1`, remaps every attribute, morph target and group. Use it with three.js.
- **three.js `unwrapUVs`** (`three/addons/utils/unwrapUVs.js`, [three.js#34944](https://github.com/mrdoob/three.js/pull/34944), three 0.187; in [threepipe](https://github.com/repalash/threepipe) with the three.js r187 lane) is a pure JS unwrapper. It is smaller and faster and runs synchronously; xatlas packs the atlas more densely with fewer charts. See the comparison in the [xatlas-three README](https://github.com/repalash/xatlas-three#xatlas-three-or-threejs-unwrapuvs) and the [benchmark report](https://files.threepipe.org/s/report/xatlas-housekeeping/report.md).
- [xatlas-wasm](https://www.npmjs.com/package/xatlas-wasm) is another build of the same xatlas: same output, a lower-level API (one object per vertex) and no worker entry.

## Build

Needs [emsdk](https://emscripten.org/docs/getting_started/downloads.html) 7.0.5 (the version the release is built with):

```sh
git clone https://github.com/emscripten-core/emsdk.git && cd emsdk
./emsdk install 7.0.5 && ./emsdk activate 7.0.5 && source ./emsdk_env.sh
```

Then, in this repository:

```sh
npm install
npm run build          # dist/: web module, web worker, node build
npm test               # node tests
npm run test:browser   # module and worker in headless Chromium (needs playwright)
npm run test:types
npm run bench          # timings and output hashes of the node build
```

xatlas itself is vendored in `source/xatlas` (upstream [jpcy/xatlas](https://github.com/jpcy/xatlas) f700c77); the bindings are in `source/web`.

## Changelog

### 0.3.0
- `import 'xatlasjs'` is now the main thread API (`dist/xatlas.mjs`, `dist/node/index.mjs`); the web worker script is `xatlasjs/worker` (`main` still points to it). TypeScript types and an `exports` map (#1).
- Fixes: Uint32 indices and meshes with more than 65,535 vertices (#3); output indices past 65,535; `subMeshes` with more than one atlas; `createAtlas` twice crashed; a refused mesh shifted the next meshes' results.
- `faceIndexes` per mesh; `subMeshes[].atlasIndex` is -1 for faces xatlas ignored.
- Errors are `Error` objects; `onError` constructor argument; each instance has its own `onLoad`.
- xatlas upstream f700c77 (heap buffer overflow fix, jpcy/xatlas#96). Built with emscripten 7.0.5, `-O2 -flto`, closure: 4-29% faster in Node.js, 6% end to end in Chromium (geometric mean, 17 models); JS glue 60-75% smaller, wasm 163 KB (was 146 KB).
- The worker transfers the result arrays instead of copying them.

### 0.2.0
- emscripten 3, webpack 5; Node.js build in `dist/node`; tangents; `getAtlas()`; `generateAtlas()` returns the atlas with the meshes; sub meshes for multiple atlases.

## References

Full readme of xatlas: [jpcy/xatlas](https://github.com/jpcy/xatlas/blob/master/README.md). Background: [Ignacio Castaño on thekla_atlas](http://www.ludicon.com/castano/blog/articles/lightmap-parameterization/), [Least Squares Conformal Maps](https://members.loria.fr/Bruno.Levy/papers/LSCM_SIGGRAPH_2002.pdf), [Precomputed Global Illumination in Frostbite](https://media.contentapi.ea.com/content/dam/eacom/frostbite/files/gdc2018-precomputedgiobalilluminationinfrostbite.pdf). The original web port: [xatlas-web](https://github.com/MozillaReality/xatlas-web).
