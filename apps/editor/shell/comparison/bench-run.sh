#!/usr/bin/env bash
# Runs the comparison (run.ts) on bench machine 1 (apps/bench/machines.md),
# from a clone of isoloop/web used only for bench runs.
#
#   apps/editor/shell/comparison/bench-run.sh smoke    [run.ts options]   # as the machine is
#   apps/editor/shell/comparison/bench-run.sh measured [run.ts options]   # quiet, at fixed clocks
#
# `measured` runs `sudo -n bench-mode on`, which pauses the machine's other
# containers and fixes every core at 2.0 GHz, and stops with no figures unless
# every core is. Bench mode goes off again however the script ends: done, a
# failure, Ctrl+C or a kill (not `kill -9`: then run `sudo -n bench-mode off`).
# ~/bench/.lock keeps two bench runs from overlapping. The container uses 4
# physical cores (2, 4, 6 and 8). The browser profiles go in the results
# folder, on the machine's disk, not in the container's layers or /dev/shm.
#
# Output: ~/bench/editor-compare-<mode>.log, and apps/editor/shell/comparison-results/<mode>-<time>/.
set -u
# A closed SSH session sends SIGHUP: ignored, here and in the container's client.
trap '' HUP
MODE="${1:?mode: smoke | measured}"
shift
case "$MODE" in smoke | measured) ;; *) echo "unknown mode: $MODE" >&2; exit 2 ;; esac
BENCH="${BENCH_DIR:-$HOME/bench}"
CPUFREQ="${BENCH_CPUFREQ:-/sys/devices/system/cpu}"
NAME="editor-compare-$$"
RESULTS=apps/editor/shell/comparison-results
# A folder for each run, relative to the shell, so no two runs' results mix.
OUT="comparison-results/$MODE-$(date +%Y%m%d-%H%M%S)"
# The repo root: the container mounts the whole workspace, as pnpm needs it.
cd "$(dirname "$0")/../../../.." || exit 1
mkdir -p "$BENCH" "$RESULTS/.home"
# `-i`: Ctrl+C reaches the whole group, and the log has to outlive it.
exec > >(tee -i -a "$BENCH/editor-compare-$MODE.log") 2>&1
COMMIT="$(git rev-parse HEAD)"
if [ -n "$(git status --porcelain)" ]; then COMMIT="$COMMIT, with local changes"; fi
echo "== start $(date -Is), $MODE, $COMMIT, results in $OUT"
exec 9>"$BENCH/.lock"
flock -n 9 || { echo "another bench run holds $BENCH/.lock"; exit 1; }

DOCKER=
BENCH_MODE=
cleanup() {
  code=$?
  # Nothing may stop this half done, a closed log included.
  trap '' INT TERM PIPE
  # Asked of the container by name: a signal to the whole group ends its client, not it.
  if [ -n "$DOCKER" ]; then
    docker stop -t 10 "$NAME" >/dev/null 2>&1
    wait "$DOCKER" 2>/dev/null
  fi
  if [ -n "$BENCH_MODE" ]; then
    if sudo -n bench-mode off; then
      echo "== bench mode off $(date -Is)"
    else
      echo "== BENCH MODE IS STILL ON: run sudo -n bench-mode off"
      code=1
    fi
  fi
  exit "$code"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Playwright's image at the repo's version, with Node and pnpm: plant's.
docker build -q -t editor-compare apps/dashboards/plant/comparison 9>&- || exit 1

if [ "$MODE" = measured ]; then
  # Set before the switch, so a failure halfway through it is undone too.
  BENCH_MODE=1
  sudo -n bench-mode on || { echo "bench mode didn't go on"; exit 1; }
  echo "== bench mode on $(date -Is)"
  # The governor's limits, not the current clock, which lags after the switch.
  cores=0
  off=0
  for c in "$CPUFREQ"/cpu[0-9]*/cpufreq; do
    cores=$((cores + 1))
    [ "$(cat "$c/scaling_min_freq")" = 2000000 ] && [ "$(cat "$c/scaling_max_freq")" = 2000000 ] ||
      off=$((off + 1))
  done
  if [ "$cores" = 0 ] || [ "$off" != 0 ]; then
    echo "== $off of $cores cores aren't fixed at 2.0 GHz: stopping"
    exit 1
  fi
fi

# In the background and waited for, so a signal reaches the trap at once.
docker run --rm --init --sig-proxy=false --name "$NAME" \
  --cpuset-cpus=2,4,6,8 --shm-size=2g \
  --user "$(id -u):$(id -g)" -e "HOME=/work/$RESULTS/.home" \
  -e COMPARE_MACHINE=bench-machine-1 -e "COMPARE_MODE=$MODE" -e "COMPARE_COMMIT=$COMMIT" \
  -v "$PWD":/work -w /work editor-compare \
  bash -lc 'pnpm install --frozen-lockfile && exec pnpm --filter editor compare "$@"' compare --out "$OUT" "$@" 9>&- &
DOCKER=$!
wait "$DOCKER"
code=$?
DOCKER=
echo "== container exit $code $(date -Is)"
exit "$code"
