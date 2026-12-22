#!/bin/sh
# Installs what this repo can't hold as plain files. Run it once after cloning,
# with the Herdr app open.
set -eu

# herdr-chat: native chat for pi, Claude Code and Codex. Its installer writes its
# mods with absolute paths for this machine, so they aren't in the repo.
# --no-subagents: leave ~/.pi/agent/AGENTS.md and ~/.claude/CLAUDE.md alone.
curl -fsSL https://raw.githubusercontent.com/ChmaraX/herdr-chat/main/install.sh |
  sh -s -- --version 0.7.0 --no-subagents

# Our changes to herdr-chat's mods: the timeline scroll fix, the context circle's compact button.
cd "$(dirname "$0")"
for p in forks/herdr-chat/*.patch; do patch -p0 --forward < "$p" || true; done

# pi: link pi/ into place. Anything already there moves to <name>.bak.
link() {
  [ -L "$2" ] && return
  [ -e "$2" ] && mv "$2" "$2.bak"
  mkdir -p "$(dirname "$2")"
  ln -s "$1" "$2"
}
for f in pi/agent/*; do link "$PWD/$f" "$HOME/.pi/agent/${f##*/}"; done
for s in pi/skills/*; do link "$PWD/$s" "$HOME/.agents/skills/${s##*/}"; done
link "$PWD/pi/skill-lock.json" "$HOME/.agents/.skill-lock.json"
# pstack (poteto's skills), which pi/agent/settings.json loads skills from.
[ -d ~/.pi/agent/cursor-plugins ] || git clone --filter=blob:none https://github.com/cursor/plugins ~/.pi/agent/cursor-plugins

# Optional: lets space-folders turn a site's favicon.ico into a folder icon.
command -v magick >/dev/null 2>&1 || echo "optional: brew install imagemagick"
