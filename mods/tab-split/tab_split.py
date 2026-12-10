#!/usr/bin/python3
"""Move live Herdr terminals between tabs: join a tab into a split, ungroup, tile.

Runs on /usr/bin/python3 (3.9): no match statements or X | Y annotations.

Herdr facts this relies on (probed against Herdr app 0.1.12, herdr-core 0.1.21):
- `terminal.park {terminal}` -> {"pending": true, "terminal"}: the pane goes, keep turns off,
  and a tab left with no panes closes by itself.
- `terminal.keep {terminal, place?}` -> {"pending": true, "terminal", "pane", "tab"}: a pane
  right/down of the focused pane (no place: a new tab); keep comes back on, labels rewritten.
- `herdr-app ls` lists tabs and their terminal panes but not mod panes, so callers that can
  see mod panes (the JS mods, via panes()) refuse those tabs before calling join.
- `herdr-app do <mod>.<command>` is accepted and goes to that mod's nextCommand().
- There is no notify command: errors come back as JSON and the calling mod shows a toast.

CLI (prints one JSON line, exit 0 when ok):
  join --source <tabId> --side left|right|up|down
  ungroup [--pane <paneId>]
  tile --tabs <tabId,tabId,...>
  recover
"""
import argparse
import json
import math
import os
import re
import subprocess
import sys
import time

SIDES = ("left", "right", "up", "down")
def find_bin(name, env, home_bin=os.path.expanduser("~/.local/bin")):
    """$env if set, else Herdr's ~/.local/bin symlink, else PATH, else the ~/.local/bin path
    (so the error names where Herdr usually puts it)."""
    if os.environ.get(env):
        return os.environ[env]
    local = os.path.join(home_bin, name)
    if os.access(local, os.X_OK):
        return local
    import shutil
    return shutil.which(name) or local


HA = find_bin("herdr-app", "TAB_SPLIT_HERDR_APP")
HC = find_bin("herdr-core", "TAB_SPLIT_HERDR_CORE")
STATE = os.path.expanduser("~/.local/state/herdr-tab-split")
LOCK = os.path.join(STATE, "lock")
IN_FLIGHT = os.path.join(STATE, "in-flight.json")
TIMEOUT = 5.0


class Refused(Exception):
    """A request that was checked and turned down before anything changed."""


class HerdrError(Exception):
    pass


def place_for(side):
    """terminal.keep only places right or down; left/up keep then swap."""
    if side not in SIDES:
        raise ValueError("side must be one of %s, got %r" % (", ".join(SIDES), side))
    return ("right" if side in ("left", "right") else "down", side in ("left", "up"))


def follow_place(side):
    """Where each extra source terminal goes, relative to the one moved before it."""
    place_for(side)
    return "down" if side in ("left", "right") else "right"


def grid_plan(n):
    """(cell, anchor_cell, place) for cells 1..n-1 of a grid; cell 0 is the target pane.

    Rows are made first (each row's first cell split down from the row above),
    then each row is filled left to right.
    """
    if n <= 1:
        return []
    cols = math.ceil(math.sqrt(n))
    rows = math.ceil(n / cols)
    steps = [(r * cols, (r - 1) * cols, "down") for r in range(1, rows)]
    for r in range(rows):
        for c in range(1, cols):
            cell = r * cols + c
            if cell < n:
                steps.append((cell, cell - 1, "right"))
    return steps


# ---- Herdr access -------------------------------------------------------------------------

def _run_json(cmd):
    p = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, universal_newlines=True)
    out = p.stdout.strip()
    try:
        data = json.loads(out) if out else {}
    except ValueError:
        data = {"error": out or p.stderr.strip()}
    if p.returncode != 0 or (isinstance(data, dict) and data.get("error")):
        raise HerdrError("%s: %s" % (" ".join(cmd[1:3]), data.get("error") if isinstance(data, dict) else out or p.stderr.strip()))
    return data


def do(command, **args):
    cmd = [HA, "do", command]
    for k, v in args.items():
        if v is None:
            continue
        cmd += ["--" + k, v if isinstance(v, str) else json.dumps(v)]
    return _run_json(cmd)


def ls():
    return _run_json([HA, "ls"])


def status():
    return _run_json([HA, "status"])


def terminal_state(address):
    try:
        return _run_json([HC, "get", address]).get("state")
    except HerdrError:
        return None


def wait_until(pred, what, timeout=TIMEOUT, interval=0.05):
    end = time.time() + timeout
    while True:
        v = pred()
        if v:
            return v
        if time.time() > end:
            raise HerdrError("timed out waiting for " + what)
        time.sleep(interval)


def _fail_point(name):
    if os.environ.get("TAB_SPLIT_FAIL_AFTER") == name:
        raise HerdrError("forced failure after " + name)


# ---- Model lookups ------------------------------------------------------------------------

def find_tab(model, tab_id):
    for s in model.get("spaces", []):
        for t in s.get("tabs", []):
            if t["id"] == tab_id:
                return s, t
    return None, None


