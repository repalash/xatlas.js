// Type definitions for xatlasjs.
// The same API is exported by 'xatlasjs' (browsers and bundlers: dist/xatlas.mjs, node: dist/node/index.mjs)
// and 'xatlasjs/node'. The worker scripts (dist/xatlas.js, dist/node/worker.mjs) expose the XAtlasAPI class
// with comlink: `wrap<typeof XAtlasAPI>(worker)` gives a Remote<typeof XAtlasAPI>.

/** xatlas::ProgressCategory: 0 AddMesh, 1 ComputeCharts, 2 PackCharts, 3 BuildOutputMeshes. */
export type ProgressCategory = 0 | 1 | 2 | 3;

/** xatlas::ChartOptions. Missing fields get the xatlas defaults. */
export interface ChartOptions {
    /** Don't grow charts to be larger than this. 0 means no limit. */
    maxChartArea?: number;
    /** Don't grow charts to have a longer boundary than this. 0 means no limit. */
    maxBoundaryLength?: number;
    /** Angle between face and average chart normal. */
    normalDeviationWeight?: number;
    roundnessWeight?: number;
    straightnessWeight?: number;
    /** If > 1000, normal seams are fully respected. */
    normalSeamWeight?: number;
    textureSeamWeight?: number;
    /** If total of all metrics * weights > maxCost, don't grow chart. Lower values result in more charts. */
    maxCost?: number;
    /** Number of iterations of the chart growing and seeding phases. */
    maxIterations?: number;
    /** Use the input uvs (coords) for charts. */
    useInputMeshUvs?: boolean;
    /** Enforce consistent texture coordinate winding. */
    fixWinding?: boolean;
}

/** xatlas::PackOptions. Missing fields get the xatlas defaults. */
export interface PackOptions {
    /** Charts larger than this are scaled down. 0 means no limit. */
    maxChartSize?: number;
    /** Number of pixels to pad charts with. */
    padding?: number;
    /** Unit to texel scale. 0 estimates it from resolution (or uses a default). */
    texelsPerUnit?: number;
    /** Atlas width and height. 0: one atlas sized to fit. Alone, it only guides the density, so the atlas can come out larger or smaller; with texelsPerUnit > 0 too, the size is exact and charts that do not fit go to more atlases. */
    resolution?: number;
    /** Leave space around charts for texels that would be sampled by bilinear filtering. */
    bilinear?: boolean;
    /** Align charts to 4x4 blocks. */
    blockAlign?: boolean;
    /** Slower, but gives the best result. */
    bruteForce?: boolean;
    /** Create Atlas::image. */
    createImage?: boolean;
    /** Rotate charts to the axis of their convex hull. */
    rotateChartsToAxis?: boolean;
    /** Rotate charts to improve packing. */
    rotateCharts?: boolean;
}

export type IndexArray = Uint16Array | Uint32Array;

/** A range of the index buffer in one atlas (only when there is more than one atlas). In indices. */
export interface SubMesh {
    start: number;
    count: number;
    /** -1 for faces xatlas ignored */
    atlasIndex: number;
}

/** A mesh added with addMesh. */
export interface MeshInfo<T = any> {
    meshId: number;
    meshObj: T;
    vertices: Float32Array;
    normals: Float32Array | null;
    indexes: ArrayLike<number> | null;
    coords: Float32Array | null;
}

/** One unwrapped mesh. Vertices on chart seams are split: arrays are per output vertex. */
export interface AtlasMesh<T = any> {
    /** Output triangles, indices into the output vertices. */
    index: IndexArray;
    vertex: {
        vertices: Float32Array;
        /** Generated uvs, in [0, 1]. */
        coords1: Float32Array;
        /** Input uvs remapped to the output vertices, or coords1 when the mesh had none. */
        coords: Float32Array;
        normals?: Float32Array;
    };
    /** meshObj given to addMesh. */
    mesh: T;
    vertexCount: number;
    /** Input vertex of each output vertex. */
    oldIndexes: IndexArray;
    /** Input face (triangle) of each output triangle. */
    faceIndexes: IndexArray;
    /** Empty with one atlas. */
    subMeshes: SubMesh[];
}

export interface Atlas<T = any> {
    width: number;
    height: number;
    atlasCount: number;
    meshCount: number;
    texelsPerUnit: number;
    meshes: AtlasMesh<T>[];
}

/** Buffers in the wasm heap for a mesh being added (byte offsets). */
export interface MeshBufferInfo {
    meshId: number;
    indexOffset: number;
    positionOffset: number;
    normalOffset: number;
    uvOffset: number;
}

/** Buffers in the wasm heap for an unwrapped mesh (byte offsets). Free with destroyMeshData. */
export interface AtlasMeshBufferInfo {
    newVertexCount: number;
    newIndexCount: number;
    indexOffset: number;
    originalIndexOffset: number;
    uvOffset: number;
    faceOffset: number;
    subMeshes: { size(): number; get(i: number): SubMesh; delete(): void };
}

/**
 * Returns the url or path of a file the module needs (only xatlas.wasm). Can return a promise.
 * scriptDirectory is '' when called by the XAtlasAPI constructor.
 */
export type LocateFile = (path: string, scriptDirectory: string) => string | undefined | Promise<string | undefined>;

export type ProgressCallback = (mode: ProgressCategory, progress: number) => void;

