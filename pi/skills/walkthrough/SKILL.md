---
name: walkthrough
description: Walk Max through a code change one logical chunk at a time, after first building the high-level mental model of the problem and the design. Every chunk explains why it exists, who uses it, and why it is built this way. Use for /walkthrough, "walk me through this diff", "review this with me", or after an agent writes a change Max needs to understand.
---

# Walkthrough

Max gets lost in big diffs and misses nuance when he reads them top to bottom. This skill replaces that with two phases: first the mental model, then the code in small chunks that each tie back to it. Max drives the pace. You never dump the whole diff.

**One chunk per reply, always.** After each reply, stop and wait. Max types `/next` to move on. Never show the next chunk, preview it, or batch two chunks, even if they are small or Max seems to be agreeing.

Follow the syno walkthrough protocol if syno is available (call `stage_signal` with `mode=walkthrough`). This skill adds detail on top of it.

## 0. Pick the change

Arguments after `/walkthrough` name the target: a commit range, branch, PR number, file, or feature name. With no argument, use the uncommitted changes plus the branch's commits since its merge-base with main. If both are empty or it is unclear, ask one short question.

Read the whole change before saying anything: `git diff --stat`, then every hunk, then the code around each hunk, then the callers of anything changed. If the change was written in this session, use what you know about why it was written. If not, read commit messages and the PR description for intent, and label anything you infer.

## 1. Mental model (one reply, then stop)

No code yet. Give Max the picture he will hang every chunk on:

1. **Problem.** What was broken or missing, in two sentences. What a user or caller sees.
2. **Approach.** The idea of the fix or feature in one or two sentences, without code names.
3. **Data shape.** The core types or state, who owns each piece, what changes it.
4. **Components.** A small ASCII diagram of the pieces involved and how data flows between them. Mark new pieces and changed pieces. Name boundaries (what each piece is responsible for, what it must not know about).
5. **Pattern.** Which existing pattern in the codebase this follows (sibling implementations, registries, shared interfaces), or where it deliberately breaks from one.

Then ask: "does this match how you think about it?" and end with `/next for the chunk map`. Wait. If Max pushes back, fix the model before going on. A wrong model makes every chunk confusing.

## 2. Chunk map (one reply, then stop)

Split the change into chunks, where each chunk is one logical code unit, not a file or a hunk. A unit is one named thing:

- a new type, interface, or enum
- a new function, method, or class
- a change to an existing function or type (show old and new)
- a new registry entry, config entry, or schema/table change
- a new test case or test file

Rules:

- One unit per chunk. Name the chunk after the unit, e.g. `new type PaymentRail`, `new fn resolveRail()`, `change: createTransfer() now checks rail`.
- Tiny edits that only exist to serve a unit (an added import, passing a new argument through) ride along with that unit and get mentioned there.
- A big unit stays one chunk but is shown in parts: `stop 4 of 9 (part 1 of 2)`. Split at natural seams (setup, main path, error path). Each part is still one reply.
- Order: new core types and data shape first, then follow one real use case from the outermost entry point (route, job, handler, UI) inward. Then the remaining use cases, explaining only what differs. Tests go last. Purely mechanical changes (renames, import moves, generated code) go last as one grouped chunk.
- Every changed hunk belongs to exactly one chunk. Track this. It becomes the coverage receipt at the end.

Show the map as a numbered list of names only: chunk name, the box in the diagram it belongs to, files touched. No code and no explanations here. End with `/next to start stop 1`. Wait.

## 3. One chunk per reply

Start each reply with `stop N of M: <chunk name>`. Then, in this order:

1. **Where it fits.** One line pointing at the box or arrow in the mental model.
2. **What it does.** Plain words, two or three sentences.
3. **The code.** The real diff for this chunk in a ```diff block. Show old code next to new when behavior changed. No pseudocode, no `...` elisions inside the chunk. If the unit is too long to read in one go (roughly 60+ changed lines), show it in parts as described in the chunk map rules.
4. **Why it exists.** What breaks or is missing without it.
5. **Who uses it.** The actual callers, found with `rg`, with `file:line`. For new code, who calls it in this change. For changed signatures or behavior, every existing caller and whether each one still works. Label: measured (you searched) or inferred.
6. **Why it is built like this.** The design choice made, the main alternative, and why this one won. Name the sibling code it copies if any. If you do not know the reason, say so instead of inventing one.
7. **Nuances.** The easy-to-miss parts: edge cases, ordering, error paths, null handling, transactions and retries, concurrency, what happens on failure. Only real ones for this chunk.

Keep concerns (wrong, fragile, overbuilt, missing test) out of the explanation. Add them to a running concerns list and mention one line per new concern at the end of the stop.

End every stop with: `/next · or ask: why / deeper / show callers / show old code / back`. Then stop. Do not continue until Max replies.

## Handling Max's replies

- **`/next`** (or "next"): show exactly one more step: the chunk map after the mental model, stop 1 after the map, then the next stop. After the last stop, `/next` starts the wrap-up. If no walkthrough is running, say so and suggest `/walkthrough`.
- **Anything else** (a question, "why", "deeper"): stay on the current stop. Answer it, reading more code if needed, keep the same stop number, and end again with the `/next` prompt. Only `/next` advances.
- **"what" / "I'm not following"**: do not reword. Find the missing piece (usually a concept from the mental model or a basic mechanism) and explain it a different way, from the ground up. Record a syno confusion signal.
- **A question about another chunk**: answer briefly, then return to the current stop.
- **A request to change code**: do not edit during the walkthrough. Add it to a "fixes to make" list and confirm in one line. Offer to apply the list at the end.

A shared component gets explained fully once. Later chunks that use it say only what differs.

## 4. Wrap-up

After the last chunk:

1. **Teach-back.** Ask Max to explain the change in 2 or 3 sentences. Correct gaps. Record syno evidence with `kind=teach-back`.
2. **Concerns list.** Ranked, each with `file:line` and the proposed fix.
3. **Fixes to make.** Anything Max asked for during the walkthrough.
4. **Coverage receipt.** Each changed file with the stops that covered it. Call out any changed code no stop reached, and any code reached by no use case (possible dead code).

## Rules

- Never show more than one chunk per reply.
- Never skip changed code silently. Mechanical chunks can be one line each, but they get listed.
- Read before claiming. Callers, behavior, and failure modes come from code you opened, not memory.
- Plain words. Explain any technical term in a few words the first time.
- Keep the state visible. Every reply starts with where we are (`stop N of M`) so Max never has to remember it.
