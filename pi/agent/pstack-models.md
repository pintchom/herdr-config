# pstack model configuration. One line per role. Delete a line to fall back to the skill default.
# Slugs are Cursor-style; ~/.pi/agent/pstack-pi.md maps them to pi model ids. Only Anthropic models exist here, so the Gemini seats are inherit-parent (session model).
# `inherit-parent` or `auto` as a value: the role runs on the parent chat model. Alias entries in a panel list still count toward its fan-out.
# defaults: 3
# budget: large (xhigh)
feature, refactoring: claude-opus-5-5-xhigh-fast
bug-fix: claude-opus-5-5-xhigh-fast
perf-issue: claude-opus-5-5-xhigh-fast
hillclimb: claude-opus-5-5-xhigh-fast
judgment and prose: claude-opus-5-5-xhigh-fast
arena runners: claude-fable-5-2-high, claude-opus-5-5-high-fast, inherit-parent
arena cross-judge pool: claude-fable-5-2-high, claude-opus-5-5-high-fast
swarm workers: claude-opus-5-5-high-fast
interrogate reviewers: claude-fable-5-2-high, claude-opus-5-5-high-fast, inherit-parent
