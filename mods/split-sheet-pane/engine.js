// Shared by tabs-titled, menu-split and tab-split (mods can only import from their own
// folder, so install.sh keeps identical copies). The engine is mods/tab-split/tab_split.py.
import { exec, appHome, notify, panes, spaces, shared, setShared, run } from "herdr";

// Runs the engine; shows a toast when it refuses or fails. Resolves with its JSON result.
export async function runEngine(args) {
  let r;
  try {
    r = await exec("/usr/bin/python3", [`${appHome()}/mods/tab-split/tab_split.py`, ...args], { timeout: 120000 });
  } catch (e) {
    r = { code: -1, stdout: "", stderr: String(e) };
  }
  let out;
  try {
    out = JSON.parse(r.stdout.trim().split("\n").pop());
  } catch (_e) {
    out = { ok: false, error: (r.stderr || r.stdout || "the tab split engine failed").trim().slice(0, 300) };
  }
  if (!out.ok) notify({ title: "Tab split", body: out.error, level: "error" });
  return out;
}

// herdr-app ls can't see mod panes, so the engine can't refuse these tabs itself.
export function hasModPane(tabId) {
  return panes().some((p) => p.tab === tabId && p.terminal === null);
}

export function shownSpace() {
  return spaces().find((s) => s.active) ?? null;
}

// Whether tabId can be joined into the tab being shown.
export function joinable(tabId) {
  const space = shownSpace();
  const shown = space?.tabs.find((t) => t.active);
  return Boolean(space && !space.machine && shown && shown.id !== tabId && space.tabs.some((t) => t.id === tabId) && !hasModPane(tabId));
}

// The tab after the shown one in its space (skipping settled tabs, wrapping), or null.
export function nextTab() {
  const space = shownSpace();
  const tabs = (space?.tabs ?? []).filter((t) => !t.settled || t.active);
  const i = tabs.findIndex((t) => t.active);
  if (i < 0 || tabs.length < 2) return null;
  return tabs[(i + 1) % tabs.length];
}

// Dragging a pane out of a split: the pane header (pane-titled) records the press here and
// the tab bar (tabs-titled) acts on the release. A press that ends anywhere else leaves a
// stale record, so it only counts for a few seconds.
const DRAG = "tabsplit.drag";
const DRAG_TTL_MS = 15000;

export function startPaneDrag(pane, terminal) {
  setShared(DRAG, { pane, terminal, at: Date.now() });
}

export function paneDrag() {
  const d = shared(DRAG);
  return d && typeof d.at === "number" && Date.now() - d.at < DRAG_TTL_MS ? d : null;
}

export function endPaneDrag() {
  if (shared(DRAG)) setShared(DRAG, null);
}

// Whether a pane can be dragged out: a terminal pane that shares its tab with another one.
export function canDragOut(pane) {
  const me = panes().find((p) => p.pane === pane);
  if (!me?.terminal) return false;
  if (spaces().find((s) => s.tabs.some((t) => t.id === me.tab))?.machine) return false;
  return panes().filter((p) => p.tab === me.tab && p.terminal).length > 1;
}

// Moves the dragged pane into its own tab, placed at index (1-based, as tab.move takes it)
// or left where the engine puts it when index is null.
export async function dropPaneInBar(drag, index) {
  endPaneDrag();
  const out = await runEngine(["ungroup", "--pane", drag.pane]);
  if (out.ok && out.tab && index != null) run("tab.move", { id: out.tab, index });
  return out;
}
