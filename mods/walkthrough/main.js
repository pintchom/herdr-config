// walkthrough: the top pane of one /walkthrough-tabs tab (pi extension ~/.pi/agent/extensions/walkthrough.ts).
// Shows the tab's title and explanation; ```diff blocks are drawn as diffs with line numbers.
// Props: {file: the walkthrough.json path, n: the tab (0 is the mental model)}. The chat below is herdr-chat.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, TextView } from "gpui-base";
import { props, readTextFile, settings, theme } from "herdr";

const LINE_H = 18;
const alpha = (c, a) => (/^#[0-9a-f]{6}/i.test(c ?? "") ? c.slice(0, 7) + Math.round(a * 255).toString(16).padStart(2, "0") : c);

// Markdown split into prose and ```diff blocks, in order.
function parts(md) {
  const out = [];
  const re = /^```diff[^\n]*\n([\s\S]*?)^```[ \t]*$/gm;
  let at = 0;
  for (let m; (m = re.exec(md)); at = re.lastIndex) {
    if (m.index > at) out.push({ diff: false, text: md.slice(at, m.index) });
    out.push({ diff: true, text: m[1] });
  }
  if (at < md.length) out.push({ diff: false, text: md.slice(at) });
  return out.filter((p) => p.text.trim());
}

// A unified diff as rows: old and new line numbers from @@ headers, +/− tints.
function diffRows(text) {
  let o = null, n = null;
  return text.replace(/\n$/, "").split("\n").map((l) => {
    const h = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(l);
    if (h) { o = Number(h[1]); n = Number(h[2]); return { kind: "hunk", text: l }; }
    if (l.startsWith("+++") || l.startsWith("---") || l.startsWith("diff ") || l.startsWith("index ")) return { kind: "meta", text: l };
    if (l.startsWith("+")) return { kind: "add", new: n != null ? n++ : null, text: l.slice(1) };
    if (l.startsWith("-")) return { kind: "del", old: o != null ? o++ : null, text: l.slice(1) };
    return { kind: "ctx", old: o != null ? o++ : null, new: n != null ? n++ : null, text: l.replace(/^ /, "") };
  });
}

function diffView(key, text, t, mono) {
  const rows = diffRows(text);
  const nw = String(Math.max(9, ...rows.map((r) => Math.max(r.old ?? 0, r.new ?? 0)))).length * 7.4 + 8;
  const num = (v) => div().flex_none().w(nw).pr(6).flex().justify_end().text_color(t.dim).child(v == null ? "" : String(v));
  return v_flex().id(`diff-${key}`).w_full().rounded(6).overflow_x_scroll().bg(t.surface).border(1).border_color(t.border).py(4)
    .font_family(mono).text_size(12).line_height(`${LINE_H}px`)
    .children(rows.map((r) => {
      if (r.kind === "hunk" || r.kind === "meta") {
        return h_flex().flex_none().min_w_full().px(8).bg(alpha(t.ansi4, 0.08)).text_color(t.dim).child(div().flex_none().child(r.text || " "));
      }
      const add = r.kind === "add", del = r.kind === "del";
      return h_flex().flex_none().min_w_full()
        .when(add || del, (e) => e.bg(alpha(add ? t.ansi2 : t.ansi1, 0.14)))
        .child(num(add ? null : r.old))
        .child(num(del ? null : r.new))
        .child(div().flex_none().w(16).text_color(add ? t.ansi2 : del ? t.ansi1 : t.dim).child(add ? "+" : del ? "−" : " "))
        .child(div().flex_none().pr(12).text_color(t.foreground).child(r.text || " "));
    }));
}

export default class Walkthrough extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.n = p.n ?? 0;
    this.tab = null;
    this.total = 0;
    this.error = p.file ? null : "No walkthrough file in this pane's props.";
    if (p.file) {
      cx.spawn(async (cx) => {
        try {
          const w = JSON.parse((await readTextFile(p.file)) ?? "null");
          this.total = w.tabs.length - 1;
          this.tab = w.tabs.find((x) => x.n === this.n) ?? null;
          if (this.tab) this.parts = parts(this.tab.body);
          else this.error = `Tab ${this.n} isn't in ${p.file}.`;
        } catch (e) {
          this.error = `Couldn't read ${p.file}: ${e?.message ?? e}`;
        }
        cx.notify();
      });
    }
  }

  render(_cx) {
    const t = theme();
    const s = settings() ?? {};
    const mono = s.font_family ?? s.font ?? "JetBrains Mono";
    const root = v_flex().id("walkthrough").size_full().bg(t.background).overflow_y_scrollbar().px(20).py(16).gap(12).text_size(13.5);
    if (this.error) return root.child(div().text_color(t.blocked).child(this.error));
    if (!this.tab) return root.child(div().text_color(t.dim).child("Loading…"));
    return root
      .child(v_flex().gap(2)
        .child(div().text_size(11.5).text_color(t.dim).child(this.n === 0 ? `mental model · ${this.total} chunks` : `chunk ${this.n} of ${this.total}`))
        .child(div().text_size(18).font_semibold().text_color(t.foreground).child(this.tab.title)))
      .children(this.parts.map((p, i) => (p.diff ? diffView(`${this.n}-${i}`, p.text, t, mono) : TextView.markdown(`wt-${this.n}-${i}`, p.text).selectable(true))));
  }
}
