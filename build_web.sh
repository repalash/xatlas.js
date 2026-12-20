#!/bin/bash

set -e

# -O2 -flto: generateAtlas ~13% faster than -Os, wasm ~17% larger (npm run bench). -O3 is not faster here and larger.
export OPTIMIZE="-O2 -flto"
export LDFLAGS="${OPTIMIZE}"
export CFLAGS="${OPTIMIZE}"
export CPPFLAGS="${OPTIMIZE}"

ENVIRONMENT=${ENVIRONMENT:-'web,worker'}

echo "============================================="
echo "Compiling wasm bindings"
echo "============================================="
(

  mkdir -p source/web/build

  # Compile C/C++ code
  em++ \
    -std=c++17 \
    -DXA_MULTITHREADED=0 \
    -include stdlib.h \
    ${OPTIMIZE} \
    -lembind \
    --no-entry \
    -s ERROR_ON_UNDEFINED_SYMBOLS=0 \
    -s ALLOW_MEMORY_GROWTH=1 \
    -s MALLOC=emmalloc \
    -s EXPORTED_RUNTIME_METHODS=HEAPU8,HEAPU16,HEAPU32,HEAPF32 \
    -s MODULARIZE=1 \
    -s EXPORT_ES6=0 \
    -s ENVIRONMENT="${ENVIRONMENT}" \
    -s EXPORT_NAME="createXAtlasModule" \
    -o ./source/web/build/xatlas.js \
    --js-library ./source/web/jslib.js \
    source/web/*.cpp \
    source/xatlas/xatlas.cpp \
\
    -s ASSERTIONS=0 \
    --closure 1 \
    -DNDEBUG \
#    -s TOTAL_MEMORY=278mb \
#    -D SANITIZE_ADDRESS_CHECK \
#    -fsanitize=address \
#    -g3
#    Uncomment above line for leak checking

  # Move artifacts
  if [ "$ENVIRONMENT" == "node" ]; then
    rm -rf dist/node
    mkdir -p dist/node
    mv source/web/build/xatlas.wasm dist/node
    mv source/web/build/xatlas.js dist/node
    cp source/web/api.mjs dist/node
    cp source/web/workerApi.mjs dist/node
    cp source/web/node.worker.mjs dist/node/worker.mjs
    cp source/web/node.mjs dist/node/index.mjs
  else
    rm -rf dist
    mkdir -p dist
    mv source/web/build/xatlas.wasm dist
  fi
  #  mv source/web/build/xatlas.wasm.map dist

)
echo "============================================="
echo "Compiling wasm bindings done"
echo "============================================="
