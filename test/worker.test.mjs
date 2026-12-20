// The node worker (dist/node/worker.mjs) through comlink gives the same result as the API used directly.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {createRequire} from 'node:module';
import path from 'node:path';
import {loadApi, distNode, sphere, grid} from './helpers.mjs';

const require = createRequire(import.meta.url);
const {wrap, proxy} = require('comlink');
const nodeEndpoint = require('comlink/dist/umd/node-adapter.js');

let api, worker, remote;
before(async () => {
    api = await loadApi();
    worker = new Worker(path.join(distNode, 'worker.mjs'));
    await new Promise((resolve) => {
        new (wrap(nodeEndpoint(worker)))(proxy(resolve), proxy((p) => path.join(distNode, p))).then(r => { remote = r; });
    });
    while (!remote || !(await remote.loaded)) await new Promise(r => setTimeout(r, 10));
});
after(() => worker.terminate());

const arrays = (atlas) => atlas.meshes.flatMap(m => [m.index, m.oldIndexes, m.faceIndexes, m.vertex.vertices, m.vertex.normals, m.vertex.coords, m.vertex.coords1]);

test('worker result equals the direct result', async () => {
    const meshes = [sphere(32, 16), grid(20)];
    const pack = {resolution: 256, padding: 1};

    api.createAtlas();
    meshes.forEach((m, i) => api.addMesh(m.indexes, m.vertices, m.normals, m.coords, 'm' + i, true, true));
    const direct = api.generateAtlas({}, pack);
    api.destroyAtlas();

    await remote.createAtlas();
    for (let i = 0; i < meshes.length; i++) {
        const m = meshes[i];
        const r = await remote.addMesh(m.indexes, m.vertices, m.normals, m.coords, 'm' + i, true, true);
        assert.equal(r.meshObj, 'm' + i);
    }
    const viaWorker = await remote.generateAtlas({}, pack);
    await remote.destroyAtlas();

    assert.equal(viaWorker.width, direct.width);
    assert.equal(viaWorker.meshes.length, direct.meshes.length);
    const a = arrays(direct), b = arrays(viaWorker);
    for (let i = 0; i < a.length; i++) {
        if (a[i] == null) { assert.equal(b[i], a[i]); continue; }
        assert.equal(b[i].constructor, a[i].constructor);
        assert.deepEqual(b[i], a[i]);
    }
    // The inputs are not transferred: still usable here.
    assert.equal(meshes[0].vertices.length, sphere(32, 16).vertices.length);
});

test('getAtlas through the worker, coords1 shared with coords when no input uvs', async () => {
    const s = sphere(16, 8);
    await remote.createAtlas();
    await remote.addMesh(s.indexes, s.vertices, null, null, 's');
    await remote.generateAtlas({}, {resolution: 128}, false);
    const atlas = await remote.getAtlas();
    await remote.destroyAtlas();
    const m = atlas.meshes[0];
    assert.equal(m.vertex.coords, m.vertex.coords1);
    assert.ok(m.vertex.coords1.length === m.vertexCount * 2);
});
