# pstack in pi

pstack skills use Cursor names. In pi, read this file once per session before you follow any pstack skill, then map each Cursor name with the tables below. `<pstack>` is `~/.pi/agent/cursor-plugins/pstack`. If a Cursor field has no row, drop it and say so. Never pass a field or value a tool schema rejects.

## Precedence

Max's own rules (the system prompt addendum, `soul`, `i-have-adhd`, `humanizer`) beat pstack wherever they conflict:

- Never stage, commit, push, open, merge, or land a PR unless the task says so in words ("commit it", "open a PR", "land the stack"). Otherwise do every step up to that point and stop with one line: `Stopped before <step>: needs your ok.` Workers inherit this, so put it in every kickoff.
- Never run typecheck, builds, or test suites unless the task says so. Small unit tests are fine. When a pstack verification step needs more, list the exact command and stop with the same one-line form.
- Never write migrations unless the task says so.
- Replies follow `soul` and `humanizer` (lowercase chat, answer first, no em dashes). pstack's reply format applies only where it doesn't conflict. `unslop` and `technical-writing` still apply to docs and PR text.

## Tools

| Cursor | pi |
| --- | --- |
| `Task` | `herdr_spawn_agent`. Read the result with `herdr_get_agent_result` (`wait: true` to block). Fan-out of many agents → spawn them all in one turn, or use `herdr_run_workflow` with `parallel()`. |
| `AskQuestion` | pi has no question tool. Ask in plain text, numbered options, one recommended. |
| Open a todolist, or copy steps into the todolist tool | pi has no todo tool. Keep the list as a numbered checklist in your reply and update it at each phase. |
| Run another pstack skill (`/name` or "the **name** skill") | `read` `<pstack>/skills/<name>/SKILL.md` and follow it. Do this even for `tdd` and `teach`: pi's catalog shows Max's own skills under those names, but a pstack step means the pstack copy. When you tell Max to type one, write `/skill:<name>`. |
| `Grep`, `Glob` | `bash` with `rg` / `fd` / `find`. |
| `Write`, `StrReplace`, `ReadFile`, `Shell` | `write`, `edit`, `read`, `bash`. |
| `SendToUser` | Skip with the Cursor-only line below. |

## Subagent fields

| Cursor | pi (`herdr_spawn_agent`) |
| --- | --- |
| `subagent_type: generalPurpose` | `type: "general-purpose"` |
| `subagent_type: "poteto-agent"` | `type: "poteto-agent"` |
| `subagent_type: "comment-sicko"` | `type: "comment-sicko"` |
| `model: <cursor slug>` | `model` and `thinking`, mapped with the Models table. |
| `readonly: true` | `type: "Explore"`, plus "do not edit files" in the brief. Check `git status` afterward. For `poteto-agent` or `comment-sicko`, keep the type and add the line to the brief. |
| `readonly: false` | The type as given. |
| `environment: "cloud"` | `isolated: true` (a git worktree). Name the branch or commit the worker checks out. Remove the worktree when its work is merged or dropped. |
| `environment: "local"` | Omit. |
| `cloud_base_branch: <b>` | Tell the worker to check out `<b>` first. |
| `run_in_background: true` | Omit. Spawns run in the background by default and report back when done. |
| `resume` | Spawn a fresh agent with the earlier result in its brief. Use `herdr_message_agent` only when the agent is still alive and holds state that's costly to move (its worktree, uncommitted changes, a running process). Use `herdr_resume_agent` for a gone agent in that same case. |
| `file_attachments` | List the paths in the brief. |
| `name` | `name`, lowercase letters, digits, `-`, `_` only. |

Every kickoff still starts with `Read <pstack>/skills/poteto-mode/worker.md before anything else.`, as poteto-mode says.

## Models

pi here has Anthropic models only. Exact ids: `anthropic/claude-opus-5-5`, `anthropic/claude-fable-5-2`, `anthropic/claude-sonnet-5-5`, `anthropic/claude-haiku-5-5`.

