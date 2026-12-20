// Main thread (no worker) entry for browsers and bundlers, built to dist/xatlas.mjs.
import {Api} from "./api.mjs"
import createXAtlasModule from "./build/xatlas.js"

// xatlas.wasm next to this file by default. Bundlers (webpack 5, vite) see this
// `new URL(..., import.meta.url)` and copy the wasm into their output.
const locateWasm = () => new URL('./xatlas.wasm', import.meta.url).href

export const XAtlasAPI = Api(createXAtlasModule, locateWasm)
export {Api, createXAtlasModule}
export default XAtlasAPI
