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

# Optional: lets space-folders turn a site's favicon.ico into a folder icon.
command -v magick >/dev/null 2>&1 || echo "optional: brew install imagemagick"
