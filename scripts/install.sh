#!/bin/zsh
# Qwen Desk installer: dependencies, UI build, agent config, and the macOS app.
set -e
cd "$(dirname "$0")/.."
command -v node >/dev/null || { echo "Node.js 20+ is required (brew install node)."; exit 1; }
echo "→ npm install"; npm install --no-fund --no-audit
echo "→ icons + UI"; npm run icons >/dev/null && npm run build >/dev/null
CFG=~/.qwen-desk/claude
mkdir -p "$CFG/skills" ~/Qwen
for s in agent/skills/*; do n=$(basename "$s"); [ -e "$CFG/skills/$n" ] || cp -R "$s" "$CFG/skills/$n"; done
[ -e "$CFG/settings.json" ] || cp agent/settings.json "$CFG/settings.json"
[ -e "$CFG/CLAUDE.md" ] || cp agent/CLAUDE.md "$CFG/CLAUDE.md"
[ -e ~/.qwen-desk/config.json ] || { cp config.example.json ~/.qwen-desk/config.json; echo "→ wrote ~/.qwen-desk/config.json: set your model server and model there"; }
echo "→ app"; ./app/build.sh
echo "Done. Start your model server, then open Qwen Desk from Applications."
