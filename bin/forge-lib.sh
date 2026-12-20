#!/usr/bin/env bash
# Shared functions for the forgerdr scripts. Sourced, never executed.
# shellcheck shell=bash

# herdr-core's CLI, which runs every terminal and agent, and the herdr app's, which shows them in spaces, tabs and panes.
# FORGE_HC and FORGE_HERDR_APP replace them in the tests.
forge_hc() {
  "${FORGE_HC:-hc}" "$@"
}

forge_app() {
  "${FORGE_HERDR_APP:-herdr-app}" "$@"
}

# A herdr app command, as herdr-app do <command> --<argument> <value>...: prints what it made, fails with its error.
forge_do() {
  forge_app "do" "$@"
}

# Whether this runs in a herdr-core terminal: one the herdr app shows, or one hc started.
forge_in_herdr() {
  [ -n "${HC_TERMINAL_ID:-}" ]
}

# Whether this runs in a herdr-core terminal for someone at it: a shell or an interactive Claude session, which answers
# in its pane or the inbox and can wait for a report. A non-interactive Claude run there (claude -p, the Agent SDK)
# carries the terminal too, but nobody is at it and it ends with its answer: it still opens tabs, never waits on them.
# forge: CLAUDE_CODE_ENTRYPOINT is undocumented: Claude Code sets sdk-cli for claude -p (cli for an interactive session)
# when it is unset or an inherited cli, and keeps any other inherited value; the Agent SDK sets sdk-ts or sdk-py
# (2.1.330). So a session started where it is already sdk-* (the herdr app launched from claude -p) counts as not
# attended. Upgrade: a documented field, when Claude Code has one.
forge_attended() {
  forge_in_herdr && [[ "${CLAUDE_CODE_ENTRYPOINT:-}" != sdk-* ]]
}

# Whether the herdr app answers: its spaces can be opened and closed, from one of its terminals or from one of its
# mods, whose commands run with no terminal of their own.
forge_app_answers() {
  forge_app ls >/dev/null 2>&1
}

# How long forgerdr waits on a terminal or a lock: this many checks, this many seconds apart.
FORGE_WAIT_TRIES="${FORGE_READY_TRIES:-120}"
FORGE_WAIT_PAUSE="${FORGE_READY_PAUSE:-0.5}"

# The herdr app space this terminal shows in; empty for a terminal outside any space, such as a sub-agent. Fails when hc
# cannot tell.
forge_own_space() {
  local info
  [ -n "${HC_TERMINAL_ID:-}" ] || return 0
  info="$(forge_hc get "$HC_TERMINAL_ID" --json 2>/dev/null)" || return 1
  printf '%s' "$info" | jq -er '.labels["herdr.space"]? // ""'
}

# Runs a command holding a lock next to a state file, so sessions that rewrite and append to the same file do not lose
# each other's lines. A lock older than the wait is taken as left behind by a session that died.
forge_locked() {
  local lock="$1.lock" status=0
  shift
  mkdir -p "$(dirname "$lock")"
  for _ in $(seq 1 "$FORGE_WAIT_TRIES"); do
    mkdir "$lock" 2>/dev/null && break
    sleep 0.05
  done
  [ -d "$lock" ] || mkdir "$lock"
  "$@" || status=$?
  rmdir "$lock" 2>/dev/null || true
  return "$status"
}

# A label of a terminal, this one when none is given; empty when it has none or hc cannot tell. The herdr app labels
# the terminals it shows with herdr.space and herdr.tab.
forge_terminal_label() {
  local terminal="${2:-${HC_TERMINAL_ID:-}}"
  [ -n "$terminal" ] || return 0
  forge_hc get "$terminal" --json 2>/dev/null | jq -r --arg key "$1" '.labels[$key]? // empty' || true
}

forge_die() {
  printf 'forgerdr: %s\n' "$1" >&2
  exit 1
}

# A diff cut to what the forgerdr mod can read: past <max> lines or <bytes> bytes it stops, its last line saying so, and
# a line past <wide> characters is cut too. Arguments: max, bytes, wide.
forge_cut_diff() {
  LC_ALL=C awk -v max="$1" -v bytes="$2" -v wide="$3" '
    NR > max { print "\\ forgerdr: cut at " max " lines"; exit }
    {
      line = $0
      if (length(line) > wide) {
        # Bytes, here: what is left of a character cut in two goes too.
        line = substr(line, 1, wide)
        sub(/[\300-\367][\200-\277]*$/, "", line)
        line = line "… (line cut)"
      }
      size += length(line) + 1
    }
    size > bytes { print "\\ forgerdr: cut at " bytes " bytes"; exit }
    { print line }'
}

# The sha256 of what it reads, in hex: sha256sum where there is one (Linux, recent macOS), shasum on older macOS.
forge_sha256() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum; else shasum -a 256; fi | cut -d' ' -f1
}

# The parent folder a repository works with, as indexing that folder's forge recorded it in the clone's own git config
# (forgerdr.workspace: never committed, shared by every worktree of the clone). Told only while it still is the folder
# right above the main checkout: a clone moved elsewhere is on its own again.
forge_joined_workspace() {
  local main="$1" kept
  kept="$(git -C "$main" config --local --get forgerdr.workspace 2>/dev/null)" || return 1
  [ -n "$kept" ] && [ "$(cd "$kept" 2>/dev/null && pwd -P)" = "$(dirname "$main")" ] || return 1
  dirname "$main"
}

# Workspace root of a directory: the parent folder of its repository when that folder is a workspace of several
# repositories, the repository otherwise. A parent folder is one when it carries its own .claude, CLAUDE.md or
# AGENTS.md (never the home folder for the .claude Claude Code keeps there), or when its forge was indexed, which
# records the folder in each of its repositories (forge_joined_workspace). A linked worktree belongs to its main
# checkout, a submodule to the repository that holds it. Outside git, the directory itself.
forge_workspace_root() {
  local dir top common parent holder home
  dir="$(cd "$1" 2>/dev/null && pwd -P)" || dir="$1"
  while holder="$(git -C "$dir" rev-parse --show-superproject-working-tree 2>/dev/null)" && [ -n "$holder" ]; do dir="$holder"; done
  if ! top="$(git -C "$dir" rev-parse --show-toplevel 2>/dev/null)"; then
    # Outside git, the directory itself; a bare repository has no checkout and goes on by its git folder, below.
    git -C "$dir" rev-parse --git-common-dir >/dev/null 2>&1 || { printf '%s\n' "$dir"; return; }
    top="$dir"
  fi
  common="$(git -C "$dir" rev-parse --path-format=absolute --git-common-dir 2>/dev/null)" && [ -n "$common" ] && top="$(dirname "$common")"
  parent="$(dirname "$top")"
  home="$(cd "$HOME" 2>/dev/null && pwd -P)" || home="$HOME"
  if [ -f "$parent/CLAUDE.md" ] || [ -f "$parent/AGENTS.md" ] || { [ -d "$parent/.claude" ] && [ "$parent" != "$home" ]; } \
    || forge_joined_workspace "$top" >/dev/null; then
    printf '%s\n' "$parent"
  else
    printf '%s\n' "$top"
  fi
}

# Where the indexing of a forge is recorded, by the forge's root (bin/forge-start.sh index): the code index's project
# for it and when it was indexed. A run in progress keeps its process id beside it, in <file>.running.
forge_index_file() {
  printf '%s/forgerdr/index/%s.json\n' "${XDG_STATE_HOME:-$HOME/.local/state}" "$(printf '%s' "$1" | cksum | tr -s ' \t' '--')"
}

# The root of the forge a directory is of, as it is indexed: the folder itself outside git; else the parent folder its
# repository works with, or its repository.
forge_index_root() {
  local where
  where="$(cd "$1" 2>/dev/null && pwd -P)" || where="$1"
  if git -C "$where" rev-parse --show-toplevel >/dev/null 2>&1; then forge_workspace_root "$where"; else printf '%s\n' "$where"; fi
}

# What a session is told of its forge's code index, once the forge was indexed with one: the project to pass the
# codebase-memory tools, which covers the whole root (every repository of a parent folder). Nothing otherwise.
forge_index_note() {
  local root file project
  root="$(forge_index_root "$1")"
  file="$(forge_index_file "$root")"
  project="$(jq -r '.project // empty' "$file" 2>/dev/null || true)"
  [ -n "$project" ] || return 0
  # shellcheck disable=SC2016 # backticks of the text, not a command
  printf 'Code index: the codebase-memory project `%s` covers %s, indexed as one; pass it as `project`.\n\n' "$project" "$root"
}

# The code index forgerdr drives: the codebase-memory server's own program, which also runs one tool and exits.
forge_code_index() {
  printf '%s\n' "${FORGE_CODE_INDEX:-$HOME/.local/bin/codebase-memory-mcp}"
}

# Whether a directory's repository has its parent folder for a workspace only because an indexing recorded it there:
# the folder carries none of the files that make it one for everybody.
forge_joined_only() {
  local dir="$1" main parent home holder
  # A submodule is of the repository that holds it, as forge_workspace_root takes it.
  while holder="$(git -C "$dir" rev-parse --show-superproject-working-tree 2>/dev/null)" && [ -n "$holder" ]; do dir="$holder"; done
  main="$(forge_main_checkout "$dir" 2>/dev/null)" || return 1
  forge_joined_workspace "$main" >/dev/null || return 1
  parent="$(dirname "$main")"
  home="$(cd "$HOME" 2>/dev/null && pwd -P)" || home="$HOME"
  [ ! -f "$parent/CLAUDE.md" ] && [ ! -f "$parent/AGENTS.md" ] && { [ ! -d "$parent/.claude" ] || [ "$parent" = "$home" ]; }
}

# Memory project key: the workspace root's name, lowercase.
forge_project_key() {
  basename "$(forge_workspace_root "$1")" | tr '[:upper:]' '[:lower:]'
}

