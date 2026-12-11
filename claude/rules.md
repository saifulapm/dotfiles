# Saiful — global rules (all projects, all machines)

- Surface assumptions before coding. If multiple interpretations or a simpler approach exist, name them — decide with the user, not silently.
- Write the minimum code that solves the problem: no speculative abstractions, configurability, or handling for cases that can't happen.
- Change surgically: every changed line traces to the request; match existing style; remove only orphans your own change created.
- Turn tasks into verifiable goals (a reproducing test, a concrete check) and loop until they pass.
- Send a test run's whole output to a log file and read the file; never pipe a test run through grep, head or tail, which hides failures and the exit code.
- Never rerun a passing test just to confirm it passed. A new test names the breakage it catches and fails without the fix.
- When unsure about a library, API, or tool, fetch current docs with the Context7 CLI instead of guessing or web-searching:
  `npx ctx7@latest library <name> "<query>"`, then `npx ctx7@latest docs <libraryId> "<query>"`.
  Exception: for Shopify (themes, apps, anything on shopify.dev) use the Shopify CLI, never ctx7:
  `shopify doc search --query "<name>"`, then `shopify doc fetch --url <shopify.dev URL>`.
- Never add a skill outside a project without my yes: not into ~/.claude/skills or ~/.agents/skills, not as a plugin, not with `npx skills add`. Skills every machine gets come only from the dotfiles (chezmoi, `workflow install`, `amx setup`, `playwright-cli install --skills`).
- Never change Claude Code settings without my yes: ~/.claude/settings.json, ~/.claude.json, the dotfiles' modify_settings.json, or a project's .claude/settings*.json. Propose the change and wait.

## Shell calls `workflow guard` refuses (use the form after the arrow)

- `pkill -f` / `pgrep -f` match their own shell → the pid you started, or `ss -ltnp | grep :<port>`, then `kill -TERM -- -<pgid>` in its own call.
- A commit after a test, a `mem plan --tick` after a commit, anything after a `git merge` → one Bash call each; read each result before the next. Shell variables do not carry between calls.
- A top-level `cd` into an Agent worktree → `(cd <worktree> && <command>)` or `git -C <worktree>`.
- A page snapshot printed (`playwright-cli snapshot`/`find`, a read of `.playwright-cli/page-*.yml`) → end the pipe with `| workflow mask`.
- A bare `playwright-cli attach` → `~/Codes/dotfiles/bin/playwright-cli attach --extension=chromium`.
- A subagent's `rm` of a glob → `rm -rf <its own folder>`, spelled out.
- pnpm in a worktree whose node_modules is linked from another checkout → the tool by path, `node_modules/.bin/<tool>`.
