// Local checkouts: finds where a GitHub repo lives on disk (from the folders your spaces use)
// and opens a PR's branch there in a new space.

import { exec, spaces, focused, run, shared, setShared } from "herdr";

const GITHUB_REMOTE = /github\.com[:/]([\w.-]+)\/([\w.-]+?)(?:\.git)?\s/i;

async function git(args, on) {
  try {
    const r = await exec("git", args, { on, timeout: 10000 });
    return r.code === 0 ? r.stdout.trim() : null;
  } catch {
    return null;
  }
}

// The repo's root if `folder` is a checkout of `repo` (any remote counts, so forks work).
async function rootIfRepo(folder, on, repo) {
  const remotes = await git(["-C", folder, "remote", "-v"], on);
  const matches = (remotes ?? "").split("\n").some((line) => {
    const m = GITHUB_REMOTE.exec(line);
    return m && `${m[1]}/${m[2]}`.toLowerCase() === repo.toLowerCase();
  });
  return matches ? git(["-C", folder, "rev-parse", "--show-toplevel"], on) : null;
}

// The space to open the tab in and the repo's root. The focused space wins if it's in the repo.
async function findCheckout(repo) {
  const current = focused()?.space;
  const list = [...spaces()].sort((a, b) => (b.id === current) - (a.id === current));
  const checked = new Map();
  for (const space of list) {
    if (!space.folder) continue;
    const at = `${space.machine ?? ""}:${space.folder}`;
    if (!checked.has(at)) checked.set(at, rootIfRepo(space.folder, space.machine, repo));
    const root = await checked.get(at);
    if (root) return { space, root };
  }
  return null;
}

// The folder where `branch` is already checked out (the main checkout or a worktree), or null.
async function checkedOutAt(root, branch, on) {
  const out = await git(["-C", root, "worktree", "list", "--porcelain"], on);
  for (const block of (out ?? "").split("\n\n")) {
    const path = /^worktree (.+)$/m.exec(block)?.[1];
    if (path && block.includes(`\nbranch refs/heads/${branch}`)) return path;
  }
  return null;
}

// The space-folders mod files the next new space under a sidebar folder when told first,
// through its "space-folders.new" shared key (see newSpaceIn in mods/space-folders/folders.js).
// Puts the new space in the same sidebar folder as `space`. Does nothing without space-folders.
function fileWith(space) {
  const machine = space.machine ?? null;
  const localId = machine ? space.id.slice(machine.length + 1) : space.id;
  const folder = shared("space-folders")?.[machine ?? ""]?.of?.[localId];
  if (!folder) return;
  setShared("space-folders.new", { machine, id: folder, before: spaces().map((s) => s.id), until: Date.now() + 60000 });
}

// Opens a new space on the PR's branch, in the repo's checkout and under the same sidebar
// folder as the space it found the repo through. If a worktree already has the branch, the
// space opens there; otherwise `gh pr checkout` switches the checkout to it.
// Throws with a readable message when there's no checkout to use.
export async function checkoutPr(pr, branch) {
  const found = await findCheckout(pr.repo);
  if (!found) throw new Error(`None of your spaces is in a checkout of ${pr.repo}.`);
  const { space, root } = found;
  const existing = branch ? await checkedOutAt(root, branch, space.machine) : null;
  fileWith(space);
  run("space.new", {
    machine: space.machine ?? "",
    folder: existing ?? root,
    name: branch ?? `#${pr.number}`,
    // Runs in your interactive shell, which stays open afterwards.
    ...(existing ? {} : { argv: ["gh", "pr", "checkout", String(pr.number)] }),
  });
}
