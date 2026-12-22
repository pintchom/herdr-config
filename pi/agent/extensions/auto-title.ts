/**
 * auto-title: names each session "<emoji> <short title>" with haiku.
 *
 * - After the first reply finishes, if the session has no name yet, haiku reads the
 *   conversation and picks one emoji plus a 3 to 6 word title. Runs in the background.
 * - Never overwrites a name set with /name. Auto-naming only fills in a missing name.
 * - /retitle regenerates the name from the whole conversation, for when a session
 *   drifts to a new topic.
 *
 * Pi already shows the session name in /resume and in the terminal tab title. In a Herdr
 * chat (Pi in RPC mode), the chat picks up the name and renames its Herdr tab to match.
 *
 * Herdr: the sidebar row is the space, and it shows a leading emoji in place of the colored
 * square. So inside Herdr the space gets the same name, but only while it still has Herdr's
 * automatic name (its repo or folder, `~` at home) or the name this extension gave it last.
 * A space you named yourself is left alone. Folders are never touched.
 */

import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { basename, resolve } from "node:path";
import { type Api, type Message, type Model, uuidv7 } from "@earendil-works/pi-ai";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { convertToLlm, serializeConversation } from "@earendil-works/pi-coding-agent";

/** First one that exists and has auth wins. */
const MODEL_CANDIDATES: ReadonlyArray<readonly [provider: string, id: string]> = [
  ["anthropic", "claude-haiku-5-5"],
  ["anthropic", "claude-haiku-4-5"],
];

/** Conversation text sent to haiku: the start (what the session is about) and the end (where it went). */
const HEAD_CHARS = 6000;
const TAIL_CHARS = 6000;
const MAX_TITLE_CHARS = 70;
const FALLBACK_EMOJI = "💬";

const TITLE_PROMPT = `You name coding-assistant sessions so the user can find them later in a list.

Read the conversation and reply with exactly one line: one emoji, a space, then a title of 3 to 6 words.
- Pick an emoji that matches the topic, e.g. 🐛 bug fix, 🔐 auth, 🗄️ database, 🎨 UI, 📝 docs, 🧪 tests, ⚡ performance, 🚀 deploy, 💸 payments, 🧩 extension or plugin.
- The title names what the user wants done, based mostly on the user's messages, not on the assistant's steps (searching, reading files). "Rename navbar settings button" beats "Locate settings button".
- Be specific, not generic. "Fix auth retry loop" beats "Debugging code".
- Sentence case, no quotes, no trailing period.
Output only that line. Do not answer or continue the conversation.`;

