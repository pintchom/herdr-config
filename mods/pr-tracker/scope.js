// Which PR list the panel shows: one per top-level sidebar folder (space-folders), picked by
// the space you're in. A space in a subfolder uses its top-level folder's list. A space in no
// folder has its own list ("none"); without space-folders there's one list ("default").
// Lists on another machine's folders are kept apart by machine name.

import { focused, spaces, shared } from "herdr";

const safe = (s) => s.replace(/[^\w.-]/g, "_");
const scopeId = (machine, id) => (machine ? `${safe(machine)}--${id}` : id);

// { id: a folder-safe name for the list, name: the top-level folder's name or null }
export function currentScope() {
  const all = shared("space-folders");
  const space = spaces().find((s) => s.id === focused()?.space) ?? spaces().find((s) => s.active);
  if (!all || !space) return { id: "default", name: null };
  const machine = space.machine ?? null;
  const data = all[machine ?? ""] ?? {};
  const byId = new Map((data.list ?? []).map((f) => [f.id, f]));
  const localId = machine ? space.id.slice(machine.length + 1) : space.id;
  let folder = data.of?.[localId];
  if (!folder || !byId.has(folder)) return { id: scopeId(machine, "none"), name: null };
  // Up to the top; a folder list with a loop in it stops after one lap.
  for (let steps = 0; steps < byId.size; steps++) {
    const parent = byId.get(folder).parent;
    if (!parent || parent === folder || !byId.has(parent)) break;
    folder = parent;
  }
  return { id: safe(scopeId(machine, folder)), name: byId.get(folder).name };
}
