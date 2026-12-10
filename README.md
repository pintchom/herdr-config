# herdr-config

My [Herdr](https://herdr.dev) desktop app setup: keys, settings, layout, themes and mods.
This repo is `~/.config/herdr-app` itself. `.gitignore` is an allowlist, so Herdr's own
files (shipped mods and layouts, window state, caches) stay out.

## What's here

- `settings.json`: theme follows macOS appearance (`monokai-sun` light, `monokai-ristretto` dark)
- `themes/`: Monokai Pro Filter Sun and Ristretto, the same colors as VS Code and iTerm
- `layouts/main-folders.json`: the layout in use. Herdr's `main` with:
  - space-folders in the sidebar
  - tab-split's tab bar and pane headers
  - a quick-actions launcher at the end of the tab bar
  - herdr-chat's terminal menu
  - a faint grey outline (the theme's `border` color) on the focused pane
- `keys.json`: Herdr's keys plus:
  - `cmd+w` closes the pane, `cmd+shift+w` closes the tab
  - `cmd+shift+arrow` opens a pane on that side, the same kind as the focused one (a terminal, or a herdr-chat chat with the same agent)
  - `cmd+shift+i` opens a pi chat to the right
  - `ctrl+cmd+arrow` / `ctrl+cmd+t` / `ctrl+cmd+o` join, tile and pull out tabs (tab-split)
  - `alt+q` opens quick actions, `cmd+i` opens a new chat
  - `cmd+shift+t` makes a folder inside the current one (in `main-folders`)
- `mods/`:
  - `space-folders`: [jankeesvw/herdr-space-folders](https://github.com/jankeesvw/herdr-space-folders), forked to add nested folders
  - `quick-actions`: from [stefanoginella/herdr-powertools](https://github.com/stefanoginella/herdr-powertools)
  - `tab-split`: [pastaghost/herdr-tab-split](https://github.com/pastaghost/herdr-tab-split), its engine and tile dialog
  - `split-sheet-tabs`, `split-sheet-pane`, `split-menu`: clones of Herdr's `sheet-tabs`, `sheet-pane` and `menu` with tab-split's changes added. tab-split ships older copies of these. `split-sheet-tabs` also runs the `cmd+shift+arrow` and `cmd+shift+i` splits (`chat.js` handles herdr-chat's chats).
- `forks/space-folders/`: the upstream mod we forked (`upstream/`, commit in `UPSTREAM_COMMIT`) and our changes (`nested-folders.patch`). To take a new upstream version, apply the patch to it.

## New machine

1. Install Herdr and open it once, so it creates `~/.config/herdr-app`.
2. Pull this repo into that folder (the folder already exists, so `git clone` won't work):

   ```sh
   cd ~/.config/herdr-app
   git init
   git remote add origin https://github.com/pintchom/herdr-config.git
   git fetch origin
   git checkout -f -B main origin/main
   ```

3. Run `./bootstrap.sh` with Herdr open. It installs herdr-chat.
4. Restart Herdr. Press `cmd+shift+l` if the `main-folders` layout isn't showing.

Space folders keeps its folders in `~/.config/herdr-space-folders.json`, outside this
repo, because it stores them by space ids that only mean something on one machine.
