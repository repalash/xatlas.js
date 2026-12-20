// Test helpers: geometry generators and invariant checks for xatlas output.
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// XATLAS_DIST_NODE lets the same tests run against another build, e.g. a published npm tarball.
export const distNode = process.env.XATLAS_DIST_NODE || path.join(root, 'dist', 'node');

/** The API class bound to the node build. */
export async function loadApiClass() {
    const createXAtlasModule = require(path.join(distNode, 'xatlas.js'));
    const {Api} = await import(path.join(distNode, 'api.mjs'));
    return Api(createXAtlasModule);
}

/** Loads the node build in this thread (no worker) and resolves with an API instance. */
export async function loadApi() {
    const XAtlas = await loadApiClass();
    return await new Promise((resolve) => {
        const api = new XAtlas(() => resolve(api), (p, dir) => path.join(distNode, p));
    });
}

/** Regular grid in the XY plane, (n+1)^2 vertices, 2*n^2 triangles. */
export function grid(n, IndexArray = Uint32Array, size = 1) {
    const vertices = new Float32Array((n + 1) * (n + 1) * 3);
    const normals = new Float32Array((n + 1) * (n + 1) * 3);
    const coords = new Float32Array((n + 1) * (n + 1) * 2);
    for (let y = 0, k = 0; y <= n; y++) for (let x = 0; x <= n; x++, k++) {
        vertices[k * 3] = x / n * size;
        vertices[k * 3 + 1] = y / n * size;
        normals[k * 3 + 2] = 1;
        coords[k * 2] = x / n;
        coords[k * 2 + 1] = y / n;
    }
    const indexes = new IndexArray(n * n * 6);
    for (let y = 0, k = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const a = y * (n + 1) + x, b = a + 1, c = a + n + 1, d = c + 1;
        indexes[k++] = a; indexes[k++] = b; indexes[k++] = d;
        indexes[k++] = a; indexes[k++] = d; indexes[k++] = c;
    }
    return {vertices, normals, coords, indexes};
}

/** UV sphere, (w+1)*(h+1) vertices. */
export function sphere(w = 32, h = 16, IndexArray = Uint16Array, r = 1) {
    const v = [], nr = [], uv = [], idx = [];
    for (let y = 0; y <= h; y++) for (let x = 0; x <= w; x++) {
        const u = x / w, t = y / h;
        const px = -r * Math.cos(u * 2 * Math.PI) * Math.sin(t * Math.PI);
        const py = r * Math.cos(t * Math.PI);
        const pz = r * Math.sin(u * 2 * Math.PI) * Math.sin(t * Math.PI);
        v.push(px, py, pz); nr.push(px / r, py / r, pz / r); uv.push(u, 1 - t);
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const a = y * (w + 1) + x + 1, b = y * (w + 1) + x, c = (y + 1) * (w + 1) + x, d = (y + 1) * (w + 1) + x + 1;
        if (y !== 0) idx.push(a, b, d);
        if (y !== h - 1) idx.push(b, c, d);
    }
    return {vertices: new Float32Array(v), normals: new Float32Array(nr), coords: new Float32Array(uv), indexes: new IndexArray(idx)};
}

/** Checks the invariants every unwrapped mesh must hold. Returns a list of failures (empty = ok). */
export function checkMesh(input, out, {scale = 1} = {}) {
    const fails = [];
    const {index, vertex, oldIndexes, vertexCount} = out;
    if (index.length !== input.indexes.length) fails.push(`index count ${index.length} != ${input.indexes.length}`);
    if (oldIndexes.length !== vertexCount) fails.push(`oldIndexes length ${oldIndexes.length} != vertexCount ${vertexCount}`);
    const inVerts = input.vertices.length / 3;
    let maxIndex = 0, badOld = 0, badPos = 0, badUv = 0, badTri = 0;
    for (let i = 0; i < index.length; i++) maxIndex = Math.max(maxIndex, index[i]);
    if (maxIndex >= vertexCount) fails.push(`index ${maxIndex} >= vertexCount ${vertexCount}`);
    for (let i = 0; i < vertexCount; i++) {
        const o = oldIndexes[i];
        if (o >= inVerts) { badOld++; continue; }
        for (let c = 0; c < 3; c++) if (vertex.vertices[i * 3 + c] !== input.vertices[o * 3 + c]) { badPos++; break; }
        const u = vertex.coords1[i * 2], v = vertex.coords1[i * 2 + 1];
        if (!(u >= 0 && u <= 1 && v >= 0 && v <= 1)) badUv++;
    }
    // Each output triangle must reference the same original vertices as the input triangle (same order of faces).
    // Compare as sets of original vertex ids to allow xatlas to rotate the corners.
    const triKey = (a, b, c) => [a, b, c].sort((x, y) => x - y).join(',');
    const inTris = new Map();
    for (let t = 0; t < input.indexes.length; t += 3) {
        const k = triKey(input.indexes[t], input.indexes[t + 1], input.indexes[t + 2]);
        inTris.set(k, (inTris.get(k) || 0) + 1);
    }
    let badFace = 0;
    for (let t = 0; t < index.length; t += 3) {
        const k = triKey(oldIndexes[index[t]], oldIndexes[index[t + 1]], oldIndexes[index[t + 2]]);
        const n = inTris.get(k);
        if (!n) badTri++; else inTris.set(k, n - 1);
        // faceIndexes: output triangle t / 3 is input face faceIndexes[t / 3].
        const f = out.faceIndexes[t / 3];
        if (k !== triKey(input.indexes[f * 3], input.indexes[f * 3 + 1], input.indexes[f * 3 + 2])) badFace++;
    }
    if (out.faceIndexes.length !== index.length / 3) fails.push(`faceIndexes length ${out.faceIndexes.length}`);
    if (badFace) fails.push(`${badFace} triangles not equal to input face faceIndexes[t]`);
    if (badOld) fails.push(`${badOld} oldIndexes out of range`);
    if (badPos) fails.push(`${badPos} vertices not equal to input[oldIndex]`);
    if (badUv) fails.push(`${badUv} uvs outside [0,1]`);
    if (badTri) fails.push(`${badTri} output triangles not in input`);
    return fails;
}

/** Checks that subMeshes partition the index buffer and that each range has one atlas index. */
export function checkSubMeshes(out, atlasCount, atlasIndexOfVertex) {
    const fails = [];
    const subs = out.subMeshes;
    if (atlasCount <= 1) {
        if (subs.length) fails.push(`subMeshes present with atlasCount ${atlasCount}`);
        return fails;
    }
    let pos = 0, lastAtlas = -1;
    for (const s of subs) {
        if (s.atlasIndex <= lastAtlas) fails.push(`subMesh atlasIndex ${s.atlasIndex} not increasing`);
        if (s.atlasIndex >= atlasCount) fails.push(`subMesh atlasIndex ${s.atlasIndex} >= atlasCount`);
        lastAtlas = s.atlasIndex;
        if (s.start !== pos) fails.push(`subMesh start ${s.start} != expected ${pos}`);
        if (s.count % 3) fails.push(`subMesh count ${s.count} not a multiple of 3`);
        pos = s.start + s.count;
        if (atlasIndexOfVertex) for (let i = s.start; i < s.start + s.count; i++) {
            const a = atlasIndexOfVertex(out.index[i]);
            if (a !== s.atlasIndex) { fails.push(`index ${i} atlas ${a} in subMesh of atlas ${s.atlasIndex}`); break; }
        }
    }
    if (pos !== out.index.length) fails.push(`subMeshes cover ${pos} of ${out.index.length} indices`);
    return fails;
}
