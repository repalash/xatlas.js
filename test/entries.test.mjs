// The main thread (no worker) entries: dist/node/index.mjs (node) and dist/xatlas.mjs (browsers, see test/browser.mjs).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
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

test('package exports resolve for node', {skip: process.env.XATLAS_DIST_NODE ? 'XATLAS_DIST_NODE is set' : false}, async () => {
    const resolve = (s) => fileURLToPath(import.meta.resolve(s));
    const root = path.resolve(distNode, '..', '..');
    assert.equal(resolve('xatlasjs'), path.join(root, 'dist/node/index.mjs'));
    assert.equal(resolve('xatlasjs/node'), path.join(root, 'dist/node/index.mjs'));
    assert.equal(resolve('xatlasjs/node/worker'), path.join(root, 'dist/node/worker.mjs'));
    assert.equal(resolve('xatlasjs/worker'), path.join(root, 'dist/xatlas.js'));
    assert.equal(resolve('xatlasjs/xatlas.wasm'), path.join(root, 'dist/xatlas.wasm'));
    assert.equal(resolve('xatlasjs/dist/xatlas.wasm'), path.join(root, 'dist/xatlas.wasm'));
    assert.equal(resolve('xatlasjs/package.json'), path.join(root, 'package.json'));
    for (const f of ['dist/node/index.mjs', 'dist/node/worker.mjs', 'dist/xatlas.js', 'dist/xatlas.mjs', 'dist/xatlas.wasm', 'dist/node/xatlas.wasm'])
        assert.ok(fs.existsSync(path.join(root, f)), f);
    const {XAtlasAPI} = await import('xatlasjs');
    assert.equal(typeof XAtlasAPI, 'function');
});
