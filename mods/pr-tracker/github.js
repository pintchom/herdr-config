// Everything that knows GitHub's shapes. The rest of the mod sees plain objects:
//   pr:      { title, url, branch, group: "draft" | "ready" | "merged" | "closed", checks }
//   check:   { name, url, result: "pending" | "pass" | "fail" }
//   comment: { author, body, at, kind: "comment" | "approved" | "changes" | "review" }

import { exec } from "herdr";

async function gh(args) {
  const r = await exec("gh", args, { timeout: 60000 });
  if (r.code !== 0) throw new Error(r.stderr.trim().split("\n")[0] || `gh exited with ${r.code}`);
  return JSON.parse(r.stdout);
}

function groupOf(d) {
  if (d.state === "MERGED") return "merged";
  if (d.state === "CLOSED") return "closed";
  return d.isDraft ? "draft" : "ready";
}

const PASS = new Set(["SUCCESS", "NEUTRAL"]);
const SKIP = new Set(["SKIPPED", "STALE"]);

function resultOf(c) {
  if (c.__typename === "StatusContext") {
    if (c.state === "SUCCESS") return "pass";
    return c.state === "PENDING" || c.state === "EXPECTED" ? "pending" : "fail";
  }
  if (c.status !== "COMPLETED") return "pending";
  if (PASS.has(c.conclusion)) return "pass";
  return SKIP.has(c.conclusion) ? "skip" : "fail";
}

// The rollup lists every run of a step (reruns too). Keep the latest run of each,
// and drop skipped steps: they never run, so they don't count toward done/total.
export function checksOf(rollup) {
  const latest = new Map();
  for (const c of rollup ?? []) {
    const status = c.__typename === "StatusContext";
    const name = status ? c.context : c.workflowName ? `${c.workflowName} / ${c.name}` : c.name;
    const result = resultOf(c);
    const started = Date.parse(c.startedAt ?? "");
    // A queued run has no start time yet, and it's the newest one.
    const at = started > 0 ? started : result === "pending" ? Infinity : 0;
    const prev = latest.get(name);
    if (!prev || at >= prev.at) latest.set(name, { name, url: (status ? c.targetUrl : c.detailsUrl) || null, result, at });
  }
  return [...latest.values()].filter((c) => c.result !== "skip").map(({ at, ...c }) => c);
}

// pending until every step finished, then pass or fail.
export function ciSummary(checks) {
  const total = checks.length;
  const done = checks.filter((c) => c.result !== "pending").length;
  const failed = checks.filter((c) => c.result === "fail").length;
  const state = total === 0 ? "none" : done < total ? "pending" : failed ? "fail" : "pass";
  return { total, done, failed, state };
}

export async function fetchPr(url) {
  const d = await gh(["pr", "view", url, "--json", "title,state,isDraft,url,headRefName,statusCheckRollup"]);
  return { title: d.title, url: d.url, branch: d.headRefName, group: groupOf(d), checks: checksOf(d.statusCheckRollup) };
}

const MAX_BODY = 1500;
const REVIEW_KIND = { APPROVED: "approved", CHANGES_REQUESTED: "changes" };

// Conversation comments and review summaries, newest first.
// Inline review comments on code lines aren't included (gh pr view doesn't return them).
export async function fetchComments(url, limit = 15) {
  const d = await gh(["pr", "view", url, "--json", "comments,reviews"]);
  const all = [
    ...(d.comments ?? []).map((c) => ({ author: c.author?.login, body: c.body, at: c.createdAt, kind: "comment" })),
    ...(d.reviews ?? [])
      .filter((r) => r.body?.trim() || REVIEW_KIND[r.state])
      .map((r) => ({ author: r.author?.login, body: r.body, at: r.submittedAt, kind: REVIEW_KIND[r.state] ?? "review" })),
  ];
  return all
    .map((c) => ({ ...c, at: Date.parse(c.at) || 0, body: clip(c.body?.trim() ?? "") }))
    .sort((a, b) => b.at - a.at)
    .slice(0, limit);
}

const clip = (s) => (s.length > MAX_BODY ? `${s.slice(0, MAX_BODY)}\u2026` : s);
