// Type check only (npm run test:types): the package resolves to types/index.d.ts through its exports map.
import XAtlasDefault, {XAtlasAPI, Api, createXAtlasModule, type Atlas, type ChartOptions, type PackOptions} from 'xatlasjs';
import {XAtlasAPI as NodeXAtlasAPI} from 'xatlasjs/node';

const same: typeof XAtlasAPI = XAtlasDefault;
const fromFactory: typeof XAtlasAPI = Api(createXAtlasModule, () => 'xatlas.wasm');
const nodeApi: typeof XAtlasAPI = NodeXAtlasAPI;

const api = new XAtlasAPI(() => {}, (path) => path, (mode, progress) => console.log(mode, progress), (e) => console.error(e));
const chartOptions: ChartOptions = {maxIterations: 2, useInputMeshUvs: false};
const packOptions: PackOptions = {resolution: 512, padding: 2};

api.createAtlas();
const added = api.addMesh(new Uint32Array([0, 1, 2]), new Float32Array(9), null, null, {id: 'a'});
if (added) added.meshObj.id satisfies string;
const atlas: Atlas = api.generateAtlas(chartOptions, packOptions);
const nothing: [] = api.generateAtlas(chartOptions, packOptions, false);
for (const m of atlas.meshes) {
    m.index satisfies Uint16Array | Uint32Array;
    m.vertex.coords1 satisfies Float32Array;
    m.subMeshes.map(s => s.atlasIndex) satisfies number[];
}
const defaults: Required<ChartOptions> = api.defaultChartOptions();
api.destroyAtlas();

// @ts-expect-error vertices must be a Float32Array
api.addMesh(new Uint16Array(3), [0, 0, 0]);

export {same, fromFactory, nodeApi, nothing, defaults};
