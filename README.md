# herdr-config

My [Herdr](https://herdr.dev) desktop app setup: keys, settings, layout, themes and mods.
This repo is `~/.config/herdr-app` itself. `.gitignore` is an allowlist, so Herdr's own
files (shipped mods and layouts, window state, caches) stay out.

## Video

https://github.com/user-attachments/assets/3a714aa3-d824-4f39-a362-b377daa1128b

Recorded in the same demo spaces. It also shows two mods of mine that live in their own repos:
herdr-db, a database browser and editor (`cmd+shift+b`), and lola, a git graph (`cmd+alt+g`).
[docs/video/README.md](docs/video/README.md) says how to record it again.

## Screenshots

Taken in a throwaway demo space (`acme-api`, `acme-web`, `dotfiles`), with the agents list
hidden and public `cli/cli` PRs in the PR panel.

### The window, dark (Monokai Pro Ristretto)

Sidebar with nested folders (`clients` > `acme`, `personal`); each space shows its agent.
A terminal and a pi chat side by side; the focused pane gets a faint grey outline.
The PR panel on the right (`cmd+shift+g`).

![Window in dark mode](docs/screenshots/window-dark.png)

### The window, light (Monokai Pro Filter Sun)

Same window. Herdr switches with macOS light and dark mode.

![Window in light mode](docs/screenshots/window-light.png)

### Tab split: tabs tiled into one

`ctrl+cmd+t` with the `server` and `tests` tabs checked: all of them now share the `api` tab.

![Tabs tiled into one tab](docs/screenshots/tiled.png)

### Tab split: the tile picker

![Tile picker](docs/screenshots/tile-picker.png)

### Quick actions (`alt+q`)

Shown with the mod's built-in demo actions.

![Quick actions](docs/screenshots/quick-actions.png)

### New chat (`cmd+i`)

herdr-chat's launcher: pi, Claude Code, or a plain terminal, in a new tab.
`cmd+shift+i` opens a pi chat as a split instead.

![New chat launcher](docs/screenshots/new-chat.png)

### PR tracker (`cmd+shift+g`)

The PRs linked in this space folder: PR folders on top, then by status. Each row has a
status circle (purple merged, grey draft, else its CI color) and CI progress as done/total
(orange running, green passed, red failed).

![PR tracker](docs/screenshots/pr-tracker.png)

Not pictured: a folder's right-click menu (new folder inside, move into, move to top level).

## What's here

- `settings.json`: theme follows macOS appearance (`monokai-sun` light, `monokai-ristretto` dark), 4px gaps between panes with rounded corners (Settings > Look > Pane gaps)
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
  - `cmd+shift+h` collapses the focused pane to a thin strip with a pull tab (also the `−` button in a pane's header); click the tab, or press `cmd+shift+h` again right away, to open it back up
  - `ctrl+cmd+arrow` always opens a terminal on that side (in the chat's folder when next to a chat)
  - `ctrl+cmd+shift+arrow` / `ctrl+cmd+t` / `ctrl+cmd+o` join, tile and pull out tabs (tab-split)
  - `cmd+=` / `cmd+-` / `cmd+0` change the terminal font size (8 to 32); app zoom moved to `cmd+alt+=` / `cmd+alt+-` / `cmd+alt+0`
  - `alt+q` opens quick actions, `cmd+i` opens a new chat
  - `cmd+shift+t` makes a folder inside the current one (in `main-folders`)
  - `cmd+shift+alt+n` opens NOAT notes in a split to the right ([herdr-noat](https://github.com/pintchom/noat/tree/main/herdr), installed from the noat repo with `./herdr/install.sh`)
- `mods/`:
  - `space-folders`: [jankeesvw/herdr-space-folders](https://github.com/jankeesvw/herdr-space-folders), forked to add nested folders and show each agent's folder under its name
  - `quick-actions`: from [stefanoginella/herdr-powertools](https://github.com/stefanoginella/herdr-powertools)
  - `tab-split`: [pastaghost/herdr-tab-split](https://github.com/pastaghost/herdr-tab-split), its engine and tile dialog
  - `pr-tracker`: GitHub PRs you link, in Ready / Draft / Merged / Closed dropdowns with CI progress (`done/total`: orange running, green passed, red failed). Folders on top (a PR shows in its folder and under its status; drag to reorder or to file). Click one for failing steps and latest comments; right-click to file, check out or untrack. `cmd+shift+g` toggles it. Uses `gh`. Each top-level space folder has its own list, picked by the space you're in: `data/pr-tracker/<space-folder id>/tracked.json` (`{"prs": [url, ...], "folders": [{"name", "prs": [url, ...]}]}`), so agents can add to it.
  - `walkthrough`: the top pane of a `/walkthrough-tabs` review (the pi extension in `pi/agent/extensions/walkthrough.ts`). It shows one tab's explanation, with ```diff blocks drawn as diffs. The chat under it is herdr-chat on a fork of the session that ran the command; `/walkthrough-sync` brings what you said there back into that session.
  - `split-sheet-tabs`, `split-sheet-pane`, `split-menu`: clones of Herdr's `sheet-tabs`, `sheet-pane` and `menu` with tab-split's changes added. tab-split ships older copies of these. `split-sheet-tabs` also runs the `cmd+shift+arrow` and `cmd+shift+i` splits (`chat.js` handles herdr-chat's chats) and pane collapsing (`collapse.js`; `split-sheet-pane` draws the pull tab).
- `forks/space-folders/`: the upstream mod we forked (`upstream/`, commit in `UPSTREAM_COMMIT`) and our changes (`nested-folders.patch`). To take a new upstream version, apply the patch to it.
- `forks/herdr-chat/`: our changes to herdr-chat's mods. `timeline-scroll.patch` stops the timeline jumping while you scroll up; `context-compact.patch` makes the context circle open a popover with a Compact session button. `bootstrap.sh` applies them after installing herdr-chat; reapply them after a herdr-chat update with `for p in forks/herdr-chat/*.patch; do patch -p0 < "$p"; done`.
- `pi/`: my pi setup, linked into place by `bootstrap.sh`, so editing either path edits the repo. `pi/agent/` goes into `~/.pi/agent` (AGENTS.md, APPEND_SYSTEM.md, the pstack notes, settings.json, extensions, prompts, agents, skills). `pi/skills/` goes into `~/.agents/skills` (my own skills: soul, walkthrough), and `pi/skill-lock.json` is `~/.agents/.skill-lock.json`, which lists the other skills there and where they came from. Logins, `mcp.json` (it holds passwords and tokens), sessions and pi's install stay out of the repo.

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

3. Run `./bootstrap.sh` with Herdr open. It installs herdr-chat and applies our patches to it, links `pi/` into `~/.pi/agent` and `~/.agents` (files already there move to `<name>.bak`), and clones pstack.
4. Restart Herdr. Press `cmd+shift+l` if the `main-folders` layout isn't showing.
5. For pi: log in (`pi auth`), recreate `~/.pi/agent/mcp.json`, and reinstall the skills listed in `pi/skill-lock.json`.

Space folders keeps its folders in `~/.config/herdr-space-folders.json`, outside this
repo, because it stores them by space ids that only mean something on one machine.
