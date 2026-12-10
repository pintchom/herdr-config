// Collapsing a pane of a split down to its header strip, and expanding it back (cmd-shift-h, or
// a click on the collapsed pane's header in split-sheet-pane).
//
// A collapse is an ordinary resize: the pane's border slides toward it in a few quick steps (the
// animation) until Herdr's minimum pane size (24px, the header strip) stops it, so the pane stays
// in the grid, running. Which panes are collapsed, and the share of their split each had, is
// shared state ("split.collapsed"), so the pane headers can draw the strip. Expanding slides the
// border back by the px the pane had: its share then, minus its share now, times the split's
// length, which the collapsed pane's share gives (24px is that share of it).

import { focused, panes, run, notify, shared, setShared } from "herdr";
import { getDoc, walk } from "./doc.js";

const KEY = "split.collapsed";
const MIN = 24; // Herdr's smallest pane, px along the split
// Herdr applies one resize per drawn frame from the size it last drew, so steps closer than
// ~50ms lose distance: six steps, 45ms apart.
const FRAMES = 6, FRAME_MS = 45;

export function collapsedPanes() {
  const v = shared(KEY);
  return v && typeof v === "object" && !Array.isArray(v) ? v : {};
}

function setCollapsed(map) {
  setShared(KEY, map);
}

// Forget panes that are gone (closed, or their tab closed). Only once panes have loaded.
export function forgetGone() {
  const all = panes();
  if (!all.length) return;
  const map = collapsedPanes(), ids = Object.keys(map);
  const live = ids.filter((id) => all.some((p) => p.pane === id));
  if (live.length !== ids.length) setCollapsed(Object.fromEntries(live.map((id) => [id, map[id]])));
}

const weight = (n) => (typeof n.size?.weight === "number" ? n.size.weight : 1);
const firstLeaf = (n) => (n.children?.length ? firstLeaf(n.children.find((c) => !c.hidden) ?? n.children[0]) : n);

// Where `pane` sits: the nearest split above it with two or more drawn children, along which a
// resize moves its border. {axis: "column" | "row", last, share, next (a pane to focus)} or null
// (alone in its tab). Hidden children (herdr-chat's hosts) take no room, so they don't count.
function placeOf(doc, pane) {
  let path = null;
  for (const s of doc?.spaces ?? []) for (const t of s.tabs ?? []) {
    const find = (n, up) => {
      if (path) return;
      if (n.id === pane) { path = [...up, n]; return; }
      for (const c of n.children ?? []) find(c, [...up, n]);
    };
    if (t.root) find(t.root, []);
  }
  if (!path) return null;
  for (let i = path.length - 2; i >= 0; i--) {
    const split = path[i], slot = path[i + 1];
    const shown = (split.children ?? []).filter((c) => !c.hidden);
    if (shown.length < 2 || (split.type !== "row" && split.type !== "column")) continue;
    if (shown.some((c) => c.size?.px !== undefined)) return null;
    const at = shown.indexOf(slot);
    const total = shown.reduce((sum, c) => sum + weight(c), 0);
    const last = at === shown.length - 1;
    return { axis: split.type, last, share: weight(slot) / total, next: firstLeaf(shown[last ? at - 1 : at + 1]).id };
  }
  return null;
}

// The side a collapse moves the border to: a last pane's leading border moves toward the end,
// any other pane's trailing border toward the start.
function shrinkSide({ axis, last }) {
  return axis === "column" ? (last ? "down" : "up") : last ? "right" : "left";
}
const opposite = { up: "down", down: "up", left: "right", right: "left" };

// Ease-out steps that add up to `px`, one per frame.
async function slide(pane, side, px, sleep) {
  let done = 0;
  for (let i = 1; i <= FRAMES; i++) {
    const to = Math.round(px * (1 - (1 - i / FRAMES) ** 3));
    if (to > done) run("pane.resize", { direction: side, pane, px: to - done });
    done = to;
    await sleep(FRAME_MS);
  }
}

// The split's length in px, from the last collapse or expand on that axis (a guess for the
// collapse slide only; the final step always reaches the minimum).
function lastLength(axis) {
  const n = Number(localStorage.getItem(`length.${axis}`));
  return n > 0 ? n : axis === "row" ? 1400 : 900;
}

export async function collapse(pane, sleep) {
  const p = panes().find((x) => x.pane === pane);
  if (!p) return;
  if (p.zoomed) run("pane.zoom", { pane });
  let place;
  try { place = placeOf((await getDoc()).value, pane); } catch (e) {
    return notify({ title: "Collapse pane", body: `Couldn't read the layout: ${e.message}`, level: "error" });
  }
  if (!place) return notify({ title: "Collapse pane", body: "That pane isn't in a split.", level: "warning" });
  setCollapsed({ ...collapsedPanes(), [pane]: { axis: place.axis, last: place.last, share: place.share } });
  if (focused()?.pane === pane) {
    run("pane.focus", { pane: place.next });
    last = { pane, next: place.next };
  }
  const side = shrinkSide(place);
  await slide(pane, side, Math.max(0, place.share * lastLength(place.axis) - MIN), sleep);
  run("pane.resize", { direction: side, pane, px: 10000 });
  // A pane split off moments ago sometimes ignores the first resizes: if the document still
  // has it at its old size, push it shut again.
  for (let i = 0; i < 3; i++) {
    await sleep(600);
    let now = null;
    try { now = placeOf((await getDoc()).value, pane); } catch {}
    if (!now || now.share < place.share * 0.5 || !collapsedPanes()[pane]) return;
    run("pane.resize", { direction: side, pane, px: 10000 });
  }
}

export async function expand(pane, sleep) {
  const entry = collapsedPanes()[pane];
  const rest = { ...collapsedPanes() };
  delete rest[pane];
  setCollapsed(rest);
  if (!entry) return;
  // The app writes a resize into the document a moment after making it: a collapse just made
  // may not be there yet. Wait (up to ~1.5s) for the pane's share to drop.
  let place = null;
  for (let i = 0; i < 8; i++) {
    try { place = placeOf((await getDoc()).value, pane); } catch { place = null; }
    if (!place || place.share < entry.share * 0.8) break;
    await sleep(200);
  }
  if (place && place.share < entry.share) {
    const length = MIN / place.share;
    localStorage.setItem(`length.${place.axis}`, String(Math.round(length)));
    const side = opposite[shrinkSide(place)];
    await slide(pane, side, (entry.share - place.share) * length, sleep);
    // A step can still come up short: once the document has the slide, top up what's missing.
    await sleep(500);
    let now = null;
    try { now = placeOf((await getDoc()).value, pane); } catch {}
    const missing = now ? Math.round((entry.share - now.share) * length) : 0;
    if (now && now.share > place.share && missing > 4) run("pane.resize", { direction: side, pane, px: missing });
  }
  run("pane.focus", { pane });
}

// cmd-shift-h: the focused pane, collapsed or expanded.
// The pane cmd-shift-h collapsed last, and the pane the focus went to: pressed again before the
// focus moves on, cmd-shift-h opens that pane again instead of collapsing its neighbor.
let last = null;

export async function toggleFocused(sleep) {
  const pane = focused()?.pane;
  if (!pane) return;
  const undo = last && last.next === pane && collapsedPanes()[last.pane] ? last.pane : null;
  last = null;
  if (undo) await expand(undo, sleep);
  else if (collapsedPanes()[pane]) await expand(pane, sleep);
  else await collapse(pane, sleep);
}
