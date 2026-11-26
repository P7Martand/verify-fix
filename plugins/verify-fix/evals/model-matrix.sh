#!/usr/bin/env bash
# Run `claude -p "/verify-fix --dry-run <url>"` once per model and ticket, collect preflight.json + plan,
# then diff the models with compare-matrix.mjs.
#   model-matrix.sh [--print-only] <ticket-url>...
# Env: VF_MATRIX_MODELS (default "haiku sonnet opus"). Auth must already be in the environment
# (ANTHROPIC_API_KEY or CLAUDE_CODE_OAUTH_TOKEN); nothing is passed on the command line.
# Each run uses an empty CLAUDE_CONFIG_DIR: no user memory, no personal skills.
set -u

here="$(cd "$(dirname "$0")" && pwd)"
repo="${QA_AUTOMATION_DIR:-$(git rev-parse --show-toplevel 2>/dev/null || pwd)}"
models="${VF_MATRIX_MODELS:-haiku sonnet opus}"
print_only=0
urls=()
for a in "$@"; do
  case "$a" in
    --print-only) print_only=1 ;;
    -h|--help) echo "usage: model-matrix.sh [--print-only] <ticket-url>..."; exit 0 ;;
    --*) echo "unknown flag: $a" >&2; exit 2 ;;
    *) urls+=("$a") ;;
  esac
done
if [ "${#urls[@]}" -eq 0 ]; then echo "usage: model-matrix.sh [--print-only] <ticket-url>..." >&2; exit 2; fi
if [ "$print_only" -eq 0 ] && ! command -v claude >/dev/null 2>&1; then
  echo "model-matrix: 'claude' CLI not found on PATH" >&2; exit 2
fi

stamp="$(date +%Y%m%d-%H%M%S)"
out="$here/out/$stamp"
runs="$repo/.verify-fix-runs"
newest_run() { ls -1t "$runs" 2>/dev/null | head -n 1; }

for m in $models; do
  for url in "${urls[@]}"; do
    prompt="/verify-fix --dry-run $url"
    if [ "$print_only" -eq 1 ]; then
      echo "CLAUDE_CONFIG_DIR=\$(mktemp -d) (cd $repo && claude -p \"$prompt\" --model $m --output-format json)"
      echo "  -> copy $runs/<newest run>/<gid>/{preflight.json,plan.json|case-plan.json} to $out/$m/<gid>/"
      continue
    fi
    before="$(newest_run)"
    cfg="$(mktemp -d)"
    echo "== $m  $url" >&2
    (cd "$repo" && CLAUDE_CONFIG_DIR="$cfg" claude -p "$prompt" --model "$m" --output-format json >"$cfg/result.json" 2>"$cfg/stderr.txt")
    rc=$?
    [ "$rc" -ne 0 ] && echo "   claude exited $rc (see $cfg/stderr.txt)" >&2
    after="$(newest_run)"
    if [ -z "$after" ] || [ "$after" = "$before" ]; then
      echo "   no new run dir under $runs" >&2
      continue
    fi
    for g in "$runs/$after"/*/; do
      [ -f "${g}preflight.json" ] || continue
      gid="$(basename "$g")"
      mkdir -p "$out/$m/$gid"
      cp "${g}preflight.json" "$out/$m/$gid/"
      for f in plan.json case-plan.json; do [ -f "${g}$f" ] && cp "${g}$f" "$out/$m/$gid/"; done
    done
    rm -rf "$cfg"
  done
done

if [ "$print_only" -eq 1 ]; then
  echo "node $here/compare-matrix.mjs $out"
  exit 0
fi
node "$here/compare-matrix.mjs" "$out"