# One line per skill in a skills directory: "name<TAB>path<TAB>description".
forge_skills_in() {
  local skill name description
  for skill in "$1"/*/SKILL.md; do
    [ -f "$skill" ] || continue
    name="$(sed -n 's/^name:[[:space:]]*//p' "$skill" | head -n 1 | tr -d '"')"
    [ -n "$name" ] || name="$(basename "$(dirname "$skill")")"
    description="$(sed -n 's/^description:[[:space:]]*//p' "$skill" | head -n 1 | tr -d '"')"
    printf '%s\t%s\t%s\n' "$name" "$skill" "$description"
  done
}

# Skills under <workspace>/.claude/skills that Claude Code will not load by itself because the
# workspace root sits outside the repository of the directory: "name<TAB>path<TAB>description" per line.
forge_workspace_skills() {
  local dir="$1" root main
  root="$(forge_workspace_root "$dir")"
  main="$(forge_main_checkout "$dir" 2>/dev/null)" || return 0
  [ "$root" != "$main" ] || return 0
  forge_skills_in "$root/.claude/skills"
}

# Skills the main checkout of a linked worktree's repository has and the worktree does not (kept out of git, so no
# worktree gets them): "name<TAB>path<TAB>description" per line. Nothing in a main checkout.
forge_main_checkout_skills() {
  local dir="$1" top main line path
  top="$(git -C "$dir" rev-parse --show-toplevel 2>/dev/null)" || return 0
  main="$(forge_main_checkout "$dir" 2>/dev/null)" || return 0
  [ "$main" != "$top" ] || return 0
  forge_skills_in "$main/.claude/skills" | while IFS= read -r line; do
    path="$(printf '%s' "$line" | cut -f2)"
    [ -f "$top/${path#"$main/"}" ] || printf '%s\n' "$line"
  done
}

# Skills of the git repositories directly under a directory that is not itself a repository (a session
# started at a workspace root): "repo<TAB>name<TAB>path<TAB>description" per line.
forge_child_repo_skills() {
  local dir="$1" child
  git -C "$dir" rev-parse --show-toplevel >/dev/null 2>&1 && return 0
  for child in "$dir"/*/; do
    [ -d "$child/.git" ] || [ -f "$child/.git" ] || continue
    # The folder's name goes in as a value, never as part of a script: a worktree's folder carries a # (feature-#12-x).
    forge_skills_in "${child%/}/.claude/skills" | awk -v repo="$(basename "$child")" '{ print repo "\t" $0 }'
  done
}

# What a session is told, where it starts, of the skills and instructions Claude Code does not load there, each named
# with its path so the agent reads it when it applies; nothing is copied. At a workspace root: the skills inside each
# repository below. In a repository of a workspace: the workspace's skills and its CLAUDE.md, kept above the git tree.
# In a linked worktree, wherever it lives: those too, and what only its main checkout has. Inside a submodule: the skills
# of the checkout that holds it, and what that checkout is told.
forge_skills_context() {
  local cwd="$1" children root top main skills holder
  children="$(forge_child_repo_skills "$cwd")"
  if [ -n "$children" ]; then
    printf '# Repository skills\n\nThis session starts at a workspace root; the skills inside each repository below it are not in the skill list. When work touches a repository, Read the SKILL.md of its skills that apply and follow them as loaded skills.\n\n'
    printf '%s\n' "$children" | awk -F'\t' '$1 != repo { repo = $1; printf "\n**%s**\n", repo } { printf "- **%s** (`%s`): %s\n", $2, $3, $4 }'
    printf '\n'
  fi
  top="$(git -C "$cwd" rev-parse --show-toplevel 2>/dev/null)" || return 0
  holder="$(git -C "$cwd" rev-parse --show-superproject-working-tree 2>/dev/null || true)"
  if [ -n "$holder" ] && [ -d "$holder" ]; then
    skills="$(forge_skills_in "$holder/.claude/skills")"
    if [ -n "$skills" ]; then
      printf '# Superproject skills\n\nThis session starts inside a git submodule of %s, whose skills are not in the skill list: when one applies, Read its SKILL.md at the path and follow it as a loaded skill.\n\n' "$holder"
      printf '%s\n' "$skills" | awk -F'\t' '{ printf "- **%s** (`%s`): %s\n", $1, $2, $3 }'
      printf '\n'
    fi
    forge_skills_context "$holder"
    return 0
  fi
  root="$(forge_workspace_root "$cwd")"
  main="$(forge_main_checkout "$cwd" 2>/dev/null)" || main="$top"
  if [ "$root" != "$main" ]; then
    skills="$(forge_workspace_skills "$cwd")"
    if [ -n "$skills" ]; then
      printf '# Workspace skills\n\nShared by the repositories of %s and outside this repository, so they are not in the skill list: when one applies, Read its SKILL.md at the path and follow it as a loaded skill.\n\n' "$root"
      printf '%s\n' "$skills" | awk -F'\t' '{ printf "- **%s** (`%s`): %s\n", $1, $2, $3 }'
      printf '\n'
    fi
    if [ -f "$root/CLAUDE.md" ]; then
      printf '# Workspace instructions (%s/CLAUDE.md)\n\n' "$root"
      cat "$root/CLAUDE.md"
      printf '\n'
    fi
  fi
  [ "$main" != "$top" ] || return 0
  skills="$(forge_main_checkout_skills "$cwd")"
  if [ -n "$skills" ]; then
    printf '# Main checkout skills\n\nKept out of git in the main checkout of this repository (%s), so this worktree does not have them and they are not in the skill list: when one applies, Read its SKILL.md at the path and follow it as a loaded skill.\n\n' "$main"
    printf '%s\n' "$skills" | awk -F'\t' '{ printf "- **%s** (`%s`): %s\n", $1, $2, $3 }'
    printf '\n'
  fi
  if [ -f "$main/CLAUDE.md" ] && [ ! -f "$top/CLAUDE.md" ]; then
    printf '# Main checkout instructions (%s/CLAUDE.md)\n\n' "$main"
    cat "$main/CLAUDE.md"
    printf '\n'
  fi
}

# Spec mode of a memory project key: chat | openspec | openspec:<store> | azure.
forge_spec_mode() {
  "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/forge-config.sh" get spec "$1" 2>/dev/null || echo chat
}

# Runs the OpenSpec CLI: from the PATH, else through mise, whose shims a shell that is not interactive (the herdr app's
# commands, a Claude Code tool) does not have. Fails with 127 when neither has it.
forge_openspec() {
  if command -v openspec >/dev/null 2>&1; then
    openspec "$@"
  elif command -v mise >/dev/null 2>&1 && mise which openspec >/dev/null 2>&1; then
    mise exec -- openspec "$@"
  else
    return 127
  fi
}

# What in a folder keeps OpenSpec from working with it in a spec mode, a line each, tab-separated: the kind
# (integration, outside or ignored), the path, what is wrong and the fix. Looks in the folder and in each repository
# below it, or in the repository it is in. Prints nothing when all is well, and never fails: file and git checks alone,
# cheap enough for every session start.
forge_openspec_notes() {
  local dir mode="${2:-}" repo ignored
  command -v git >/dev/null 2>&1 || return 0
  dir="$(cd "$1" 2>/dev/null && pwd -P)" || return 0
  if ! git -C "$dir" rev-parse --show-toplevel >/dev/null 2>&1; then
    forge_openspec_integration "$dir"
    if [ "$mode" = openspec ] && [ -d "$dir/openspec" ] && [ ! -e "$dir/openspec/.git" ] && [ ! -e "$dir/.git" ]; then
      printf 'outside\t%s\t%s\t%s\n' "$dir/openspec" "an openspec/ in a folder that is no repository: nothing commits it" \
        "move it into a new folder made a store (openspec store setup <id> --path <new folder>; not this folder, which would hide the repositories below it), or pick a store in Forge mode, and set the mode openspec:<id>; or move it into the repository that keeps the specs"
    fi
  fi
  while IFS= read -r repo; do
    forge_openspec_integration "$repo"
    [ "$mode" = openspec ] && [ -d "$repo/openspec" ] || continue
    # The folder whole, and where the archive at ship writes, so ignoring only a part of it is told too.
    ignored="$(git -C "$repo" check-ignore --no-index openspec/ openspec/specs/ openspec/changes/archive/ 2>/dev/null)" || continue
    ignored="$repo/${ignored%%$'\n'*}"
    printf 'ignored\t%s\t%s\t%s\n' "${ignored%/}" "git ignores it: the change archived at ship never reaches the pull request" \
      "keep the specs in a store (the mode openspec:<store>), or stop ignoring it (git check-ignore -v names the rule)"
  done < <(forge_detect_repos "$dir")
  return 0
}

# The integration line of forge_openspec_notes for one folder, in the same words whatever it has of it, so the session
# start and Start work tell those of many repositories in one line.
forge_openspec_integration() {
  local place
  for place in "$1"/.claude/skills/openspec-*/ "$1/.claude/commands/opsx" "$1/.claude/commands/openspec"; do
    [ -d "$place" ] || continue
    printf 'integration\t%s\t%s\t%s\n' "$1/.claude" \
      "OpenSpec's own Claude integration (.claude/skills/openspec-*, .claude/commands/opsx/ or .claude/commands/openspec/): its skills and commands compete with forgerdr's spec flow" \
      "remove them: forgerdr is the Claude integration (openspec init --tools none sets up no tool)"
    return
  done
}

# Branch for a work item: <kind>/EXT-<id>-<slug> for an item of an external backlog (fifth argument "external"),
# else <kind>/AB<id>-<slug> when the workspace's spec mode is azure (the azdospec convention, so /azdo:apply finds
# the branch it expects), else <kind>/#<id>-<slug>.
forge_branch_name() {
  local kind="$1" id="$2" slug="$3" key="$4" backlog="${5:-}"
  [ "$backlog" != external ] || { printf '%s/EXT-%s-%s\n' "$kind" "$id" "$slug"; return; }
  case "$(forge_spec_mode "$key")" in
    azure) printf '%s/AB%s-%s\n' "$kind" "$id" "$slug" ;;
    *) printf '%s/#%s-%s\n' "$kind" "$id" "$slug" ;;
  esac
}

