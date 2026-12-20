#include "xatlas_web.h"

xatlas::Atlas *atlas = nullptr;
xatlas::MeshDecl *meshDecl;
xatlas::UvMeshDecl *uvMeshDecl;
uint32_t nextMeshId = 0;
bool printProgress = false;

static bool ProgressCallback(xatlas::ProgressCategory category, int progress, void *userData)
{
    if(printProgress) {
        printf("%s [", xatlas::StringForEnum(category));
        for (int i = 0; i < 10; i++)
            printf(progress / ((i + 1) * 10) ? "*" : " ");
        printf("] %d%%\n", progress);
    }
    onAtlasProgress((int)category, progress);
    return true;
}

void setProgressLogging(bool f){
    printProgress = f;
}

void createAtlas() {
    // A new atlas replaces the current one; mesh ids start at 0 again (they index atlas->meshes).
    if (atlas != nullptr) xatlas::Destroy(atlas);
    nextMeshId = 0;
    atlas = xatlas::Create();
    xatlas::SetProgressCallback(atlas, ProgressCallback, nullptr);
}

xatlas::Atlas getAtlas() {
    return *atlas;
}

static MeshBufferInfo createMeshImpl(uint32_t vertexCount, uint32_t indexCount, bool uint32Indices, bool normals, bool uvs) {
    MeshBufferInfo meshBufferInfo;
    meshBufferInfo.meshId = nextMeshId++;

    meshDecl = new xatlas::MeshDecl;
    meshDecl->vertexCount = vertexCount;
    meshDecl->indexCount = indexCount;

    if (uint32Indices) {
        meshDecl->indexData = new uint32_t[indexCount];
        meshDecl->indexFormat = xatlas::IndexFormat::UInt32;
    } else {
        meshDecl->indexData = new uint16_t[indexCount];
        meshDecl->indexFormat = xatlas::IndexFormat::UInt16;
    }
    meshBufferInfo.indexOffset = (uint32_t) meshDecl->indexData;

    meshDecl->vertexPositionData = new float[vertexCount * 3];
    meshDecl->vertexPositionStride = sizeof(float) * 3;
    meshBufferInfo.positionOffset = (uint32_t) meshDecl->vertexPositionData;

    if (normals) {
        meshDecl->vertexNormalData = new float[vertexCount * 3];
        meshDecl->vertexNormalStride = sizeof(float) * 3;
        meshBufferInfo.normalOffset = (uint32_t) meshDecl->vertexNormalData;
    }

    if (uvs) {
        meshDecl->vertexUvData = new float[vertexCount * 2];
        meshDecl->vertexUvStride = sizeof(float) * 2;
        meshBufferInfo.uvOffset = (uint32_t) meshDecl->vertexUvData;
    }

    return meshBufferInfo;
}

// Uint16 indices, write them to HEAPU16 at indexOffset / 2.
MeshBufferInfo createMesh(uint32_t vertexCount, uint32_t indexCount, bool normals, bool uvs) {
    return createMeshImpl(vertexCount, indexCount, false, normals, uvs);
}

// Uint32 indices, write them to HEAPU32 at indexOffset / 4.
MeshBufferInfo createMesh32(uint32_t vertexCount, uint32_t indexCount, bool normals, bool uvs) {
    return createMeshImpl(vertexCount, indexCount, true, normals, uvs);
}

UvMeshBufferInfo createUvMesh(int vertexCount, int indexCount) {
    UvMeshBufferInfo uvMeshBufferInfo;
    uvMeshBufferInfo.meshId = nextMeshId++;

    uvMeshDecl = new xatlas::UvMeshDecl;
    uvMeshDecl->vertexCount = vertexCount;
    uvMeshDecl->indexCount = indexCount;

    uvMeshDecl->indexData = new uint16_t[indexCount];
    uvMeshDecl->indexFormat = xatlas::IndexFormat::UInt16;
    uvMeshBufferInfo.indexOffset = (uint32_t) uvMeshDecl->indexData;

    uvMeshDecl->vertexUvData = new float[vertexCount * 2];
    uvMeshDecl->vertexStride = sizeof(float) * 2;
    uvMeshBufferInfo.uvOffset = (uint32_t) uvMeshDecl->vertexUvData;

    return uvMeshBufferInfo;
}

