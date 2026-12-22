/**
 * /new-with-context [goal]
 *
 * Starts a new session that picks up where the current one left off.
 * 1. The current model writes a short brief of this session.
 * 2. A new session opens, linked to this one as its parent.
 * 3. The brief, the old session's file path, and the optional goal are sent as the
 *    first message, so the new agent orients itself right away.
 *
 * A brief instead of the raw session file: the file holds every tool output and would
 * fill the fresh context. The path is included so the agent can look up specifics.
 *
 * Based on pi's examples/extensions/handoff.ts.
 */

import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { type Message, uuidv7 } from "@earendil-works/pi-ai";
import type { ExtensionAPI, SessionEntry } from "@earendil-works/pi-coding-agent";
import { BorderedLoader, convertToLlm, serializeConversation } from "@earendil-works/pi-coding-agent";

const BRIEF_PROMPT = `You write a brief that lets a fresh agent continue a coding session without the old conversation.

Include only what the next agent needs:
- Goal: what the user is trying to achieve overall.
- Decisions: what was decided and the short reason, so they aren't relitigated.
- State: what is done and verified, what is in progress, what is not started.
- Files: paths created or changed, and key files to read first.
- Open: unanswered questions, blockers, and the next step the user agreed to.
- User preferences shown in this session that aren't obvious (how they want to work).

Be concise: short bullets, no prose padding, no preamble. Facts only; don't invent next steps that weren't discussed. Do not continue the conversation or answer anything in it. Output only the brief.`;

function entryToMessage(entry: SessionEntry): AgentMessage | undefined {
  if (entry.type === "message") return entry.message;
  if (entry.type === "compaction") {
    return {
      role: "compactionSummary",
      summary: entry.summary,
      tokensBefore: entry.tokensBefore,
      timestamp: new Date(entry.timestamp).getTime(),
    };
  }
  return undefined;
}

/** The active branch, with compacted history replaced by its summary. */
function branchMessages(branch: SessionEntry[]): AgentMessage[] {
  let compactionIndex = -1;
  for (let i = branch.length - 1; i >= 0; i--) {
    if (branch[i]!.type === "compaction") {
      compactionIndex = i;
      break;
    }
  }
  if (compactionIndex < 0) return branch.map(entryToMessage).filter((m) => m !== undefined);

  const compaction = branch[compactionIndex]!;
  const firstKeptIndex =
    compaction.type === "compaction" ? branch.findIndex((e) => e.id === compaction.firstKeptEntryId) : -1;
  return [
    compaction,
    ...(firstKeptIndex >= 0 ? branch.slice(firstKeptIndex, compactionIndex) : []),
    ...branch.slice(compactionIndex + 1),
  ]
    .map(entryToMessage)
    .filter((m) => m !== undefined);
}

function kickoff(brief: string, previousSessionFile: string | undefined, goal: string): string {
  return [
    "Continuing from a previous session. Brief written at the end of it:",
    "",
    brief.trim(),
    "",
    previousSessionFile
      ? `Previous session file: ${previousSessionFile} (large JSONL; read it only for a specific detail the brief lacks).`
      : "",
    `Goal for this session: ${goal || "continue where we left off."}`,
    "",
    "Get oriented from the brief, then reply with a short status: where we are and the next step. Don't redo finished work.",
  ]
    .filter((line, i, all) => line !== "" || all[i - 1] !== "")
    .join("\n");
}

export default function (pi: ExtensionAPI) {
  pi.registerCommand("new-with-context", {
    description: "Start a new session that picks up where this one left off",
    handler: async (args, ctx) => {
      if (ctx.mode !== "tui") {
        ctx.ui.notify("/new-with-context needs interactive mode", "error");
        return;
      }
      if (!ctx.model) {
        ctx.ui.notify("No model selected", "error");
        return;
      }

      await ctx.waitForIdle();
      const messages = branchMessages(ctx.sessionManager.getBranch());
      if (messages.length === 0) {
        ctx.ui.notify("Nothing in this session to carry over. Use /new", "error");
        return;
      }

      const goal = args.trim();
      const conversation = serializeConversation(convertToLlm(messages));
      // Plain data only: the old ctx and sessionManager are stale after the session switch.
      const previousSessionFile = ctx.sessionManager.getSessionFile();
      const model = ctx.model;

      const brief = await ctx.ui.custom<string | null>((tui, theme, _kb, done) => {
        const loader = new BorderedLoader(tui, theme, "Writing session brief...");
        loader.onAbort = () => done(null);

        const request: Message = {
          role: "user",
          content: [{ type: "text", text: `## Conversation\n\n${conversation}` }],
          timestamp: Date.now(),
        };

        ctx.modelRegistry
          .complete(model, { systemPrompt: BRIEF_PROMPT, messages: [request] }, {
            signal: loader.signal,
            cacheRetention: "none",
            sessionId: uuidv7(),
          })
          .then((response) => {
            if (response.stopReason === "aborted") return done(null);
            const text = response.content
              .filter((c): c is { type: "text"; text: string } => c.type === "text")
              .map((c) => c.text)
              .join("\n")
              .trim();
            done(text === "" ? null : text);
          })
          .catch((error) => {
            console.error("new-with-context: brief failed:", error);
            done(null);
          });

        return loader;
      });

      if (brief === null) {
        ctx.ui.notify("Cancelled (or the brief failed). Still in the current session.", "info");
        return;
      }

      const message = kickoff(brief, previousSessionFile, goal);
      const result = await ctx.newSession({
        parentSession: previousSessionFile,
        withSession: async (next) => {
          await next.sendUserMessage(message);
        },
      });
      if (result.cancelled) ctx.ui.notify("New session cancelled", "info");
    },
  });
}
