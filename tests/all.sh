#!/bin/bash
# Runs every test, three at a time, and says how each went.
# tests/all.sh <chrome> <folder made by tests/clips.py> <empty folder for pictures and logs> [names to run]
cd "$(dirname "$0")/.." || exit 1
C=$1 V=$(realpath "$2") O=$(mkdir -p "$3" && realpath "$3"); shift 3
export SHOW="$(cat "$V/show.json")" CLIP=$V/short.mp4
FACE='{"parts":{"face":true}}'
B() { local hook=$1 json=$2; shift 2; HOOK=tests/$hook.mjs node tests/browser.mjs "$C" "$O/$hook" wasm "$json" "$@"; }
t_unit() { node --test tests/*.test.mjs; }
t_hides() { node tests/hides.mjs "$C"; }
t_lines() { node tests/lines.mjs "$C"; }
t_ui() { B ui '{}' "$CLIP"; }
t_home() { B home '{"style":"black","message":"","parts":{"face":true}}' "$CLIP"; }
t_own() { B own '{}' "$CLIP"; }
t_editor() { B editor '{}' "$CLIP"; }
t_recover() { B recover '{}' "$CLIP"; }
t_favourites() { B favourites '{}' "$CLIP"; }
t_posting() { B posting '{"style":"black","message":"NOT FOR BETAS","parts":{"face":true}}' "$CLIP"; }
t_batch() { SECOND=$V/three.mp4 LONG=$V/long.mp4 LATE=$V/turned.mp4 B batch "$FACE" "$CLIP"; }
t_roam() { SECOND=$CLIP THIRD=$V/twelve.mp4 B roam "$FACE" "$CLIP"; }
t_scene() { B scene "$FACE" "$V/cuts.mp4"; }
t_more() { CLIP=$V/cuts.mp4 SECOND=$V/three.mp4 MUSIC=$V/beat.mp3 B more "{}" "$V/cuts.mp4"; }
t_pmv() { MANY=$V B pmv "$FACE" "$CLIP"; }
t_mix() { MANY=$V B mix "$FACE" "$CLIP"; }
t_shots() { MANY=$V B shots "$FACE" "$CLIP"; }
t_glass() { B glass '{"style":"glass","parts":{"breasts-c":true}}' "$V/person.mp4"; }
t_picking() { node tests/picking.mjs "$C" "$CLIP"; }
t_sturdy() { node tests/sturdy.mjs "$C" "$CLIP" "$V/person.mp4"; }
t_share() { node tests/share.mjs "$C" "$O/share" "$CLIP"; }
t_button() { node tests/button.mjs "$C" "$O/button" "$CLIP"; }
t_trim() { node tests/trim.mjs "$C" "$O/trim" "$V/trim.mp4"; }
t_long() { node tests/long.mjs "$C" "$O/long" "$V/long.mp4" "$FACE"; }
t_layout() { node tests/layout.mjs "$C" "$O/layout" "$CLIP" "$V/long.mp4"; }
one() {
  t_$1 > "$O/$1.log" 2>&1; local code=$?
  # The editor test breaks a download on purpose, which browser.mjs reports.
  [ "$1" = editor ] && grep -q "ERR_FAILED" "$O/$1.log" && ! grep -qE "^FAIL|rror: " "$O/$1.log" && code=0
  echo "$1: exit $code, $(grep -cE '^(PASS|ok)' "$O/$1.log") passed, $(grep -cE '^(FAIL|not ok)' "$O/$1.log") failed"
}
# Layout goes last, by itself: it needs the machine to be quiet.
for n in "${@:-unit hides lines ui home own editor recover favourites posting batch roam scene more pmv mix shots glass picking sturdy share button trim long}"; do for t in $n; do
  while [ "$(jobs -rp | wc -l)" -ge 3 ]; do wait -n; done
  one "$t" &
done; done
wait
[ $# -eq 0 ] && one layout
true
