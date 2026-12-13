#!/usr/bin/env bash
# SessionStart: injects the rules, registers the session in engram under the workspace's memory project key,
# and after a compaction brings the project's memory context back.
# shellcheck source-path=SCRIPTDIR/..
set -euo pipefail

plugin_root="${CLAUDE_PLUGIN_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
# shellcheck source=bin/forge-lib.sh
. "$plugin_root/bin/forge-lib.sh"
# shellcheck source=hooks/engram-lib.sh
. "$plugin_root/hooks/engram-lib.sh"

input="$(cat)"
session_id="$(printf '%s' "$input" | jq -r '.session_id // empty')"
cwd="$(printf '%s' "$input" | jq -r '.cwd // empty')"
source="$(printf '%s' "$input" | jq -r '.source // "startup"')"
[ -n "$cwd" ] || cwd="${CLAUDE_PROJECT_DIR:-$PWD}"
key="$(forge_project_key "$cwd")"

language="$(jq -r '.language // empty' "$HOME/.claude/settings.json" 2>/dev/null || true)"
spec="$(forge_spec_mode "$key")"

# What in the folder keeps OpenSpec from working (forge_openspec_notes), a line for each kind and text with its first
# paths, relative to the folder. Told when a conversation starts, not on a resume or a compaction, which carry it, and
# only to a session the user talks to, never to an agent another session dispatched. It goes right after the first
# line: Claude Code shows only the first 2 KB of a context this long.
openspec_section() {
  local notes base
  case "$source" in startup|clear) ;; *) return 0 ;; esac
  [ -z "${FORGE_REPORT_TO:-}" ] || return 0
  notes="$(forge_openspec_notes "$cwd" "$spec")"
  [ -n "$notes" ] || return 0
  base="$(git -C "$cwd" rev-parse --show-toplevel 2>/dev/null)" || base="$(cd "$cwd" && pwd -P)" || base="$cwd"
  printf '# OpenSpec in this folder\n\nWhat keeps OpenSpec from working here in the spec mode %s. Tell the user once, in your first reply, in plain words, and offer each fix; make one only on a yes (Gates), as /forgerdr:setup does.\n\n' "$spec"
  printf '%s\n' "$notes" | awk -F'\t' -v base="$base/" -v most=3 '
    {
      path = index($2, base) == 1 ? substr($2, length(base) + 1) : $2
      group = $1 FS $3 FS $4
      if (!(group in count)) order[++groups] = group
      if (++count[group] <= most) paths[group] = paths[group] (count[group] > 1 ? ", " : "") "`" path "`"
    }
    END {
      for (i = 1; i <= groups; i++) {
        split(order[i], part, FS)
        rest = count[order[i]] - most
        printf "- **%s** in %s%s: %s. Fix: %s.\n", part[1], paths[order[i]], (rest > 0 ? " and " rest " more" : ""), part[2], part[3]
      }
    }'
  printf '\n'
}

context="$(
printf 'FORGERDR ACTIVE. Memory project key: %s. Spec mode: %s. Reply language: %s.\n\n' "$key" "$spec" "${language:-the language the user writes in}"
openspec_section
for rule in standards communication build memory; do
  cat "$plugin_root/rules/$rule.md"
  printf '\n'
done

# The skills and instructions Claude Code does not load where this session starts (forge_skills_context): those of a
# workspace, above the git tree; those of each repository, below a workspace root; those only the main checkout has,
# in a worktree. No apostrophe in a comment here: bash 3.2 reads it as a quote inside this substitution.
forge_skills_context "$cwd"
forge_index_note "$cwd"

if engram_ensure_serve; then
  # The memories kept under the repository own name are folded into its workspace only when the folder itself says it is
  # one (its .claude, CLAUDE.md or AGENTS.md). A repository that joined its folder by an indexing writes under the
  # folder key from then on and leaves what it had where it was: indexing moves nothing.
  forge_joined_only "$cwd" || engram_merge_split_projects "$cwd" "$key"
  [ -n "$session_id" ] && engram_register_session "$session_id" "$key" "$cwd"
  if [ "$source" = compact ]; then
    printf '\n## Memory context after compaction\n\n'
    engram_context "$key"
    printf '\nFirst action after this compaction: mem_session_summary with the content of the compacted summary, then mem_context, then continue the task.\n'
  fi
else
  printf 'engram: binary or server unavailable, memory tools will not work this session.\n'
fi
)"

# The title travels in FORGE_SESSION_TITLE, set by forge-review.sh, forge-session.sh, forge-worktree.sh and the dispatch
# hook in the environment of the claude they start, so a session carries the number of the pull request or work item it was
# opened for.
title="${FORGE_SESSION_TITLE:-}"
case "$source" in startup|resume|fork) ;; *) title="" ;; esac
jq -n --arg context "$context" --arg title "$title" \
  '{hookSpecificOutput: ({hookEventName: "SessionStart", additionalContext: $context} + (if $title == "" then {} else {sessionTitle: $title} end))}'
