#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
sets=(corridor lobby)
args=()
check=1
while [ $# -gt 0 ]; do
  case "$1" in
    --set) sets=("$2"); shift 2 ;;
    --set=*) sets=("${1#--set=}"); shift ;;
    --preview|--draft) check=0; args+=("$1"); shift ;;
    --help|-h) echo "usage: bash tools/bake/run.sh [--set corridor|lobby] [--preview] [--samples N] [--budget SECONDS]"; exit 0 ;;
    *) args+=("$1"); shift ;;
  esac
done
bash tools/bake/setup.sh
mkdir -p work public/bake docs
export PYTHONDONTWRITEBYTECODE=1
for s in "${sets[@]}"; do
  /tmp/bake/bin/python -u tools/bake/bake.py --set "$s" ${args[@]+"${args[@]}"} 2>&1 | grep --line-buffered -v -e '^Fra:' -e '^Info: Baking map saved' -e '^Saved:' -e '^Time:' -e '^$'
done
if [ "$check" = 1 ]; then
  /tmp/bake/bin/python tools/bake/verify.py "${sets[@]}"
fi
