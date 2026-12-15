// Linked GitHub PRs: your folders on top, then Ready / Draft / Merged / Closed. Every PR shows
// under its status, and also in any folder it's filed in. Each row has a status circle and its
// CI progress (done/total: orange while running, then green or red). Click a PR for its failing
// steps and latest comments; right-click for more. Drag a PR to reorder it inside a folder, or
// onto a folder to file it there. The list lives in store.js's file.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { theme, props, checking, watchFolder, window, openOverlay, notify } from "herdr";
import { loadState, apply, edits, parsePr, storeRoot, ensureRoot } from "./store.js";
import { currentScope } from "./scope.js";
import { fetchPr, fetchComments, ciSummary } from "./github.js";
import { renderDetail } from "./detail.js";
import { renderMenu } from "./menu.js";
import { FolderPrompt } from "./prompt.js";
import { ciColor, tint, folderColor } from "./ui.js";

const GROUPS = [
  { id: "ready", label: "Ready" },
  { id: "draft", label: "Draft" },
  { id: "merged", label: "Merged" },
  { id: "closed", label: "Closed" },
];
// Merged and closed PRs don't change: fetched once, then never polled.
const FINAL = new Set(["merged", "closed"]);
const POLL_MS = 60000;
const PARALLEL = 4;

function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key) ?? "null") ?? fallback; } catch { return fallback; }
}
const message = (e) => String(e?.message ?? e);

export default class PrTracker extends View {
  init(_props, cx) {
    const p = props();
    if (p?.menu || p?.folderMenu) return;
    if (p?.prompt) {
      this.prompt = new FolderPrompt(p, cx);
      return;
    }
    this.scope = null;                     // { id, name }: whose list we show (see scope.js); set by render
    this.states = {};                      // scope id -> its list as last read, so switching back is instant
    this.state = { prs: [], folders: [] }; // the shown scope's list (see store.js)
    this.prs = load("prs", {});            // key -> { data, error }, every scope's; cached so a restart shows the last state at once
    this.open = new Set(load("open", ["ready"]));    // status groups shown open
    this.folded = new Set(load("folded", []));       // folders shown closed
    this.inflight = new Set();
    this.detail = null;                    // key of the PR in the detail view
    this.comments = {};                    // key -> { items, error, loading }
    this.drag = null;                      // { key, from: folder id | null } while the left button is down on a row
    this.over = null;                      // where it would land: { folder, key: row | null (end), index }
    this.input = InputState.new({ placeholder: "Paste a PR link, Enter to track" });
    this.input.on("submit", (_e, cx) => this.add(cx));
    this.input.on("change", (_e, cx) => {
      if (!this.error) return;
      this.error = null;
      cx.notify();
    });
    if (checking()) return;

    // Outside edits to any list (an agent tracking its PR, the folder dialog) show up right away.
    cx.spawn(async (cx) => {
      try { await ensureRoot(); } catch { return; }
      for (;;) {
        let changed;
        try { changed = await watchFolder(storeRoot()); } catch { return; } // the poll still rereads the file
        if (!changed.length) return; // cancelled
        // Herdr keeps this mod's localStorage in the same folder (store.json): not a list change.
        if (changed.every((path) => path.endsWith("/store.json"))) continue;
        await this.reload(cx);
      }
    });
    cx.timer.every(POLL_MS, (cx) => {
      if (window()?.visible === false) return;
      cx.spawn(async (cx) => this.reload(cx, true));
    });
  }

  get tracked() {
    return this.state.prs;
  }

  // Render calls this when the space you're in belongs to another top-level folder.
  enterScope(scope, cx) {
    this.scope = scope;
    this.state = this.states[scope.id] ?? { prs: [], folders: [] };
    this.detail = this.drag = this.over = this.error = null;
    if (!checking()) cx.spawn(async (cx) => this.reload(cx));
  }

  // Rereads the shown scope's list and fetches its new PRs (and its ready ones on `refresh`).
  // Drafts, merged and closed PRs are fetched once; opening one refreshes it.
  async reload(cx, refresh = false) {
    const scope = this.scope;
    if (!scope) return;
    try {
      const state = await loadState(scope.id);
      this.states[scope.id] = state;
      if (this.scope !== scope) return; // switched while reading
      this.state = state;
      this.storeError = null;
    } catch (e) {
      this.storeError = `Couldn't read the PR list: ${message(e)}`;
    }
    if (this.detail && !this.tracked.some((p) => p.key === this.detail)) this.detail = null;
    cx.notify();
    const due = this.tracked.filter((p) => {
      const data = this.prs[p.key]?.data;
      return !data || (refresh && data.group === "ready");
    });
    await this.fetch(due, cx);
  }

