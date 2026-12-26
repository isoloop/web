#!/usr/bin/env bash
# Runs the comparison (run.ts) on bench machine 1 (apps/bench/machines.md),
# from a clone of isoloop/web used only for bench runs.
#
#   apps/editor/shell/comparison/bench-run.sh smoke    [run.ts options]   # as the machine is
#   apps/editor/shell/comparison/bench-run.sh measured [run.ts options]   # quiet, at fixed clocks
#
# `measured` runs `sudo -n bench-mode on`, which pauses the machine's other
# containers and fixes every core at 2.0 GHz, and stops with no figures unless
# every core is. The container uses 4 physical cores (2, 4, 6 and 8). The
# browser profiles go in the results folder, on the machine's disk, not in the
# container's layers or /dev/shm.
#
# Two processes, so no signal can come between the run and its cleanup:
# - The guard does all the work, one step after the other: the lock, the image,
#   bench mode on, the container, and then always the container's end and bench
#   mode off. It's in a session of its own and has no cleanup to interrupt.
# - The front, the script you start, does nothing but show the log and hold a
#   pipe to the guard. However the front ends, `kill -9` included, the pipe
#   closes, and the guard ends the run. After Ctrl+C or a plain `kill` the front
#   waits for that. After any other signal that ends it, or when two signals
#   microseconds apart make its bash itself crash (rare), the guard finishes
#   alone, and the log says when. A hangup (a closed SSH session) ends neither:
#   the run goes on.
#
# BENCH_LIMIT (default 8h; s, m or h) ends a longer run the same way. A switch
# gets BENCH_SWITCH_LIMIT (default 2m). One that takes longer can't be ended
# from here, as it runs as root: the log says so, and ~/bench/.lock, which
# keeps two bench runs from overlapping, stays taken until it's done.
#
# Docker gets about BENCH_STOP_LIMIT (default 2m, and up to 1.5 minutes more) to
# stop the container. After that bench mode goes off all the same, and the log
# names the container that may still run: `docker rm -f <name>`.
#
# Bench mode can stay on in three cases only; run `sudo -n bench-mode off` then:
# - `bench-mode off` itself fails or hangs. The log says so.
# - `kill -9` to the guard's helper shell during a switch. The log says to check.
# - `kill -9` to the guard (`pkill -9 -f bench-run.sh` does both), or a power
#   cut. Nothing says so, and the container may still run too.
#
# Output: ~/bench/editor-compare-<mode>.log, and apps/editor/shell/comparison-results/<mode>-<time>/,
# where each page is written as it ends and the summary after each set of builds.
set -u
RESULTS=apps/editor/shell/comparison-results
# Every signal that would end a shell and can be caught.
SIGNALS='HUP INT QUIT TERM PIPE USR1 USR2 ALRM VTALRM PROF XCPU XFSZ IO PWR'
STILL_ON='BENCH MODE IS STILL ON: run sudo -n bench-mode off'

say() { echo "== $* $(date -Is)"; }

