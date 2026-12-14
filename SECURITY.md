# Security Policy

## Reporting a vulnerability

Report privately through
[GitHub Security Advisories](https://github.com/Gn0m0-dei/the-forgerdr/security/advisories/new).
Please do not open a public issue for a vulnerability.

## Scope

This project runs code on your machine: hooks that fire on every Claude Code
session and tool call, bash scripts that drive the herdr app, an installer that puts
binaries on your PATH, and MCP server declarations. The risks live there:

- **Hooks and scripts that do more than they say.** A guard that blocks or allows the wrong command, a script that touches a repository it was not pointed at, a hook that leaks data out of the machine: in scope, treated as a vulnerability.
- **The installer.** `install.sh` downloads and runs a third-party installer (codebase-memory-mcp's), installs from Homebrew taps on macOS (engram's, ttt's) and, on Linux, puts release binaries on your PATH (engram, and ttt once its sha256 matches its release's checksums) and the Maple Mono NF font from its release. `Update now` in the herdr app runs the new version's `install.sh --update`, which asks nothing, and the IDE panel's `Install` buttons run a language server's install command in a tab. Anything that makes it fetch from an unexpected origin or skip HTTPS is in scope.
- **Agents started without you.** `forge-worktree.sh`, `forge-review.sh`, `forge-security.sh`, `forge-session.sh` and the agent dispatch hook start Claude Code in new herdr app tabs, spaces and terminals and accept its folder-trust prompt for the clones and worktrees of repositories you already have. Anything that widens what those agents can reach, or starts them somewhere you did not ask, is in scope.
- **The Git panel.** The herdr app's Git panel runs git on your repositories through `forge-git.sh`: reads that write nothing under `.git`, a background fetch of origin every five minutes, and a closed list of operations you pick from its right-click menu (check out a branch or a commit, rebase, merge, pull, push, force push, rename, set or unset an upstream, delete a branch here or on origin, remove the worktree that has a branch open, pull, push or delete several branches chosen together, cherry-pick, revert, reset, stashes, conflicts), each in the checkout of the space on show; the ones with no undo ask first, and git is never let ask for a password where nobody can answer. Anything that runs an operation you did not pick, skips its question, pushes or deletes somewhere else than origin, or lets a branch, tag or file name reach git as an option, is in scope.
- **Discards in the Changes panel.** A right click in the herdr app's Changes panel on a file's head, on a hunk or on lines chosen, a line's discard button, or Delete on the lines chosen, throws away that file's changes, that hunk or those lines through `forge-git.sh`, in the checkout the file is in (a submodule's own for a file of it), and only once its question says yes. Before anything goes, a copy of it is kept in a folder of its own under `~/.local/state/forgerdr/changes/discarded/` (`XDG_STATE_HOME` moves it) that only you can read (`700`). A hunk or the lines chosen reach `forge-git.sh` in a short-lived file in `~/.local/state/forgerdr/changes/`, which is yours alone too; it is removed once the discard ends, or, when the app stopped first, by the panel's next write there once it is a day old. Anything that discards without that yes, acts outside the file's checkout, or lets another user read the copies or those files, is in scope.
- **Env files.** `forge-worktree.sh` copies your ignored `.env*` files into worktrees of the same repository, on the same machine. Anything that copies them anywhere else, or commits them, is in scope.
- **Security findings.** `forge-security.sh` keeps each security triage, the audit's findings with the path to each effect, in `~/.local/state/forgerdr/security/` (the folder `700`, the files `600`) for the herdr app's security view. Nothing of the triage reaches the provider but a note on the work item, drafted from a needs-validation finding without an exploit's detail and posted only after its `Gate comment`, and the fixes themselves: their commits and regression tests, which describe what they fix, are pushed with the branch at its push gate. Anything else that sends the findings off the machine, or lets another user read them, is in scope.
- **Instructions that cause unintended writes.** The skills publish review comments, work item comments, pull requests and state changes only after an explicit yes. A flaw that makes an agent publish, commit, push or change state without that yes is in scope.

Out of scope: vulnerabilities in herdr, Claude Code, engram, codebase-memory-mcp, ttt, the language servers, the provider CLIs or the agents themselves; report those to their maintainers.

## Running it safely

- Read `install.sh` before piping it to a shell; every step is a plain command you can run by hand.
- Sign in to the provider CLIs with an identity scoped to the projects you work on.
- Review every draft before saying yes. The approval gates are the control that makes the rest safe.
- Keep secrets in env files that are ignored by git; the scripts copy them between worktrees, never into commits.
