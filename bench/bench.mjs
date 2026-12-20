// Benchmark of the node build, used directly (no worker), or with --worker through dist/node/worker.mjs and comlink
// (each step then includes the message to the worker and the transfer of its arguments and result).
// npm run bench -- [--dist dist/node] [--runs 5] [--worker] [--out file.json] [--compare file.json] [--only name,name]
// Times are medians of --runs runs after one warm-up run. Output hashes (sha256 of every returned array)
// are printed, saved with --out, and checked against a saved file with --compare (exit 1 on a difference).
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {grid, sphere} from '../test/helpers.mjs';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const args = process.argv.slice(2);
const arg = (name, def) => {
    const i = args.indexOf('--' + name);
    return i >= 0 ? args[i + 1] : def;
};
const distNode = path.resolve(arg('dist', path.join(root, 'dist', 'node')));
const runs = +arg('runs', 5);
const only = arg('only', '') ? arg('only').split(',') : null;

const median = (a) => {
    const s = [...a].sort((x, y) => x - y);
    return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const now = () => performance.now();

/** Torus knot like three.js TorusKnotGeometry (p=2, q=3), (t+1)*(r+1) vertices. */
function torusKnot(t = 256, r = 32, R = 1, tube = 0.3) {
    const v = [], nr = [], uv = [], idx = [];
    const pos = (u, out) => {
        const cu = Math.cos(u), su = Math.sin(u), q = 3 / 2 * u, c = Math.cos(q);
        out[0] = R * (2 + c) * 0.5 * cu; out[1] = R * (2 + c) * su * 0.5; out[2] = R * Math.sin(q) * 0.5;
    };
    const P1 = [0, 0, 0], P2 = [0, 0, 0];
    for (let i = 0; i <= t; i++) {
        const u = i / t * 2 * Math.PI * 2;
        pos(u, P1); pos(u + 0.01, P2);
        const T = [P2[0] - P1[0], P2[1] - P1[1], P2[2] - P1[2]], N = [P2[0] + P1[0], P2[1] + P1[1], P2[2] + P1[2]];
        const B = [T[1] * N[2] - T[2] * N[1], T[2] * N[0] - T[0] * N[2], T[0] * N[1] - T[1] * N[0]];
        const N2 = [B[1] * T[2] - B[2] * T[1], B[2] * T[0] - B[0] * T[2], B[0] * T[1] - B[1] * T[0]];
        const nb = Math.hypot(...B), nn = Math.hypot(...N2);
        for (let j = 0; j <= r; j++) {
            const a = j / r * Math.PI * 2, cx = -tube * Math.cos(a), cy = tube * Math.sin(a);
            const x = P1[0] + (cx * N2[0] / nn + cy * B[0] / nb), y = P1[1] + (cx * N2[1] / nn + cy * B[1] / nb), z = P1[2] + (cx * N2[2] / nn + cy * B[2] / nb);
            v.push(x, y, z);
            const n = [x - P1[0], y - P1[1], z - P1[2]], l = Math.hypot(...n);
            nr.push(n[0] / l, n[1] / l, n[2] / l);
            uv.push(i / t, j / r);
        }
    }
    for (let j = 1; j <= t; j++) for (let i = 1; i <= r; i++) {
        const a = (r + 1) * (j - 1) + (i - 1), b = (r + 1) * j + (i - 1), c = (r + 1) * j + i, d = (r + 1) * (j - 1) + i;
        idx.push(a, b, d, b, c, d);
    }
    const n = v.length / 3;
    return {vertices: new Float32Array(v), normals: new Float32Array(nr), coords: new Float32Array(uv), indexes: n > 65535 ? new Uint32Array(idx) : new Uint16Array(idx)};
}

// name -> {meshes, chart, pack, useNormals, useCoords}
const cases = {
    'sphere-561v': () => ({meshes: [sphere(32, 16)], pack: {resolution: 1024, padding: 2}}),
    'torusknot-8.5kv': () => ({meshes: [torusKnot(256, 32)], pack: {resolution: 1024, padding: 2}}),
    'sphere-12kv': () => ({meshes: [sphere(128, 96)], pack: {resolution: 1024, padding: 2}}),
    'sphere-101kv-u32': () => ({meshes: [sphere(400, 250, Uint32Array)], pack: {resolution: 2048, padding: 2}}),
    'grid-90kv-u32': () => ({meshes: [grid(300)], pack: {resolution: 2048, padding: 2}}),
    'mixed-10-normals-uvs': () => ({
        meshes: Array.from({length: 10}, (_, i) => i % 2 ? sphere(48 + i * 4, 24 + i * 2) : torusKnot(128 + i * 8, 16)),
        pack: {resolution: 2048, padding: 2}, useNormals: true, useCoords: true,
    }),
    'sphere-scaled': () => ({meshes: [sphere(48, 24)], pack: {resolution: 512, padding: 2}, scale: [2, 3, 0.5]}),
    'multi-atlas-4': () => ({meshes: Array.from({length: 4}, () => sphere(24, 12)), pack: {resolution: 64, padding: 1, texelsPerUnit: 40}}),
};

function hashResult(atlas) {
    const h = createHash('sha256');
    h.update(JSON.stringify([atlas.width, atlas.height, atlas.atlasCount, atlas.meshCount, atlas.texelsPerUnit]));
    const arr = (name, a) => {
        if (a == null) { h.update(name + ':null'); return; }
        h.update(`${name}:${a.constructor.name}:${a.length}:`);
        h.update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
    };
    for (const m of atlas.meshes) {
        h.update(JSON.stringify([m.mesh, m.vertexCount, m.subMeshes]));
        arr('index', m.index); arr('oldIndexes', m.oldIndexes); arr('faceIndexes', m.faceIndexes);
        arr('vertices', m.vertex.vertices); arr('normals', m.vertex.normals);
        arr('coords', m.vertex.coords); arr('coords1', m.vertex.coords1);
    }
    return h.digest('hex');
}

async function loadApi() {
    const createXAtlasModule = require(path.join(distNode, 'xatlas.js'));
    const {Api} = await import(path.join(distNode, 'api.mjs'));
    const XAtlas = Api(createXAtlasModule);
    return await new Promise((resolve) => {
        const api = new XAtlas(() => resolve(api), (p) => path.join(distNode, p));
    });
}

let workerThread = null;
async function loadWorkerApi() {
    const {wrap, proxy} = require('comlink');
    const nodeEndpoint = require('comlink/dist/umd/node-adapter.js');
    const {Worker} = await import('node:worker_threads');
    const worker = new Worker(path.join(distNode, 'worker.mjs'));
    let remote;
    await new Promise((resolve) => {
        new (wrap(nodeEndpoint(worker)))(proxy(resolve), proxy((p) => path.join(distNode, p))).then(r => { remote = r; });
    });
    while (!remote || !(await remote.loaded)) await new Promise(r => setTimeout(r, 1));
    workerThread = worker;
    return remote;
}

// Works with the API and with the comlink proxy of the worker (await on a plain value is a no-op).
async function runCase(api, c) {
    const t0 = now();
    await api.createAtlas();
    for (let i = 0; i < c.meshes.length; i++) {
        const m = c.meshes[i];
        if (!await api.addMesh(m.indexes, m.vertices, m.normals, m.coords, 'm' + i, !!c.useNormals, !!c.useCoords, c.scale || 1)) throw new Error('addMesh');
    }
    const t1 = now();
    await api.generateAtlas(c.chart || {}, c.pack || {}, false);
    const t2 = now();
    const atlas = await api.getAtlas();
    const t3 = now();
    await api.destroyAtlas();
    return {times: {addMesh: t1 - t0, generate: t2 - t1, getAtlas: t3 - t2, total: t3 - t0}, atlas};
}

const fileSize = (f) => fs.existsSync(f) ? fs.statSync(f).size : null;
const gzSize = (f) => fs.existsSync(f) ? gzipSync(fs.readFileSync(f), {level: 9}).length : null;
const webDist = path.resolve(distNode, '..');
const sizes = {};
for (const f of ['xatlas.wasm', 'xatlas.js']) sizes['web/' + f] = {bytes: fileSize(path.join(webDist, f)), gzip: gzSize(path.join(webDist, f))};
for (const f of ['xatlas.wasm', 'xatlas.js', 'api.mjs']) sizes['node/' + f] = {bytes: fileSize(path.join(distNode, f)), gzip: gzSize(path.join(distNode, f))};

const result = {dist: distNode, worker: args.includes('--worker'), runs, sizes, load: null, cases: {}};

// Load: a new node process each time (V8 caches compiled wasm inside a process), timed from before the
// require of xatlas.js to the onLoad callback.
const loadScript = `
const t0 = performance.now();
const {createRequire} = await import('node:module');
const path = await import('node:path');
const require = createRequire(${JSON.stringify(distNode + '/')});
const createXAtlasModule = require(${JSON.stringify(path.join(distNode, 'xatlas.js'))});
const {Api} = await import(${JSON.stringify(path.join(distNode, 'api.mjs'))});
const XAtlas = Api(createXAtlasModule);
await new Promise((resolve) => new XAtlas(resolve, (p) => path.join(${JSON.stringify(distNode)}, p)));
console.log(performance.now() - t0);`;
const loadTimes = [];
for (let i = 0; i <= runs; i++) {
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', loadScript], {encoding: 'utf8'});
    if (r.status !== 0) throw new Error('load failed: ' + r.stderr);
    if (i > 0) loadTimes.push(+r.stdout.trim());
}
const useWorker = args.includes('--worker');
const api = useWorker ? await loadWorkerApi() : await loadApi();
result.load = median(loadTimes);

console.log(`dist: ${distNode}${useWorker ? ' through worker.mjs' : ''}, runs: ${runs} (+1 warm-up), medians in ms`);
console.log('sizes:', Object.entries(sizes).map(([k, v]) => `${k} ${v.bytes} (gz ${v.gzip})`).join(', '));
console.log(`load: ${result.load.toFixed(1)}`);
console.log(['case', 'verts', 'addMesh', 'generate', 'getAtlas', 'total', 'hash'].join('\t'));
for (const [name, make] of Object.entries(cases)) {
    if (only && !only.includes(name)) continue;
    const c = make();
    const verts = c.meshes.reduce((s, m) => s + m.vertices.length / 3, 0);
    const all = [];
    let hash = null;
    for (let i = 0; i <= runs; i++) {
        const {times, atlas} = await runCase(api, c);
        const h = hashResult(atlas);
        if (hash && h !== hash) throw new Error(`${name}: output differs between runs`);
        hash = h;
        if (i > 0) all.push(times);
    }
    const med = {};
    for (const k of Object.keys(all[0])) med[k] = median(all.map(t => t[k]));
    result.cases[name] = {verts, ...med, hash};
    console.log([name, verts, med.addMesh.toFixed(2), med.generate.toFixed(1), med.getAtlas.toFixed(2), med.total.toFixed(1), hash.slice(0, 16)].join('\t'));
}

if (workerThread) await workerThread.terminate();
if (arg('out')) fs.writeFileSync(arg('out'), JSON.stringify(result, null, 2));
if (arg('compare')) {
    const ref = JSON.parse(fs.readFileSync(arg('compare'), 'utf8'));
    let bad = 0;
    for (const [name, r] of Object.entries(result.cases)) {
        const o = ref.cases[name];
        if (!o) continue;
        const same = o.hash === r.hash;
        if (!same) bad++;
        const pct = (k) => `${k} ${o[k].toFixed(1)} -> ${r[k].toFixed(1)} (${((r[k] / o[k] - 1) * 100).toFixed(0)}%)`;
        console.log(`${same ? 'same output' : 'OUTPUT DIFFERS'}  ${name}: ${['addMesh', 'generate', 'getAtlas', 'total'].map(pct).join(', ')}`);
    }
    console.log(`load ${ref.load.toFixed(1)} -> ${result.load.toFixed(1)}`);
    if (bad) { console.log(`${bad} case(s) with different output`); process.exitCode = 1; }
}
