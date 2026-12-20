#!/usr/bin/env bash
# Keeps the repository skills a Claude session in a herdr terminal (HC_TERMINAL_ID) has in its context, for the chip in
# the terminal's pane header, in <forge_skills_dir>/<terminal>.json:
#   {"session":"<id>","skills":[{"name":"<skill>","repo":"<repository>","path":"<skill folder>"}]}
# the skill being its folder's name and the repository the name of the folder holding its .claude, or for a git worktree
# the name of its main repository's folder (from the worktree's .git file, without running git). Read from the
# session's transcript from its last compaction on, since a compaction drops what it does not keep, plus the records
# that compaction kept verbatim (the whole transcript without one): a skill loaded by the Skill tool or a /<name>
# prompt, kept by the compaction, its SKILL.md read with the Read tool (unless the read failed) or attached again after
# the compaction. A repository skill sits in a .claude/skills folder outside the Claude config folder, which holds the
# personal and plugin skills. A session with no transcript yet (Claude Code writes it at the first prompt) starts with
# none. Never prints: Claude Code reads a hook's output.
# shellcheck source-path=SCRIPTDIR/..
set -uo pipefail

plugin_root="${CLAUDE_PLUGIN_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
# shellcheck source=bin/forge-lib.sh
. "$plugin_root/bin/forge-lib.sh"

forge_attended || exit 0
[[ "$HC_TERMINAL_ID" =~ ^[A-Za-z0-9_-]+$ ]] || exit 0

input="$(cat)"
field() { jq -r --arg name "$1" '.[$name] | strings' <<<"$input" 2>/dev/null; }
dir="$(forge_skills_dir)"
file="$dir/$HC_TERMINAL_ID.json"
config="${CLAUDE_CONFIG_DIR:-$HOME/.claude}"
event="$(field hook_event_name)"
transcript="$(field transcript_path)"

[ -d "$dir" ] || { mkdir -p "$dir" && chmod 700 "$dir"; } 2>/dev/null || exit 0
# A day old: a terminal's file, or the temporary file and the lock of a run killed mid-way.
# forge: the age is the list's last change, not the session's last activity, so a session whose list stays the same
# for a day loses its file until its next tool or turn; touch it on every run if that flicker matters.
# Quiet: two sessions starting at once may race to delete the same files.
[ "$event" != SessionStart ] || find "$dir" -name '*.json*' -mmin +1440 -delete 2>/dev/null
if [ ! -e "$transcript" ] && [ "$event" = SessionStart ]; then
  transcript=/dev/null
elif [ ! -f "$transcript" ] || [ ! -r "$transcript" ]; then
  exit 0
fi
# Claude Code writes a compaction's records (its boundary, the skills and files it keeps) after the SessionStart hooks
# have started, so a run for a compaction waits for the boundary in what is written after it starts, outside the lock.
# forge: up to FORGE_COMPACT_TRIES quarter seconds (20 s, within the hook's timeout); records later than that are read
# at the next tool or turn, and a compaction already written when the run starts is read right only after the wait.
if [ "$event" = SessionStart ] && [ "$(field source)" = compact ] && [ -f "$transcript" ]; then
  size="$(wc -c < "$transcript")"
  for _ in $(seq 1 "${FORGE_COMPACT_TRIES:-80}"); do
    grep -qF compact_boundary < <(tail -c +"$((size + 1))" "$transcript") && break
    sleep 0.25
  done
fi

# A jq run that failed: drops the file it wrote and says why. Arguments: the file, jq's error.
jq_failed() {
  rm -f "$1"
  printf 'forgerdr: %s\n' "${2#jq: error (at *): }" >&2
}

