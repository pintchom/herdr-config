/**
 * Tabbed walkthroughs in Herdr.
 *
 * - `/walkthrough-tabs [what to cover]`: the agent reads the in-scope changes (empty: the ones made in
 *   this session), then calls `walkthrough_open` with the
 *   mental model and one entry per chunk (rules: ~/.agents/skills/walkthrough/SKILL.md).
 * - Tool `walkthrough_open`: saves the walkthrough. When the turn ends, each tab gets a fork of this
 *   session, and a new Herdr space opens with tabs "mental model", "chunk 1".."chunk N". Each tab is
 *   the `walkthrough` mod (the explanation) over a herdr-chat pi chat on that tab's fork.
 * - `/walkthrough-sync [message]`: pulls what Max said in the tabs (and the tabs' replies, cut short)
 *   into this session since the last sync, then sends `message` if given.
 *
 * Forks are made after the turn settles so they hold the finished walkthrough_open call and result,
 * not a dangling tool call. Saved under ~/.pi/agent/walkthroughs/<id>/.
 */

import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Type } from "typebox";
import type { ExtensionAPI, SessionEntry } from "@earendil-works/pi-coding-agent";
import { getAgentDir, SessionManager } from "@earendil-works/pi-coding-agent";

type Tab = {
  n: number; // 0: the mental model
  name: string; // the Herdr tab name
  title: string;
  body: string; // markdown; ```diff blocks render as diffs
  session?: string; // this tab's fork
  seed?: string; // the fork entry that turns it into this tab's chat
  synced?: string; // last fork entry already pulled into the root
  tab?: string; // Herdr tab id
};
type Walkthrough = { id: string; title: string; cwd: string; root: string; space?: string; tabs: Tab[] };

const DIR = join(getAgentDir(), "walkthroughs");
const fileOf = (id: string) => join(DIR, id, "walkthrough.json");
const save = (w: Walkthrough) => writeFileSync(fileOf(w.id), JSON.stringify(w, null, 2));
const REPLY_MAX = 1500;

function kickoff(scope: string): string {
  return [
    "Build a tabbed walkthrough in Herdr.",
    "",
    scope
      ? `What to cover, in Max's words: "${scope}". Work out from that and this conversation exactly which changes are in scope (files, commits, or parts of files) and include only those.`
      : "What to cover: the code changes made in this conversation. If none were made here, ask Max what to cover and stop.",
    "",
    "1. Read ~/.agents/skills/walkthrough/SKILL.md. Use its rules for the mental model (section 1), splitting chunks (section 2) and what each stop explains (section 3). Ignore its section 0 default target: the scope above replaces it. Skip its pacing: no waiting, no /next, and don't write the walkthrough into chat.",
    "2. Read the in-scope changes and their callers before writing anything. Don't read or explain changes outside the scope.",
    "3. Call walkthrough_open once:",
    "   - title: a few words naming the change.",
    "   - model: one line on what's covered and what's left out, then the full mental model (problem, approach, data shape, ASCII diagram in a code block, pattern), then the numbered chunk map, then a Concerns list (wrong, fragile, overbuilt, missing tests) with file:line.",
    "   - chunks: one per chunk, in map order. title: the unit's name, e.g. `new fn resolveRail()`. body: the stop content from section 3 in markdown, with the real code in ```diff blocks (unified diff with @@ headers, so line numbers show).",
    "4. Reply in one line: how many chunks, and that the tabs open when this turn ends.",
  ].join("\n");
}

function seed(w: Walkthrough, tab: Tab): string {
  const what = tab.n === 0 ? "the mental model of the whole change" : `chunk ${tab.n} of ${w.tabs.length - 1}: ${tab.title}`;
  return [
    `[walkthrough tab "${tab.name}"] From here on you are the chat for one tab of Max's walkthrough. Above this chat he sees ${what}, exactly as written in the walkthrough_open call earlier in this conversation.`,
    "- Answer his questions about this tab: why it exists, who uses it, why it's built this way, what's easy to miss. Read the code before claiming anything.",
    "- Never edit files, stage, commit, or run anything that changes state. The other tabs share this checkout.",
    "- If he asks for a change, say it's noted for the root session (it reads this tab on /walkthrough-sync). Don't make it.",
    "- Keep his usual style: answer first, short, plain words.",
  ].join("\n");
}

