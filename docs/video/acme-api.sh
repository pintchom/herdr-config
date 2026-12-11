#!/bin/sh
# Builds the demo repository the walkthrough video is recorded on: no real project data.
#   video/demo-repo.sh /tmp/lola-showcase
set -eu
dir=${1:-/tmp/lola-showcase}
rm -rf "$dir" "$dir-origin.git" "$dir-worktrees"
git init -q --bare -b main "$dir-origin.git"
git clone -q "$dir-origin.git" "$dir" 2>/dev/null
cd "$dir"

now=$(date +%s)
hours=340 # the first commit, this many hours ago; each commit steps forward
commit() { # author, message. Each commit changes real files, so details and diffs have content.
  hours=$((hours - ${STEP:-6}))
  when="@$((now - hours * 3600)) +0000"
  scope=$(printf %s "$2" | sed -n 's/^[a-z]*(\([a-z]*\)).*/\1/p')
  mkdir -p "src/${scope:-core}"
  printf '// %s\nexport function step%s() {\n  return "%s";\n}\n\n' "$2" "$hours" "$1" >> "src/${scope:-core}/index.ts"
  printf -- '- %s\n' "$2" >> CHANGELOG.md
  git add -A
  GIT_AUTHOR_DATE="$when" GIT_COMMITTER_DATE="$when" \
    git -c user.name="$1" -c user.email="$(echo "$1" | tr 'A-Z ' 'a-z.')@example.com" commit -q -m "$2"
}
merge() { # branch, message
  hours=$((hours - 3))
  when="@$((now - hours * 3600)) +0000"
  GIT_AUTHOR_DATE="$when" GIT_COMMITTER_DATE="$when" \
    git -c user.name="Ada Lovelace" -c user.email=ada@example.com merge -q --no-ff --no-edit -m "$2" "$1" >/dev/null 2>&1 || {
      git checkout -q --theirs -- . 2>/dev/null; cat CHANGELOG.md | sort -u > CHANGELOG.tmp && mv CHANGELOG.tmp CHANGELOG.md
      git add -A
      GIT_AUTHOR_DATE="$when" GIT_COMMITTER_DATE="$when" git -c user.name="Ada Lovelace" -c user.email=ada@example.com commit -q --no-edit
    }
}

commit "Ada Lovelace" "chore: initial project layout"
commit "Ada Lovelace" "build: add CI pipeline and lint config"
commit "Grace Hopper" "feat(api): health check endpoint"
git tag v0.9
git checkout -q -b feature/checkout-flow
commit "Grace Hopper" "feat(checkout): cart summary component"
commit "Grace Hopper" "feat(checkout): address form with validation"
git checkout -q main
commit "Alan Turing" "fix(api): return 404 for unknown orders"
git checkout -q -b fix/rounding
commit "Katherine Johnson" "fix(money): round half to even on totals"
git checkout -q feature/checkout-flow
commit "Grace Hopper" "feat(checkout): pay with saved card"
commit "Margaret Hamilton" "test(checkout): end-to-end happy path"
git checkout -q main
merge fix/rounding "Merge branch 'fix/rounding'"
merge feature/checkout-flow "Merge branch 'feature/checkout-flow'"
git tag v1.0
git checkout -q -b feature/webhooks
commit "Linus Torvalds" "feat(webhooks): signed delivery with retries"
commit "Linus Torvalds" "feat(webhooks): dead-letter queue"
git push -q origin feature/webhooks
git checkout -q main
git branch -q -D feature/webhooks
git checkout -q -b feature/search
commit "Katherine Johnson" "feat(search): index orders by customer"
commit "Katherine Johnson" "feat(search): query parser with filters"
git checkout -q main
commit "Alan Turing" "perf(db): batch inserts for order lines"
git checkout -q -b feature/refunds
commit "Margaret Hamilton" "feat(refunds): partial refunds"
commit "Margaret Hamilton" "feat(refunds): refund reasons and audit log"
git checkout -q main
commit "Ada Lovelace" "docs: payments architecture overview"
merge feature/refunds "Merge branch 'feature/refunds'"
git tag v1.1
git checkout -q feature/search
STEP=2 commit "Katherine Johnson" "feat(search): highlight matches"
git push -q -u origin feature/search 2>/dev/null
git checkout -q main
STEP=2 commit "Grace Hopper" "fix(checkout): keep cart when session refreshes"
STEP=2 commit "Alan Turing" "chore(deps): bump payment SDK"
git push -q origin main v0.9 v1.0 v1.1 2>/dev/null
git checkout -q -b fix/session-timeout
STEP=1 commit "Linus Torvalds" "fix(auth): extend idle session timeout"
git checkout -q main
# An agent works on feature/search in its own worktree.
git worktree add -q "$dir-worktrees/feature-search" feature/search
echo "$dir"