uint32_t addMesh() {
    if (meshDecl == nullptr) return 5;
    uint32_t mesh = (uint32_t) xatlas::AddMesh(atlas, *meshDecl);
    // A refused mesh is not in atlas->meshes: give its id to the next mesh.
    if (mesh != (uint32_t) xatlas::AddMeshError::Success) nextMeshId--;
    delete[] (float *) meshDecl->vertexUvData;
    delete[] (float *) meshDecl->vertexNormalData;
    delete[] (float *) meshDecl->vertexPositionData;
    if (meshDecl->indexFormat == xatlas::IndexFormat::UInt32) delete[] (uint32_t *) meshDecl->indexData;
    else delete[] (uint16_t *) meshDecl->indexData;
    delete meshDecl;
    meshDecl = nullptr;
    return mesh;
}

uint32_t addUvMesh() {
    if (uvMeshDecl == nullptr) return 5;
    uint32_t mesh = (uint32_t) xatlas::AddUvMesh(atlas, *uvMeshDecl);
    if (mesh != (uint32_t) xatlas::AddMeshError::Success) nextMeshId--;
    delete[] (float *) uvMeshDecl->vertexUvData;
    delete[] (uint16_t *) uvMeshDecl->indexData;
    delete uvMeshDecl;
    uvMeshDecl = nullptr;
    return mesh;
}

void computeCharts(const xatlas::ChartOptions chartOptions = defaultChartOptions()){
    xatlas::ComputeCharts(atlas, chartOptions);
}
void packCharts(const xatlas::PackOptions packOptions=defaultPackOptions()){
    xatlas::PackCharts(atlas, packOptions);
}

void generateAtlas(const xatlas::ChartOptions chartOptions = defaultChartOptions(), const xatlas::PackOptions packOptions=defaultPackOptions()) {
    xatlas::Generate(atlas, chartOptions, packOptions);
}

xatlas::ChartOptions defaultChartOptions(){
    return xatlas::ChartOptions();
}

xatlas::PackOptions defaultPackOptions(){
    return xatlas::PackOptions();
}