# `90`, `90s`, `5m` or `8h` in seconds.
seconds() {
  [[ "$1" =~ ^([0-9]+)([smh]?)$ ]] || return 1
  # Base 10, whatever zeros it starts with.
  case "${BASH_REMATCH[2]}" in
    h) echo $((10#${BASH_REMATCH[1]} * 3600)) ;;
    m) echo $((10#${BASH_REMATCH[1]} * 60)) ;;
    *) echo $((10#${BASH_REMATCH[1]})) ;;
  esac
}

# --- The guard. Its input is the front's pipe, which only ever closes. ---

# Whether the front has ended or was told to: a wait of $1 seconds for the pipe to close.
front_gone() {
  local code
  read -r -t "$1" _
  code=$?
  # Over 128: nothing within the time, or a signal.
  [ "$code" = 1 ]
}

# Waits for the program $1, and gives its exit code; 130 once the front is
# gone and 124 at the limit, with the program still running.
attend() {
  while kill -0 "$1" 2>/dev/null; do
    [ "$SECONDS" -lt "$END" ] || return 124
    front_gone 0.3 && return 130
  done
  wait "$1"
}

# Switches bench mode, and waits for that no longer than the switch's limit.
# An `on` that ends after the wait was given up is undone by its own shell,
# which has the lock until then.
switch() {
  local pipe code='' until=$((SECONDS + SWITCH_LIMIT))
  exec {pipe}< <(
    # A subshell drops the guard's traps, and a signal must not end it before the
    # switch, which runs on as root. It catches PIPE too, so `echo` can fail.
    trap : $SIGNALS
    sudo -n bench-mode "$1" >&2 </dev/null
    code=$?
    if ! echo "$code" 2>/dev/null && [ "$1" = on ]; then
      # To the log: nobody reads the pipe any more.
      if sudo -n bench-mode off >&2 </dev/null; then say "bench mode off again, after a late on" >&2
      else say "$STILL_ON" >&2; fi
    fi
  )
  while [ -z "$code" ] && [ "$SECONDS" -lt "$until" ]; do
    read -r -t 1 code <&"$pipe"
    # The shell ended without a word: `kill -9`, as it catches the rest.
    if [ $? = 1 ] && [ -z "$code" ]; then
      say "the shell around bench-mode $1 was killed, and the switch may still run: CHECK BENCH MODE, and run sudo -n bench-mode off"
      code=1
    fi
  done
  exec {pipe}<&-
  [ -n "$code" ] || say "bench-mode $1 hasn't ended in $SWITCH_LIMIT s"
  return "${code:-124}"
}

# Whether every core is held at 2.0 GHz: the governor's limits, not the
# current clock, which lags after the switch.
clocks_fixed() {
  local cores=0 off=0 c
  for c in "${BENCH_CPUFREQ:-/sys/devices/system/cpu}"/cpu[0-9]*/cpufreq; do
    cores=$((cores + 1))
    [ "$(cat "$c/scaling_min_freq")" = 2000000 ] && [ "$(cat "$c/scaling_max_freq")" = 2000000 ] ||
      off=$((off + 1))
  done
  [ "$cores" != 0 ] && [ "$off" = 0 ] && return
  say "$off of $cores cores aren't fixed at 2.0 GHz: stopping"
  return 1
}

# Runs the container to its end, or ends it.
container() {
  local name="editor-compare-$$" client code until left
  # A container on Docker's own network has IPv6 on its loopback only. There a
  # Node server on `localhost` listens on ::1, and Node's `fetch` tries only
  # 127.0.0.1. IPv4 first gives both the same address.
  docker run --rm --init --sig-proxy=false --name "$name" \
    --cpuset-cpus=2,4,6,8 --shm-size=2g \
    --user "$(id -u):$(id -g)" -e "HOME=/work/$RESULTS/.home" \
    -e NODE_OPTIONS=--dns-result-order=ipv4first \
    -e COMPARE_MACHINE=bench-machine-1 -e "COMPARE_MODE=$MODE" -e "COMPARE_COMMIT=$COMMIT" \
    -v "$PWD":/work -w /work editor-compare \
    bash -lc 'pnpm install --frozen-lockfile && exec pnpm --filter editor compare "$@"' compare --out "$OUT" "$@" \
    9>&- </dev/null &
  client=$!
  attend "$client"
  code=$?
  # Again while the client runs: there may not be a container to stop yet. Only
  # for so long, so a Docker that hangs doesn't keep bench mode on.
  until=$((SECONDS + STOP_LIMIT))
  while kill -0 "$client" 2>/dev/null && [ "$SECONDS" -lt "$until" ]; do
    timeout -s KILL 30 docker stop -t 10 "$name" >/dev/null 2>&1 9>&-
    sleep 0.3
  done
  kill -9 "$client" 2>/dev/null
  # One its client left behind. After a run that ended by itself there's none.
  for _ in 1 2 3; do
    timeout -s KILL 10 docker rm -f "$name" >/dev/null 2>&1 9>&-
    left=$(timeout -s KILL 10 docker ps -aq --filter "name=^$name\$" 2>/dev/null 9>&-) &&
      [ -z "$left" ] && return "$code"
    sleep 0.5
  done
  say "Docker didn't remove the container $name: it may still run"
  return "$code"
}

# The guard's last words: why a run was cut short, and its exit code $1.
ended() {
  case "$1" in
    124) say "stopped at the limit of $LIMIT s (BENCH_LIMIT)" ;;
    130) say "stopped with the script that started it" ;;
  esac
  say "exit $1"
  return "$1"
}

guard() {
  local code build
  # Caught, so nothing but `kill -9` ends the guard, and not ignored, which its programs would inherit.
  trap : $SIGNALS
  END=$((SECONDS + LIMIT))
  exec 9>"$BENCH/.lock" || { say "can't write $BENCH/.lock"; return 1; }
  flock -n 9 || { say "another bench run holds $BENCH/.lock"; return 1; }
  COMMIT="$(git rev-parse HEAD)"
  if [ -n "$(git status --porcelain)" ]; then COMMIT="$COMMIT, with local changes"; fi
  # A folder for each run, relative to the shell, so no two runs' results mix.
  OUT="comparison-results/$MODE-$(date +%Y%m%d-%H%M%S)"
  say "start, $MODE, $COMMIT, results in $OUT"

  # Playwright's image at the repo's version, with Node and pnpm: plant's.
  docker build -q -t editor-compare apps/dashboards/plant/comparison 9>&- </dev/null &
  build=$!
  attend "$build"
  code=$?
  if [ "$code" != 0 ]; then
    kill -9 "$build" 2>/dev/null
    say "no image"
    ended "$code"
    return
  fi

  if [ "$MODE" = smoke ]; then
    container "$@"
    code=$?
  else
    if switch on; then
      say "bench mode on"
      if front_gone 0.01; then code=130; elif clocks_fixed; then
        container "$@"
        code=$?
      else code=1; fi
    else
      say "bench mode didn't go on"
      code=1
    fi
    # Reached from every line above: nothing in between returns or exits.
    if switch off; then
      say "bench mode off"
    else
      say "$STILL_ON"
      code=1
    fi
  fi
  # What a run that was cut short couldn't remove itself.
  rm -rf "apps/editor/shell/$OUT"/editor-compare-*
  ended "$code"
}

# --- The front. ---

front() {
  local log="$BENCH/editor-compare-$MODE.log" from guard viewer code told=
  touch "$log" || return 1
  from=$(stat -c %s "$log")
  exec 8> >(exec setsid "$SELF" --guard "$MODE" "$@" >>"$log" 2>&1)
  guard=$!
  # Shows the log until the guard is done, whoever else gets a signal.
  (trap '' HUP INT TERM; exec tail -c "+$((from + 1))" -f -s 0.2 --pid="$guard" "$log") 8>&- &
  viewer=$!
  # Each only closes the pipe, so any number of them, at any moment, is one.
  trap '' HUP
  trap 'told=130; exec 8>&-' INT
  trap 'told=143; exec 8>&-' TERM
  # A signal ends a `wait` early.
  while :; do
    wait "$guard"
    code=$?
    kill -0 "$guard" 2>/dev/null || break
  done
  wait "$viewer"
  return "${told:-$code}"
}

main() {
  local as=front
  if [ "${1:-}" = --guard ]; then as=guard; shift; fi
  MODE="${1:-}"
  case "$MODE" in
    smoke | measured) shift ;;
    *) echo "the mode is smoke or measured, not '$MODE'" >&2; return 2 ;;
  esac
  LIMIT=$(seconds "${BENCH_LIMIT:-8h}") && SWITCH_LIMIT=$(seconds "${BENCH_SWITCH_LIMIT:-2m}") &&
    STOP_LIMIT=$(seconds "${BENCH_STOP_LIMIT:-2m}") ||
    { echo "a limit is a number with s, m or h" >&2; return 2; }
  SELF=$(realpath "$0")
  BENCH="${BENCH_DIR:-$HOME/bench}"
  # The repo root: the container mounts the whole workspace, as pnpm needs it.
  cd "$(dirname "$SELF")/../../../.." || return 1
  mkdir -p "$BENCH" "$RESULTS/.home" || return 1
  "$as" "$@"
}

# Read whole before it runs, so a change to the file can't change a run.
main "$@"
exit $?
