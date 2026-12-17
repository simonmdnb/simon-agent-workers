#!/usr/bin/env bash
# Passwords for the agent tracker database live in the macOS Keychain, never in a file or the repo.
#   secrets.sh init      create any missing password (random, 36 chars). Existing ones are kept.
#   secrets.sh status    list which entries exist (never prints a password)
#   secrets.sh get NAME  print one password (used by the other scripts, do not paste it anywhere)
# Names: postgres (container superuser), tracker_owner, tracker_writer, tracker_reader.
# Service name: agent-tracker-pg (override with TRACKER_KEYCHAIN_SERVICE).
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

gen_password() { openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c 36; }

cmd="${1:-}"
case "$cmd" in
  init)
    for n in $TRACKER_SECRET_NAMES; do
      if security find-generic-password -s "$TRACKER_KEYCHAIN_SERVICE" -a "$n" >/dev/null 2>&1; then
        echo "keep    $n (already in Keychain)"
      else
        pw="$(gen_password)"
        [ "${#pw}" -eq 36 ] || die "password generation failed"
        security add-generic-password -s "$TRACKER_KEYCHAIN_SERVICE" -a "$n" -l "agent-tracker $n" -w "$pw"
        unset pw
        echo "created $n"
      fi
    done
    ;;
  status)
    for n in $TRACKER_SECRET_NAMES; do
      if security find-generic-password -s "$TRACKER_KEYCHAIN_SERVICE" -a "$n" >/dev/null 2>&1; then
        echo "present $n"
      else
        echo "MISSING $n"
      fi
    done
    ;;
  get)
    [ -n "${2:-}" ] || die "usage: secrets.sh get NAME"
    secret_get "$2"
    ;;
  *)
    sed -n '2,8p' "$0"; exit 2 ;;
esac
