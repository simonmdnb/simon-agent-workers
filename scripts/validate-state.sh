#!/usr/bin/env bash
# Thin wrapper kept so existing commands and permissions keep working.
# The checks live in shared/schemas/*.json and are run by scripts/lead.py (no jq, no npm).
#
#   scripts/validate-state.sh state                 check state/tasks.json, lead.json, metrics.jsonl
#   scripts/validate-state.sh report <file|->       check one role agent report
#
# Exit 0 = valid. Exit 1 = invalid (one error per line on stdout). Exit 2 = usage error.
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
case "${1:-}" in
  state|report) exec python3 "$ROOT/scripts/lead.py" validate "$@" ;;
  *) echo "usage: $0 state | report <file|->" >&2; exit 2 ;;
esac