AtlasMeshBufferInfo getMeshData(uint32_t meshId) {
    AtlasMeshBufferInfo atlasMeshBufferInfo = {};
    // No generated atlas or an unknown mesh: return empty data (api.mjs checks this before calling).
    if (!atlas || !atlas->meshes || meshId >= atlas->meshCount) return atlasMeshBufferInfo;
    const xatlas::Mesh &mesh = atlas->meshes[meshId];

    uint32_t *originalIndexArray = new uint32_t[mesh.vertexCount];
    float *uvArray = new float[mesh.vertexCount * 2];

    const bool hasSubAtlas = atlas->atlasCount > 1;
    const uint32_t triangleCount = mesh.indexCount / 3;

    // Group triangles by atlas index (stable, so the order inside an atlas is kept). Sort whole triangles,
    // not single indices, so the corners of a triangle always stay together. The result goes to a new
    // array: xatlas's own index buffer stays in input face order, so calling this again gives the same result.
    // faceArray[t] is the input face of output triangle t (xatlas keeps the input face order; sorting changes it).
    // All corners of a triangle are in the same chart, so the first corner gives the triangle's atlas.
    auto inputTriangleAtlas = [&](uint32_t t) { return mesh.vertexArray[mesh.indexArray[t * 3]].atlasIndex; };
    uint32_t *faceArray = new uint32_t[triangleCount];
    for (uint32_t t = 0; t < triangleCount; t++) faceArray[t] = t;
    if (hasSubAtlas && triangleCount > 0)
        std::stable_sort(faceArray, faceArray + triangleCount, [&](uint32_t a, uint32_t b) { return inputTriangleAtlas(a) < inputTriangleAtlas(b); });
    uint32_t *indexArray = new uint32_t[mesh.indexCount];
    for (uint32_t t = 0; t < triangleCount; t++)
        for (uint32_t c = 0; c < 3; c++) indexArray[t * 3 + c] = mesh.indexArray[faceArray[t] * 3 + c];
    auto triangleAtlas = [&](uint32_t t) { return mesh.vertexArray[indexArray[t * 3]].atlasIndex; };

    std::vector<SubAtlasMeshInfo> subMeshes;

    for (uint32_t i = 0; i < mesh.vertexCount; i++) {
        const xatlas::Vertex &vertex = mesh.vertexArray[i];
        originalIndexArray[i] = vertex.xref;
        uvArray[i * 2] = vertex.uv[0] / atlas->width;
        uvArray[i * 2 + 1] = vertex.uv[1] / atlas->height;
    }

    // One sub mesh per run of triangles in the same atlas: start and count are in indices (3 per triangle).
    if (hasSubAtlas && triangleCount > 0) {
        uint32_t start = 0;
        int32_t current = triangleAtlas(0);
        for (uint32_t t = 1; t <= triangleCount; t++) {
            if (t == triangleCount || triangleAtlas(t) != current) {
                SubAtlasMeshInfo subMesh;
                subMesh.start = start * 3;
                subMesh.count = (t - start) * 3;
                subMesh.atlasIndex = current; // -1 for faces xatlas ignored
                subMeshes.push_back(subMesh);
                if (t < triangleCount) { start = t; current = triangleAtlas(t); }
            }
        }
    }


    atlasMeshBufferInfo.newVertexCount = mesh.vertexCount;
    atlasMeshBufferInfo.newIndexCount = mesh.indexCount;
    atlasMeshBufferInfo.indexOffset = (uint32_t) indexArray;
    atlasMeshBufferInfo.originalIndexOffset = (uint32_t) originalIndexArray;
    atlasMeshBufferInfo.uvOffset = (uint32_t) uvArray;
    atlasMeshBufferInfo.faceOffset = (uint32_t) faceArray;
    atlasMeshBufferInfo.subMeshes = subMeshes;

    return atlasMeshBufferInfo;
}

void destroyMeshData(const AtlasMeshBufferInfo atlasMeshBufferInfo) {
    delete[] (uint32_t *) atlasMeshBufferInfo.indexOffset;
    delete[] (uint32_t *) atlasMeshBufferInfo.originalIndexOffset;
    delete[] (float *) atlasMeshBufferInfo.uvOffset;
    delete[] (uint32_t *) atlasMeshBufferInfo.faceOffset;
}

void destroyAtlas() {
    if (atlas != nullptr) xatlas::Destroy(atlas);
    atlas = nullptr;
    nextMeshId = 0;
}

#ifdef SANITIZE_ADDRESS_CHECK
#include <sanitizer/lsan_interface.h>
#else
void __lsan_do_recoverable_leak_check() {}
#endif

