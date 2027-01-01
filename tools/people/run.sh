#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
bash tools/bake/setup.sh
mkdir -p work/people public/people src/generated docs
export PYTHONDONTWRITEBYTECODE=1
export OMP_NUM_THREADS=${OMP_NUM_THREADS:-2}
PY=/tmp/bake/bin/python
"$PY" -u tools/people/build.py -j "${PEOPLE_JOBS:-5}" "$@"
"$PY" -u tools/people/render.py "$@"
"$PY" -u tools/people/verify.py
