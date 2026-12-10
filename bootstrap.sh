#!/bin/sh
# Installs what this repo can't hold as plain files. Run it once after cloning,
# with the Herdr app open.
set -eu

# herdr-chat: native chat for pi, Claude Code and Codex. Its installer writes its
# mods with absolute paths for this machine, so they aren't in the repo.
# --no-subagents: leave ~/.pi/agent/AGENTS.md and ~/.claude/CLAUDE.md alone.
curl -fsSL https://raw.githubusercontent.com/ChmaraX/herdr-chat/main/install.sh |
  sh -s -- --version 0.7.0 --no-subagents

# Our fix for herdr-chat's timeline jumping while you scroll up.
cd "$(dirname "$0")"
patch -p0 --forward < forks/herdr-chat/timeline-scroll.patch || true

# Optional: lets space-folders turn a site's favicon.ico into a folder icon.
command -v magick >/dev/null 2>&1 || echo "optional: brew install imagemagick"
