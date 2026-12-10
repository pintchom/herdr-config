// Tile picker: choose tabs of the shown space to tile into the shown tab as a grid.
// Opened as a dialog by tabs-titled.tile (ctrl-cmd-t) and the tab menu's "Tile with…".
// The work is done by tab_split.py (see engine.js).
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, theme, panes } from "herdr";
import { runEngine, shownSpace, hasModPane } from "./engine.js";

// The same title rule tabs-titled uses: a named tab's name, else its agent's title.
function label(tab) {
  const agentPane = panes().find((p) => p.tab === tab.id && p.program?.agent);
  const program = agentPane?.program ?? panes().find((p) => p.tab === tab.id)?.program;
  const title = (agentPane?.title ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim();
  const unnamed = !tab.named || /^tab \d+$/i.test(tab.name);
  return { name: unnamed ? title || program?.name || "Terminal" : tab.name, program, agent: Boolean(agentPane) };
}

export default class TilePicker extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.at = 0;
    this.checked = new Set(this.rows().filter((r) => r.agent && !r.blocked).map((r) => r.id));
  }

  rows() {
    const space = shownSpace();
    return (space?.tabs ?? []).filter((t) => !t.active).map((t) => ({ id: t.id, blocked: hasModPane(t.id), ...label(t) }));
  }

  toggle(row) {
    if (!row || row.blocked) return;
    if (this.checked.has(row.id)) this.checked.delete(row.id);
    else this.checked.add(row.id);
  }

  run() {
    const ids = this.rows().filter((r) => this.checked.has(r.id) && !r.blocked).map((r) => r.id);
    if (!ids.length) return;
    closeOverlay(props()?.overlay);
    runEngine(["tile", "--tabs", ids.join(",")]);
  }

  render() {
    const t = theme();
    const rows = this.rows();
    const remote = Boolean(shownSpace()?.machine);
    const n = rows.filter((r) => this.checked.has(r.id) && !r.blocked).length;
    const box = (on, blocked) =>
      div().size(14).flex_none().rounded(3).border(1).border_color(on ? t.accent : t.input).bg(on ? t.accent : t.popover)
        .flex().items_center().justify_center().text_size(10).text_color(t.accent_foreground).when(blocked, (el) => el.opacity(0.4)).child(on ? "✓" : "");
    return v_flex()
      .id("tile-picker").track_focus(this.handle).size_full().p(12).gap(8).bg(t.popover).text_size(12.8).text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (e.key === "down") this.at = Math.min(this.at + 1, rows.length - 1);
        else if (e.key === "up") this.at = Math.max(this.at - 1, 0);
        else if (e.key === "space") this.toggle(rows[this.at]);
        else if (e.key === "enter") return this.run();
        else if (e.key === "escape") return closeOverlay(props()?.overlay);
        else return;
        cx.notify();
      })
      .child(div().font_semibold().text_size(13.5).child("Tile with the current tab"))
      .child(div().text_color(t.muted).text_size(12).child(remote ? "Tiling works only in spaces on this computer." : rows.length ? "Checked tabs join the current tab as a grid." : "This space has no other tabs."))
      .child(v_flex().id("tile-rows").flex_1().min_h(0).gap(2).overflow_y_scrollbar().children(
        remote ? [] : rows.map((r, i) =>
          h_flex().id(`tile-${r.id}`).h(30).px(8).gap(9).rounded(7).items_center()
            .when(i === this.at, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
            .on_click((_e, cx) => { this.at = i; this.toggle(r); cx.notify(); })
            .child(box(this.checked.has(r.id), r.blocked))
            .when(Boolean(r.program?.icon), (el) => el.child(r.program.tint ? svg(r.program.icon).size(14).text_color(t.muted) : image(r.program.icon).size(14)))
            .child(div().flex_1().truncate().when(r.blocked, (el) => el.text_color(t.dim)).child(r.name))
            .when(r.blocked, (el) => el.child(div().text_size(11).text_color(t.dim).child("has a panel"))))))
      .child(h_flex().gap(8).justify_end()
        .child(div().id("tile-cancel").px(12).h(28).rounded(6).flex().items_center().text_color(t.muted).hover((s) => s.bg(t.hover))
          .on_click(() => closeOverlay(props()?.overlay)).child("Cancel"))
        .child(div().id("tile-run").px(12).h(28).rounded(6).flex().items_center()
          .bg(n && !remote ? t.solid : t.raised).text_color(n && !remote ? t.solid_foreground : t.dim)
          .when(n > 0 && !remote, (el) => el.hover((s) => s.opacity(0.9)).on_click(() => this.run()))
          .child(n ? `Tile ${n + 1}` : "Tile")));
  }
}