// Pictographs (🐛), flags (🇺🇸), and keycaps (1️⃣).
const STARTS_WITH_EMOJI = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[#*0-9]\uFE0F?\u20E3)/u;

function pickModel(ctx: ExtensionContext): Model<Api> | undefined {
  for (const [provider, id] of MODEL_CANDIDATES) {
    const model = ctx.modelRegistry.find(provider, id);
    if (model && ctx.modelRegistry.hasConfiguredAuth(model)) return model;
  }
  return undefined;
}

function clip(text: string): string {
  if (text.length <= HEAD_CHARS + TAIL_CHARS) return text;
  return `${text.slice(0, HEAD_CHARS)}\n\n[... middle of the conversation omitted ...]\n\n${text.slice(-TAIL_CHARS)}`;
}

/** Turns haiku's reply into "<emoji> <title>", or undefined if it's unusable. */
export function parseTitle(raw: string): string | undefined {
  const line = raw
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l !== "");
  if (!line) return undefined;

  let title = line.replace(/^["'`*]+|["'`*.]+$/g, "").trim();
  if (title === "") return undefined;
  if (!STARTS_WITH_EMOJI.test(title)) title = `${FALLBACK_EMOJI} ${title}`;

  // Array.from splits by code point, so a cut never lands inside an emoji's surrogate pair.
  const chars = Array.from(title);
  return chars.length > MAX_TITLE_CHARS ? chars.slice(0, MAX_TITLE_CHARS).join("").trimEnd() : title;
}

export async function generateTitle(ctx: ExtensionContext): Promise<string> {
  const model = pickModel(ctx);
  if (!model) throw new Error("no haiku model with auth configured");

  const messages = ctx.sessionManager.buildSessionProjection().messages;
  if (messages.length === 0) throw new Error("nothing in this session yet");

  const request: Message = {
    role: "user",
    content: [{ type: "text", text: `## Conversation\n\n${clip(serializeConversation(convertToLlm(messages)))}` }],
    timestamp: Date.now(),
  };
  const response = await ctx.modelRegistry.complete(
    model,
    { systemPrompt: TITLE_PROMPT, messages: [request] },
    { maxTokens: 100, cacheRetention: "none", sessionId: uuidv7() },
  );
  if (response.stopReason === "error" || response.stopReason === "aborted") {
    throw new Error(response.errorMessage ?? `model stopped: ${response.stopReason}`);
  }

  const text = response.content
    .filter((c): c is { type: "text"; text: string } => c.type === "text")
    .map((c) => c.text)
    .join("\n");
  const title = parseTitle(text);
  if (!title) throw new Error("model returned no usable title");
  return title;
}

// ---------------------------------------------------------------- Herdr space

function run(command: string, args: string[]): Promise<string> {
  return new Promise((done, fail) => {
    execFile(command, args, { timeout: 5000 }, (error, stdout) => (error ? fail(error) : done(stdout)));
  });
}

async function repoName(dir: string): Promise<string | undefined> {
  try {
    return basename((await run("git", ["-C", dir, "rev-parse", "--show-toplevel"])).trim());
  } catch {
    return undefined; // not a repo
  }
}

/** The names Herdr gives a space nobody named: its repo, else its folder, `~` at home. */
async function automaticNames(dirs: string[]): Promise<Set<string>> {
  const names = new Set<string>();
  for (const dir of dirs.map((d) => resolve(d))) {
    if (dir === resolve(homedir())) names.add("~");
    names.add(basename(dir));
    const repo = await repoName(dir);
    if (repo) names.add(repo);
  }
  return names;
}

type HerdrSpace = { id: string; name: string; folder: string; machine: string | null };

/**
 * Names the Herdr space this Pi runs in, if it's still ours to name.
 * `previous` is the session name before this change: a space still called that was named by us.
 * Outside Herdr (no HC_TERMINAL_ID) it does nothing. Best effort: Herdr not running is not an error.
 */
async function nameHerdrSpace(title: string, previous: string | undefined): Promise<void> {
  const terminal = process.env.HC_TERMINAL_ID;
  if (!terminal) return;

  const hc = process.env.HERDR_CHAT_HC || "hc";
  const info = JSON.parse(await run(hc, ["get", terminal, "--json"])) as { labels?: Record<string, string> };
  const spaceId = info.labels?.["herdr.space"];
  if (!spaceId) return; // a core terminal Herdr didn't start: no space

  const { spaces } = JSON.parse(await run("herdr-app", ["ls"])) as { spaces: HerdrSpace[] };
  const space = spaces.find((s) => s.id === spaceId && s.machine === null);
  if (!space || space.name === title) return;

  const ours = space.name === previous || (await automaticNames([space.folder, process.cwd()])).has(space.name);
  if (!ours) return;
  await run("herdr-app", ["do", "space.rename", JSON.stringify({ id: space.id, name: title })]);
}

// ---------------------------------------------------------------- extension

export default function (pi: ExtensionAPI) {
  /** Sets the session name and, inside Herdr, the space's. */
  async function applyTitle(title: string, ctx: ExtensionContext): Promise<void> {
    const previous = pi.getSessionName();
    pi.setSessionName(title);
    try {
      await nameHerdrSpace(title, previous);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      ctx.ui.notify(`Named the session, but not the Herdr space: ${message}`, "warning");
    }
  }

  // Pi loads a fresh copy of this extension for each session, so these flags are per session.
  // `alive` goes false when the session is replaced, so a late reply can't rename the next session.
  let alive = true;
  let autoTitleTried = false;

  pi.on("session_shutdown", () => {
    alive = false;
  });

  pi.on("agent_settled", (event, ctx) => {
    if (event.aborted || autoTitleTried) return;
    // TUI and RPC are both real chats (Herdr chats run Pi in RPC mode). Print and JSON are one-shot scripts.
    if (ctx.mode !== "tui" && ctx.mode !== "rpc") return;
    if (!ctx.sessionManager.getSessionFile()) return; // --no-session: nothing to name
    if (pi.getSessionName()) return; // already named, by /name or an earlier run

    autoTitleTried = true;
    // Not awaited: the title shows up a moment later instead of delaying the next prompt.
    void generateTitle(ctx)
      .then((title) => {
        if (alive && !pi.getSessionName()) return applyTitle(title, ctx);
      })
      .catch((error: unknown) => {
        if (!alive) return;
        const message = error instanceof Error ? error.message : String(error);
        ctx.ui.notify(`auto-title failed: ${message}. Run /retitle to try again.`, "warning");
      });
  });

  pi.registerCommand("retitle", {
    description: "Regenerate this session's emoji and title from the whole conversation",
    handler: async (_args, ctx) => {
      if (!ctx.sessionManager.getSessionFile()) {
        ctx.ui.notify("This session isn't saved, so it can't be named", "error");
        return;
      }
      ctx.ui.notify("Picking a new title...", "info");
      try {
        const title = await generateTitle(ctx);
        if (!alive) return;
        await applyTitle(title, ctx);
        ctx.ui.notify(`Session: ${title}`, "info");
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        ctx.ui.notify(`retitle failed: ${message}`, "error");
      }
    },
  });
}
