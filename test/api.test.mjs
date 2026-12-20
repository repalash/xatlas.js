import {test, before} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {loadApi, loadApiClass, distNode, grid, sphere, checkMesh, checkSubMeshes} from './helpers.mjs';

let api;
before(async () => { api = await loadApi(); });

function unwrap(meshes, chartOptions = {}, packOptions = {}, {useNormals = false, useCoords = false} = {}) {
    api.createAtlas();
    meshes.forEach((m, i) => {
        const r = api.addMesh(m.indexes, m.vertices, m.normals, m.coords, 'm' + i, useNormals, useCoords);
        assert.ok(r, 'addMesh failed');
    });
    const atlas = api.generateAtlas(chartOptions, packOptions);
    api.destroyAtlas();
    return atlas;
}

test('sphere, Uint16 indices', () => {
    const s = sphere(32, 16);
    const atlas = unwrap([s], {}, {resolution: 512, padding: 2});
    assert.equal(atlas.meshCount, 1);
    assert.equal(atlas.atlasCount, 1);
    // resolution without texelsPerUnit only estimates the density, so width can be a bit over 512 (xatlas behaviour).
    assert.ok(atlas.width > 0 && atlas.height > 0);
    assert.deepEqual(checkMesh(s, atlas.meshes[0]), []);
});

test('sphere, Uint32 indices', () => {
    const s = sphere(32, 16, Uint32Array);
    const atlas = unwrap([s], {}, {resolution: 512});
    assert.deepEqual(checkMesh(s, atlas.meshes[0]), []);
});

test('normals and input uvs are remapped', () => {
    const s = sphere(16, 8);
    const atlas = unwrap([s], {}, {}, {useNormals: true, useCoords: true});
    const m = atlas.meshes[0];
    for (let i = 0; i < m.vertexCount; i++) {
        const o = m.oldIndexes[i];
        assert.equal(m.vertex.normals[i * 3 + 1], s.normals[o * 3 + 1]);
        assert.equal(m.vertex.coords[i * 2], s.coords[o * 2]);
    }
});

test('two meshes in one atlas', () => {
    const a = sphere(16, 8), b = grid(8);
    const atlas = unwrap([a, b], {}, {resolution: 256});
    assert.equal(atlas.meshes.length, 2);
    assert.equal(atlas.meshes[0].mesh, 'm0');
    assert.equal(atlas.meshes[1].mesh, 'm1');
    assert.deepEqual(checkMesh(a, atlas.meshes[0]), []);
    assert.deepEqual(checkMesh(b, atlas.meshes[1]), []);
});

test('more than 65535 input vertices (Uint32 indices)', () => {
    const g = grid(300); // 90601 vertices
    assert.ok(g.vertices.length / 3 > 65535);
    const atlas = unwrap([g], {}, {resolution: 1024});
    assert.deepEqual(checkMesh(g, atlas.meshes[0]), []);
});

test('more than 65535 output vertices from a Uint16 mesh', () => {
    // A zig-zag folded grid just under the Uint16 limit: every fold is a chart seam, so the output has ~2x the vertices.
    const g = grid(250, Uint16Array); // 63001 vertices
    for (let i = 0; i < g.vertices.length / 3; i++) {
        const x = Math.round(g.vertices[i * 3] * 250), y = Math.round(g.vertices[i * 3 + 1] * 250);
        g.vertices[i * 3 + 2] = ((x + y) % 2) * 0.01;
    }
    assert.ok(g.vertices.length / 3 <= 65535);
    const atlas = unwrap([g], {}, {resolution: 2048});
    const m = atlas.meshes[0];
    assert.ok(m.vertexCount > 65535, `need > 65535 output vertices for this test, got ${m.vertexCount}`);
    assert.deepEqual(checkMesh(g, m), []);
});

test('multiple atlases: subMeshes partition the index buffer', () => {
    const meshes = [];
    for (let i = 0; i < 4; i++) meshes.push(sphere(24, 12));
    const atlas = unwrap(meshes, {}, {resolution: 64, padding: 1, texelsPerUnit: 40});
    assert.ok(atlas.atlasCount > 1, `expected > 1 atlas, got ${atlas.atlasCount}`);
    atlas.meshes.forEach((m, i) => {
        assert.deepEqual(checkMesh(meshes[i], m), [], 'mesh ' + i);
        assert.deepEqual(checkSubMeshes(m, atlas.atlasCount), [], 'subMeshes of mesh ' + i);
    });
});

test('scale option scales positions before unwrapping, output positions are unscaled', () => {
    const g = grid(4);
    api.createAtlas();
    api.addMesh(g.indexes, g.vertices, null, null, 'g', false, false, [2, 2, 2]);
    const atlas = api.generateAtlas({}, {texelsPerUnit: 8});
    api.destroyAtlas();
    assert.deepEqual(checkMesh(g, atlas.meshes[0]), []);
});

