#!/usr/bin/env bash
# Release build, run by .github/workflows/publish.yml (repalash/release-tools) before packing:
# emscripten, install, build, tests. Also works locally: npm run build:release
set -euo pipefail
EMSDK_VERSION="${EMSDK_VERSION:-7.0.5}"
if ! command -v em++ >/dev/null; then
  EMSDK_DIR="${EMSDK_DIR:-$HOME/emsdk}"
  [ -d "$EMSDK_DIR" ] || git clone --depth 1 https://github.com/emscripten-core/emsdk.git "$EMSDK_DIR"
  "$EMSDK_DIR/emsdk" install "$EMSDK_VERSION"
  "$EMSDK_DIR/emsdk" activate "$EMSDK_VERSION"
  # shellcheck disable=SC1091
  source "$EMSDK_DIR/emsdk_env.sh"
fi
version=$(em++ --version | head -1)
echo "$version"
case "$version" in *" $EMSDK_VERSION "*) ;; *) echo "::warning::release builds use emscripten $EMSDK_VERSION";; esac
npm ci
npm run build
npm test
npm run test:types
