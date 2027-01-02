#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
bash tools/bake/setup.sh
mkdir -p work/people public/people src/generated docs
export PYTHONDONTWRITEBYTECODE=1
export OMP_NUM_THREADS=${OMP_NUM_THREADS:-2}
PY=/tmp/bake/bin/python
jobs=${PEOPLE_JOBS:-5}
ids=()
while (($#)); do
  if [ "$1" = -j ]; then jobs=$2; shift 2; else ids+=("$1"); shift; fi
done
"$PY" -u tools/people/build.py -j "$jobs" ${ids[@]+"${ids[@]}"}
"$PY" -u tools/people/faces.py ${ids[@]+"${ids[@]}"}
"$PY" -u tools/people/render.py ${ids[@]+"${ids[@]}"}
"$PY" -u tools/people/verify.py
