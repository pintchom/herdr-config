// The folder name dialog: a dialog copy of this mod with props { scope, prompt: { action: "new" } }
// or { scope, prompt: { action: "rename", id, name } } (scope: the list it changes, see scope.js). Enter saves, Esc cancels. It writes the file
// itself; the panel picks the change up from its watch.

import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { closeOverlay, notify } from "herdr";
import { apply, newFolderId } from "./store.js";

export class FolderPrompt {
  constructor(p, cx) {
    this.p = p;
    const name = p.prompt.name ?? "";
    this.input = InputState.new({ placeholder: "Folder name", value: name });
    if (name) this.input.set_selected_range({ start: 0, end: name.length });
    this.input.on("submit", (_e, cx) => this.save(cx));
    this.handle = cx.focus_handle();
    this.input.focus();
    // The dialog may take the keyboard after this runs: ask again once it's up.
    cx.timer.after(600, () => this.input.focus());
  }

  close() {
    closeOverlay(this.p.overlay);
  }

  save(cx) {
    const name = this.input.value().trim();
    if (!name) return;
    const { action, id } = this.p.prompt;
    // Close after the write: closing the dialog cancels its pending calls.
    cx.spawn(async () => {
      try {
        if (action === "rename") await apply(this.p.scope, "renameFolder", id, name);
        else await apply(this.p.scope, "createFolder", newFolderId(), name);
      } catch (e) {
        notify({ title: "Couldn't save the folder", body: String(e?.message ?? e), level: "error" });
      }
      this.close();
    });
  }

  render(t) {
    const rename = this.p.prompt.action === "rename";
    const button = (id, text, primary, action) => h_flex().id(id).h(30).px(12).items_center().rounded(7)
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12).font_medium().cursor_pointer()
      .hover((s) => s.opacity(0.88)).on_click(action).child(text);
    return v_flex().id("pr-folder-prompt").track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key !== "escape") return;
        this.close();
        cx.stop_propagation();
      })
      .w_full().p(16).gap(12).bg(t.popover).text_color(t.foreground)
      .child(div().text_size(14).font_semibold().child(rename ? "Rename folder" : "New folder"))
      .child(Input.new(this.input).h(34).px(10).rounded(8).border_1().border_color(t.accent).bg(t.background).text_size(12.5).text_color(t.foreground))
      .child(h_flex().gap(8).justify_end()
        .child(button("pf-cancel", "Cancel", false, () => this.close()))
        .child(button("pf-save", rename ? "Rename" : "Create", true, (_e, cx) => this.save(cx))));
  }
}
