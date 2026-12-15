#!/usr/bin/env bash
# Disk sweep hook: run in the main checkout by the fleet's [sweep] clean (argv only, no shell).
# Removes only gitignored regenerable build/temp dirs; never unique work.
set -euo pipefail
cd "$(dirname "$0")/.."
freed_kb=0

for d in tmp .cache coverage .next .turbo dist build target; do
  [ -e "$d" ] || continue
  if git check-ignore -q "$d" 2>/dev/null; then
    kb="$(du -sk "$d" 2>/dev/null | awk '{print $1}')"
    rm -rf "$d"
    freed_kb=$((freed_kb + kb))
    echo "cleanup: removed $d (${kb}K)"
  fi
done

git worktree prune
echo "cleanup: freed $((freed_kb / 1024)) MiB"
