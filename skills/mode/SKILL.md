---
name: mode
description: "Shows or changes a forgerdr setting, globally or for the current project: today the spec mode (chat, openspec, openspec:<store>, azure) that decides where /forgerdr:spec, plan, build and ship keep the design and the tasks. Use on /forgerdr:mode, /forgerdr:mode spec <value> [--project]."
---

# Mode

Settings live in `~/.config/forgerdr/config.toml`, outside the repositories, with a global default and overrides per memory project key (the key printed at session start). `${CLAUDE_PLUGIN_ROOT}/bin/forge-config.sh` reads and writes it.

## Show

No arguments: print the current value of every setting for this project and the global default.

```bash
"${CLAUDE_PLUGIN_ROOT}/bin/forge-config.sh" get spec <project-key>
"${CLAUDE_PLUGIN_ROOT}/bin/forge-config.sh" get spec
```

## Set

`/forgerdr:mode spec <value>` sets the global default; `--project` sets it for the current project only.

```bash
"${CLAUDE_PLUGIN_ROOT}/bin/forge-config.sh" set spec <value> [<project-key>]
```

Setting `openspec:<store>` checks the store is registered first (`openspec store list --json`); when it is not, offer `openspec store register <path>`, as the standards say (Gates), and set the mode only after it. The change applies to the next skill that reads it, in this session. Confirm in one line: setting, scope, old value, new value.

Showing the mode, or setting `openspec` or `openspec:<store>`, also says what keeps OpenSpec from working in this folder in that mode: `bash -c '. "${CLAUDE_PLUGIN_ROOT}/bin/forge-lib.sh" && forge_openspec_notes "$@"' _ "$PWD" <spec mode>` prints a line each (kind, path, what is wrong, fix). Say each in plain words with its fix, and make a fix only on a yes, as `/forgerdr:setup` does; nothing printed, nothing to say.

Setting `openspec`, write it first, then check that OpenSpec is there to keep the changes: `"${CLAUDE_PLUGIN_ROOT}/bin/forge-start.sh" changes "$PWD"`, which reads the mode saved for this project and fails when it is not OpenSpec. A project's own value wins over the global one: set without `--project` while `forge-config.sh get spec <project-key>` still reads another, say the project keeps it (`--project` changes it) and check nothing. An answer with a non-empty `repos` (name, path) means none is: in a parent folder, or a repository whose mode is the folder's, no repository has an `openspec/`; in a repository that is its own forge, it has none. An error with no `repos`, such as a worktree whose main checkout has an `openspec/` its branch does not yet, is said with its fix, and nothing is set up. Ask where the specs go with `AskUserQuestion`: a repository an option, three at most (the person types another), and `A store instead` last. On a repository, run `"${CLAUDE_PLUGIN_ROOT}/bin/forge-start.sh" openspec-init <path>`. It runs `openspec init --tools none` there only when the repository is on its base branch, has nothing uncommitted and has no `openspec/` yet, and never switches its branch. On `{ok: true, name, base}`, tell the person to commit the new `openspec/` in that repository on `<base>`. A refusal (`{error, fix}`) is said with its fix; switching the branch, committing or stashing stays theirs. On `A store instead`, ask which store with `AskUserQuestion`, the stores `openspec store list --json` lists an option each (three at most; the person types a store's path instead); one not registered yet is registered with its path (`openspec store register <path>`) on a yes, as above, and the mode set again, in the same scope, to `openspec:<store>` only after it.

## The forge's mode

The herdr app's forgerdr layout shows a forge's mode at the foot of its sidebar and sets it from a dialog, which writes two more settings for the project: `mode` (a spec mode, or `github` and `gitlab`, whose design stays in the chat) and `backlog`, the URL of the repository or project its work comes from (a GitHub repository, a GitLab project, `https://dev.azure.com/<org>/<project>`) when it is not the origin's, which completes the numbers and ids typed in Start work. On Azure DevOps, a clone `/azdo:init` set up keeps its backlog in its git config (`azdospec.organization`, `azdospec.project`); the dialog reads it first and changes it there, never `azdospec`'s other keys. Setting `mode` sets `spec` too; a `spec` set afterwards here wins over it. Show them with `forge-config.sh get mode <project-key>` and `get backlog <project-key>`.

## Spec modes

| Value | Design and tasks live in | Backend |
|---|---|---|
| `chat` (default) | the conversation | nothing written; approval in chat |
| `openspec` | `openspec/` in the repository, managed by the `openspec` CLI | OpenSpec 1.x through its CLI (`/forgerdr:setup` installs it) |
| `openspec:<store>` | an OpenSpec store: a separate repository registered with `openspec store register <path>` | the same CLI with `--store <store>` |
| `azure` | Azure Boards work items | the azdospec plugin (`/azdo:propose`, `/azdo:apply`, `/azdo:archive`) when installed; forgerdr's own `az` commands otherwise |

The mode also decides what `/forgerdr:workitem` and `/forgerdr:worktree` take as an item and how the branch is named: `${CLAUDE_PLUGIN_ROOT}/references/items.md`.

Whatever the mode, the forgerdr commands are the same and the gates do not move: no implementation before an approved design, no commit without permission, no publication without a yes.
