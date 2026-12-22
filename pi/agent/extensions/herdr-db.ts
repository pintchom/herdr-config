/**
 * herdr-db from pi.
 *
 * - Tool `herdr_db_open`: opens a herdr-db tab in the Herdr app with SQL in a query editor.
 *   The query is not run; you review it and press cmd-enter yourself.
 * - Command `/herdr-db <what you want>`: asks the agent to look up the schema, write the
 *   query, and open it with `herdr_db_open`.
 *
 * Opens tabs through `herdr-app do tab.new` (see ~/Code/herdr-db README). Called without a
 * shell, so quotes in the SQL can't break anything.
 */

import { Type } from "typebox";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

function kickoff(request: string): string {
  return [
    `Write a SQL query for this and open it in herdr-db: ${request}`,
    "",
    "1. Look up the real tables and columns with the database MCP tools first. Don't guess names.",
    "2. Don't run the query itself. Only read the schema.",
    "3. Call herdr_db_open with the SQL. Pass the database MCP server's name as `conn`.",
    "4. Reply in one or two lines: what the query does and any assumption you made.",
  ].join("\n");
}

export default function (pi: ExtensionAPI) {
  pi.registerTool({
    name: "herdr_db_open",
    label: "herdr-db",
    description:
      "Open a new herdr-db tab in the Herdr app with SQL in a query editor. The query is not run; the user runs it. Returns once the tab is open.",
    promptSnippet: "Open SQL in a herdr-db query tab for the user to review and run",
    promptGuidelines: [
      "Use herdr_db_open when the user wants a query opened in herdr-db. Check table and column names with the database MCP tools before calling herdr_db_open.",
    ],
    parameters: Type.Object({
      sql: Type.String({ description: "The SQL to put in the editor. Formatted on multiple lines." }),
      conn: Type.Optional(
        Type.String({
          description:
            "herdr-db connection: the database MCP server's name (e.g. the one whose tools you used), or a name from ~/.config/herdr-db/connections.json. Default: the first connection.",
        }),
      ),
      title: Type.Optional(Type.String({ description: "Short tab name, a few words." })),
    }),

    async execute(_toolCallId, params, signal) {
      const props: Record<string, string> = { sql: params.sql };
      if (params.conn) props.conn = params.conn;
      const args: Record<string, unknown> = { mod: "herdr-db", props };
      if (params.title) args.name = params.title;

      const result = await pi.exec("herdr-app", ["do", "tab.new", JSON.stringify(args)], { signal, timeout: 10_000 });
      if (result.code !== 0) {
        const out = `${result.stdout}${result.stderr}`.trim();
        throw new Error(`herdr-app tab.new failed (exit ${result.code}): ${out || "no output"}`);
      }
      return {
        content: [{ type: "text", text: "Opened a herdr-db query tab. The query was not run." }],
        details: undefined,
      };
    },
  });

  pi.registerCommand("herdr-db", {
    description: "Write a SQL query from a prompt and open it in a herdr-db tab",
    handler: async (args, ctx) => {
      const request = args.trim();
      if (!request) {
        ctx.ui.notify("Usage: /herdr-db <what you want to query>", "error");
        return;
      }
      if (ctx.isIdle()) pi.sendUserMessage(kickoff(request));
      else pi.sendUserMessage(kickoff(request), { deliverAs: "followUp" });
    },
  });
}
