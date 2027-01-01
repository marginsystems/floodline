#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
bash tools/bake/setup.sh
mkdir -p work public/bake docs
export PYTHONDONTWRITEBYTECODE=1
/tmp/bake/bin/python -u tools/bake/bake.py "$@" 2>&1 | grep --line-buffered -v '^Fra:'
if [ "${1:-}" != "--preview" ]; then
  /tmp/bake/bin/python tools/bake/verify.py
fi
