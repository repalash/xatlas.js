import {expose} from "comlink";
import {Api} from "./api.mjs"
import {workerApi} from "./workerApi.mjs"
import createXAtlasModule from "./build/xatlas.js"

expose(workerApi(Api(createXAtlasModule)));