  async fetch(list, cx) {
    const queue = list.filter((p) => !this.inflight.has(p.key));
    if (!queue.length) return;
    for (const p of queue) this.inflight.add(p.key);
    cx.notify();
    const worker = async () => {
      for (let p = queue.shift(); p; p = queue.shift()) {
        let next;
        try { next = { data: await fetchPr(p.url), error: null }; }
        catch (e) { next = { data: this.prs[p.key]?.data ?? null, error: message(e) }; }
        this.inflight.delete(p.key);
        this.prs[p.key] = next;
        cx.notify();
      }
    };
    await Promise.all(Array.from({ length: Math.min(PARALLEL, queue.length) }, worker));
    localStorage.setItem("prs", JSON.stringify(this.prs));
  }

  // Changes our copy at once, then the file; the watch brings the file's version back.
  edit(cx, name, ...args) {
    const scope = this.scope;
    const next = scope && edits[name](this.state, ...args);
    if (!next) return;
    this.state = this.states[scope.id] = next;
    cx.notify();
    cx.spawn(async (cx) => {
      try { await apply(scope.id, name, ...args); }
      catch (e) { notify({ title: "Couldn't save the PR list", body: message(e), level: "error" }); }
      await this.reload(cx);
    });
  }

  add(cx) {
    const pr = parsePr(this.input.value());
    if (!pr) {
      this.error = "That isn't a GitHub PR link.";
      cx.notify();
      return;
    }
    this.input.set_value("");
    if (this.tracked.some((p) => p.key === pr.key)) {
      this.error = "Already tracked.";
      cx.notify();
      return;
    }
    this.edit(cx, "track", pr);
  }

  // Opening a PR refreshes it and loads its comments.
  showDetail(key, cx) {
    const pr = this.tracked.find((p) => p.key === key);
    if (!pr) return;
    this.detail = key;
    this.comments[key] = { ...this.comments[key], loading: true, error: null };
    cx.notify();
    cx.spawn(async (cx) => {
      const [comments] = await Promise.allSettled([fetchComments(pr.url), this.fetch([pr], cx)]);
      this.comments[key] = comments.status === "fulfilled"
        ? { items: comments.value, loading: false, error: null }
        : { ...this.comments[key], loading: false, error: message(comments.reason) };
      cx.notify();
    });
  }

  flip(set, id, storageKey, cx) {
    if (set.has(id)) set.delete(id);
    else set.add(id);
    localStorage.setItem(storageKey, JSON.stringify([...set]));
    cx.notify();
  }

  // --- dragging -------------------------------------------------------------------------
  // A press on a row starts a drag; moving over a folder's row or header picks the landing
  // spot; releasing anywhere in the panel drops it there. Releasing outside cancels.

  hoverTarget(over, cx) {
    if (!this.drag) return;
    const same = this.over?.folder === over?.folder && this.over?.key === over?.key;
    if (same) return;
    this.over = over;
    cx.notify();
  }

  drop(cx) {
    const { drag, over } = this;
    this.drag = this.over = null;
    cx.notify();
    if (!drag || !over) return;
    // On a row: its place. Counted without the dragged PR, that's the row's index whether it
    // came from above (lands after) or below (lands before). On a header: last.
    this.edit(cx, "place", drag.key, over.folder, over.key == null ? Infinity : over.index, drag.from);
  }

  cancelDrag(cx) {
    if (!this.drag) return;
    this.drag = this.over = null;
    cx.notify();
  }

  // --- rows and cards -------------------------------------------------------------------

  menuFor(p, folder) {
    const data = this.prs[p.key]?.data;
    const folders = this.state.folders.map((f) => ({ id: f.id, name: f.name, has: f.prs.includes(p.key) }));
    openOverlay({
      mod: "pr-tracker", kind: "popup", width: 200,
      props: { scope: this.scope.id, menu: { key: p.key, url: p.url, repo: p.repo, number: p.number, branch: data?.branch ?? null, folder, folders } },
    });
  }