def find_terminal(model, address):
    """(space, tab, entry) for the terminal's pane, or (None, None, None) without a pane."""
    for s in model.get("spaces", []):
        for t in s.get("tabs", []):
            for e in t.get("terminals", []):
                if e.get("terminal") == address and e.get("pane"):
                    return s, t, e
    return None, None, None


def find_pane(model, pane_id):
    for s in model.get("spaces", []):
        for t in s.get("tabs", []):
            for e in t.get("terminals", []):
                if e.get("pane") == pane_id:
                    return s, t, e
    return None, None, None


# ---- Primitive moves (each waits until Herdr shows the change) ----------------------------

def park(address):
    do("terminal.park", terminal=address)
    wait_until(lambda: find_terminal(ls(), address)[0] is None, address + " to lose its pane")


def keep(address, place=None):
    r = do("terminal.keep", terminal=address, place=place)
    pane = r.get("pane")

    def landed():
        _, _, e = find_terminal(ls(), address)
        return e and (pane is None or e.get("pane") == pane) and e["pane"]
    return wait_until(landed, address + " to get a pane")


# terminal.keep names a new tab after the terminal's title of the moment ("Claude Code"),
# which then hides the agent's own title in the tab bar. The engine remembers each source
# tab's name on its terminals and gives it back when a terminal gets its own tab again.
NAME_LABEL = "tabsplit.tabname"


def is_default_name(name):
    """Herdr's numbers and other tools' "tab 3" names count as unnamed."""
    return not name or re.match(r"^(\d+|tab \d+)$", name, re.I) is not None


def remember_tab_name(address, tab):
    name = (tab or {}).get("name") or ""
    _run_json([HC, "label", address, NAME_LABEL + "=" + ("" if is_default_name(name) else name)])


def name_own_tab(address, tab_id):
    """Gives tab_id (address's new tab of its own) the name remembered for address, else unnamed."""
    try:
        name = (_run_json([HC, "get", address]).get("labels") or {}).get(NAME_LABEL) or ""
    except HerdrError:
        name = ""
    do("tab.rename", id=tab_id, name=name)
    _run_json([HC, "label", address, NAME_LABEL + "="])


def focus(pane):
    do("pane.focus", pane=pane)
    wait_until(lambda: status().get("focused_pane") == pane, "pane " + pane + " to take focus")


def show(space_id, tab_id):
    st = status()
    if st.get("space") != space_id:
        do("space.select", id=space_id)
    if st.get("tab") != tab_id:
        do("tab.select", id=tab_id)
    wait_until(lambda: status().get("tab") == tab_id, "tab " + tab_id + " to show")


# ---- Lock and in-flight record ------------------------------------------------------------

def _pid_alive(pid):
    try:
        os.kill(pid, 0)
        return True
    except (OSError, ValueError):
        return False


def acquire_lock():
    os.makedirs(STATE, exist_ok=True)
    try:
        with open(LOCK) as f:
            pid = int(f.read().strip() or 0)
        if pid and pid != os.getpid() and _pid_alive(pid):
            raise Refused("another move is running")
    except (IOError, OSError, ValueError):
        pass
    with open(LOCK, "w") as f:
        f.write(str(os.getpid()))


def release_lock():
    try:
        with open(LOCK) as f:
            if f.read().strip() == str(os.getpid()):
                os.remove(LOCK)
    except (IOError, OSError):
        pass


def write_in_flight(terminals):
    os.makedirs(STATE, exist_ok=True)
    tmp = IN_FLIGHT + ".tmp"
    with open(tmp, "w") as f:
        json.dump({"terminals": terminals, "pid": os.getpid(), "at": time.time()}, f)
    os.replace(tmp, IN_FLIGHT)


def clear_in_flight():
    try:
        os.remove(IN_FLIGHT)
    except OSError:
        pass


def rehome(terminals):
    """Give every live terminal in the list that has no pane a tab of its own."""
    placed = []
    for a in terminals:
        if terminal_state(a) != "live" or find_terminal(ls(), a)[0] is not None:
            continue
        try:
            keep(a)
            placed.append(a)
            _, nt, _ = find_terminal(ls(), a)
            if nt:
                name_own_tab(a, nt["id"])
        except HerdrError:
            pass
    return placed


def moving(terminals, body):
    """Run body() with terminals recorded as in flight; on any error put them back in tabs."""
    write_in_flight(terminals)
    try:
        result = body()
    except Exception:
        rehome(terminals)
        clear_in_flight()
        raise
    clear_in_flight()
    return result


# ---- Operations ---------------------------------------------------------------------------

def _shown_target():
    st = status()
    model = ls()
    space, tab = find_tab(model, st.get("tab"))
    if not tab or not st.get("focused_pane"):
        raise Refused("no tab is shown")
    if space.get("machine"):
        raise Refused("only works in spaces on this computer")
    return model, space, tab, st["focused_pane"]


