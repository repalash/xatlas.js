import {transfer} from "comlink";
import {atlasTransferables} from "./api.mjs";

/**
 * The API for a comlink worker: the arrays of the atlas result are transferred to the caller, not copied.
 * (Each one is a new array made for the result, the worker keeps no reference to it.)
 */
export const workerApi = (XAtlas) => class XAtlasWorkerApi extends XAtlas {
    _transfer(atlas) {
        const heap = this.xatlas && this.xatlas.HEAPU8 && this.xatlas.HEAPU8.buffer;
        return transfer(atlas, atlasTransferables(atlas).filter(b => b !== heap));
    }

    generateAtlas(chartOptions, packOptions, returnMeshes = true) {
        return this._transfer(super.generateAtlas(chartOptions, packOptions, returnMeshes));
    }

    getAtlas() {
        return this._transfer(super.getAtlas());
    }
};