test('repeated atlases do not grow memory without bound', () => {
    const s = sphere(32, 16);
    for (let i = 0; i < 3; i++) unwrap([s]);
    const before = api.xatlas.HEAPU8.length;
    for (let i = 0; i < 30; i++) unwrap([s]);
    assert.equal(api.xatlas.HEAPU8.length, before);
});

test('generateAtlas before createAtlas throws', () => {
    assert.throws(() => api.generateAtlas({}, {}));
});

test('errors are Error objects with a message', () => {
    assert.throws(() => api.generateAtlas({}, {}), {name: 'Error', message: /createAtlas/});
    api.createAtlas();
    try {
        assert.throws(() => api.generateAtlas({}, {}), {name: 'Error', message: /addMesh/});
    } finally { api.destroyAtlas(); }
});

test('createAtlas twice without destroyAtlas: mesh ids start again', () => {
    const s = sphere(16, 8);
    api.createAtlas();
    api.addMesh(s.indexes, s.vertices, null, null, 'first');
    api.createAtlas(); // drops the first atlas
    api.addMesh(s.indexes, s.vertices, null, null, 'second');
    const atlas = api.generateAtlas({}, {});
    api.destroyAtlas();
    assert.equal(atlas.meshCount, 1);
    assert.equal(atlas.meshes.length, 1);
    assert.equal(atlas.meshes[0].mesh, 'second');
    assert.deepEqual(checkMesh(s, atlas.meshes[0]), []);
});

test('a mesh xatlas refuses does not shift the ids of the next meshes', () => {
    const bad = grid(2), good = sphere(16, 8);
    bad.indexes[0] = 1000; // IndexOutOfRange
    api.createAtlas();
    try {
        assert.equal(api.addMesh(bad.indexes, bad.vertices, null, null, 'bad'), null);
        assert.ok(api.addMesh(good.indexes, good.vertices, null, null, 'good'));
        const atlas = api.generateAtlas({}, {});
        assert.equal(atlas.meshCount, 1);
        assert.equal(atlas.meshes[0].mesh, 'good');
        assert.deepEqual(checkMesh(good, atlas.meshes[0]), []);
    } finally { api.destroyAtlas(); }
});

test('default options are the ones of the wasm module, also before it is loaded', async () => {
    assert.deepEqual(api.defaultChartOptions(), api.xatlas.defaultChartOptions());
    assert.deepEqual(api.defaultPackOptions(), api.xatlas.defaultPackOptions());
    const XAtlas = await loadApiClass();
    const notLoaded = {loaded: false};
    assert.deepEqual(XAtlas.prototype.defaultChartOptions.call(notLoaded), api.xatlas.defaultChartOptions());
    assert.deepEqual(XAtlas.prototype.defaultPackOptions.call(notLoaded), api.xatlas.defaultPackOptions());
});

test('two instances loading at the same time both call their onLoad', async () => {
    const XAtlas = await loadApiClass();
    const locate = (p) => path.join(distNode, p);
    const load = () => new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('onLoad not called')), 5000);
        const a = new XAtlas(() => { clearTimeout(t); resolve(a); }, locate);
    });
    const [a, b] = await Promise.all([load(), load()]);
    assert.ok(a.loaded && b.loaded && a !== b);
});

test('onError is called when the wasm cannot be loaded', async () => {
    const XAtlas = await loadApiClass();
    const err = await new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('onError not called')), 5000);
        new XAtlas(() => reject(new Error('loaded')), () => '/does/not/exist/xatlas.wasm', undefined, (e) => { clearTimeout(t); resolve(e); });
    });
    assert.ok(err);
});

test('getAtlas twice with several atlases: same index and faceIndexes', () => {
    const meshes = [];
    for (let i = 0; i < 4; i++) meshes.push(sphere(24, 12));
    api.createAtlas();
    meshes.forEach((m, i) => api.addMesh(m.indexes, m.vertices, null, null, 'm' + i));
    const a = api.generateAtlas({}, {resolution: 64, padding: 1, texelsPerUnit: 40});
    const b = api.getAtlas();
    api.destroyAtlas();
    assert.ok(a.atlasCount > 1);
    a.meshes.forEach((m, i) => {
        assert.deepEqual([...b.meshes[i].faceIndexes], [...m.faceIndexes], 'faceIndexes of mesh ' + i);
        assert.deepEqual([...b.meshes[i].index], [...m.index], 'index of mesh ' + i);
        assert.deepEqual(checkMesh(meshes[i], b.meshes[i]), []);
    });
});

test('getAtlas before generateAtlas throws', () => {
    const s = sphere(8, 4);
    api.createAtlas();
    api.addMesh(s.indexes, s.vertices);
    assert.throws(() => api.getAtlas(), /generate/i);
    api.generateAtlas();
    api.addMesh(s.indexes, s.vertices); // added after generating: the atlas is stale
    assert.throws(() => api.getAtlas(), /generate/i);
    api.destroyAtlas();
});
