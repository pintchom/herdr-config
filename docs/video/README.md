# Recording the setup video

`docs/setup.mp4` is cut from screenshots of the running app, taken in throwaway demo spaces. Nothing drives the pointer or keyboard: every state comes from `herdr-app do`, a mod's own commands (`herdr-app do <mod>.<command>`), mod props, and `hc send` into terminals.

## 1. Build the demo

```sh
docs/video/demo.sh   # ~/herdr-demo: acme-api (branches, merges, tags, a remote), acme-web, dotfiles
```

The video also uses two add-ons installed next to this config: herdr-db (`cmd+shift+b`), on a scratch CockroachDB with an `orders` table, and lola (`cmd+alt+g`).

## 2. Set up the window

1. Back up `~/.config/herdr-space-folders.json`.
2. Add folders `clients` › `acme` (match `~/herdr-demo/acme-*`) and `personal` (match `~/herdr-demo/dotfiles`), and fold `Slash` and `Root`. Space folders only takes the file when its `at` is newer than what it holds, so set `at` to the current time in milliseconds. It re-reads the file every few seconds.
3. Make the spaces with `space.new` (`acme-api` with an `api` tab, then `acme-web` and `dotfiles`), and tabs `server` and `tests` in `acme-api`.
4. Assign the spaces in the file's `of` map: `acme-api` and `acme-web` to `acme`, `dotfiles` to `personal`. Bump `at` again. The PR tracker uses only `of`, not the match rules.
5. Write `data/pr-tracker/<clients folder id>/tracked.json` with public `cli/cli` PRs, in two folders.
6. Hide the agents list: `herdr-app do layout.hide '{"id":"agents"}'`.
7. In the `api` tab, run a short `git log --graph` in the terminal. Open a pi chat with `split-sheet-tabs.chat-right`, and ask it a question with `hc send <pi terminal> "…" --wait`.
8. Switch to another space and back, so the PR panel picks up the `clients` list.

## 3. Take the shots

Run `herdr-app shot <file>` after each state. Wait for toasts to fade first.

| Shot | How |
| --- | --- |
| `01-window` | the `api` tab as set up |
| `02-split` | focus the terminal, `split-sheet-tabs.split-down` |
| `03-collapsed` | with that new terminal focused, `split-sheet-tabs.collapse`; run it again to open it back up |
| `04-tile-picker` | `split-sheet-tabs.tile`, then `overlay.close` |
| `05-tiled` | `python3 mods/tab-split/tab_split.py tile --tabs <server tab>,<tests tab>` |
| `06-new-chat` | `mod.open new-chat`, then `overlay.close` |
| `07-quick-actions` | `mod.open quick-actions`, `quick-actions.demo`, then `overlay.close` |
| `08-database` | `tab.new` with `mod: herdr-db` and props `{conn, table: "public.orders"}` |
| `09-value` | a throwaway mod that calls `openOverlay({mod: "herdr-db-json", kind: "dialog", props: {title, text, pretty}})`, split into the Database tab so it starts |
| `10-graph` | `pane.split` right of a terminal with `mod: lola`, props `{folder}` |
| `11-graph-details` | the same, with props `{folder, commit}` |

Collapse a terminal, not a chat. Focusing a chat by its terminal (`pane.focus {terminal}`) focuses herdr-chat's hidden host pane, and the collapse then fails with "pane.resize failed: that pane isn't on screen".

A mod in a background tab hasn't started, so it can't open an overlay. Show it, or split it into the shown tab.

## 4. Clean up

Close the demo spaces (`space.close` with `confirmed: true`). Restore the folders file with a fresh `at`, delete `data/pr-tracker/<clients folder id>`, show the agents list again, and remove `~/herdr-demo`.

## 5. Cut the video

```sh
python3 docs/video/render.py /tmp/setup-video/shots docs/setup.mp4
```

`render.py` places each shot as a card on a gradient. It eases a camera between regions, dims everything but a spotlighted region, and draws key caps and captions. It paints over the herdr-db sidebar row that lists a real database connection (`MASKS`). Regions are in screenshot pixels for a 3840×2160 window.