# The name of a worktree's main repository: the folder whose .git/worktrees/ the worktree's .git file points into
# (gitdir:, absolute or relative to the worktree). Nothing for a main clone, a folder outside git or a submodule.
main_repository() {
  local line="" main
  [ -f "$1/.git" ] || return 0
  IFS= read -r line 2>/dev/null < "$1/.git"
  case "$line" in "gitdir: "*/.git/worktrees/*) ;; *) return 0 ;; esac
  line="${line#gitdir: }"
  main="$(CDPATH='' cd "$1" 2>/dev/null && CDPATH='' cd "${line%/.git/worktrees/*}" 2>/dev/null && pwd)" &&
    printf '%s' "${main##*/}"
}

# Runs under the file's lock: runs of the same terminal go one after another, so the last one reads the newest
# transcript.
keep() {
  local tmp error found holder repo pairs=()
  tmp="$(mktemp "$file.XXXXXX")" || return 0
  # Only lines with one of these words are parsed: every record a skill can come from has one, and the parse decides,
  # since other records quote them too. Matched in jq, which reads a long transcript three times faster than macOS's
  # grep.
  error="$(jq -nRc --arg config "${config%/}/" --arg session "$(field session_id)" '
    def skill_dir: capture("^Base directory for this skill: (?<dir>[^\n]+)").dir;
    def skill_file_dir: select(test("/\\.claude/skills/[^/]+/SKILL\\.md$")) | sub("/SKILL\\.md$"; "");
    [inputs
      | select(contains("compact_boundary") or contains("invokedSkill") or contains("invoked_skills")
          or contains("/.claude/skills/") or contains("\"is_error\":true"))
      | fromjson? | objects]
    | [.[] | (.message.content[] | objects | select(.type == "tool_result" and .is_error == true) | .tool_use_id | strings)?]
      as $failed
    | (map(.type == "system" and .subtype == "compact_boundary") | rindex(true)) as $boundary
    | if $boundary == null then . else
        ((.[$boundary].compactMetadata.preservedMessages.uuids | arrays)? // []) as $preserved
        | [.[:$boundary][] | select(.uuid as $uuid | $preserved | index([$uuid]))] + .[$boundary + 1:]
      end
    | [.[] | (
        # A load: Claude Code before 2.1.346 marks it only as a meta message, without invokedSkill.
        if .type == "user" and (.isMeta == true or (.invokedSkill | type) == "object") then
          first(.message.content | if type == "string" then . else .[] | objects | select(.type == "text") | .text end)
          | strings | skill_dir
        elif .type == "attachment" and .attachment.type == "invoked_skills" then
          .attachment.skills[] | objects | .content | strings | skill_dir
        elif .type == "attachment" and .attachment.type == "file" then .attachment.filename | strings | skill_file_dir
        elif .type == "assistant" then
          .message.content[] | objects
          | select(.type == "tool_use" and .name == "Read" and (.id as $id | $failed | index([$id]) | not))
          | .input.file_path | strings | skill_file_dir
        else empty end)?]
    | map(select(contains("/.claude/skills/") and (startswith($config) | not)))
    | reduce .[] as $skill ([]; if index([$skill]) then . else . + [$skill] end)
    | {session: $session, skills: map({name: (split("/") | last), holder: split("/.claude/skills/")[0], path: .})}
  ' "$transcript" 2>&1 > "$tmp")" || { jq_failed "$tmp" "$error"; return 0; }
  found="$(cat "$tmp")"
  while IFS= read -r holder; do
    repo="$(main_repository "$holder")"
    [ -z "$repo" ] || pairs+=("$holder" "$repo")
  done < <(jq -r '[.skills[].holder] | unique[]' <<<"$found")
  error="$(jq -c '($ARGS.positional | [range(0; length; 2) as $i | {(.[$i]): .[$i + 1]}] | add // {}) as $repos
    | .skills |= map({name, repo: ($repos[.holder] // (.holder | split("/") | last)), path})' \
    --args -- ${pairs[@]+"${pairs[@]}"} <<<"$found" 2>&1 > "$tmp")" || { jq_failed "$tmp" "$error"; return 0; }
  if cmp -s "$tmp" "$file"; then
    rm -f "$tmp"
  else
    mv "$tmp" "$file" || rm -f "$tmp"
  fi
}
forge_locked "$file" keep || true