/** The emscripten module (embind functions and heap views). */
export interface XAtlasModule {
    HEAPU8: Uint8Array;
    HEAPU16: Uint16Array;
    HEAPU32: Uint32Array;
    HEAPF32: Float32Array;
    createAtlas(): void;
    getAtlas(): { width: number; height: number; atlasCount: number; meshCount: number; texelsPerUnit: number };
    createMesh(vertexCount: number, indexCount: number, normals: boolean, uvs: boolean): MeshBufferInfo;
    createMesh32(vertexCount: number, indexCount: number, normals: boolean, uvs: boolean): MeshBufferInfo;
    createUvMesh(vertexCount: number, indexCount: number): { meshId: number; indexOffset: number; uvOffset: number };
    /** Returns an xatlas::AddMeshError (0 is success). */
    addMesh(): number;
    addUvMesh(): number;
    generateAtlas(chartOptions: Required<ChartOptions>, packOptions: Required<PackOptions>): void;
    computeCharts(chartOptions: Required<ChartOptions>): void;
    packCharts(packOptions: Required<PackOptions>): void;
    getMeshData(meshId: number): AtlasMeshBufferInfo;
    destroyMeshData(data: AtlasMeshBufferInfo): void;
    destroyAtlas(): void;
    defaultChartOptions(): Required<ChartOptions>;
    defaultPackOptions(): Required<PackOptions>;
    setProgressLogging(flag: boolean): void;
    doLeakCheck(): void;
}

export interface CreateXAtlasModuleOptions {
    locateFile?: (path: string, scriptDirectory: string) => string;
    onAtlasProgress?: ProgressCallback;
    [key: string]: unknown;
}

/** The emscripten module factory (MODULARIZE). Every call makes a new, independent module. */
export type CreateXAtlasModule = (options?: CreateXAtlasModuleOptions) => Promise<XAtlasModule>;

/**
 * The xatlas API. Each instance loads its own wasm module; wait for onLoad before calling anything else.
 * Calls on one instance must not overlap: the module holds one atlas at a time.
 */
export declare class XAtlasAPI {
    /**
     * @param onLoad - called when the wasm module is loaded
     * @param locateFile - returns the url or path of xatlas.wasm. Default: next to the script
     * @param onAtlasProgress - called with the progress of xatlas
     * @param onError - called if the wasm module cannot be loaded
     */
    constructor(onLoad?: () => void, locateFile?: LocateFile, onAtlasProgress?: ProgressCallback, onError?: (error: unknown) => void);

    xatlas: XAtlasModule | null;
    loaded: boolean;
    atlasCreated: boolean;
    /** generateAtlas ran after the last addMesh: getAtlas can be called. */
    atlasGenerated: boolean;
    meshes: MeshInfo[];

    moduleLoaded(mod: XAtlasModule): void;

    /** Starts a new atlas. An atlas that was not destroyed is destroyed first. */
    createAtlas(): void;

    /**
     * Adds a mesh to the atlas. Returns null if xatlas refuses the mesh (the error is logged).
     * @param indexes - Uint16Array is copied as 16-bit, anything else as 32-bit indices
     * @param vertices - positions, 3 per vertex
     * @param normals - 3 per vertex, used when useNormals is true
     * @param coords - uvs, 2 per vertex, used when useCoords is true (with chartOptions.useInputMeshUvs)
     * @param meshObj - identifier for the mesh, returned as AtlasMesh.mesh
     * @param scale - scales the positions given to xatlas (not the returned ones)
     */
    addMesh<T = any>(
        indexes: ArrayLike<number>,
        vertices: Float32Array,
        normals?: Float32Array | null,
        coords?: Float32Array | null,
        meshObj?: T,
        useNormals?: boolean,
        useCoords?: boolean,
        scale?: number | [number, number, number],
    ): MeshInfo<T> | null;

    createMesh(vertexCount: number, indexCount: number, normals: boolean, coords: boolean): MeshBufferInfo;

    /** Computes charts and packs them. Returns the atlas, or [] when returnMeshes is false. */
    generateAtlas(chartOptions?: ChartOptions, packOptions?: PackOptions, returnMeshes?: true): Atlas;
    generateAtlas(chartOptions: ChartOptions | undefined, packOptions: PackOptions | undefined, returnMeshes: false): [];
    generateAtlas(chartOptions?: ChartOptions, packOptions?: PackOptions, returnMeshes?: boolean): Atlas | [];

    getAtlas(): Atlas;

    defaultChartOptions(): Required<ChartOptions>;
    defaultPackOptions(): Required<PackOptions>;

    /** Prints a progress bar with printf (console.log). */
    setProgressLogging(flag: boolean): void;

    getMeshData(meshId: number): AtlasMeshBufferInfo;
    destroyMeshData(data: AtlasMeshBufferInfo): void;

    /** Frees the atlas. */
    destroyAtlas(): void;

    /** Only in the node worker (dist/node/worker.mjs): exits the worker thread. */
    exit?(): void;
}

/** Makes an XAtlasAPI class for an emscripten module factory. */
export declare function Api(createXAtlasModule: CreateXAtlasModule, defaultLocateFile?: LocateFile): typeof XAtlasAPI;

export declare const createXAtlasModule: CreateXAtlasModule;

export default XAtlasAPI;
