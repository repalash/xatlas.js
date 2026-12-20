// Node.js main thread (no worker) entry, copied to dist/node/index.mjs.
import {Api} from "./api.mjs"
import createXAtlasModule from "./xatlas.js"

// The node build finds xatlas.wasm next to xatlas.js by itself.
export const XAtlasAPI = Api(createXAtlasModule)
export {Api, createXAtlasModule}
export default XAtlasAPI