def _source_terminals(model, space, tab_id, target_tab):
    if tab_id == target_tab["id"]:
        raise Refused("that tab is the one being shown")
    s, src = find_tab(model, tab_id)
    if not src:
        raise Refused("no tab " + tab_id)
    if s["id"] != space["id"]:
        raise Refused("that tab is in another space")
    terms = [e["terminal"] for e in src.get("terminals", []) if e.get("pane") and terminal_state(e["terminal"]) == "live"]
    if not terms:
        raise Refused("that tab has no running terminals")
    for a in terms:
        remember_tab_name(a, src)
    return terms


def _place_into(terms, target_space, target_tab, anchor_pane, side):
    """Put already-parked terms beside anchor_pane in target_tab. Returns their new panes."""
    place, swap = place_for(side)
    s, t = find_tab(ls(), target_tab)
    if not t:
        raise HerdrError("the target tab closed during the move")
    show(target_space, target_tab)
    panes = []
    for i, a in enumerate(terms):
        if terminal_state(a) != "live":
            continue
        if not panes:
            focus(anchor_pane)
            p = keep(a, place)
            if swap:
                do("pane.swap", pane=p, target=anchor_pane)
        else:
            focus(panes[-1])
            p = keep(a, follow_place(side))
        panes.append(p)
    if panes:
        focus(panes[0])
    return panes


def join(source, side):
    place_for(side)
    model, space, tab, anchor = _shown_target()
    terms = _source_terminals(model, space, source, tab)

    def body():
        for a in terms:
            park(a)
        _fail_point("park")
        return _place_into(terms, space["id"], tab["id"], anchor, side)
    panes = moving(terms, body)
    return {"moved": terms, "panes": panes, "tab": tab["id"]}


def ungroup(pane=None):
    pane = pane or status().get("focused_pane")
    model = ls()
    s, t, e = find_pane(model, pane)
    if not e:
        raise Refused("no terminal pane " + str(pane))
    if s.get("machine"):
        raise Refused("only works in spaces on this computer")
    if len([x for x in t.get("terminals", []) if x.get("pane")]) < 2:
        raise Refused("that pane is already alone in its tab")
    a = e["terminal"]

    def body():
        park(a)
        _fail_point("park")
        return keep(a)
    new_pane = moving([a], body)
    _, nt, _ = find_terminal(ls(), a)
    if nt:
        name_own_tab(a, nt["id"])
    return {"moved": [a], "pane": new_pane, "tab": nt["id"] if nt else None}


def tile(tab_ids):
    """Join every terminal of tab_ids, in order, into a grid around the shown tab's focused pane."""
    if not tab_ids:
        raise Refused("no tabs to tile")
    model, space, tab, anchor = _shown_target()
    terms = []
    for tid in tab_ids:
        terms += _source_terminals(model, space, tid, tab)

    def body():
        for a in terms:
            park(a)
        _fail_point("park")
        if not find_tab(ls(), tab["id"])[1]:
            raise HerdrError("the target tab closed during the move")
        show(space["id"], tab["id"])
        panes = {0: anchor}
        for cell, anchor_cell, place in grid_plan(len(terms) + 1):
            a = terms[cell - 1]
            if terminal_state(a) != "live":
                panes[cell] = panes[anchor_cell]
                continue
            focus(panes[anchor_cell])
            panes[cell] = keep(a, place)
        focus(anchor)
        return [panes[i] for i in sorted(panes) if i > 0]
    panes = moving(terms, body)
    return {"moved": terms, "panes": panes, "tab": tab["id"]}


def recover():
    try:
        with open(IN_FLIGHT) as f:
            terms = json.load(f).get("terminals", [])
    except (IOError, OSError, ValueError):
        return {"recovered": []}
    placed = rehome(terms)
    clear_in_flight()
    return {"recovered": placed}


# ---- CLI ----------------------------------------------------------------------------------

def _parser():
    p = argparse.ArgumentParser(prog="tab_split.py")
    sub = p.add_subparsers(dest="op")
    j = sub.add_parser("join")
    j.add_argument("--source", required=True)
    j.add_argument("--side", required=True, choices=SIDES)
    u = sub.add_parser("ungroup")
    u.add_argument("--pane")
    t = sub.add_parser("tile")
    t.add_argument("--tabs", required=True)
    sub.add_parser("recover")
    return p


def main(argv):
    args = _parser().parse_args(argv)
    if not args.op:
        _parser().print_usage(sys.stderr)
        return 2
    try:
        acquire_lock()
    except Refused as e:
        print(json.dumps({"ok": False, "error": str(e)}))
        return 1
    try:
        if args.op == "join":
            out = join(args.source, args.side)
        elif args.op == "ungroup":
            out = ungroup(args.pane)
        elif args.op == "tile":
            out = tile([x for x in args.tabs.split(",") if x])
        else:
            out = recover()
        out["ok"] = True
        print(json.dumps(out))
        return 0
    except (Refused, HerdrError, ValueError) as e:
        print(json.dumps({"ok": False, "error": str(e)}))
        return 1
    finally:
        release_lock()


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
