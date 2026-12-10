// herdr-chat's chats as split panes: what kind of pane has the focus, and the props a new chat
// pane needs. herdr-chat (github.com/ChmaraX/herdr-chat) opens chats as tabs from its launcher
// (its new-chat mod); a chat is its `chat` mod with props { chat, provider, cwd }, so a split
// with the same mod and props is the same chat, as a pane. Its chats run on this computer only.

import { exec, panes } from "herdr";

// A new chat's props: a fresh id (herdr-chat's are "c-" and 8 hex digits) and the agent.
export function newChat(provider, cwd) {
  const id = (Math.random().toString(16).slice(2) + Math.random().toString(16).slice(2)).slice(0, 8);
  return { chat: `c-${id}`, provider, ...(cwd ? { cwd } : {}) };
}

// The chat a pane shows, { provider, cwd }, or null for anything else (a terminal, another
// mod). panes() names a mod pane's mod but not its props, so the provider comes from the
// core's layout document, as herdr-chat itself reads it (its chat mod's hostpane.js).
export async function chatIn(pane) {
  if (panes().find((p) => p.pane === pane)?.mod !== "chat") return null;
  let props = null;
  const walk = (n) => {
    if (!n || props) return;
    if (n.id === pane && n.content?.mod === "chat") props = n.content.props ?? {};
    for (const c of n.children ?? []) walk(c);
  };
  for (const s of (await layoutDoc())?.spaces ?? []) for (const t of s.tabs ?? []) walk(t.root);
  return props?.provider ? { provider: props.provider, cwd: props.cwd ?? null } : null;
}

// How many hidden panes a tab has in the layout document. A new chat starts a host terminal in
// its tab and hides it by writing the document itself; a layout change of ours at the same time
// (a pane.swap) races that write ("Layout changed elsewhere"). Waiting for the count to grow
// waits that write out.
export async function hiddenIn(tab) {
  let n = 0;
  const walk = (node) => { if (!node) return; if (node.hidden) n++; for (const c of node.children ?? []) walk(c); };
  for (const s of (await layoutDoc())?.spaces ?? []) for (const t of s.tabs ?? []) if (t.id === tab) walk(t.root);
  return n;
}

// Whether pane `a` comes before pane `b` in the tab as drawn (left of it, or above it), per the
// layout document; null when either isn't there.
export async function comesFirst(tab, a, b) {
  const order = [];
  const walk = (node) => { if (!node) return; order.push(node.id); for (const c of node.children ?? []) walk(c); };
  for (const s of (await layoutDoc())?.spaces ?? []) for (const t of s.tabs ?? []) if (t.id === tab) walk(t.root);
  const i = order.indexOf(a), j = order.indexOf(b);
  return i < 0 || j < 0 ? null : i < j;
}

// The app's layout document ("herdr-app") from herdr-core, over one `hc connect` request.
async function layoutDoc() {
  const hello = '{"jsonrpc":"2.0","id":1,"method":"hello","params":{"generation":1}}';
  const req = '{"jsonrpc":"2.0","id":2,"method":"doc.get","params":{"name":"herdr-app"}}';
  const r = await exec("/bin/sh", ["-c",
    `HC=$(command -v hc || echo "$HOME/.local/bin/hc"); { printf '%s\\n' '${hello}'; printf '%s\\n' '${req}'; } | "$HC" connect`]);
  if (r.code !== 0) return null;
  for (const line of r.stdout.split("\n")) {
    try { const m = JSON.parse(line); if (m?.id === 2) return m.result?.value ?? null; } catch {}
  }
  return null;
}
