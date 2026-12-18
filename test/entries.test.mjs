// The main thread (no worker) entries: dist/node/index.mjs (node) and dist/xatlas.mjs (browsers, see test/browser.mjs).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {distNode, sphere, checkMesh} from './helpers.mjs';

const load = (XAtlasAPI, ...args) => new Promise((resolve, reject) => {
    const api = new XAtlasAPI(() => resolve(api), ...args, undefined, undefined, reject);
});

test('node entry: XAtlasAPI loads its wasm without locateFile and unwraps', async () => {
    const mod = await import(path.join(distNode, 'index.mjs'));
    assert.equal(mod.default, mod.XAtlasAPI);
    assert.equal(typeof mod.Api, 'function');
    assert.equal(typeof mod.createXAtlasModule, 'function');
    const api = await load(mod.XAtlasAPI);
    const s = sphere(16, 8);
    api.createAtlas();
    api.addMesh(s.indexes, s.vertices, s.normals, s.coords, 'sphere');
    const atlas = api.generateAtlas({}, {resolution: 256});
    api.destroyAtlas();
    assert.equal(atlas.meshes[0].mesh, 'sphere');
    assert.deepEqual(checkMesh(s, atlas.meshes[0]), []);
});