# Agent name, also its terminal's name in herdr-core ([a-z][a-z0-9_-]{0,31}; hc wants it unique among live terminals):
# <prefix>-<tag>[-<context>], the tag being the key itself when it is a number (a work item id) and a checksum of it
# otherwise, so long keys never collide.
forge_agent_name() {
  local prefix="$1" key="$2" context="${3:-}" tag
  case "$key" in ''|*[!0-9]*) tag="$(printf '%s' "$key" | cksum | cut -d' ' -f1)" ;; *) tag="$key" ;; esac
  printf '%s-%s%s\n' "$prefix" "$tag" "${context:+-$(forge_slug "$context")}" | cut -c1-32
}

# Provider of a URL or a git remote: azure | github | gitlab | unknown
forge_provider() {
  case "$1" in
    # An ssh remote whose path starts v3/ is Azure DevOps, whatever its host: an alias of ~/.ssh/config, say.
    *dev.azure.com*|*visualstudio.com*|[!/]*:v3/*) echo azure ;;
    *github.com*) echo github ;;
    *gitlab*) echo gitlab ;;
    *) echo unknown ;;
  esac
}

# Accented letters a slug spells in ASCII, and how, word for word.
FORGE_ACCENTED="á à ä â é è ë ê í ì ï î ó ò ö ô ú ù ü û ñ ç Á À Ä Â É È Ë Ê Í Ì Ï Î Ó Ò Ö Ô Ú Ù Ü Û Ñ Ç"
FORGE_UNACCENTED="a a a a e e e e i i i i o o o o u u u u n c A A A A E E E E I I I I O O O O U U U U N C"

# Branch slug from a title: ascii, lowercase, hyphens, cut at a word boundary under 40 characters. Each accented letter
# is replaced as a whole string, so it works with no UTF-8 locale, as the herdr app runs its mods' commands (sed's y
# command would count the letters' bytes there). A second argument "." keeps dots, as a release's version has them
# (v1.2.0), never two in a row nor at either end, which git refuses.
forge_slug() {
  local slug script="" index accented unaccented keep="${2:-}"
  case "$keep" in ''|.) ;; *) forge_die "forge_slug keeps only dots, not $keep" ;; esac
  read -r -a accented <<<"$FORGE_ACCENTED"
  read -r -a unaccented <<<"$FORGE_UNACCENTED"
  for index in "${!accented[@]}"; do script+="s/${accented[$index]}/${unaccented[$index]}/g;"; done
  slug="$(printf '%s' "$1" \
    | sed "$script" \
    | tr '[:upper:]' '[:lower:]' \
    | sed -E "s/[^a-z0-9$keep]+/-/g; s/\\.\\.+/./g; s/^[-.]+//; s/[-.]+\$//")"
  [ ${#slug} -le 40 ] && { printf '%s\n' "$slug"; return; }
  printf '%s' "$slug" | cut -c1-41 | sed -E 's/-?[^-]*$//; s/[-.]+$//'
  printf '\n'
}

# Repository name named by a pull request or work item URL.
forge_url_repo() {
  case "$(forge_provider "$1")" in
    azure) printf '%s' "$1" | sed -nE 's#.*/_git/([^/?]+)/.*#\1#p' ;;
    github) printf '%s' "$1" | sed -nE 's#.*github\.com/[^/]+/([^/?]+)/.*#\1#p' ;;
    gitlab) printf '%s' "$1" | sed -nE 's#.*/([^/]+)/-/.*#\1#p' ;;
  esac
}

# Title of a pull request, "PR <id>" when the provider cannot answer.
forge_pr_title() {
  local url="$1" id title=""
  id="$(forge_url_id "$url")"
  case "$(forge_provider "$url")" in
    azure) title="$(az repos pr show --id "$id" --organization "$(forge_azure_org "$url")" --query title -o tsv 2>/dev/null || true)" ;;
    github) title="$(gh pr view "$url" --json title --jq .title 2>/dev/null || true)" ;;
    gitlab) title="$(glab mr view "$id" --repo "$(forge_url_project "$url")" --output json 2>/dev/null | jq -r '.title // empty' || true)" ;;
  esac
  printf 'PR %s%s\n' "$id" "${title:+: $title}"
}

# Whether the signed-in user authored a pull request: the fan-out then addresses its review instead of reviewing it.
forge_pr_is_mine() {
  local url="$1" id author="" me=""
  id="$(forge_url_id "$url")"
  case "$(forge_provider "$url")" in
    azure)
      author="$(az repos pr show --id "$id" --organization "$(forge_azure_org "$url")" --query createdBy.uniqueName -o tsv 2>/dev/null || true)"
      me="$(az account show --query user.name -o tsv 2>/dev/null || true)" ;;
    github)
      author="$(gh pr view "$url" --json author --jq .author.login 2>/dev/null || true)"
      me="$(gh api user --jq .login 2>/dev/null || true)" ;;
    gitlab)
      author="$(glab mr view "$id" --repo "$(forge_url_project "$url")" --output json 2>/dev/null | jq -r '.author.username // empty' || true)"
      me="$(glab api user --jq .username 2>/dev/null || true)" ;;
  esac
  [ -n "$author" ] && [ -n "$me" ] && [ "$(printf '%s' "$author" | tr '[:upper:]' '[:lower:]')" = "$(printf '%s' "$me" | tr '[:upper:]' '[:lower:]')" ]
}

# Numeric id at the end of a pull request or work item URL.
forge_url_id() {
  printf '%s' "$1" | sed -nE 's#.*/([0-9]+)/?([?\#].*)?$#\1#p'
}

# Work item id a human names: the number at the end of its URL, #12, AB#12, EXT-12 or 12; empty for anything else.
forge_item_id() {
  local given
  given="$(printf '%s' "$1" | sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//')"
  case "$given" in
    *://*) forge_url_id "$given" ;;
    *) printf '%s' "$given" | sed -nE 's/^(([Aa][Bb])?#?|[Ee][Xx][Tt]-)([0-9]+)$/\3/p' ;;
  esac
}

# Azure organization URL (https://dev.azure.com/<org>, lowercase) from a work item or pull request URL, or from
# a git remote: https with or without a user, the legacy <org>.visualstudio.com host, or ssh, whose host may be
# an alias of ~/.ssh/config since only the v3/<org>/ path is read. Empty for anything else.
forge_azure_org() {
  printf '%s' "$1" | sed -nE '
    s#^https://([^@/]+@)?dev\.azure\.com/([^/]+)/.*#https://dev.azure.com/\2#p
    s#^https://([^./]+)\.visualstudio\.com/.*#https://dev.azure.com/\1#p
    s#^[^/]*:v3/([^/]+)/.*#https://dev.azure.com/\1#p' | head -n 1 | tr '[:upper:]' '[:lower:]'
}

# Whether a work item lives in an external backlog: an Azure DevOps item whose organization is not the one of
# the repository's remote. Nothing links across organizations, and a #<id> in a commit would link the item with
# that id in the repository's organization, so the repository refers to it as EXT-<id>; an item a human names
# EXT-<id> is one already.
forge_item_external() {
  local url="$1" repo="$2"
  [[ ! "$url" =~ ^[Ee][Xx][Tt]-[0-9]+$ ]] || return 0
  [ "$(forge_provider "$url")" = azure ] || return 1
  [ "$(forge_azure_org "$url")" != "$(forge_azure_org "$(git -C "$repo" remote get-url origin 2>/dev/null)")" ]
}

# GitHub or GitLab project path (owner/repo) from a URL.
forge_url_project() {
  printf '%s' "$1" | sed -nE 's#^https://[^/]+/(.+)/(-/)?(pull|issues|merge_requests)/[0-9]+.*#\1#p' | sed -E 's#/-$##'
}

# Work item metadata as "id<TAB>kind<TAB>title", kind = fix | feature.
forge_item_meta() {
  local url="$1" id raw type title labels
  id="$(forge_url_id "$url")"
  [ -n "$id" ] || forge_die "no item id in $url"
  case "$(forge_provider "$url")" in
    azure)
      raw="$(az boards work-item show --id "$id" --organization "$(forge_azure_org "$url")" \
        --query '[fields."System.WorkItemType", fields."System.Title"]' -o json | jq -r '@tsv')" || forge_die "az boards work-item show failed for $id"
      type="${raw%%	*}"
      title="${raw#*	}"
      case "$type" in Bug|bug) type=fix ;; *) type=feature ;; esac ;;
    github)
      raw="$(gh issue view "$url" --json title,labels --jq '[(.labels | map(.name) | join(",")), .title] | @tsv')" || forge_die "gh issue view failed for $url"
      labels="${raw%%	*}"
      title="${raw#*	}"
      case "$labels" in *bug*) type=fix ;; *) type=feature ;; esac ;;
    gitlab)
      raw="$(glab issue view "$id" --repo "$(forge_url_project "$url")" --output json | jq -r '[(.labels | join(",")), .title] | @tsv')" || forge_die "glab issue view failed for $url"
      labels="${raw%%	*}"
      title="${raw#*	}"
      case "$labels" in *bug*) type=fix ;; *) type=feature ;; esac ;;
    *) forge_die "unknown provider for $url" ;;
  esac
  printf '%s\t%s\t%s\n' "$id" "$type" "$title"
}

# Whether a clone's origin names a repository: its URL ends in the name, with or without .git or a last slash. Never a
# segment in its middle: on Azure DevOps a project's first repository is named after the project, which the URL of
# every other repository of it carries.
forge_clone_is() {
  local remote
  remote="$(git -C "$1" remote get-url origin 2>/dev/null)" || return 1
  case "$remote" in *"/$2"|*"/$2.git"|*"/$2/"|*":$2"|*":$2.git") return 0 ;; esac
  return 1
}