| Cursor | pi |
| --- | --- |
| `claude-<family>-<version>-<effort>[-fast]`, such as `claude-opus-5-5-xhigh-fast` | `model: "anthropic/claude-<family>-<version>"`, `thinking: "<effort>"`. Drop `-fast`. |
| A `gemini-*`, `gpt-*`, `grok-*`, or other non-Anthropic slug | Not available. Omit `model` so the agent runs on the session model, and say so. In a panel, that seat still runs (it counts toward fan-out), just on the session model. |
| `inherit-parent` or `auto` | Omit `model`. Use `general-purpose` instead of `poteto-agent` only when the skill says so. |
| Cross-vendor rules (arena cross-judge, "a second opinion is another vendor's model") | No other vendor exists here. Use the pool's first entry from a different family than the parent (Fable when the parent is Opus) and say the judge is same-vendor. |
| The `pstack-models.mdc` rule, `~/.cursor/rules/pstack-models.mdc` | `~/.pi/agent/pstack-models.md`. Read it when a step needs a role's model. Missing file or line → the skill's default slug, mapped above. |

## setup-pstack

Follow its steps with these changes:

- Detect. The detected models are the `anthropic/*` ids above (confirm with `pi --list-models`). Write each as a Cursor-style slug so the rest of pstack reads it unchanged: `claude-opus-5-5-xhigh-fast`, `claude-fable-5-2-high`. A non-Anthropic seat is `inherit-parent`.
- Write `~/.pi/agent/pstack-models.md` with no frontmatter: the comment lines, `# defaults: 3`, the `# budget` line, then one line per role. Overwrite the whole file.

## Paths

| Cursor | pi |
| --- | --- |
| `.cursor/skills/`, `~/.cursor/skills/` | `.agents/skills/`, `~/.agents/skills/` (or `~/.pi/agent/skills/`) |
| `~/.cursor/plugins/`, `.cursor-plugin/plugin.json` | `~/.pi/agent/cursor-plugins/pstack/` |
| `.cursor/rules/*.mdc`, always-applied rules | `AGENTS.md` in the repo, or `~/.pi/agent/AGENTS.md` for user-wide. The model rule is the exception, see Models. |
| `https://github.com/cursor/plugins/blob/main/pstack/<path>` | `<pstack>/<path>` when that file exists. Read the local copy. Give Max the URL when he needs a link. |
| Transcripts in `~/.cursor/projects/<slug>/agent-transcripts/` | `~/.pi/agent/sessions/<slug>/*.jsonl`. The slug is the cwd with each `/` changed to `-`, wrapped in `--`: `/Users/maxpintchouk/Slash/slash` is `--Users-maxpintchouk-Slash-slash--`. `$PI_SESSION_FILE` is the current session. A spawned agent's session path comes back from `herdr_get_agent_result`. Read only this workspace's folder. |
| `skills/poteto-mode/scripts/worktree-audit.sh` transcript check | It looks in `~/.cursor/projects/`, so it finds no transcripts here. Treat its "no transcript" signal as unknown, not as abandoned. |

## Cursor-only features

pi has no Cursor Automations, Bugbot, Cursor cloud agents, `SendToUser`, `/loop`, custom modes, or `cursor-team-kit` plugin (`/deslop`, `control-ui`, `control-cli`). When a step needs one, put one line in your reply, `Skipped in pi: <step>. <reason>.`, then go on. Don't stop, ask, or retry. When a later step needs what the skipped step made, leave a placeholder and name it in the line.

| Cursor | pi |
| --- | --- |
| Cursor Automations, `update_state`, `api2.cursor.sh/automations` webhooks, routine wakes | Skip with the line. |
| Bugbot | Bugbot comments on a GitHub PR are ordinary review threads; triage them with `gh`. Skip a step that starts, waits for, or configures Bugbot. |
| Cursor cloud agents | `environment: "cloud"` maps to a worktree, as in Subagent fields. Skip a step that needs the cloud agent itself. |
| A built-in PR tool | `gh pr create`, subject to Precedence. |
| `/deslop` | Run the **unslop** skill on the diff's prose and the **no-comments** skill on its code instead. |
| Keeping `/poteto-mode` on across turns (custom mode, option+enter) | Re-type `/skill:poteto-mode` on each task. |
