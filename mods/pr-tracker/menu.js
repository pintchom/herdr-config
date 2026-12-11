// Right-click menus, as popup copies of this mod. props.scope is the list they change (scope.js).
// They write the file themselves; the panel picks the change up from its watch.
//   props { menu: { key, url, repo, number, branch, folder, folders } }: a PR row. `folder` is the
//     folder it was clicked in (null under a status), `folders` every folder as { id, name, has }.
//   props { folderMenu: { id, name, color } }: a folder's header.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { closeOverlay, notify, openOverlay } from "herdr";
import { apply } from "./store.js";
import { openUrl, FOLDER_COLORS, folderColor } from "./ui.js";
import { checkoutPr } from "./local.js";

function menuView(t, items, top = null) {
  const item = ({ id, text, color, action }) =>
    div().id(id).h(28).px(10).rounded(6).flex().items_center().cursor_pointer()
      .text_size(12.5).text_color(color ?? t.foreground).hover((s) => s.bg(t.hover))
      .child(div().truncate().child(text))
      .on_click(action);
  const line = (i) => div().id(`menu-line-${i}`).h(1).mx(6).my(3).bg(t.border);
  return v_flex().w_full().p(4).bg(t.popover)
    .when(Boolean(top), (el) => el.child(top))
    .children(items.filter(Boolean).map((it, i) => (it === "-" ? line(i) : item(it))));
}

// Runs `work`, shows a toast if it fails, then closes the menu. Close after the work:
// closing the popup cancels its pending calls.
const act = (p, title, work) => (_e, cx) => {
  cx.spawn(async () => {
    try { await work(); } catch (e) { notify({ title, body: String(e?.message ?? e), level: "error" }); }
    closeOverlay(p.overlay);
  });
};

function prMenu(t, p) {
  const { key, url, repo, number, branch, folder, folders = [] } = p.menu;
  const here = folders.find((f) => f.id === folder);
  const others = folders.filter((f) => !f.has);
  return menuView(t, [
    { id: "menu-open", text: "Open on GitHub", action: () => { openUrl(url); closeOverlay(p.overlay); } },
    { id: "menu-checkout", text: "Checkout to branch", action: act(p, "Couldn't check out the PR", () => checkoutPr({ repo, number }, branch)) },
    (here || others.length) && "-",
    here && { id: "menu-unfile", text: `Remove from ${here.name}`, action: act(p, "Couldn't change the folder", () => apply(p.scope, "removeFromFolder", here.id, key)) },
    ...others.map((f) => ({ id: `menu-file-${f.id}`, text: `Add to ${f.name}`, action: act(p, "Couldn't change the folder", () => apply(p.scope, "place", key, f.id, Infinity)) })),
    "-",
    { id: "menu-untrack", text: "Untrack", color: t.ansi1, action: act(p, "Couldn't untrack the PR", () => apply(p.scope, "untrack", key)) },
  ]);
}

function folderMenu(t, p) {
  const { id, name, color = null } = p.folderMenu;
  // A row of swatches on top; the current one has a check.
  const swatches = h_flex().gap(2).pb(2).children(FOLDER_COLORS.map(([token, label]) =>
    h_flex().id(`menu-color-${token ?? "grey"}`).size(22).items_center().justify_center().rounded(5)
      .cursor_pointer().hover((s) => s.bg(t.hover)).tooltip(label)
      .on_click(act(p, "Couldn't color the folder", () => apply(p.scope, "colorFolder", id, token)))
      .child(h_flex().size(13).items_center().justify_center().rounded(4).bg(folderColor(t, token) ?? t.dim)
        .when(token === color, (el) => el.child(svg("mods/workspace-chrome/check.svg").size(9).text_color(t.chrome))))));
  return menuView(t, [
    { id: "menu-rename", text: "Rename", action: () => {
      closeOverlay(p.overlay);
      openOverlay({ mod: "pr-tracker", kind: "dialog", width: 340, props: { scope: p.scope, prompt: { action: "rename", id, name } } });
    } },
    { id: "menu-delete", text: "Delete folder", color: t.ansi1, action: act(p, "Couldn't delete the folder", () => apply(p.scope, "deleteFolder", id)) },
  ], swatches);
}

export function renderMenu(t, p) {
  return p.folderMenu ? folderMenu(t, p) : prMenu(t, p);
}