# The clone of a repository among the folders directly under one: the one named after it, else the one whose origin
# names it. Fails when there is none.
forge_clone_under() {
  local folder="$1" name="$2" candidate
  [ -d "$folder/$name/.git" ] && { printf '%s\n' "$folder/$name"; return 0; }
  for candidate in "$folder"/*/; do
    [ -d "$candidate/.git" ] || continue
    forge_clone_is "$candidate" "$name" && { printf '%s\n' "${candidate%/}"; return 0; }
  done
  return 1
}

# The clone of a repository, by its name, from where a session stands: that folder when it is named after it or its
# own repository is that one (a worktree of it stays where it is); else a clone directly under it (a parent folder of
# repositories); else, from inside a repository or one of its worktrees, a sibling of its main checkout, as the
# repositories of one parent folder are. With none, where the session stands.
forge_find_clone() {
  local base="$1" name="$2" main
  [ "$(basename "$base")" = "$name" ] && { printf '%s\n' "$base"; return; }
  ! forge_clone_is "$base" "$name" || { printf '%s\n' "$base"; return; }
  forge_clone_under "$base" "$name" && return
  main="$(forge_main_checkout "$base" 2>/dev/null)" || main=""
  if [ -n "$main" ] && forge_clone_under "$(dirname "$main")" "$name"; then return; fi
  printf '%s\n' "$base"
}

# Git repositories to work on: the directory itself when it is one, else its first-level children, each by its path
# with symlinks resolved, as git names it.
forge_detect_repos() {
  local base="$1" child
  if git -C "$base" rev-parse --show-toplevel >/dev/null 2>&1; then
    git -C "$base" rev-parse --show-toplevel
    return
  fi
  for child in "$base"/*/; do
    [ ! -d "$child/.git" ] || (cd "$child" && pwd -P)
  done
}

# Base branch of a repository: develop when the remote has it, the remote HEAD otherwise, read whole: its --short form
# turns into remotes/origin/<x> once a tag origin/<x> exists, which a branch of that name on origin would answer for.
forge_base_branch() {
  local repo="$1" head
  if git -C "$repo" show-ref --verify --quiet refs/remotes/origin/develop; then
    echo develop
    return
  fi
  head="$(git -C "$repo" symbolic-ref refs/remotes/origin/HEAD 2>/dev/null)" && { printf '%s\n' "${head#refs/remotes/origin/}"; return; }
  echo main
}

# The branch a hotfix starts from: the production one, origin's main, else its master, else the remote HEAD.
forge_production_branch() {
  local repo="$1" name head
  for name in main master; do
    git -C "$repo" show-ref --verify --quiet "refs/remotes/origin/$name" && { printf '%s\n' "$name"; return; }
  done
  head="$(git -C "$repo" symbolic-ref refs/remotes/origin/HEAD 2>/dev/null)" && { printf '%s\n' "${head#refs/remotes/origin/}"; return; }
  echo main
}

# The branch a kind of branch starts from: a hotfix from production, any other (feature, fix, chore, release) from the
# base (forge_base_branch).
forge_base_for_kind() {
  if [ "$2" = hotfix ]; then forge_production_branch "$1"; else forge_base_branch "$1"; fi
}

# Ignored env files of a clone, relative paths (unquoted, so non-ASCII names stay copyable), node_modules excluded.
forge_env_files() {
  git -C "$1" -c core.quotePath=false ls-files --others --ignored --exclude-standard \
    | grep -E '(^|/)\.env[^/]*$' \
    | grep -vE '(^|/)node_modules/' || true
}

# Ignored files a clone's .worktreeinclude names (gitignore syntax), relative paths; nothing without the file.
forge_worktree_includes() {
  [ -f "$1/.worktreeinclude" ] || return 0
  git -C "$1" -c core.quotePath=false ls-files --others --ignored --exclude-from="$1/.worktreeinclude" \
    | git -C "$1" -c core.quotePath=false check-ignore --stdin || true
}

# Copies the files listed on stdin, relative to a clone, into a worktree at the same paths, printing the count.
forge_copy_listed() {
  local source="$1" target="$2" file count=0 segment probe linked segments
  while IFS= read -r file; do
    [ -n "$file" ] || continue
    # A worktree's branch can version a symlink where the clone keeps an ignored file, or in its way: mkdir and cp would
    # follow it and write the file outside the worktree. Such a file is not copied.
    probe="$target"
    linked=""
    IFS=/ read -r -a segments <<<"$file"
    for segment in "${segments[@]}"; do
      probe="$probe/$segment"
      [ ! -L "$probe" ] || { linked="$probe"; break; }
    done
    if [ -n "$linked" ]; then
      printf 'forgerdr: %s not copied: %s is a symlink\n' "$file" "$linked" >&2
      continue
    fi
    mkdir -p "$target/$(dirname "$file")"
    cp "$source/$file" "$target/$file"
    count=$((count + 1))
  done
  printf '%s\n' "$count"
}

forge_copy_env() {
  forge_env_files "$1" | forge_copy_listed "$1" "$2"
}

# Main checkout of the repository a directory belongs to, from inside a linked worktree too. A submodule keeps its
# git directory under the superproject's .git/modules, and names its checkout in core.worktree.
forge_main_checkout() {
  local common worktree
  common="$(git -C "$1" rev-parse --path-format=absolute --git-common-dir)" || return 1
  case "$common" in
    */.git) dirname "$common" ;;
    *)
      worktree="$(git --git-dir="$common" config core.worktree)" || return 1
      (cd "$common" && cd "$worktree" && pwd -P) ;;
  esac
}

# Fills a new worktree's submodules, which git leaves empty: every one, at any depth, each cloned anew for this worktree.
# Fails when one does not come.
forge_init_submodules() {
  # No terminal answers a prompt where this runs (a hook, a herdr app mod): a remote that asks fails instead of waiting.
  GIT_TERMINAL_PROMPT=0 GIT_SSH_COMMAND="${GIT_SSH_COMMAND:-ssh -o BatchMode=yes}" \
    git -C "$1" submodule update --init --recursive --quiet >&2
}

# The commits of a submodule's clone no remote has, one at most: whatever keeps them (a branch, a tag, a stash, or only
# the reflog, as a commit its HEAD left behind). A tag the remote has on no branch comes with every clone and is not
# such a commit, so the remotes are asked for their tags, only once something shows; a remote that does not answer
# leaves it showing. Fails when git cannot read the clone.
forge_module_unpushed() {
  local module="$1" found remote listed tags=""
  # The clone names a folder to stand in (core.worktree), which is gone once its submodule is no longer checked out:
  # it is read standing in itself.
  local -a git=(git --git-dir="$module" --work-tree="$module")
  found="$("${git[@]}" log -1 --format=%H --all --reflog --not --remotes)" || return 1
  [ -n "$found" ] || return 0
  for remote in $("${git[@]}" remote); do
    # No terminal answers a prompt here, and a remote that hangs must not hold a removal for ever.
    listed="$(GIT_TERMINAL_PROMPT=0 GIT_SSH_COMMAND="${GIT_SSH_COMMAND:-ssh -o BatchMode=yes -o ConnectTimeout=10}" \
      "${git[@]}" -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=10 ls-remote --tags "$remote" 2>/dev/null)" \
      || { printf '%s\n' "$found"; return 0; }
    # The remote's tags this clone has, however many: asked in one go, and given to the log on its input.
    tags="$tags$(printf '%s\n' "$listed" | cut -f1 | "${git[@]}" cat-file --batch-check 2>/dev/null | awk 'NF == 3 { print "^" $1 }')
"
  done
  printf '%s' "$tags" | "${git[@]}" log -1 --format=%H --all --reflog --not --remotes --stdin
}

# The submodules of a worktree, at any depth, that hold work nothing else has, one per line: by its path from the
# worktree's top when it is checked out, by its clone's place under the git folder's modules when it no longer is.
# Each worktree has a clone of its own of every submodule, under its git folder (or inside the submodule's own, for one
# added from a clone already there), which goes with it: so their uncommitted files count, and every commit of those
# clones no remote has, in the submodules checked out and in the ones that no longer are. The superproject's status
# shows none of the commits once it records them. Fails when git cannot read a submodule or its clone: what cannot be
# read is never taken for clean.
forge_submodule_work() {
  local gitdir listed module unpushed path left stands folder
  gitdir="$(git -C "$1" rev-parse --absolute-git-dir)" || return 1
  # Each one checked out: its clone, its path, and whether it has uncommitted files.
  # shellcheck disable=SC2016 # expanded by the shell git runs in each submodule
  listed="$(git -C "$1" submodule foreach --quiet --recursive \
    'case "$displaypath" in *[[:cntrl:]]*) exit 1 ;; esac
     changed="$(git status --porcelain)" || exit 1
     printf "%s\t%s\t%s\n" "$(git rev-parse --absolute-git-dir)" "$displaypath" "$(printf "%s\n" "$changed" | head -n 1)"')" || return 1
  # A line each, three fields, the path never empty: a path with a tab or a newline in it does not fit in one, so the
  # submodule itself refuses it above, and a line that still comes misshapen is not read as clean.
  printf '%s\n' "$listed" | awk -F'\t' '$0 != "" && (NF != 3 || $2 == "") { exit 1 }' || return 1
  printf '%s\n' "$listed" | awk -F'\t' '$3 != "" { print $2 }'
  # One that keeps its git folder inside its own (added from a clone already there) has no clone under modules: its
  # commits are read where it is.
  while IFS="$(printf '\t')" read -r module path left; do
    [ -n "$module" ] && [ -z "$left" ] || continue
    case "$module" in "$gitdir/modules/"*) continue ;; esac
    unpushed="$(forge_module_unpushed "$module")" || return 1
    [ -z "$unpushed" ] || printf '%s\n' "$path"
  done <<EOT
$listed
EOT
  [ -d "$gitdir/modules" ] || return 0
  while IFS= read -r module; do
    [ -n "$module" ] || continue
    module="$(dirname "$module")"
    [ -f "$module/HEAD" ] || continue
    path="$(printf '%s\n' "$listed" | awk -F'\t' -v module="$module" '$1 == module { print $2; exit }')"
    # One the branch no longer has is not listed above, yet git leaves its folder as it was, and the superproject's
    # status says nothing of it once the folder is ignored: its uncommitted files are read where the clone says it
    # stands, when that folder is still this clone's.
    left=""
    if [ -z "$path" ] && stands="$(git --git-dir="$module" config core.worktree 2>/dev/null)" \
      && folder="$(cd "$module" 2>/dev/null && cd "$stands" 2>/dev/null && pwd -P)" \
      && [ "$(git -C "$folder" rev-parse --absolute-git-dir 2>/dev/null)" = "$module" ]; then
      left="$(git -C "$folder" status --porcelain)" || return 1
    fi
    unpushed=""
    [ -n "$left" ] || unpushed="$(forge_module_unpushed "$module")" || return 1
    [ -n "$unpushed$left" ] || continue
    # One whose files are uncommitted too is named already.
    [ -z "$path" ] || [ -n "$(printf '%s\n' "$listed" | awk -F'\t' -v module="$module" '$1 == module { print $3 }')" ] \
      || printf '%s\n' "$path"
    [ -n "$path" ] || printf '%s\n' "${module#"$gitdir/modules/"}"
  done <<EOT
