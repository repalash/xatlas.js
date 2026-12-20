/**
 * The ArrayBuffers of the arrays in a getAtlas/generateAtlas result, each once. A worker can transfer them
 * (comlink transfer()) instead of copying: every array in the result has its own buffer.
 * @param atlas {{meshes?: any[]}}
 * @return {ArrayBuffer[]}
 */
export function atlasTransferables(atlas) {
    const buffers = new Set();
    for (const m of (atlas && atlas.meshes) || []) {
        for (const a of [m.index, m.oldIndexes, m.faceIndexes, m.vertex.vertices, m.vertex.normals, m.vertex.coords, m.vertex.coords1]) {
            if (a && a.buffer instanceof ArrayBuffer) buffers.add(a.buffer);
        }
    }
    return [...buffers];
}

// Names of xatlas::AddMeshError values (5: no mesh was created before addMesh).
const addMeshErrors = ['Success', 'Error', 'IndexOutOfRange', 'InvalidFaceVertexCount', 'InvalidIndexCount', 'NoMeshCreated'];

/**
 * Makes the API class for an emscripten module factory.
 * @param createXAtlasModule {Function} - the emscripten MODULARIZE factory
 * @param defaultLocateFile {Function} - locateFile used when the constructor gets none
 */
export const Api = (createXAtlasModule, defaultLocateFile)=>{
    // onLoad of each instance. Not a field: through comlink a field would be read by the other side.
    const _onLoads = new WeakMap();
    return class XatlasApi {

        /**
         * @param onLoad {Function}
         * @param locateFile {Function} - returns the path of xatlas.wasm; default: the build's default (dist/xatlas.mjs and the node build: next to the script)
         * @param onAtlasProgress {Function} - called on progress update with mode {ProgressCategory} and counter
         * @param onError {Function} - called with the error if the wasm module cannot be loaded (without it the error is an unhandled rejection)
         */
        constructor(onLoad, locateFile, onAtlasProgress, onError) {
            this.xatlas = null;
            this.loaded = false;
            _onLoads.set(this, onLoad || (()=>{}));
            this.atlasCreated = false;
            this.atlasGenerated = false; // the meshes added so far are charted and packed
            /**
             * @type {{meshId: number, vertices: Float32Array, normals: Float32Array|null, coords: Float32Array|null, meshObj: any}[]}
             */
            this.meshes = [];
            let params = {};
            if (onAtlasProgress) params = {...params, onAtlasProgress};
            const failed = (e)=>{
                if (onError) onError(e);
                else throw e;
            }
            const ctor = (loc)=>{
                params = {...params, locateFile: ((path, dir)=> ( (loc && path === "xatlas.wasm") ? loc : dir+path) ) };
                return createXAtlasModule(params).then(m=>{this.moduleLoaded(m)});
            }
            locateFile = locateFile || defaultLocateFile;
            if (locateFile) {
                const pp = locateFile("xatlas.wasm", "") // separately because it can return a promise
                if (pp&&pp.then) pp.then(ctor).catch(failed);
                else ctor(pp).catch(failed);
            }else ctor().catch(failed)
        }

        moduleLoaded(mod){
            this.xatlas = mod;
            this.loaded = true;
            const onLoad = _onLoads.get(this);
            if(onLoad) onLoad();
        }

        /**
         * Starts a new atlas. An atlas that was not destroyed is destroyed first.
         */
        createAtlas(){
            if(!this.loaded) throw new Error("xatlas: module not loaded yet, wait for onLoad");
            this.xatlas.createAtlas();
            this.meshes = [];
            this.atlasCreated = true;
            this.atlasGenerated = false;
        }

        /**
         *
         * @param indexes {Uint16Array|Uint32Array|ArrayLike<number>} - Uint16Array is copied as 16-bit, anything else as 32-bit indices
         * @param vertices {Float32Array}
         * @param normals {Float32Array}
         * @param coords {Float32Array}
         * @param meshObj {any} - identifier for the mesh (uuid)
         * @param useNormals {boolean}
         * @param useCoords {boolean}
         * @param scale {number|[number, number, number]}
         * @return {null | {indexes: (Uint16Array | Uint32Array | null), vertices: Float32Array, normals: (Float32Array | null), meshId: number, coords: (Float32Array | null), meshObj: any}}
         */
        addMesh(indexes, vertices, normals=null, coords=null, meshObj=undefined, useNormals = false, useCoords = false, scale =1){
            if(!this.loaded || !this.atlasCreated) throw new Error("xatlas: call createAtlas before addMesh");
            const useNormalsData = normals != null && useNormals, useCoordsData = coords != null && useCoords
            // Uint16Array stays 16 bit; anything else goes in as 32 bit, so meshes with more than 65535 vertices work.
            const is16 = indexes instanceof Uint16Array
            const meshDesc = is16 ?
                this.xatlas.createMesh(vertices.length / 3, indexes.length, useNormalsData, useCoordsData) :
                this.xatlas.createMesh32(vertices.length / 3, indexes.length, useNormalsData, useCoordsData)
            if (is16) this.xatlas.HEAPU16.set(indexes, meshDesc.indexOffset / 2)
            else this.xatlas.HEAPU32.set(indexes, meshDesc.indexOffset / 4)

            // Positions go straight to the wasm heap (no temporary copy). Scaled values are rounded to float32
            // before the multiply, as when they were copied to a Float32Array first.
            const positionStart = meshDesc.positionOffset / 4
            if(scale===1) this.xatlas.HEAPF32.set(vertices, positionStart);
            else {
                if(typeof scale === "number") scale = [scale, scale, scale]
                const heap = this.xatlas.HEAPF32, s0 = scale[0], s1 = scale[1], s2 = scale[2]
                for (let i = 0, l = vertices.length; i < l; i+=3) {
                    heap[positionStart + i] = Math.fround(vertices[i]) * s0;
                    heap[positionStart + i + 1] = Math.fround(vertices[i + 1]) * s1;
                    heap[positionStart + i + 2] = Math.fround(vertices[i + 2]) * s2;
                }
            }
            if(useNormalsData) this.xatlas.HEAPF32.set(normals, meshDesc.normalOffset/4);
            if(useCoordsData) this.xatlas.HEAPF32.set(coords, meshDesc.uvOffset/4);
            const addMeshRes = this.xatlas.addMesh()
            // this.xatlas._free(meshDesc.indexOffset); // should be done on c++ side
            // this.xatlas._free(meshDesc.positionOffset);
            if(addMeshRes !== 0) {
                console.error("xatlas: could not add mesh " + (meshObj ?? '') + ": " + (addMeshErrors[addMeshRes] || addMeshRes));
                return null;
            }
            const ret = {
                meshId: meshDesc.meshId,
                meshObj: meshObj,
                vertices: vertices,
                normals: normals || null,
                indexes: indexes || null,
                coords: coords || null,
            }
            this.meshes.push(ret);
            this.atlasGenerated = false; // a mesh added after generateAtlas is not in the atlas yet
            return ret;
        }

        /**
         * @param vertexCount
         * @param indexCount
         * @param normals
         * @param coords
         * @return {{meshId: number, indexOffset: number, positionOffset: number, normalOffset: number, uvOffset: number, meshObj: any}}
         */
        createMesh(vertexCount, indexCount, normals, coords){
            return this.xatlas.createMesh(vertexCount, indexCount, normals, coords);
        }

        // createUvMesh(vertexCount, indexCount){
        //     return this.xatlas.createUvMesh(vertexCount, indexCount);
        // }

        /**
         * Result in coords1, input coords in coords
         * @param chartOptions {{maxIterations: number, straightnessWeight: number, textureSeamWeight: number, maxChartArea: number, normalDeviationWeight: number, roundnessWeight: number, maxCost: number, maxBoundaryLength: number, normalSeamWeight: number}}
         * @param packOptions {{maxChartSize: number, padding: number, bilinear: boolean, createImage: boolean, blockAlign: boolean, resolution: number, bruteForce: boolean, texelsPerUnit: number}}
         * @param returnMeshes {boolean} - default = true
         */
        generateAtlas(chartOptions, packOptions, returnMeshes = true){
            if(!this.loaded || !this.atlasCreated) throw new Error("xatlas: call createAtlas and addMesh before generateAtlas");
            if(this.meshes.length < 1) throw new Error("xatlas: no mesh in the atlas, call addMesh before generateAtlas");
            chartOptions = { ...this.defaultChartOptions(), ...chartOptions};
            packOptions = { ...this.defaultPackOptions(), ...packOptions };
            this.xatlas.generateAtlas(chartOptions, packOptions);
            this.atlasGenerated = true;
            if(!returnMeshes) return [];
            return this.getAtlas()
        }

        getAtlas() {
            const returnVal = []
            if(!this.loaded || !this.atlasCreated) throw new Error("xatlas: call createAtlas before getAtlas");
            if(!this.atlasGenerated) throw new Error("xatlas: call generateAtlas (after the last addMesh) before getAtlas");
            const _atlas = this.xatlas.getAtlas()
            const atlas = {
                width: _atlas.width,
                height: _atlas.height,
                atlasCount: _atlas.atlasCount,
                meshCount: _atlas.meshCount,
                // chartCount: atlas.chartCount,
                // utilization: atlas.utilization,
                // meshes: this.getMeshData
                texelsPerUnit: _atlas.texelsPerUnit,
                // image:
            }
            for (const {meshId, meshObj, vertices, normals, coords} of this.meshes) {
                const ret = this.getMeshData(meshId)
                const vCount = ret.newVertexCount;
                // Uint16 when every value fits (as before), Uint32 otherwise: the index refers to output vertices
                // (vCount) and oldIndexes to input vertices, either of which can be more than 65535.
                const IndexArray = vCount > 65536 ? Uint32Array : Uint16Array
                const OldIndexArray = vertices.length / 3 > 65536 ? Uint32Array : Uint16Array
                const index = new IndexArray(this.xatlas.HEAPU32.subarray(ret.indexOffset / 4, ret.indexOffset / 4 + ret.newIndexCount))
                const oldIndexes = new OldIndexArray(this.xatlas.HEAPU32.subarray(ret.originalIndexOffset / 4, ret.originalIndexOffset / 4 + vCount))
                const triCount = ret.newIndexCount / 3
                const faceIndexes = new (triCount > 65536 ? Uint32Array : Uint16Array)(this.xatlas.HEAPU32.subarray(ret.faceOffset / 4, ret.faceOffset / 4 + triCount))
                const xcoords = new Float32Array(this.xatlas.HEAPF32.subarray(ret.uvOffset / 4, ret.uvOffset / 4 + vCount * 2))

                const subMeshes = [];
                for (let i = 0, n=ret.subMeshes.size(); i < n; i++) {
                    subMeshes.push(ret.subMeshes.get(i));
                }
                this.xatlas.destroyMeshData(ret);
                ret.subMeshes.delete();

                const vertex = {}
                vertex.vertices = new Float32Array(vCount * 3);
                vertex.coords1 = xcoords;
                if (normals)
                    vertex.normals = new Float32Array(vCount * 3);
                if (coords)
                    vertex.coords = new Float32Array(vCount * 2);
                else vertex.coords = vertex.coords1;

                for (let i = 0, l = vCount; i < l; i++) {
                    const oldIndex = oldIndexes[i]
                    vertex.vertices[3 * i + 0] = vertices[3 * oldIndex + 0];
                    vertex.vertices[3 * i + 1] = vertices[3 * oldIndex + 1];
                    vertex.vertices[3 * i + 2] = vertices[3 * oldIndex + 2];
                    if (vertex.normals && normals) {
                        vertex.normals[3 * i + 0] = normals[3 * oldIndex + 0];
                        vertex.normals[3 * i + 1] = normals[3 * oldIndex + 1];
                        vertex.normals[3 * i + 2] = normals[3 * oldIndex + 2];
                    }
                    if (vertex.coords && coords) {
                        vertex.coords[2 * i + 0] = coords[2 * oldIndex + 0];
                        vertex.coords[2 * i + 1] = coords[2 * oldIndex + 1];
                    }
                }
                returnVal.push({
                    index: index,
                    vertex: vertex,
                    mesh: meshObj,
                    vertexCount: vCount,
                    oldIndexes: oldIndexes,
                    faceIndexes: faceIndexes, // input face (triangle) of each output triangle
                    subMeshes: subMeshes
                });
            }
            return {...atlas, meshes: returnVal};
            // return returnVal;
        }

        /**
         * xatlas::ChartOptions defaults, from the wasm module once it is loaded.
         */
        defaultChartOptions() {
            if (this.loaded) return this.xatlas.defaultChartOptions();
            return {
                fixWinding: false,
                maxBoundaryLength: 0,
                maxChartArea: 0,
                maxCost: 2,
                maxIterations: 1,
                normalDeviationWeight: 2,
                normalSeamWeight: 4,
                roundnessWeight: 0.009999999776482582,
                straightnessWeight: 6,
                textureSeamWeight: 0.5,
                useInputMeshUvs: false,
            };
        }

        /**
         * xatlas::PackOptions defaults, from the wasm module once it is loaded.
         */
        defaultPackOptions() {
            if (this.loaded) return this.xatlas.defaultPackOptions();
            return {
                bilinear: true,
                blockAlign: false,
                bruteForce: false,
                createImage: false,
                maxChartSize: 0,
                padding: 0,
                resolution: 0,
                rotateCharts: true,
                rotateChartsToAxis: true,
                texelsPerUnit: 0
            };
        }

        setProgressLogging(flag){
            this.xatlas.setProgressLogging(flag);
        }

        /**
         * @param meshId
         * @return {{newVertexCount: number, newIndexCount: number, indexOffset: number, originalIndexOffset: number, uvOffset: number, faceOffset: number, subMeshes: any}}
         */
        getMeshData(meshId){
            return this.xatlas.getMeshData(meshId);
        }

        /**
         * @param data {{newVertexCount: number, newIndexCount: number, indexOffset: number, originalIndexOffset: number, uvOffset: number, faceOffset: number, subMeshes: any}}
         * @return {*}
         */
        destroyMeshData(data){
            this.xatlas.destroyMeshData(data);
        }

        destroyAtlas(){
            if(!this.loaded) return;
            this.atlasCreated = false;
            this.atlasGenerated = false;
            this.xatlas.destroyAtlas();
            this.meshes = [];
            this.xatlas.doLeakCheck();
        }

    }
};
