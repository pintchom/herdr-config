// The core's layout document ("herdr-app"): every space's tabs and their pane trees, as the app
// saves them. Read with doc.get, written with doc.set and the version read, over `hc connect`
// (herdr-chat's hostpane.js does the same). Some things have no command, a pane's `hidden` among
// them, so they are written here.

import { exec, panes, spaces } from "herdr";

const HELLO = '{"jsonrpc":"2.0","id":1,"method":"hello","params":{"generation":1}}';
const q = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;

// One request: its result, or a thrown error (`kind` from the core, "conflict" for a stale version).
async function rpc(method, params) {
  const req = JSON.stringify({ jsonrpc: "2.0", id: 2, method, params });
  const r = await exec("/bin/sh", ["-c",
    `HC=$(command -v hc || echo "$HOME/.local/bin/hc"); { printf '%s\\n' ${q(HELLO)}; printf '%s\\n' ${q(req)}; } | "$HC" connect`]);
  if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim() || `hc connect: exit ${r.code}`);
  for (const line of r.stdout.split("\n")) {
    let m;
    try { m = JSON.parse(line); } catch { continue; }
    if (m?.id !== 2) continue;
    if (m.error) throw Object.assign(new Error(m.error.message ?? `${method} failed`), { kind: m.error.data?.kind ?? null });
    return m.result;
  }
  throw new Error(`${method}: no answer`);
}

// {value, version}; value is null when there's no document yet.
export async function getDoc() {
  const r = await rpc("doc.get", { name: "herdr-app" });
  return { value: r?.value ?? null, version: r?.version ?? 0 };
}

export function walk(node, f, parent = null) {
  if (!node) return;
  f(node, parent);
  for (const c of node.children ?? []) walk(c, f, node);
}

// The tab whose tree holds `pane`, or null.
export function tabOf(doc, pane) {
  for (const s of doc?.spaces ?? []) for (const t of s.tabs ?? []) {
    let found = false;
    walk(t.root, (n) => { if (n.id === pane) found = true; });
    if (found) return t;
  }
  return null;
}

// Whether the document holds what the app shows now (the same tabs and panes). The app writes its
// own changes a moment after making them; a write of ours landing first makes it take ours and
// drop its change ("Layout changed elsewhere"), so a write waits for this. This machine's ids only.
function inStep(doc) {
  const docTabs = new Set(), docPanes = new Set();
  for (const s of doc?.spaces ?? []) for (const t of s.tabs ?? []) {
    docTabs.add(t.id);
    walk(t.root, (n) => { if (!n.children?.length) docPanes.add(n.id); });
  }
  const local = (id) => !String(id).includes("/");
  const appTabs = spaces().flatMap((s) => s.tabs.map((t) => t.id)).filter(local);
  const appPanes = panes().map((p) => p.pane).filter(local);
  return appTabs.length === docTabs.size && appTabs.every((t) => docTabs.has(t))
    && appPanes.length === docPanes.size && appPanes.every((p) => docPanes.has(p));
}

// Change the document with `edit(doc)` and write it back. `edit` changes the value in place and
// returns a result, or null for nothing to write. Waits (up to ~3s) for the app's own pending
// change, and reads again after a conflict. Resolves to edit's result, or throws.
export async function editDoc(edit, sleep) {
  for (let i = 0; i < 30; i++) {
    const { value, version } = await getDoc();
    if (!value?.spaces) throw new Error("no layout document");
    if (!inStep(value)) { await sleep(100); continue; }
    const result = edit(value);
    if (result === null) return null;
    try {
      await rpc("doc.set", { name: "herdr-app", value, version });
      return result;
    } catch (e) {
      if (e.kind !== "conflict") throw e;
      await sleep(100);
    }
  }
  throw new Error("the layout kept changing");
}