$(find "$gitdir/modules" -type d -name objects)
EOT
}

# Whether a worktree has submodules git refuses to remove it with, clean or not, unless forced: one checked out, or the
# clone of one its branch no longer has.
forge_has_submodules() {
  local gitdir
  gitdir="$(git -C "$1" rev-parse --absolute-git-dir 2>/dev/null)" || return 1
  [ -n "$(find "$gitdir/modules" -type d -name objects 2>/dev/null | head -n 1)" ] \
    || [ -n "$(git -C "$1" submodule foreach --quiet --recursive 'echo initialised' 2>/dev/null)" ]
}

# Adds a pattern to a repository's local exclude file (never committed), once.
forge_exclude_local() {
  local file
  file="$(git -C "$1" rev-parse --path-format=absolute --git-common-dir)/info/exclude"
  grep -qxF "$2" "$file" 2>/dev/null && return 0
  mkdir -p "$(dirname "$file")"
  printf '%s\n' "$2" >> "$file"
}

# Drops the upstream a new worktree's branch inherits from its base; a branch that tracks itself on origin keeps it.
forge_drop_inherited_upstream() {
  [ "$(git -C "$1" rev-parse --abbrev-ref '@{upstream}' 2>/dev/null)" = "origin/$2" ] \
    || git -C "$1" branch --unset-upstream >/dev/null 2>&1 || true
}

# Ref a Claude Code worktree starts from, as its worktree.baseRef setting says (local, project, then user settings):
# "head" is the HEAD of the directory it was asked from; "fresh", the default, the forgerdr base on origin, or that
# same HEAD when the remote does not have it.
forge_claude_base_ref() {
  local root="$1" from="$2" setting="" file base top
  top="$(git -C "$from" rev-parse --show-toplevel)"
  for file in "$top/.claude/settings.local.json" "$top/.claude/settings.json" \
    "$root/.claude/settings.local.json" "$root/.claude/settings.json" "$HOME/.claude/settings.json"; do
    [ -f "$file" ] || continue
    setting="$(jq -r '.worktree.baseRef // empty' "$file")" \
      || printf 'forgerdr: %s is not valid JSON; worktree.baseRef there is ignored\n' "$file" >&2
    [ -z "$setting" ] || break
  done
  base="$(forge_base_branch "$root")"
  # Named in full: a tag named origin/<base>, which a fetch brings from origin, would stand in for the short name.
  if [ "$setting" != head ] && git -C "$root" show-ref --verify --quiet "refs/remotes/origin/$base"; then
    printf 'refs/remotes/origin/%s\n' "$base"
  else
    git -C "$from" rev-parse HEAD
  fi
}

# Definition file of a named subagent type: <plugin>:<name> from this plugin or the plugin cache, otherwise the
# repository's .claude/agents or ~/.claude/agents; empty for a built-in type.
forge_agent_definition() {
  local type="$1" dir="$2" plugin name top file
  case "$type" in
    *:*)
      plugin="${type%%:*}"
      name="${type#*:}"
      file="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/agents/$name.md"
      if [ "$plugin" = forgerdr ] && [ -f "$file" ]; then printf '%s\n' "$file"; return 0; fi
      # shellcheck disable=SC2012 # newest installed version first; plugin cache paths have no spaces
      ls -td "$HOME"/.claude/plugins/cache/*/"$plugin"/*/agents/"$name".md 2>/dev/null | head -n 1 || true ;;
    *)
      top="$(git -C "$dir" rev-parse --show-toplevel 2>/dev/null || printf '%s' "$dir")"
      for file in "$top/.claude/agents/$type.md" "$HOME/.claude/agents/$type.md"; do
        [ -f "$file" ] && { printf '%s\n' "$file"; return 0; }
      done ;;
  esac
  return 0
}

# One field of a Markdown file's YAML frontmatter, unquoted; empty when absent.
forge_frontmatter_field() {
  awk 'NR == 1 && $0 == "---" { inside = 1; next } inside && $0 == "---" { exit } inside' "$1" \
    | sed -n "s/^$2:[[:space:]]*//p" | head -n 1 | tr -d '"'
}

