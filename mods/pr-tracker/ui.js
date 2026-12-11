// Small pieces the list, detail and menu views share.

import { exec } from "herdr";

// Orange while CI runs, then green or red. Theme slots, so light and dark both work.
export const ciColor = (t, state) => ({ pending: t.ansi3, pass: t.ansi2, fail: t.ansi1 })[state] ?? t.dim;

// A theme color at an opacity from 0 to 1: "#rrggbb" gets an alpha; anything else stays as it is.
export const tint = (color, a) => (/^#[0-9a-f]{6}$/i.test(color) ? color + Math.round(a * 255).toString(16).padStart(2, "0") : color);

// Folder colors: the space-folders palette, so a PR folder can match a sidebar folder.
export const FOLDER_COLORS = [
  [null, "Grey"], ["ansi6", "Cyan"], ["ansi3", "Yellow"], ["ansi4", "Blue"],
  ["ansi5", "Magenta"], ["ansi2", "Green"], ["ansi1", "Red"],
];
// A folder color token as a color: a theme slot, "#rrggbb" as is, or null (grey).
export const folderColor = (t, token) => (token?.startsWith("#") ? token : (token && t[token]) || null);

export const openUrl = (url) => {
  if (url) exec("open", [url]).catch(() => null);
};

export function ago(ms) {
  const m = Math.floor((Date.now() - ms) / 60000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}
