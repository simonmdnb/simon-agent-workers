#!/usr/bin/env bash
# Spike: can an agent's Bash tool call reach the tracker database?
# Run it FROM A BASH TOOL CALL inside a Claude Code agent session (Lead or a role agent), not from your terminal,
# because the question is what the agent sandbox and permission rules allow. It changes nothing.
#   bash db/spike-agent-reach.sh
# Prints one line per path and a verdict. Paths tested:
#   1. TCP to 127.0.0.1:5434 using bash /dev/tcp (the path a psycopg client would use)
#   2. `docker exec agent-tracker-pg pg_isready` (the path the no-install option A in ADR 0002 uses)
# Note: no password is read and nothing is stored. It only opens a socket and runs pg_isready.
set -uo pipefail
CONTAINER="${TRACKER_CONTAINER:-agent-tracker-pg}"
PORT="${TRACKER_PG_PORT:-5434}"
tcp=FAIL; dock=FAIL

if (exec 3<>"/dev/tcp/127.0.0.1/$PORT") 2>/dev/null; then tcp=OK; fi
echo "tcp 127.0.0.1:$PORT   $tcp"

if out="$(docker exec "$CONTAINER" pg_isready -U postgres 2>&1)"; then dock=OK; fi
echo "docker exec          $dock ($out)"

if   [ "$tcp" = OK ] && [ "$dock" = OK ]; then echo "verdict: both paths work. ADR 0002 option B (psycopg over TCP) and option A (docker exec) are open."
elif [ "$dock" = OK ];                    then echo "verdict: only docker exec works. Use ADR 0002 option A."
elif [ "$tcp" = OK ];                     then echo "verdict: only TCP works. Use ADR 0002 option B (needs psycopg 3)."
else echo "verdict: neither path works from here. Check the sandbox and the container, and report to Simon."; fi
[ "$tcp" = OK ] || [ "$dock" = OK ]