// Text only: thinking, tool calls and images are left out.
const textOf = (content: unknown): string =>
  typeof content === "string"
    ? content.trim()
    : Array.isArray(content)
      ? content.filter((c) => c?.type === "text").map((c) => c.text).join("\n").trim()
      : "";

export default function (pi: ExtensionAPI) {
  let pending: Walkthrough | null = null;

  async function herdr(command: string, args: Record<string, unknown>) {
    const r = await pi.exec("herdr-app", ["do", command, JSON.stringify(args)], { timeout: 15_000 });
    if (r.code !== 0) throw new Error(`herdr-app ${command} failed: ${`${r.stdout}${r.stderr}`.trim() || `exit ${r.code}`}`);
    return JSON.parse(r.stdout || "{}");
  }

  async function open(w: Walkthrough) {
    const sessions = join(DIR, w.id, "sessions");
    for (const tab of w.tabs) {
      const sm = SessionManager.forkFrom(w.root, w.cwd, sessions);
      tab.seed = sm.appendCustomMessageEntry("walkthrough-tab", seed(w, tab), true, { id: w.id, n: tab.n });
      tab.synced = tab.seed;
      tab.session = sm.getSessionFile();
    }
    save(w);

    const space = await herdr("space.new", { name: `review: ${w.title}`, folder: w.cwd, focus: false });
    w.space = space.space;
    for (const tab of w.tabs) {
      const t = await herdr("tab.new", { space: space.space, name: tab.name, mod: "walkthrough", props: { file: fileOf(w.id), n: tab.n }, focus: false });
      tab.tab = t.tab;
      await herdr("pane.split", {
        direction: "down",
        pane: t.pane,
        mod: "chat",
        props: { chat: `c-${randomBytes(4).toString("hex")}`, provider: "pi", cwd: w.cwd, session: tab.session },
      });
    }
    save(w);
    await herdr("tab.close", { id: space.tab, confirmed: true }); // space.new's own terminal tab
    await herdr("space.select", { id: space.space });
    await herdr("tab.select", { id: w.tabs[0]!.tab });
  }

  pi.registerTool({
    name: "walkthrough_open",
    label: "Walkthrough",
    description:
      "Open a tabbed walkthrough of a code change in Herdr: a new space with a 'mental model' tab, then one tab per chunk, each with its own chat. Tabs open when the current turn ends.",
    promptSnippet: "Open a tabbed code walkthrough in Herdr (mental model tab + one tab per chunk)",
    promptGuidelines: ["Use walkthrough_open only when running /walkthrough-tabs or when Max asks for a tabbed walkthrough in Herdr."],
    parameters: Type.Object({
      title: Type.String({ description: "A few words naming the change. The space is called 'review: <title>'." }),
      model: Type.String({ description: "Markdown for the mental model tab: problem, approach, data shape, diagram, pattern, chunk map, concerns." }),
      chunks: Type.Array(
        Type.Object({
          title: Type.String({ description: "The code unit, e.g. 'new fn resolveRail()' or 'change: createTransfer() checks rail'." }),
          body: Type.String({ description: "Markdown for this chunk's tab. Put code in ```diff blocks with @@ headers." }),
        }),
        { minItems: 1 },
      ),
    }),

    async execute(_id, params, _signal, _onUpdate, ctx) {
      const root = ctx.sessionManager.getSessionFile();
      if (!root) throw new Error("This session isn't saved to a file, so its tabs can't fork it.");
      const id = `${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}-${randomBytes(3).toString("hex")}`;
      mkdirSync(join(DIR, id), { recursive: true });
      pending = {
        id,
        title: params.title,
        cwd: ctx.cwd,
        root,
        tabs: [
          { n: 0, name: "mental model", title: params.title, body: params.model },
          ...params.chunks.map((c, i) => ({ n: i + 1, name: `chunk ${i + 1}`, title: c.title, body: c.body })),
        ],
      };
      save(pending);
      return {
        content: [{ type: "text", text: `Saved ${params.chunks.length} chunks. The Herdr tabs open when this turn ends.` }],
        details: { id },
      };
    },
  });

  pi.on("agent_settled", async (_event, ctx) => {
    if (!pending) return;
    const w = pending;
    pending = null;
    try {
      await open(w);
      ctx.ui.notify(`Walkthrough open in Herdr: review: ${w.title} (${w.tabs.length - 1} chunks)`, "info");
    } catch (e) {
      ctx.ui.notify(`Walkthrough tabs failed to open: ${(e as Error).message}`, "error");
    }
  });

  pi.registerCommand("walkthrough-tabs", {
    description: "Walk through code in Herdr tabs: /walkthrough-tabs <what to cover>. Empty: the changes made in this session",
    handler: async (args, ctx) => {
      if (ctx.isIdle()) pi.sendUserMessage(kickoff(args.trim()));
      else pi.sendUserMessage(kickoff(args.trim()), { deliverAs: "followUp" });
    },
  });

  pi.registerCommand("walkthrough-sync", {
    description: "Pull what you said in this session's walkthrough tabs into this session, then send an optional message",
    handler: async (args, ctx) => {
      if (!ctx.isIdle()) return ctx.ui.notify("Wait for the agent to finish, then sync.", "error");
      const root = ctx.sessionManager.getSessionFile();
      const mine = existsSync(DIR)
        ? readdirSync(DIR)
            .filter((d) => existsSync(fileOf(d)))
            .map((d) => JSON.parse(readFileSync(fileOf(d), "utf8")) as Walkthrough)
            .filter((w) => w.root === root)
        : [];
      if (!mine.length) return ctx.ui.notify("No walkthrough was opened from this session.", "error");

      const sections: string[] = [];
      let count = 0;
      for (const w of mine) {
        for (const tab of w.tabs) {
          if (!tab.session || !existsSync(tab.session)) continue;
          const branch: SessionEntry[] = SessionManager.open(tab.session).getBranch();
          let from = branch.findIndex((e) => e.id === tab.synced);
          if (from < 0) from = branch.findIndex((e) => e.id === tab.seed); // Max moved the tab's leaf (/tree)
          if (from < 0) continue;
          const lines: string[] = [];
          for (const e of branch.slice(from + 1)) {
            if (e.type !== "message") continue;
            const m = e.message as { role: string; content: unknown };
            if (m.role !== "user" && m.role !== "assistant") continue;
            const text = textOf(m.content);
            if (!text) continue;
            lines.push(m.role === "user" ? `**Max:** ${text}` : `**tab:** ${text.length > REPLY_MAX ? `${text.slice(0, REPLY_MAX)}… (cut; full reply in the session file)` : text}`);
            count++;
          }
          tab.synced = branch.at(-1)?.id ?? tab.synced;
          if (lines.length) sections.push(`### ${w.title} · ${tab.name}: ${tab.title}\nsession: ${tab.session}\n\n${lines.join("\n\n")}`);
        }
        save(w);
      }

      if (sections.length) {
        pi.sendMessage(
          {
            customType: "walkthrough-sync",
            content: [
              "Walkthrough sync: new messages from Max's walkthrough tabs since the last sync. Max's messages are verbatim; tab replies are cut to 1500 characters (full text in each session file). The tabs can't edit code, so change requests here are for you.",
              ...sections,
            ].join("\n\n"),
            display: true,
            details: { count },
          },
          { triggerTurn: false },
        );
      }
      ctx.ui.notify(sections.length ? `Synced ${count} messages from ${sections.length} tabs.` : "Nothing new in the walkthrough tabs.", "info");
      if (args.trim()) pi.sendUserMessage(args.trim());
    },
  });
}
