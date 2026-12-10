import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { panes, props, run, theme, home, shared, setShared } from "herdr";
// Tab split (github.com/pastaghost/herdr-tab-split), ported onto a clone of sheet-pane:
// drag this header onto the tab bar (split-sheet-tabs) to move a split pane into its own tab.
import { startPaneDrag, paneDrag, endPaneDrag, canDragOut } from "./engine.js";

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

function programInk(theme, background) {
  const rgb = [1, 3, 5].map(i => parseInt(background.slice(i, i + 2), 16));
  const linear = channel => {
    const srgb = channel / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  const light = 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
  const black = (light + 0.05) / 0.05;
  const white = 1.05 / (light + 0.05);
  const ink = black >= white ? 0 : 255;
  const mix = weight => "#" + rgb.map(channel =>
    Math.round(channel + (ink - channel) * weight).toString(16).padStart(2, "0")
  ).join("");
  const foreground = mix(1);
  return {
    ...theme, foreground, muted: foreground, dim: mix(0.78), hover: mix(0.12),
    accent: foreground, working: foreground, blocked: foreground, done: foreground,
  };
}

// Collapse or expand this pane (split-sheet-tabs' collapse.js does both, animated).
function toggle(pane) {
  setShared("split.request", { pane });
  run("split-sheet-tabs.toggle-pane");
}

// The chevron pointing the way a collapsed pane opens: away from the edge it collapsed onto.
function opensTo({ axis, last }) {
  if (axis === "column") return last ? "mods/split-sheet-pane/chevron-up.svg" : "mods/workspace-chrome/chevron-down.svg";
  return last ? "mods/workspace-chrome/chevron-left.svg" : "mods/workspace-chrome/chevron-right.svg";
}

export default class Pane extends View {
  init() { this.hovered = false; }

  // A collapsed pane is a thin strip of the grid: draw it as a pull tab (its icon, name and
  // status in a pill, the chevron the way it opens). A click anywhere on it opens it.
  pullTab(t, pane, p, name, collapsed) {
    const st = p.status;
    const across = collapsed.axis === "row"; // a narrow column: no room for the name
    const pill = (across ? v_flex().py(6).w(18) : h_flex().h(18).px(9).gap(6))
      .id(`pull-${pane}`).flex_none().items_center().justify_center().rounded(9).gap(5)
      .bg(this.hovered ? t.hover : t.raised).text_color(this.hovered ? t.foreground : t.muted).text_size(11.5)
      .child(svg(opensTo(collapsed)).size(12).flex_none())
      .when(Boolean(p.program?.icon), el => el.child(icon(p.program, 12, t.muted)))
      .when(!across, el => el.child(div().max_w(220).truncate().child(name)))
      .when(st === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(10).flex_none().text_color(t.working).spin(900)))
      .when(st === "blocked" || st === "done", el => el.child(div().size(6).flex_none().rounded(3).bg(t[st])));
    // The header is taller than the strip (24px): keep the pill in its top 24px.
    return (across ? v_flex().pt(4).items_center() : h_flex().items_start().pt(3)).id(`pane-head-${pane}`).size_full().justify_center()
      .bg(t.background).cursor_pointer()
      .tooltip(`Show ${name}`)
      .on_hover((hovered, cx) => { this.hovered = hovered; cx.notify(); })
      .on_click(() => toggle(pane))
      .child(pill);
  }

  button(t, id, icon, command, args) {
    return div()
      .id(id)
      .p(3)
      .rounded(4)
      .text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run(command, args);
      })
      .child(svg(`mods/pane/${icon}.svg`).size(14));
  }

  render() {
    const pane = props()?.pane;
    const all = panes();
    const p = all.find(p => p.pane === pane);
    if (!p) return div();
    const base = theme();
    const background = p.program_background;
    const t = background ? programInk(base, background) : base;
    // A program that sets no title leaves the terminal's address ("t16"): that isn't a name.
    const title = p.title && p.title !== p.terminal && !/^t\d+$/.test(p.title) ? p.title : null;
    const name = p.name || ((p.program?.agent || p.program?.shell) && p.program.name) || title || p.program?.name || "terminal";
    const collapsed = shared("split.collapsed")?.[pane];
    if (collapsed) return this.pullTab(base, pane, p, name, collapsed);
    const pic = icon(p.program, 14, p.focused ? t.foreground : t.dim);
    const st = p.status;
    return h_flex()
      .id(`pane-head-${pane}`)
      .size_full()
      .px(14)
      .gap(8)
      .items_center()
      .when(!background, el => el.bg(t.background))
      .text_size(12.5)
      .on_hover((hovered, cx) => { this.hovered = hovered; cx.notify(); })
      .on_click(() => run("pane.focus", { pane }))
      .on_mouse_down("left", () => { if (canDragOut(pane)) startPaneDrag(pane, p.terminal); })
      // Released on a header (this one or another): a click, not a drop.
      .on_mouse_up("left", () => { if (paneDrag()) endPaneDrag(); })
      .when(Boolean(pic), (el) => el.child(div().flex_none().opacity(p.focused || background ? 1 : 0.6).child(pic)))
      .child(div().flex_none().truncate().max_w(260).font_medium().text_color(p.focused ? t.foreground : t.muted).child(name))
      .when(p.zoomed, el => el.child(h_flex().id(`ph-zoomed-${pane}`).flex_none().h(20).px(7).gap(5).items_center().rounded(6)
        .bg(t.accent + "24").text_size(11).font_medium().text_color(t.accent).cursor_pointer()
        .hover(s => s.bg(t.accent + "38")).tooltip("Show all panes")
        .on_click((_e, cx) => { cx.stop_propagation(); run("pane.zoom", { pane }); })
        .child(svg("mods/pane/unzoom.svg").size(12))
        .child(`Zoomed · ${all.filter(o => o.tab === p.tab).length} panes`)))
      .child(div().flex_1().truncate().text_color(t.dim).child(p.branch ? `${folder(p.cwd)} · ${p.branch}` : folder(p.cwd)))
      .when(st === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
      .when(st === "blocked", el => el.child(div().flex_none().px(6).h(18).flex().items_center().rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).child("Needs you")))
      .when(st === "done", el => el.child(div().size(7).flex_none().rounded(4).bg(t.done)))
      .when(this.hovered, el => el
        .child(div().id(`ph-c-${pane}`).p(3).rounded(4).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
          .tooltip("Collapse (⇧⌘H)").on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => { cx.stop_propagation(); toggle(pane); })
          .child(svg("mods/workspace-chrome/minus.svg").size(14)))
        .child(this.button(t, `ph-r-${pane}`, "split-right", "pane.split", { direction: "right", pane }))
        .child(this.button(t, `ph-d-${pane}`, "split-down", "pane.split", { direction: "down", pane }))
        .child(this.button(t, `ph-z-${pane}`, p.zoomed ? "unzoom" : "zoom", "pane.zoom", { pane }))
        .child(this.button(t, `ph-x-${pane}`, "close", "pane.close", { pane })));
  }
}
