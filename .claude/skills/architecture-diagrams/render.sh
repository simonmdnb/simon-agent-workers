#!/usr/bin/env bash
# Render Mermaid to svg|png|pdf with mermaid-cli, or HTML to PDF with headless Chrome.
# Usage: render.sh <file.mmd|file.md> [svg|png|pdf]     (default svg, output next to the input)
#        render.sh --html-pdf <file.html> <out.pdf>
# Needs node (npx downloads mermaid-cli on first use: may prompt) and Google Chrome. Installs nothing global.
set -euo pipefail
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
[ -x "$CHROME" ] || { echo "Chrome not found at $CHROME; use the fallback in SKILL.md" >&2; exit 2; }
if [ "${1:-}" = "--html-pdf" ]; then
  in="$(cd "$(dirname "$2")" && pwd)/$(basename "$2")"
  "$CHROME" --headless=new --disable-gpu --no-pdf-header-footer --print-to-pdf="$(cd "$(dirname "$3")" && pwd)/$(basename "$3")" "file://$in"
  exit 0
fi
in="${1:?input file}"; fmt="${2:-svg}"
cfg="$(mktemp -t mmdc-puppeteer).json"; trap 'rm -f "$cfg"' EXIT
printf '{"executablePath":"%s","args":["--no-sandbox"]}' "$CHROME" > "$cfg"
case "$in" in
  *.md) npx --yes @mermaid-js/mermaid-cli -p "$cfg" -i "$in" -o "${in%.md}-rendered.md" -e "$fmt" ;;
  *)    npx --yes @mermaid-js/mermaid-cli -p "$cfg" -i "$in" -o "${in%.*}.$fmt" ;;
esac