# A list field of a Markdown file's YAML frontmatter, written inline ("a, b" or "[a, b]") or as "- item" lines,
# comma-separated without spaces; empty when absent.
forge_frontmatter_list() {
  awk -v key="$2" '
    NR == 1 && $0 == "---" { inside = 1; next }
    inside && $0 == "---" { exit }
    !inside { next }
    listing && /^[[:space:]]*-[[:space:]]*/ { item = $0; sub(/^[[:space:]]*-[[:space:]]*/, "", item); gsub(/["\047]/, "", item); out = out (out == "" ? "" : ",") item; next }
    { listing = 0 }
    $0 ~ "^" key ":" { value = $0; sub("^" key ":[[:space:]]*", "", value); gsub(/["\047\[\]]/, "", value); gsub(/[[:space:]]*,[[:space:]]*/, ",", value); if (value == "") listing = 1; else out = value }
    END { print out }
  ' "$1"
}

# Removes the lines of a tab-separated state file whose first field is the given value.
forge_drop_line() {
  local tmp
  tmp="$(mktemp "$1.XXXXXX")"
  value="$2" awk -F'\t' '$1 != ENVIRON["value"]' "$1" > "$tmp" && mv "$tmp" "$1"
}

# A Markdown file without its YAML frontmatter and the blank lines that follow it.
forge_frontmatter_body() {
  awk 'NR == 1 && $0 == "---" { inside = 1; next } inside && $0 == "---" { inside = 0; next } !inside && (started || NF) { started = 1; print }' "$1"
}

# Ref a worktree for a branch starts from: the branch on origin when the remote has it, the base otherwise. Named in
# full: a tag named origin/<branch>, which a fetch brings from origin, would stand in for the short name.
forge_start_ref() {
  local repo="$1" branch="$2" base="$3"
  if git -C "$repo" show-ref --verify --quiet "refs/remotes/origin/$branch"; then
    printf 'refs/remotes/origin/%s\n' "$branch"
  else
    printf 'refs/remotes/origin/%s\n' "$base"
  fi
}

# Existing branch that carries a work item id (<kind>/#<id>-…, <kind>/AB<id>-… or <kind>/EXT-<id>-…), local first,
# then on origin without its remote prefix; empty when there is none. With a third argument, own or external, only the
# branches of that backlog: an external item 12 is not the repository's own item 12.
forge_branch_for_id() {
  local repo="$1" id="$2" backlog="${3:-}" prefix marks="#|AB|EXT-"
  case "$backlog" in own) marks="#|AB" ;; external) marks="EXT-" ;; esac
  for prefix in refs/heads/ refs/remotes/origin/; do
    git -C "$repo" for-each-ref --format='%(refname)' "${prefix%/}" \
      | sed "s#^$prefix##" | grep -E "^[^/]+/($marks)$id-" | head -n 1 | grep . && return 0
  done
  return 0
}

# Path of the clone or worktree where a branch is checked out, empty when it is free.
forge_checked_out_at() {
  git -C "$1" worktree list --porcelain \
    | awk -v ref="branch refs/heads/$2" '/^worktree / { path = substr($0, 10) } $0 == ref { print path; exit }'
}

# Copies an OpenSpec change from a clone into a worktree that lacks it (never committed), printing true or false.
# Only a kebab-case name can be a change; a URL or free text never matches.
forge_copy_change() {
  local source="$1" target="$2" name="$3"
  case "$name" in ''|*[!a-z0-9-]*) echo false; return ;; esac
  if [ -d "$source/openspec/changes/$name" ] && [ ! -e "$target/openspec/changes/$name" ]; then
    { mkdir -p "$target/openspec/changes" && cp -R "$source/openspec/changes/$name" "$target/openspec/changes/"; } \
      || forge_die "could not copy openspec/changes/$name into $target"
    echo true
  else
    echo false
  fi
}

# Dev command of a directory when there is exactly one obvious choice, empty otherwise.
forge_dev_command() {
  local dir="$1"
  [ -f "$dir/package.json" ] || return 0
  [ "$(jq -r '.scripts.dev // empty' "$dir/package.json")" ] || return 0
  if [ -f "$dir/pnpm-lock.yaml" ]; then echo "pnpm dev"
  elif [ -f "$dir/yarn.lock" ]; then echo "yarn dev"
  elif [ -f "$dir/bun.lockb" ] || [ -f "$dir/bun.lock" ]; then echo "bun dev"
  else echo "npm run dev"
  fi
}

# Whether nothing listens on a TCP port of this machine: lsof sees every address a server is bound to (a dev server
# often takes ::1 only); without lsof, the two loopbacks are tried.
forge_port_free() {
  if command -v lsof >/dev/null 2>&1; then
    ! lsof -nP -iTCP:"$1" -sTCP:LISTEN -t >/dev/null 2>&1
  else
    ! (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null && ! (exec 3<>"/dev/tcp/::1/$1") 2>/dev/null
  fi
}

# The first port from the one given that nothing listens on.
forge_free_port() {
  local port="$1"
  while ! forge_port_free "$port"; do port=$((port + 1)); done
  printf '%s\n' "$port"
}

# The herdr app's folder: its settings, layouts and keys.
forge_app_home() {
  printf '%s\n' "${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
}

# The oldest ttt the IDE panel runs (bin/forge-ide.sh); install.sh updates one below it, its TTT_MIN the same version.
# shellcheck disable=SC2034 # read by the scripts that source this file
FORGE_TTT_MIN=1.14.0

# The version a program prints, as install.sh reads ttt's (piece_version): the first x.y.z in what its --version prints;
# nothing when there is none.
forge_version_of() {
  "$1" --version 2>/dev/null | sed -nE 's/[^0-9]*([0-9]+\.[0-9]+\.[0-9]+).*/\1/p' || true
}

# Whether a version is newer than another, number by number, as install.sh compares them.
forge_version_newer() {
  [ "$1" != "$2" ] && [ "$(printf '%s\n%s\n' "$1" "$2" | sort -t. -k1,1n -k2,2n -k3,3n | tail -n 1)" = "$1" ]
}

# forgerdr's own ttt profile, the TTT_CONFIG_DIR of the IDE panel's ttt, which bin/forge-herdr-install.sh installs.
forge_ttt_profile() {
  printf '%s\n' "${XDG_CONFIG_HOME:-$HOME/.config}/forgerdr/ttt"
}

# Where new item worktrees go: the herdr app's worktrees.directory setting, ~/.herdr/worktrees by default, so the app's
# own Open and Remove worktree find them.
forge_worktrees_dir() {
  local dir
  dir="$(jq -r '.worktrees.directory // empty' "$(forge_app_home)/settings.json" 2>/dev/null || true)"
  # shellcheck disable=SC2088 # expanded below, as the herdr app expands it
  dir="${dir:-~/.herdr/worktrees}"
  # shellcheck disable=SC2088 # the same
  case "$dir" in "~") dir="$HOME" ;; "~/"*) dir="$HOME/${dir#"~/"}" ;; esac
  printf '%s\n' "$dir"
}

# Path of a branch's worktree: <worktrees dir>/<repository>/<branch, its slashes made dashes>, as the herdr app names
# its own.
forge_worktree_path() {
  printf '%s/%s/%s\n' "$(forge_worktrees_dir)" "$(basename "$1")" "$(printf '%s' "$2" | tr '/' '-')"
}

# Adds a worktree for a branch: the local branch when there is one, else a new branch from the start ref; then drops
# the upstream it inherits from a base.
forge_add_worktree() {
  local repo="$1" branch="$2" start="$3" path="$4"
  mkdir -p "$(dirname "$path")"
  if git -C "$repo" show-ref --verify --quiet "refs/heads/$branch"; then
    git -C "$repo" worktree add --quiet "$path" "$branch" >&2
  else
    git -C "$repo" worktree add --quiet -b "$branch" "$path" "$start" >&2
  fi
  forge_drop_inherited_upstream "$path" "$branch"
}

# The herdr app spaces forgerdr opened for worktrees, "path<TAB>space id" per line, so a space goes with its worktree.
forge_spaces_file() {
  printf '%s/forgerdr/spaces.tsv\n' "${XDG_STATE_HOME:-$HOME/.local/state}"
}

forge_append_line() {
  printf '%s\n' "$2" >> "$1"
}

# The approval inbox: a request per file, <id>.json, that hooks/inbox.sh writes for a Claude Code permission dialog,
# and its answer, <id>.answer.json, that the forgerdr mod writes through bin/forge-inbox.sh. FORGE_INBOX_DIR moves it.
forge_inbox_dir() {
  printf '%s\n' "${FORGE_INBOX_DIR:-${XDG_STATE_HOME:-$HOME/.local/state}/forgerdr/inbox}"
}

# The forge floor's flows: one file per herdr terminal, <terminal>.json, the flow of the item its session works, which
# bin/forge-flow.sh keeps and the forgerdr mod lists. FORGE_FLOWS_DIR moves it.
forge_flows_dir() {
  printf '%s\n' "${FORGE_FLOWS_DIR:-${XDG_STATE_HOME:-$HOME/.local/state}/forgerdr/flows}"
}

# The review views' pull requests: one file per herdr terminal, <terminal>.json, what the review session in it knows of
# its pull request, which bin/forge-pr.sh keeps for the review skills and the forgerdr mod. FORGE_REVIEWS_DIR moves it.
forge_reviews_dir() {
  printf '%s\n' "${FORGE_REVIEWS_DIR:-${XDG_STATE_HOME:-$HOME/.local/state}/forgerdr/reviews}"
}

# The security views' triages: one file per herdr terminal, <terminal>.json, the audit the security session in it runs
# and its findings, which bin/forge-security.sh keeps for the security skill and the forgerdr mod. FORGE_SECURITY_DIR
# moves it.
forge_security_dir() {
  printf '%s\n' "${FORGE_SECURITY_DIR:-${XDG_STATE_HOME:-$HOME/.local/state}/forgerdr/security}"
}

# The review rounds of the agents' work: one file per herdr terminal, <terminal>.json, its base and its rounds, which
# bin/forge-round.sh keeps; the snapshots themselves are git commits under refs/forgerdr/rounds/<terminal>/.
# FORGE_ROUNDS_DIR moves it.
forge_rounds_dir() {
  printf '%s\n' "${FORGE_ROUNDS_DIR:-${XDG_STATE_HOME:-$HOME/.local/state}/forgerdr/rounds}"
}

# The pane headers' skills: one file per herdr terminal, <terminal>.json, the repository skills its Claude session has
# in context, which hooks/skills.sh keeps and the forgerdr mod shows. FORGE_SKILLS_DIR moves it.
forge_skills_dir() {
  printf '%s\n' "${FORGE_SKILLS_DIR:-${XDG_STATE_HOME:-$HOME/.local/state}/forgerdr/skills}"
}

# Opens a worktree as a herdr app space that does not take the focus: named, its first tab named when a name is given,
# running the argv given as JSON or a shell. Records it and prints what herdr-app made: {"space", "tab", "terminal"}.
forge_open_space() {
  local name="$1" path="$2" tab="${3:-}" argv="${4:-}" made file
  made="$(forge_do space.new --name "$name" --folder "$path" ${tab:+--tab "$tab"} ${argv:+--argv "$argv"} --focus false)" \
    || return 1
  file="$(forge_spaces_file)"
  mkdir -p "$(dirname "$file")"
  forge_locked "$file" forge_append_line "$file" "$(printf '%s\t%s' "$path" "$(printf '%s' "$made" | jq -r .space)")"
  printf '%s\n' "$made"
}

forge_forget_space() {
  local file
  file="$(forge_spaces_file)"
  [ ! -f "$file" ] || forge_locked "$file" forge_drop_line "$file" "$1"
}

# Ids of the herdr app spaces of this machine open on a folder or inside it, the folder named as given or with its
# symlinks resolved; nothing when the app does not answer. Another machine's folder with the same path is not this one.
forge_spaces_of() {
  local listed real
  listed="$(forge_app ls 2>/dev/null)" || return 0
  real="$(cd "$1" 2>/dev/null && pwd -P || printf '%s' "$1")"
  printf '%s' "$listed" | jq -r --arg path "$1" --arg real "$real" \
    '.spaces[]? | select((.machine // null) == null) | select(.folder as $folder | [$path, $real] | any(. as $base | $folder == $base or ($folder | startswith($base + "/")))) | .id' \
    2>/dev/null || true
}

# Whether a terminal's agent is at work: working, or blocked on a question.
forge_terminal_at_work() {
  forge_hc get "$1" --json 2>/dev/null \
    | jq -e '.state == "live" and (.status.state? == "working" or .status.state? == "blocked")' >/dev/null
}

# Ends a herdr-core terminal, by address or name, and removes it once it has ended (hc kill returns before it has), so
# it does not linger in hc ls --all. Fails when it is still live after the wait; a terminal hc does not know is ended.
forge_end_terminal() {
  local state=""
  forge_hc kill "$1" >/dev/null 2>&1 || true
  for _ in $(seq 1 "$FORGE_WAIT_TRIES"); do
    state="$(forge_hc get "$1" --json 2>/dev/null | jq -r '.state // empty')" || state=""
    [ "$state" = live ] || break
    sleep "$FORGE_WAIT_PAUSE"
  done
  [ "$state" != live ] || return 1
  [ -z "$state" ] || forge_hc rm "$1" >/dev/null 2>&1 || true
}

# Whether an agent is at work in a herdr app space, its sub-agents included. Anything the app's answer does not make
# plain (no answer, an answer of another shape) counts as at work, so nothing at work is closed by mistake.
forge_space_at_work() {
  local listed verdict sub
  listed="$(forge_app ls 2>/dev/null)" || return 0
  # shellcheck disable=SC2016 # a jq filter
  verdict="$(printf '%s' "$listed" | jq -r --arg id "$1" '
    (.spaces | if type == "array" then . else error("no spaces") end) as $spaces
    | ([$spaces[] | select(.id == $id)] | first) as $space
    | if $space == null then "gone"
      else ($space.tabs | if type == "array" then . else error("no tabs") end)
        | [.[] | .terminals | if type == "array" then .[] else error("no terminals") end] as $terminals
        | if any($terminals[]; .status == "working" or .status == "blocked") then "busy"
          else "subs " + ([$terminals[] | .sub_agents[]? | if type == "object" then (.terminal // .address // "") else . end
            | strings | select(length > 0)] | join(" ")) end
      end' 2>/dev/null)" || return 0
  case "$verdict" in
    gone) return 1 ;;
    "subs "*)
      for sub in ${verdict#subs }; do
        forge_terminal_at_work "$sub" && return 0
      done
      return 1 ;;
    *) return 0 ;;
  esac
}

# Fails, saying why, when the herdr app spaces open on a worktree must not be closed: one is the space this terminal
# shows in, hc cannot tell which that is, or, unless forced, an agent is at work in one. Nothing to say while the app
# does not answer.
forge_spaces_closable() {
  local path="$1" force="${2:-}" own id
  forge_app ls >/dev/null 2>&1 || return 0
  own="$(forge_own_space)" || { printf 'forgerdr: hc cannot tell which space this session runs in; %s left in place\n' "$path" >&2; return 1; }
  for id in $(forge_spaces_of "$path"); do
    [ "$id" != "$own" ] || { printf 'forgerdr: %s is open in the space this session runs in\n' "$path" >&2; return 1; }
    [ -n "$force" ] || ! forge_space_at_work "$id" || { printf 'forgerdr: an agent is at work in the space of %s\n' "$path" >&2; return 1; }
  done
}

# Closes the herdr app spaces open on a worktree, ending their terminals, and forgets them; forge_spaces_closable says
# first whether they may go. While the app does not answer nothing is closed and the record stays, so the space is
# closed as an orphan once it answers again.
forge_close_spaces_of() {
  local path="$1" id
  forge_app ls >/dev/null 2>&1 || return 0
  for id in $(forge_spaces_of "$path"); do
    forge_do space.close --id "$id" --confirmed true >/dev/null \
      || { printf 'forgerdr: the herdr app could not close space %s of %s\n' "$id" "$path" >&2; return 1; }
  done
  forge_forget_space "$path"
}

# Starts a program in a new herdr-core terminal, through the user's login interactive shell as the herdr app starts
# agents, so it gets what the shell profile sets (PATH, version managers, exported keys); a shell that takes neither the
# sh nor the fish form, such as nushell, gives way to a login sh with this PATH. The terminal ends with the program and
# hc types no note about it into this one. Options, then -- and the program with its arguments:
#   --name N            its name, unique among live terminals
#   --cwd DIR           where it starts
#   --space ID --tab ID the herdr app tab it shows in as a pane; without them it is a sub-agent of this terminal,
#                       listed under it in the app's Agents sidebar
# Prints the terminal's address. Fails with 1 when hc starts nothing, with 2 when it started a terminal whose address it
# did not print (end it by its name).
forge_launch() {
  local args=(run --bg --json --no-notify) shell="${SHELL:-/bin/sh}" out
  while [ $# -gt 0 ]; do
    case "$1" in
      --name|--cwd) args+=("$1" "$2"); shift 2 ;;
      --space) [ -z "$2" ] || args+=(--label "herdr.space=$2"); shift 2 ;;
      --tab) [ -z "$2" ] || args+=(--label "herdr.tab=$2"); shift 2 ;;
      --) shift; break ;;
      *) printf 'forge_launch: unknown option %s\n' "$1" >&2; return 1 ;;
    esac
  done
  # shellcheck disable=SC2016 # expanded by that shell
  case "$(basename "$shell")" in
    sh|bash|zsh|dash|ksh|mksh) args+=(-- "$shell" -lic 'exec "$@"' "$shell") ;;
    fish) args+=(-- "$shell" -lic 'exec $argv') ;;
    *) args+=(-- /bin/sh -lc 'exec "$@"' sh env "PATH=$PATH") ;;
  esac
  out="$(forge_hc "${args[@]}" "$@")" || return 1
  printf '%s' "$out" | jq -er '.address' 2>/dev/null || return 2
}

