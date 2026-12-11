// The PRs we track and the folders they're filed in. Each top-level sidebar folder has its own
// list (see scope.js): data/pr-tracker/<scope>/tracked.json, a JSON file anyone can edit (this
// panel, an agent, jq). The panel watches data/pr-tracker, so outside edits show up on their own.
//   {"prs": ["https://github.com/owner/repo/pull/123", ...],
//    "folders": [{"id": "k3x9q", "name": "swift", "color": "ansi6", "prs": ["https://github.com/owner/repo/pull/123"]}]}
// A folder's color is a theme slot ("ansi1".."ansi6", the space-folders palette) or "#rrggbb"; none is grey.
// A PR in a folder is tracked too, and still shows under its status. A folder's "prs" order is
// the order it shows in. A folder written without an id gets one from its name.

import { appHome, readTextFile, writeTextFile } from "herdr";
import * as fs from "fs/promises";

export const storeRoot = () => `${appHome()}/data/pr-tracker`;
const scopeDir = (scope) => `${storeRoot()}/${scope}`;
const storeFile = (scope) => `${scopeDir(scope)}/tracked.json`;

// A PR link, or the owner/repo#123 shorthand.
const PR_URL = /^(?:https?:\/\/)?github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)/i;
const PR_SHORT = /^([\w.-]+)\/([\w.-]+)#(\d+)$/;

export function parsePr(text) {
  const s = String(text ?? "").trim();
  const m = PR_URL.exec(s) ?? PR_SHORT.exec(s);
  if (!m) return null;
  const [, owner, repo, number] = m;
  return {
    key: `${owner}/${repo}#${number}`.toLowerCase(),
    repo: `${owner}/${repo}`,
    number: Number(number),
    url: `https://github.com/${owner}/${repo}/pull/${number}`,
  };
}

export const newFolderId = () => Math.random().toString(36).slice(2, 8);

const asList = (v) => (Array.isArray(v) ? v : []);
const COLOR = /^(ansi[1-6]|#[0-9a-f]{6})$/i;

// state: { prs: [pr], folders: [{ id, name, prs: [key] }] }. Invalid entries and duplicates
// are dropped; a broken file reads as empty.
function parse(text) {
  let raw;
  try { raw = JSON.parse(text ?? "{}") ?? {}; } catch { raw = {}; }
  const prs = new Map();
  const add = (entry) => {
    const pr = parsePr(entry);
    if (pr && !prs.has(pr.key)) prs.set(pr.key, pr);
    return pr;
  };
  for (const entry of asList(raw.prs)) add(entry);
  const folders = [];
  for (const f of asList(raw.folders)) {
    if (typeof f?.name !== "string" || !f.name.trim()) continue;
    const id = typeof f.id === "string" && f.id ? f.id : `name-${f.name}`;
    if (folders.some((x) => x.id === id)) continue;
    const keys = [];
    for (const entry of asList(f.prs)) {
      const pr = add(entry);
      if (pr && !keys.includes(pr.key)) keys.push(pr.key);
    }
    folders.push({ id, name: f.name, color: COLOR.test(f.color ?? "") ? f.color : null, prs: keys });
  }
  return { prs: [...prs.values()], folders };
}

function serialize(state) {
  const url = new Map(state.prs.map((p) => [p.key, p.url]));
  const file = {
    prs: state.prs.map((p) => p.url),
    folders: state.folders.map((f) => ({ id: f.id, name: f.name, ...(f.color ? { color: f.color } : {}), prs: f.prs.map((k) => url.get(k)).filter(Boolean) })),
  };
  return JSON.stringify(file, null, 2) + "\n";
}

const withFolder = (state, id, change) => ({ ...state, folders: state.folders.map((f) => (f.id === id ? change(f) : f)) });

// Every change to the list, as a pure function of the state: null means nothing to change.
// The panel runs them on its own copy first so a drag lands at once, then `apply` writes them.
export const edits = {
  track: (s, pr) => (s.prs.some((p) => p.key === pr.key) ? null : { ...s, prs: [pr, ...s.prs] }),
  untrack: (s, key) => ({ prs: s.prs.filter((p) => p.key !== key), folders: s.folders.map((f) => ({ ...f, prs: f.prs.filter((k) => k !== key) })) }),
  createFolder: (s, id, name) => ({ ...s, folders: [...s.folders, { id, name, color: null, prs: [] }] }),
  renameFolder: (s, id, name) => withFolder(s, id, (f) => ({ ...f, name })),
  colorFolder: (s, id, color) => withFolder(s, id, (f) => ({ ...f, color })),
  deleteFolder: (s, id) => ({ ...s, folders: s.folders.filter((f) => f.id !== id) }),
  // Puts `key` at `index` in folder `to`, counting the folder without it (Infinity: last).
  // `from`, when it's another folder, loses it: dragging between folders moves.
  place: (s, key, to, index, from = null) => {
    if (!s.prs.some((p) => p.key === key) || !s.folders.some((f) => f.id === to)) return null;
    const moved = from && from !== to ? withFolder(s, from, (f) => ({ ...f, prs: f.prs.filter((k) => k !== key) })) : s;
    return withFolder(moved, to, (f) => {
      const rest = f.prs.filter((k) => k !== key);
      rest.splice(Math.max(0, Math.min(index, rest.length)), 0, key);
      return { ...f, prs: rest };
    });
  },
  removeFromFolder: (s, id, key) => withFolder(s, id, (f) => ({ ...f, prs: f.prs.filter((k) => k !== key) })),
};

export const ensureRoot = () => fs.mkdir(storeRoot(), { recursive: true });

export async function loadState(scope) {
  await fs.mkdir(scopeDir(scope), { recursive: true });
  return parse(await readTextFile(storeFile(scope)));
}

// Runs edits[name] on the scope's file: read, change, write only if nobody wrote in between,
// retry if they did. Resolves true when it changed something.
export async function apply(scope, name, ...args) {
  for (let attempt = 0; ; attempt++) {
    await fs.mkdir(scopeDir(scope), { recursive: true });
    const text = await readTextFile(storeFile(scope));
    const next = edits[name](parse(text), ...args);
    if (!next) return false;
    try {
      await writeTextFile(storeFile(scope), serialize(next), text);
      return true;
    } catch (e) {
      if (attempt >= 2) throw e;
    }
  }
}
