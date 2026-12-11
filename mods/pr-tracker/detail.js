// One PR: its failing and running CI steps (click to open in the browser) and latest comments.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, TextView } from "gpui-base";
import { ciSummary } from "./github.js";
import { ciColor, openUrl, ago } from "./ui.js";

const KIND = { approved: ["approved", "pass"], changes: ["changes requested", "fail"], review: ["reviewed", null] };

// pr: the tracked entry. state: { data, error }. comments: { items, error, loading }.
export function renderDetail(t, { pr, state, comments, back }) {
  const data = state?.data;
  const checks = data?.checks ?? [];
  const ci = ciSummary(checks);
  const failing = checks.filter((c) => c.result === "fail");
  const running = checks.filter((c) => c.result === "pending");

  const label = (text) => div().pt(14).pb(4).text_size(11).font_medium().text_color(t.dim).child(text);
  const note = (text, color = t.dim) => div().py(2).text_size(12).text_color(color).child(text);

  const checkRow = (c, i) =>
    h_flex().id(`ck-${i}`).h(26).px(6).gap(7).rounded(6).flex_none().items_center()
      .when(Boolean(c.url), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click(() => openUrl(c.url)))
      .tooltip(c.name)
      .child(div().w(7).h(7).rounded(4).flex_none().bg(ciColor(t, c.result)))
      .child(div().flex_1().min_w(0).truncate().text_size(12).child(c.name));

  const comment = (c, i) => {
    const [word, tone] = KIND[c.kind] ?? [];
    return v_flex().id(`cm-${i}`).flex_none().gap(4).p(8).rounded(8).bg(t.background)
      .child(h_flex().gap(6).items_center().text_size(11.5)
        .child(div().font_semibold().child(c.author ?? "someone"))
        .when(Boolean(word), (el) => el.child(div().text_color(tone ? ciColor(t, tone) : t.dim).child(word)))
        .child(div().flex_1())
        .child(div().text_color(t.dim).child(ago(c.at))))
      .when(Boolean(c.body), (el) => el.child(div().w_full().text_size(12).child(TextView.markdown(`cm-body-${i}`, c.body).selectable(true))));
  };

  let ciBody;
  if (!data) ciBody = [note(state?.error ?? "Loading\u2026", state?.error ? t.ansi1 : t.dim)];
  else if (ci.state === "none") ciBody = [note("No CI steps.")];
  else {
    ciBody = [
      ...(failing.length ? [label(`Failing (${failing.length})`), ...failing.map((c, i) => checkRow(c, `f${i}`))] : []),
      ...(running.length ? [label(`Running (${running.length})`), ...running.map((c, i) => checkRow(c, `r${i}`))] : []),
      ...(!failing.length && !running.length ? [note(`All ${ci.total} steps passed.`, ciColor(t, "pass"))] : []),
    ];
  }

  let commentBody;
  if (comments?.items?.length) commentBody = comments.items.map(comment);
  else if (comments?.error) commentBody = [note(comments.error, t.ansi1)];
  else if (comments?.loading || !comments) commentBody = [note("Loading\u2026")];
  else commentBody = [note("No comments.")];

  return v_flex().size_full().min_h(0).bg(t.chrome).text_color(t.foreground)
    .child(h_flex().px(10).pt(12).pb(6).gap(6).flex_none().items_center()
      .child(h_flex().id("pr-back").h(24).px(6).gap(4).rounded(6).items_center().cursor_pointer()
        .text_size(11.5).text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => back(cx))
        .child(svg("mods/workspace-chrome/chevron-left.svg").size(12))
        .child("Back"))
      .child(div().flex_1())
      .child(div().id("pr-open").h(24).px(6).rounded(6).flex().items_center().cursor_pointer()
        .text_size(11.5).text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click(() => openUrl(pr.url))
        .child("Open on GitHub")))
    .child(v_flex().id("pr-detail").flex_1().min_h(0).px(14).pb(14).overflow_y_scrollbar().mode("hover")
      .child(div().text_size(13.5).font_semibold().child(data?.title ?? pr.key))
      .child(div().pt(2).text_size(11).text_color(t.dim).child(`${pr.repo} #${pr.number}`))
      .child(h_flex().pt(14).gap(6).items_center().text_size(11).font_medium()
        .child(div().text_color(t.dim).child("CI"))
        .when(ci.state !== "none", (el) => el.child(div().text_color(ciColor(t, ci.state)).child(`${ci.done}/${ci.total}`))))
      .children(ciBody)
      .child(label("Latest comments"))
      .child(v_flex().gap(6).children(commentBody)));
}