# The argv, as JSON, that runs a command in a folder through the user's login interactive shell, as forge_launch runs
# one: for a pane the herdr app splits off (pane.split, terminal.open beside a pane), which runs its argv as it is,
# without a shell, in no folder of its own. Arguments: the folder, then the command.
forge_login_argv() {
  local folder="$1" shell="${SHELL:-/bin/sh}"
  shift
  # shellcheck disable=SC2016 # expanded by that shell
  case "$(basename "$shell")" in
    sh|bash|zsh|dash|ksh|mksh) set -- "$shell" -lic 'cd "$1" && shift && exec "$@"' "$shell" "$folder" "$@" ;;
    fish) set -- "$shell" -lic 'cd $argv[1]; and exec $argv[2..-1]' "$folder" "$@" ;;
    *) set -- /bin/sh -lc 'cd "$1" && shift && exec "$@"' sh "$folder" env "PATH=$PATH" "$@" ;;
  esac
  jq -cn '$ARGS.positional' --args -- "$@"
}

# The herdr app pane a terminal shows in; empty when the app lists none.
forge_pane_of() {
  forge_app ls 2>/dev/null \
    | jq -r --arg terminal "$1" 'first(.spaces[]?.tabs[]?.terminals[]? | select(.terminal == $terminal) | .pane) // empty' 2>/dev/null \
    || true
}

# The argv the herdr app runs for a titled Claude session, as JSON for space.new and tab.new (the app runs it in the
# user's login interactive shell): FORGE_SESSION_TITLE in its environment (hooks/session-start.sh makes it the session
# title), with any NAME=value given after the prompt, the words of FORGE_CLAUDE_ARGS, then the prompt.
forge_claude_argv() {
  local title="$1" prompt="$2" extra=()
  shift 2
  read -r -a extra <<<"${FORGE_CLAUDE_ARGS:-}"
  # shellcheck disable=SC2016 # a jq filter
  jq -cn --arg title "$title" --arg prompt "$prompt" --argjson env "$(jq -cn '$ARGS.positional' --args -- "$@")" \
    '["env", ("FORGE_SESSION_TITLE=" + $title)] + $env + ["claude"] + $ARGS.positional + [$prompt]' \
    --args -- ${extra[@]+"${extra[@]}"}
}

# Waits for a Claude agent just started in a terminal to come up: up once it reports a status, the folder trust prompt
# accepted once on the way (it defaults to "No, exit"). Fails with 1 when the terminal ends first, with 2 when claude has
# reported nothing by the end of the wait (not found, a bad argument, a slow start); a shell the herdr app keeps after
# claude exits stays live, so only the status tells.
forge_claude_ready() {
  local terminal="$1" info status screen trust accepted=""
  for _ in $(seq 1 "$FORGE_WAIT_TRIES"); do
    info="$(forge_hc get "$terminal" --json 2>/dev/null)" || return 1
    [ "$(printf '%s' "$info" | jq -r '.state // empty')" = live ] || return 1
    status="$(printf '%s' "$info" | jq -r '[.status.state? // "", .status.msg? // ""] | join(" ")')"
    trust=""
    case "$status" in
      blocked*trust*) trust=1 ;;
      " ")
        screen="$(forge_hc read "$terminal" --lines 0 2>/dev/null || true)"
        case "$screen" in *"trust this folder"*) trust=1 ;; esac ;;
      *) return 0 ;;
    esac
    if [ -n "$trust" ] && [ -z "$accepted" ]; then
      forge_hc keys "$terminal" down enter >/dev/null || return 1
      accepted=1
    fi
    sleep "$FORGE_WAIT_PAUSE"
  done
  return 2
}

# The least a pane opened for a session measures, in columns and rows: a split that would leave less is not made.
FORGE_MIN_COLS=80
FORGE_MIN_ROWS=15
# What a split takes from a pane in the herdr app's main layout (the gap between the panes, their borders, the new
# pane's header), as measured on the app, and how many columns are as long as one row is tall.
FORGE_SPLIT_COLS=6
FORGE_SPLIT_ROWS=4
FORGE_CELL_ASPECT=2
# How many checks forgerdr gives the herdr app to size the panes of a split, FORGE_WAIT_PAUSE apart.
FORGE_LAYOUT_TRIES="${FORGE_LAYOUT_TRIES:-20}"

# "cols rows" of a terminal as the herdr app last sized it; nothing when hc cannot tell. The app sizes the panes of the
# tab it shows: a split in another tab keeps the size herdr-core gave its terminals.
forge_terminal_size() {
  forge_hc get "$1" --json 2>/dev/null \
    | jq -r 'select((.cols | type) == "number" and (.rows | type) == "number") | "\(.cols) \(.rows)"' || true
}

# Of "terminal cols rows" lines on stdin, the largest terminal whose split leaves both halves at least FORGE_MIN_COLS x
# FORGE_MIN_ROWS, as "terminal right|down": along its longer side (a row counts as FORGE_CELL_ASPECT columns) when that
# fits, across it otherwise; nothing when none can be split. The app splits a pane in two halves.
forge_pick_split() {
  awk -v cols="$FORGE_MIN_COLS" -v rows="$FORGE_MIN_ROWS" -v aspect="$FORGE_CELL_ASPECT" \
    -v cost_cols="$FORGE_SPLIT_COLS" -v cost_rows="$FORGE_SPLIT_ROWS" '
    NF == 3 {
      right = int(($2 - cost_cols) / 2) >= cols && $3 >= rows
      down = int(($3 - cost_rows) / 2) >= rows && $2 >= cols
      dir = ""
      if ($2 >= $3 * aspect) { if (right) dir = "right"; else if (down) dir = "down" }
      else { if (down) dir = "down"; else if (right) dir = "right" }
      if (dir != "" && $2 * $3 > best) { best = $2 * $3; pick = $1 " " dir }
    }
    END { if (pick != "") print pick }'
}

# Waits for the herdr app to size a terminal anew after a split of its pane; fails when it still measures "cols rows"
# (the second argument) at the end of the wait.
forge_wait_resized() {
  local size
  for _ in $(seq 1 "$FORGE_LAYOUT_TRIES"); do
    size="$(forge_terminal_size "$1")"
    [ -z "$size" ] || [ "$size" = "$2" ] || return 0
    sleep "$FORGE_WAIT_PAUSE"
  done
  return 1
}

# Sessions opened together in tabs of their own, never in the tab of the session that opens them: forge_group_start,
# then forge_group_open once per session, then forge_group_show. The first session fills a new tab named after the
# group; each next one splits the largest pane of that tab that leaves both halves at least FORGE_MIN_COLS x
# FORGE_MIN_ROWS, and when none does the group goes on in another new tab. A tab is shown while it fills, because the
# app sizes the panes of the shown tab only. Called in this shell, not in a $(...): it keeps its state in variables.
FORGE_GROUP_NAME=""
FORGE_GROUP_SPACE=""
FORGE_GROUP_NAMES=""
FORGE_GROUP_FILLING=""
FORGE_GROUP_TERMINALS=()
FORGE_GROUP_FIRST=""
# The tab and the terminal of the session forge_group_open opened last.
FORGE_GROUP_TAB=""
FORGE_GROUP_MADE=""

# Starts a group: its name, and the space its tabs open in (empty: the space the app shows).
forge_group_start() {
  FORGE_GROUP_NAME="$1"
  FORGE_GROUP_SPACE="$2"
  FORGE_GROUP_NAMES=""
  FORGE_GROUP_FILLING=""
  FORGE_GROUP_TERMINALS=()
  FORGE_GROUP_FIRST=""
}