  // ctx: { folder: id | null (under a status), index: its place in that folder }
  row(t, p, ctx) {
    const s = this.prs[p.key];
    const data = s?.data;
    // CI only matters while a PR is open; a merged PR's leftover runs would read as pending forever.
    const ci = data && !FINAL.has(data.group) ? ciSummary(data.checks) : null;
    const hasCi = Boolean(ci) && ci.state !== "none";
    // Merged purple, draft grey, ready its CI color. None (closed, no CI): an empty slot keeps titles lined up.
    const dot = data?.group === "merged" ? t.ansi5 : data?.group === "draft" ? t.dim : hasCi ? ciColor(t, ci.state) : null;
    const id = `${ctx.folder ?? "status"}-${p.key}`;
    const dragged = this.over && this.drag?.key === p.key && this.drag.from === ctx.folder;
    const target = this.over?.key === p.key && this.over.folder === ctx.folder;
    // The landing line: below the row when the PR comes from above it in this folder, else above.
    const from = target ? this.state.folders.find((f) => f.id === ctx.folder)?.prs.indexOf(this.drag.key) ?? -1 : -1;
    const below = from !== -1 && from < ctx.index;
    return h_flex().id(`pr-${id}`).h(34).px(8).gap(8).rounded(7).flex_none().items_center().cursor_pointer()
      .hover((st) => st.bg(t.hover))
      .when(dragged, (el) => el.opacity(0.5))
      .when(target, (el) => el.child(div().absolute().left(6).right(6).h(2).rounded(1).bg(t.accent).when(below, (l) => l.bottom(0)).when(!below, (l) => l.top(0))))
      .on_click((_e, cx) => this.showDetail(p.key, cx))
      .on_mouse_down("left", () => { this.drag = { key: p.key, from: ctx.folder }; this.over = null; })
      .on_mouse_move((_e, cx) => this.hoverTarget(ctx.folder != null && this.drag?.key !== p.key ? { folder: ctx.folder, key: p.key, index: ctx.index } : null, cx))
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        this.menuFor(p, ctx.folder);
      })
      .child(div().w(7).h(7).rounded(4).flex_none().when(Boolean(dot), (el) => el.bg(dot)))
      .child(v_flex().flex_1().min_w(0)
        .child(div().truncate().text_size(11.5).text_color(t.foreground).child(data?.title ?? p.key))
        .child(div().truncate().text_size(10).text_color(t.dim).child(`${p.repo} #${p.number}`)))
      .when(Boolean(s?.error), (el) => el.child(div().id(`err-${id}`).flex_none().px(4).font_semibold().text_color(t.ansi1).tooltip(s.error).child("!")))
      .when(!data && !s?.error, (el) => el.child(div().flex_none().text_size(10).text_color(t.dim).child("loading")))
      .when(hasCi, (el) => el.child(div().flex_none().text_size(10.5).font_medium().text_color(ciColor(t, ci.state)).child(`${ci.done}/${ci.total}`)));
  }

  // lead: an element before the label (a folder's colored icon).
  header(t, id, label, count, open, onToggle, lead = null) {
    return h_flex().id(`grp-${id}`).h(32).px(8).gap(6).flex_none().items_center().cursor_pointer()
      .text_size(11).font_medium().text_color(t.dim).hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => onToggle(cx))
      .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(11).flex_none())
      .when(Boolean(lead), (el) => el.child(lead))
      .child(div().min_w(0).truncate().child(label))
      .child(div().flex_none().child(String(count)));
  }

  card(t, open) {
    return v_flex().flex_none().mt(4).rounded(10).bg(tint(t.foreground, 0.04)).when(open, (el) => el.pb(4));
  }

  folderCard(t, f, byKey) {
    const open = !this.folded.has(f.id);
    const members = f.prs.map((k) => byKey.get(k)).filter(Boolean);
    const target = Boolean(this.drag) && this.over?.folder === f.id && this.over.key == null;
    const end = { folder: f.id, key: null, index: members.length };
    // A colored folder gets its color on the icon and a faint wash of it on the card.
    const color = folderColor(t, f.color);
    const icon = svg("mods/workspace-chrome/folder.svg").size(12).flex_none().text_color(color ?? t.dim);
    return this.card(t, open)
      .when(Boolean(color), (el) => el.bg(tint(color, 0.07)))
      .when(target, (el) => el.bg(tint(t.accent, 0.14)))
      .child(this.header(t, `f-${f.id}`, f.name, members.length, open, (cx) => this.flip(this.folded, f.id, "folded", cx), icon)
        .on_mouse_move((_e, cx) => this.hoverTarget(end, cx))
        .on_mouse_down("right", (_e, cx) => {
          cx.stop_propagation();
          openOverlay({ mod: "pr-tracker", kind: "popup", width: 170, props: { scope: this.scope.id, folderMenu: { id: f.id, name: f.name, color: f.color } } });
        }))
      .children(open ? members.map((pr, index) => this.row(t, pr, { folder: f.id, index })) : [])
      .when(open && members.length === 0, (el) => el.child(div().id(`f-empty-${f.id}`).h(26).px(23).flex().items_center()
        .text_size(10.5).text_color(t.dim).on_mouse_move((_e, cx) => this.hoverTarget(end, cx))
        .child("Drag PRs here")));
  }

  sectionLabel(t, text, action) {
    return h_flex().h(26).px(8).mt(8).flex_none().items_center().justify_between()
      .child(div().text_size(10.5).font_medium().text_color(t.dim).child(text))
      .when(Boolean(action), (el) => el.child(action));
  }

  render(cx) {
    const t = theme();
    const p = props();
    if (p?.menu || p?.folderMenu) return renderMenu(t, p);
    if (this.prompt) return this.prompt.render(t);

    // Render runs whenever focus or the sidebar folders change: that's when the list can switch.
    const scope = currentScope();
    if (scope.id !== this.scope?.id) this.enterScope(scope, cx);
    else this.scope = scope; // the folder may have been renamed

    const shown = this.detail && this.tracked.find((x) => x.key === this.detail);
    if (shown) {
      return renderDetail(t, {
        pr: shown,
        state: this.prs[shown.key],
        comments: this.comments[shown.key],
        back: (cx) => { this.detail = null; cx.notify(); },
      });
    }

    const byKey = new Map(this.tracked.map((pr) => [pr.key, pr]));
    // PRs not fetched yet don't have a group: they sit on top until they do.
    const byGroup = Object.fromEntries(GROUPS.map((g) => [g.id, []]));
    const unknown = [];
    for (const pr of this.tracked) {
      const group = this.prs[pr.key]?.data?.group;
      (group ? byGroup[group] : unknown).push(pr);
    }
    const newFolder = div().id("pr-new-folder").p(3).rounded(5).cursor_pointer().text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("New folder")
      .on_click(() => openOverlay({ mod: "pr-tracker", kind: "dialog", width: 340, props: { scope: this.scope.id, prompt: { action: "new" } } }))
      .child(svg("mods/workspace-chrome/folder-plus.svg").size(13));
    const rows = [
      ...unknown.map((pr) => this.row(t, pr, { folder: null, index: -1 })),
      this.sectionLabel(t, "Folders", newFolder),
      ...this.state.folders.map((f) => this.folderCard(t, f, byKey)),
      ...(this.state.folders.length ? [] : [div().px(8).pb(2).text_size(10.5).text_color(t.dim).child("No folders yet.")]),
      this.sectionLabel(t, "Status"),
      ...GROUPS.map((g) => {
        const open = this.open.has(g.id);
        return this.card(t, open)
          .child(this.header(t, g.id, g.label, byGroup[g.id].length, open, (cx) => this.flip(this.open, g.id, "open", cx)))
          .children(open ? byGroup[g.id].map((pr) => this.row(t, pr, { folder: null, index: -1 })) : []);
      }),
    ];
    const error = this.error ?? this.storeError;

    return v_flex().id("pr-root").size_full().min_h(0).text_color(t.foreground)
      // A drag ends where the button comes up: in the panel it drops, outside it's cancelled.
      .on_mouse_up("left", (_e, cx) => this.drop(cx))
      .on_window_mouse_move((e, cx) => { if (e.pressed_button !== "left") this.cancelDrag(cx); })
      .child(h_flex().px(16).pt(14).pb(6).flex_none().items_center().justify_between()
        .child(div().min_w(0).truncate().text_size(11.5).font_medium().text_color(t.dim).child(this.scope.name ? `Pull requests \u00b7 ${this.scope.name}` : "Pull requests"))
        .when(this.inflight.size > 0, (el) => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).text_color(t.dim).spin(900))))
      .child(div().px(12).pb(6).flex_none()
        .child(Input.new(this.input).h(30).px(8).rounded(7).border_1().border_color(t.input).bg(t.background).text_size(12).text_color(t.foreground)))
      .when(Boolean(error), (el) => el.child(div().px(14).pb(6).text_size(11.5).text_color(t.ansi1).child(error)))
      .when(this.tracked.length === 0 && !error, (el) => el.child(div().px(14).py(4).text_size(12).text_color(t.dim).child("No PRs tracked yet. Paste a link above.")))
      .child(v_flex().id("pr-list").flex_1().min_h(0).px(8).pb(8).overflow_y_scrollbar().mode("hover").children(rows));
  }
}