EMSCRIPTEN_BINDINGS(xatlas) {
        emscripten::value_object<xatlas::Atlas>("Atlas")
                .field("width", &xatlas::Atlas::width)
                .field("height", &xatlas::Atlas::height)
                .field("atlasCount", &xatlas::Atlas::atlasCount)
//                 .field("chartCount", &xatlas::Atlas::chartCount)
                .field("meshCount", &xatlas::Atlas::meshCount)
                .field("texelsPerUnit", &xatlas::Atlas::texelsPerUnit);

        emscripten::value_object<MeshBufferInfo>("MeshBufferInfo")
                .field("meshId", &MeshBufferInfo::meshId)
                .field("indexOffset", &MeshBufferInfo::indexOffset)
                .field("positionOffset", &MeshBufferInfo::positionOffset)
                .field("normalOffset", &MeshBufferInfo::normalOffset)
                .field("uvOffset", &MeshBufferInfo::uvOffset);

        emscripten::value_object<UvMeshBufferInfo>("UvMeshBufferInfo")
        .field("meshId", &UvMeshBufferInfo::meshId)
        .field("indexOffset", &UvMeshBufferInfo::indexOffset)
        .field("uvOffset", &UvMeshBufferInfo::uvOffset);

        emscripten::value_object<SubAtlasMeshInfo>("SubAtlasMeshInfo")
        .field("start", &SubAtlasMeshInfo::start)
        .field("count", &SubAtlasMeshInfo::count)
        .field("atlasIndex", &SubAtlasMeshInfo::atlasIndex);

        emscripten::value_object<AtlasMeshBufferInfo>("AtlasMeshBufferInfo")
        .field("newVertexCount", &AtlasMeshBufferInfo::newVertexCount)
        .field("newIndexCount", &AtlasMeshBufferInfo::newIndexCount)
        .field("indexOffset", &AtlasMeshBufferInfo::indexOffset)
        .field("originalIndexOffset", &AtlasMeshBufferInfo::originalIndexOffset)
        .field("uvOffset", &AtlasMeshBufferInfo::uvOffset)
        .field("faceOffset", &AtlasMeshBufferInfo::faceOffset)
        .field("subMeshes", &AtlasMeshBufferInfo::subMeshes);

        emscripten::register_vector<SubAtlasMeshInfo>("SubAtlasMeshInfoVector");

        emscripten::value_object<xatlas::ChartOptions>("ChartOptions")
        .field("maxChartArea", &xatlas::ChartOptions::maxChartArea)
        .field("maxBoundaryLength", &xatlas::ChartOptions::maxBoundaryLength)
        .field("normalDeviationWeight", &xatlas::ChartOptions::normalDeviationWeight)
        .field("roundnessWeight", &xatlas::ChartOptions::roundnessWeight)
        .field("straightnessWeight", &xatlas::ChartOptions::straightnessWeight)
        .field("normalSeamWeight", &xatlas::ChartOptions::normalSeamWeight)
        .field("textureSeamWeight", &xatlas::ChartOptions::textureSeamWeight)
        .field("maxCost", &xatlas::ChartOptions::maxCost)
        .field("maxIterations", &xatlas::ChartOptions::maxIterations)
        .field("useInputMeshUvs", &xatlas::ChartOptions::useInputMeshUvs)
        .field("fixWinding", &xatlas::ChartOptions::fixWinding)
        ;

        emscripten::value_object<xatlas::PackOptions>("PackOptions")
        .field("maxChartSize", &xatlas::PackOptions::maxChartSize)
        .field("padding", &xatlas::PackOptions::padding)
        .field("texelsPerUnit", &xatlas::PackOptions::texelsPerUnit)
        .field("resolution", &xatlas::PackOptions::resolution)
        .field("bilinear", &xatlas::PackOptions::bilinear)
        .field("blockAlign", &xatlas::PackOptions::blockAlign)
        .field("bruteForce", &xatlas::PackOptions::bruteForce)
        .field("createImage", &xatlas::PackOptions::createImage)
        .field("rotateChartsToAxis", &xatlas::PackOptions::rotateChartsToAxis)
        .field("rotateCharts", &xatlas::PackOptions::rotateCharts)
        ;

        emscripten::function("createAtlas", &createAtlas);
        emscripten::function("getAtlas", &getAtlas);
        emscripten::function("createMesh", &createMesh);
        emscripten::function("createMesh32", &createMesh32);
        emscripten::function("createUvMesh", &createUvMesh);
        emscripten::function("addMesh", &addMesh);
        emscripten::function("addUvMesh", &addUvMesh);
        emscripten::function("generateAtlas", &generateAtlas);
        emscripten::function("computeCharts", &computeCharts);
        emscripten::function("packCharts", &packCharts);
        emscripten::function("getMeshData", &getMeshData);
        emscripten::function("destroyAtlas", &destroyAtlas);
        emscripten::function("destroyMeshData", &destroyMeshData);
        emscripten::function("defaultChartOptions", &defaultChartOptions);
        emscripten::function("defaultPackOptions", &defaultPackOptions);
        emscripten::function("setProgressLogging", &setProgressLogging);
        emscripten::function("doLeakCheck", &__lsan_do_recoverable_leak_check);
}
