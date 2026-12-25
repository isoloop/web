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
# failure, Ctrl+C, a kill (not `kill -9`: then run `sudo -n bench-mode off`),
# or BENCH_LIMIT reached (default 8h, as `timeout` takes it), whatever hangs.
# The pages measured by then are kept: `run.ts --summary-only --out …`.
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
LIMIT="${BENCH_LIMIT:-8h}"
CPUFREQ="${BENCH_CPUFREQ:-/sys/devices/system/cpu}"
NAME="editor-compare-$$"
RESULTS=apps/editor/shell/comparison-results
# A folder for each run, relative to the shell, so no two runs' results mix.
OUT="comparison-results/$MODE-$(date +%Y%m%d-%H%M%S)"
# The repo root: the container mounts the whole workspace, as pnpm needs it.
cd "$(dirname "$0")/../../../.." || exit 1
mkdir -p "$BENCH" "$RESULTS/.home"
# Ctrl+C and a kill can reach the whole group, and the log has to outlive them.
exec > >(trap '' INT TERM; exec tee -a "$BENCH/editor-compare-$MODE.log") 2>&1
trap '' PIPE
COMMIT="$(git rev-parse HEAD)"
if [ -n "$(git status --porcelain)" ]; then COMMIT="$COMMIT, with local changes"; fi
echo "== start $(date -Is), $MODE, $COMMIT, results in $OUT"
exec 9>"$BENCH/.lock"
flock -n 9 || { echo "another bench run holds $BENCH/.lock"; exit 1; }

DOCKER=
BENCH_MODE=
# In a session of its own, so a signal to this script's group can't end it halfway.
switch() { setsid -w sudo -n bench-mode "$1"; }
cleanup() {
  code=$?
  # Nothing may stop this half done.
  trap '' INT TERM
  if [ -n "$DOCKER" ]; then
    # Again while the client runs: a kill can come before there's a container to stop.
    for _ in $(seq 30); do
      timeout -k 5 60 docker stop -t 10 "$NAME" >/dev/null 2>&1
      kill -0 "$DOCKER" 2>/dev/null || break
      sleep 0.5
    done
    kill "$DOCKER" 2>/dev/null
    # One that was made and never started.
    timeout -k 5 60 docker rm -f "$NAME" >/dev/null 2>&1
  fi
  if [ -n "$BENCH_MODE" ]; then
    if switch off; then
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
  switch on || { echo "bench mode didn't go on"; exit 1; }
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
timeout -k 60 "$LIMIT" docker run --rm --init --sig-proxy=false --name "$NAME" \
  --cpuset-cpus=2,4,6,8 --shm-size=2g \
  --user "$(id -u):$(id -g)" -e "HOME=/work/$RESULTS/.home" \
  -e COMPARE_MACHINE=bench-machine-1 -e "COMPARE_MODE=$MODE" -e "COMPARE_COMMIT=$COMMIT" \
  -v "$PWD":/work -w /work editor-compare \
  bash -lc 'pnpm install --frozen-lockfile && exec pnpm --filter editor compare "$@"' compare --out "$OUT" "$@" 9>&- &
DOCKER=$!
wait "$DOCKER"
code=$?
if [ "$code" = 124 ]; then echo "== stopped after $LIMIT (BENCH_LIMIT)"; fi
# From 124 on the client was ended, not the container: the cleanup sees to that.
if [ "$code" -lt 124 ]; then DOCKER=; fi
echo "== container exit $code $(date -Is)"
exit "$code"
