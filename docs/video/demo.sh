#!/bin/sh
# Builds ~/herdr-demo, the throwaway projects the setup video is recorded in: no real work shows.
#   docs/video/demo.sh
set -eu
root="$HOME/herdr-demo"
rm -rf "$root"
mkdir -p "$root"

# acme-api: a history with branches, merges, tags and a remote, for the git graph.
"$(dirname "$0")/acme-api.sh" "$root/acme-api" >/dev/null

repo() { # dir, then "author|message" lines on stdin
  mkdir -p "$1" && cd "$1" && git init -q -b main
  hours=200
  while IFS='|' read -r who msg; do
    hours=$((hours - 9))
    printf '%s\n' "$msg" >> NOTES.md
    git add -A
    GIT_AUTHOR_DATE="@$(( $(date +%s) - hours * 3600 )) +0000" GIT_COMMITTER_DATE="@$(( $(date +%s) - hours * 3600 )) +0000" \
      git -c user.name="$who" -c user.email=demo@example.com commit -q -m "$msg"
  done
}
repo "$root/acme-web" <<'L'
Grace Hopper|chore: scaffold the storefront
Grace Hopper|feat(cart): cart drawer
Alan Turing|feat(checkout): address step
L
repo "$root/dotfiles" <<'L'
Ada Lovelace|zsh: prompt with git branch
Ada Lovelace|git: lola and friends
L
echo "$root"