# The name of a new tab of the group: the group's name when no tab of its space has it, else the name with the first
# free number from 2. The names this group gave count as taken, whatever the app lists.
forge_group_tab_name() {
  local taken candidate n=2
  taken="$(forge_app ls 2>/dev/null | jq -r --arg space "$FORGE_GROUP_SPACE" \
    '.spaces[]? | select($space == "" or .id == $space) | .tabs[]?.name' 2>/dev/null || true)"
  taken="$taken"$'\n'"$FORGE_GROUP_NAMES"
  candidate="$FORGE_GROUP_NAME"
  while printf '%s\n' "$taken" | grep -Fxq -- "$candidate"; do
    candidate="$FORGE_GROUP_NAME $n"
    n=$((n + 1))
  done
  printf '%s\n' "$candidate"
}

# Opens one session of the group in a folder, running an argv (JSON, as forge_claude_argv makes it; a shell when empty),
# and sets FORGE_GROUP_TAB and FORGE_GROUP_MADE. Fails when the app opens nothing.
forge_group_open() {
  local folder="$1" argv="$2" sizes="" slot="" terminal size target dir before made name word words=()
  if [ -n "$FORGE_GROUP_FILLING" ]; then
    for terminal in "${FORGE_GROUP_TERMINALS[@]}"; do
      size="$(forge_terminal_size "$terminal")"
      [ -z "$size" ] || sizes+="$terminal $size"$'\n'
    done
    slot="$(printf '%s' "$sizes" | forge_pick_split)"
  fi
  if [ -n "$slot" ]; then
    target="${slot% *}"
    dir="${slot#* }"
    before="$(forge_terminal_size "$target")"
    # The app runs a split's argv as it is, not in the user's login shell as a new tab's: the shell gives the session the
    # PATH (and so the claude) the tab's first session has.
    if [ -n "$argv" ]; then
      while IFS= read -r -d '' word; do words+=("$word"); done < <(printf '%s' "$argv" | jq -j '.[] | ., "\u0000"')
      argv="$(forge_login_argv "$folder" "${words[@]}")" || return 1
    fi
    forge_do pane.focus --terminal "$target" >/dev/null || return 1
    made="$(forge_do terminal.open --place "$dir" --folder "$folder" ${argv:+--argv "$argv"})" || return 1
    FORGE_GROUP_MADE="$(printf '%s' "$made" | jq -r '.terminal // empty')"
    [ -n "$FORGE_GROUP_MADE" ] || return 1
    FORGE_GROUP_TAB="$FORGE_GROUP_FILLING"
    FORGE_GROUP_TERMINALS+=("$FORGE_GROUP_MADE")
    # Measured before the app laid the split out, the next pick would split a pane already halved.
    forge_wait_resized "$target" "$before" || FORGE_GROUP_FILLING=""
    return 0
  fi
  name="$(forge_group_tab_name)"
  made="$(forge_do tab.new ${FORGE_GROUP_SPACE:+--space "$FORGE_GROUP_SPACE"} --name "$name" --folder "$folder" \
    ${argv:+--argv "$argv"} --focus true)" || return 1
  FORGE_GROUP_TAB="$(printf '%s' "$made" | jq -r '.tab // empty')"
  FORGE_GROUP_MADE="$(printf '%s' "$made" | jq -r '.terminal // empty')"
  [ -n "$FORGE_GROUP_TAB" ] && [ -n "$FORGE_GROUP_MADE" ] || return 1
  FORGE_GROUP_NAMES+="$name"$'\n'
  FORGE_GROUP_FILLING="$FORGE_GROUP_TAB"
  FORGE_GROUP_TERMINALS=("$FORGE_GROUP_MADE")
  [ -n "$FORGE_GROUP_FIRST" ] || FORGE_GROUP_FIRST="$FORGE_GROUP_TAB $FORGE_GROUP_MADE"
}

# Shows the group's first session, in its tab.
forge_group_show() {
  [ -n "$FORGE_GROUP_FIRST" ] || return 0
  forge_do tab.select --id "${FORGE_GROUP_FIRST% *}" >/dev/null || true
  forge_do pane.focus --terminal "${FORGE_GROUP_FIRST#* }" >/dev/null || true
}

# First line of the message that gives a dispatched agent a task (hooks/agent-dispatch.sh, hooks/agent-message.sh);
# hooks/agent-state.sh starts the agent's current task at the last message that carries it.
FORGE_TASK_HEADER="Task from the Claude session that dispatched you"
# First words of the report a dispatched agent sends back.
FORGE_REPORT_PREFIX="Report from"

# The message that gives a dispatched agent a task: the header, the task, and where and how to report.
# Arguments: agent type, agent name, task title, task, report address, note on where it works (may be empty).
forge_agent_task() {
  printf '%s (%s agent %s, "%s"):\n\n%s\n\n---\nYou are running in a herdr terminal of your own. %sWhen you finish, even after waiting for agents of your own, send your complete final report with SendMessage to "%s", beginning with the line "%s %s (%s)". That session sees nothing else of your work: a reply typed in this terminal reaches nobody. Ask it the same way if you need a decision.' \
    "$FORGE_TASK_HEADER" "$1" "$2" "$3" "$4" "$6" "$5" "$FORGE_REPORT_PREFIX" "$2" "$3"
}

# Applies a jq filter, with its jq arguments, to a JSON state file in place.
forge_json_update() {
  local file="$1" tmp
  shift
  tmp="$(mktemp "$file.XXXXXX")"
  jq "$@" "$file" > "$tmp" && mv "$tmp" "$file"
}

# A snapshot of what a worktree holds, tracked and untracked files alike (what .gitignore leaves out stays out), as a
# commit no branch reaches; prints its id. The user's index is never touched: git adds to a copy of it. The commit is
# signed by forgerdr, not the user: it is never pushed.
forge_snapshot() {
  local repo="$1" index tmp tree status=0
  index="$(git -C "$repo" rev-parse --path-format=absolute --git-path index)" || return 1
  tmp="$(mktemp -d)" || return 1
  [ ! -f "$index" ] || cp "$index" "$tmp/index"
  tree="$(GIT_INDEX_FILE="$tmp/index" git -C "$repo" add -A && GIT_INDEX_FILE="$tmp/index" git -C "$repo" write-tree)" \
    || status=$?
  rm -rf "$tmp"
  [ "$status" -eq 0 ] || return "$status"
  GIT_AUTHOR_NAME=forgerdr GIT_AUTHOR_EMAIL=forgerdr@invalid GIT_COMMITTER_NAME=forgerdr \
    GIT_COMMITTER_EMAIL=forgerdr@invalid git -C "$repo" commit-tree "$tree" -m "forgerdr snapshot"
}

# Rewrites a state file through a jq filter, atomically, under its lock: the filter reads the file (null when there is
# none, or when it is not a JSON object, so one bad write never keeps a state out for good) and its result replaces it,
# with .updated set to now. The filter gets $now (ms) and $terminal (the file's name without .json), then the jq
# arguments after it. A filter that fails keeps the file and says why. The folder is made the user's alone.
# Arguments: the file, the filter, jq arguments.
forge_json_rewrite() {
  local dir
  dir="$(dirname "$1")"
  [ -d "$dir" ] || { mkdir -p "$dir" && chmod 700 "$dir"; }
  forge_locked "$1" forge_json_rewrite_locked "$@"
}

# Runs under the lock, where set -e does not reach: every failure is returned. Each write has a temporary file of its
# own: a lock that outwaits forge_locked lets two in, and they must not share one.
forge_json_rewrite_locked() {
  local file="$1" filter="$2" current=null now error tmp
  shift 2
  if [ -f "$file" ]; then
    current="$(cat "$file")" || return 1
    jq -e 'type == "object"' <<<"$current" >/dev/null 2>&1 || current=null
  fi
  now="$(jq -n 'now * 1000 | floor')" || return 1
  tmp="$(mktemp "$file.XXXXXX")" || return 1
  if ! error="$(jq -c --argjson now "$now" --arg terminal "$(basename "$file" .json)" "$@" \
    "($filter) | .updated = \$now" <<<"$current" 2>&1 > "$tmp")"; then
    rm -f "$tmp"
    printf 'forgerdr: %s\n' "${error#jq: error (at <stdin>:*): }" >&2
    return 1
  fi
  chmod 600 "$tmp"
  mv "$tmp" "$file"
}

# A JSON file a script is given, or - for stdin, whole, on stdout. It must be one JSON value, or the script dies.
forge_json_given() {
  local path="${1:-}" json
  [ -n "$path" ] || forge_die "no JSON file given"
  if [ "$path" = - ]; then json="$(cat)"; else [ -r "$path" ] || forge_die "no such file: $path"; json="$(cat "$path")"; fi
  jq -se 'length == 1' >/dev/null 2>&1 <<<"$json" || forge_die "not one JSON value: $path"
  printf '%s\n' "$json"
}

# A state file read back, compact on stdout, when the jq filter that checks its shape holds for it: nothing when there
# is no file, when it is a symlink, or when it is a week untouched (.updated), which removes it. One the filter does not
# hold for is skipped, naming the file and what it is not. The filter gets $terminal (the file's name without .json) and
# the jq arguments after it.
# Arguments: the file, what a state is called (review, triage), the filter, jq arguments.
forge_json_entry() {
  local file="$1" noun="$2" shape="$3" week=604800000 now entry
  shift 3
  [ -f "$file" ] && [ ! -L "$file" ] || return 0
  now=$(($(date +%s) * 1000))
  if ! entry="$(jq -c --arg terminal "$(basename "$file" .json)" --argjson now "$now" --argjson week "$week" "$@" \
    "if ($shape) | not then error(\"not one\") elif \$now - .updated >= \$week then empty else . end" "$file" \
    2>/dev/null)"; then
    printf 'forgerdr: skipped %s: not a %s\n' "$file" "$noun" >&2
    return 0
  fi
  if [ -z "$entry" ]; then rm -f "$file"; else printf '%s\n' "$entry"; fi
}

# Sets the state of a dispatched agent (working or done), and its task title when one is given, in its record.
forge_agent_mark() {
  # shellcheck disable=SC2016 # a jq filter
  forge_json_update "$1" --arg state "$2" --arg title "${3:-}" '.state = $state | .title = (if $title == "" then .title else $title end)'
}
