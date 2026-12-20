#!/usr/bin/env bash
# Smallest check that fails if hooks/skills.sh breaks: the repository skills a session has in context, read from its
# transcript (loaded, read, kept or attached again by a compaction), and only those: a record that merely mentions a
# skill, a failed read, a compaction quoted in a message or a broken line change nothing. The file is written only when
# the list changes, old ones go when a session starts, and outside herdr nothing is kept.
# Run: bash test/skills.test.sh
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
script="$root/hooks/skills.sh"
sandbox="$(mktemp -d)"
trap 'rm -rf "$sandbox"' EXIT
# shellcheck source=test/fakes.sh
. "$root/test/fakes.sh"
fakes_install "$sandbox"
# A config folder named .claude, so personal skills sit under a .claude/skills folder as they do by default.
export CLAUDE_CONFIG_DIR="$sandbox/config/.claude" FORGE_SKILLS_DIR="$sandbox/skills"

failures=0
expect() {
  if [ "$2" = "$3" ]; then printf 'ok   %s\n' "$1"; else printf 'FAIL %s\n  expected: %s\n  actual:   %s\n' "$1" "$2" "$3"; failures=$((failures + 1)); fi
}
exists() { [ -e "$1" ] && echo true || echo false; }
mtime() { stat -c %Y "$1" 2>/dev/null || stat -f %m "$1"; }
hours_ago() { date -v-"$1"H +%Y%m%d%H%M 2>/dev/null || date -d "-$1 hours" +%Y%m%d%H%M; }

# Transcript records, as Claude Code writes them. A skill loaded by the Skill tool or a /<name> prompt:
loaded() {
  jq -cn --arg dir "$1" --arg uuid "${2:-u0}" '($dir | split("/") | last) as $name
    | {type: "user", isMeta: true, invokedSkill: {name: $name, path: "projectSettings:\($name)"}, uuid: $uuid,
       message: {role: "user", content: [{type: "text", text: "Base directory for this skill: \($dir)\n\n# Skill"}]}}'
}
# The same load as Claude Code before 2.1.346 writes it: a meta message without invokedSkill.
old_loaded() {
  jq -cn --arg dir "$1" '{type: "user", isMeta: true, sourceToolUseID: "toolu_9", uuid: "u5",
    message: {role: "user", content: [{type: "text", text: "Base directory for this skill: \($dir)\n\n# Skill"}]}}'
}
# Claude reading a file with the Read tool, as tool use <id>, and that read failing.
read_file() {
  jq -cn --arg file "$1" --arg id "$2" --arg uuid "${3:-a0}" \
    '{type: "assistant", uuid: $uuid, message: {role: "assistant", content: [{type: "tool_use", id: $id, name: "Read", input: {file_path: $file}}]}}'
}
failed() {
  jq -cn --arg id "$1" '{type: "user", message: {role: "user", content: [{type: "tool_result", tool_use_id: $id, is_error: true, content: "File does not exist."}]}}'
}
said() { jq -cn --arg text "$1" '{type: "user", message: {role: "user", content: $text}}'; }
# A compaction, keeping verbatim the records of the uuids given; then the skills it keeps, and a file it attaches again.
compacted() {
  jq -cn '{type: "system", subtype: "compact_boundary", uuid: "b0", compactMetadata: ({trigger: "auto"}
    + if $ARGS.positional == [] then {} else {preservedMessages: {anchorUuid: $ARGS.positional[0], uuids: $ARGS.positional}} end)}' \
    --args -- "$@"
}
kept() {
  jq -cn '{type: "attachment", attachment: {type: "invoked_skills", skills: [$ARGS.positional[] | (split("/") | last) as $name
    | {name: $name, path: "projectSettings:\($name)", content: "Base directory for this skill: \(.)\n\n# Skill"}]}}' --args -- "$@"
}
attached() { jq -cn --arg file "$1" '{type: "attachment", attachment: {type: "file", filename: $file, content: {type: "text"}}}'; }

transcript="$sandbox/transcript.jsonl"
state="$FORGE_SKILLS_DIR/t7.json"
noise=0
# Runs the hook on a transcript (the one above by default) as session $SESSION (s1) in herdr terminal $T (t7) does on
# $EVENT (PostToolUse), started by $SOURCE (none). A status other than 0, or anything it prints, is noise.
run() {
  local out
  out="$(jq -cn --arg t "${1:-$transcript}" --arg s "${SESSION:-s1}" --arg e "${EVENT:-PostToolUse}" --arg source "${SOURCE:-}" \
    '{transcript_path: $t, session_id: $s, hook_event_name: $e} + if $source == "" then {} else {source: $source} end' |
    HC_TERMINAL_ID="${T-t7}" bash "$script")" || noise=$((noise + 1))
  [ -z "$out" ] || noise=$((noise + 1))
}
# Run in the background, its noise is counted apart and comes back through a file.
run_apart() {
  local noise=0
  run
  printf '%s' "$noise" > "$sandbox/apart-noise"
}
# The names of the skills the hook keeps for the transcript, and their repositories.
names() { run; jq -c '[.skills[].name]' "$state" 2>/dev/null || echo 'no file'; }
repos() { run; jq -c '[.skills[].repo]' "$state" 2>/dev/null || echo 'no file'; }

shop="$sandbox/work/shop"
deploy="$shop/.claude/skills/deploy" release="$shop/.claude/skills/release"

loaded "$deploy" > "$transcript"
run
expect "a repository skill loaded by the Skill tool or a /command is kept, with its repository and folder" \
  "{\"session\":\"s1\",\"skills\":[{\"name\":\"deploy\",\"repo\":\"shop\",\"path\":\"$deploy\"}]}" "$(cat "$state" 2>/dev/null)"
expect "in a folder only its owner can read" 700 "$(stat -c %a "$FORGE_SKILLS_DIR" 2>/dev/null || stat -f %Lp "$FORGE_SKILLS_DIR")"

{ loaded "$CLAUDE_CONFIG_DIR/plugins/cache/acme/tools/1.0.0/skills/lint"; loaded "$CLAUDE_CONFIG_DIR/skills/notes"; } > "$transcript"
expect "a plugin's skill or a personal one is not a repository's" '[]' "$(names)"
loaded "$sandbox/home/.claude/skills/notes" > "$transcript"
expect "the config folder is ~/.claude when CLAUDE_CONFIG_DIR is not set" '[]' "$(CLAUDE_CONFIG_DIR='' HOME="$sandbox/home" names)"

old_loaded "$deploy" > "$transcript"
expect "so is one an older Claude Code loaded, which it does not mark as a skill" '["deploy"]' "$(names)"
{ old_loaded "$deploy"; loaded "$deploy"; } > "$transcript"
expect "and it counts once with the same load marked" '["deploy"]' "$(names)"
said "Base directory for this skill: $deploy" > "$transcript"
expect "a prompt that only reads like one is not a load" '[]' "$(names)"

read_file "$deploy/SKILL.md" toolu_1 > "$transcript"
expect "a skill Claude reads with the Read tool is loaded too" '["deploy"]' "$(names)"
failed toolu_1 >> "$transcript"
expect "unless the read failed" '[]' "$(names)"

jq -cn --arg dir "$deploy" '{type: "user", message: {role: "user",
  content: [{type: "tool_result", tool_use_id: "toolu_2", content: "\($dir)/SKILL.md:1:---\n\($dir)/SKILL.md:2:name: deploy"}]}}' > "$transcript"
expect "a search result naming a skill's file is not a load" '[]' "$(names)"
jq -cn --arg dir "$deploy" '{type: "api-request-blob", sessionId: "s1", hash: "0df5",
  message: {role: "user", content: [{type: "text", text: "Base directory for this skill: \($dir)\n\n# Skill"}]}}' > "$transcript"
expect "nor a request Claude Code keeps aside with a skill's text in it" '[]' "$(names)"
jq -cn --arg dir "$deploy" '{type: "attachment", attachment: {type: "skill_mention", skillName: "deploy", path: $dir}}' > "$transcript"
expect "nor a skill mentioned in a prompt" '[]' "$(names)"

{ loaded "$deploy"; compacted; kept "$deploy"; } > "$transcript"
expect "a skill a compaction keeps stays" '["deploy"]' "$(names)"
{ loaded "$deploy"; loaded "$release"; compacted; kept "$release"; } > "$transcript"
expect "one it drops goes" '["release"]' "$(names)"
{ loaded "$deploy"; compacted; } > "$transcript"
expect "and all go when it keeps none" '[]' "$(names)"
{ old_loaded "$deploy"; compacted; kept "$release"; } > "$transcript"
expect "an older Claude Code's load goes too when the compaction drops it" '["release"]' "$(names)"
{
  loaded "$deploy"
  compacted
  jq -cn --arg dir "$release" '{type: "attachment", attachment: {type: "invoked_skills", skills: [
    {name: "notes", path: "projectSettings:notes", content: ""},
    {name: "release", path: "projectSettings:release", content: "Base directory for this skill: \($dir)\n\n# Skill"}]}}'
} > "$transcript"
expect "a kept skill with no text does not hide the ones after it" '["release"]' "$(names)"
{ loaded "$deploy"; compacted; kept "$deploy"; compacted; } > "$transcript"
expect "only the last compaction counts" '[]' "$(names)"
{ loaded "$release" u1; read_file "$deploy/SKILL.md" toolu_3 a1; said "next"; compacted u9 a1; } > "$transcript"
expect "a partial compaction keeps the loads among the records it keeps verbatim, and only those" '["deploy"]' "$(names)"
{ loaded "$deploy"; compacted; attached "$deploy/SKILL.md"; } > "$transcript"
expect "a skill's file a compaction attaches again is loaded" '["deploy"]' "$(names)"
{ loaded "$deploy"; compacted; jq -cn --arg file "$deploy/SKILL.md" '{type: "attachment", attachment: {type: "compact_file_reference", filename: $file}}'; } > "$transcript"
expect "a reference to it without its content is not" '[]' "$(names)"
{ loaded "$deploy"; said 'the log has {"type":"system","subtype":"compact_boundary"} in it'; } > "$transcript"
expect "a compaction quoted in a message is not one" '["deploy"]' "$(names)"

{ loaded "$deploy"; read_file "$deploy/SKILL.md" toolu_4; loaded "$deploy"; } > "$transcript"
expect "a skill loaded twice counts once" '["deploy"]' "$(names)"
{ loaded "$sandbox/work/blog/.claude/skills/deploy"; loaded "$deploy"; } > "$transcript"
expect "the same name in two repositories counts twice, in load order" '["blog","shop"]' "$(repos)"

# A worktree's skills are its main repository's, whatever its folder is called; git may write the worktree's gitdir
# absolute or relative to it.
# A submodule moved after it was added keeps its module's name under .git/modules.
mkdir -p "$shop/.git/modules/ui" "$sandbox/worktrees/shop/feature-x" "$shop/.claude/worktrees/fix-y" "$shop/vendor/ui-kit"
printf 'gitdir: %s/.git/worktrees/feature-x\n' "$shop" > "$sandbox/worktrees/shop/feature-x/.git"
printf 'gitdir: ../../../.git/worktrees/fix-y\n' > "$shop/.claude/worktrees/fix-y/.git"
printf 'gitdir: ../../.git/modules/ui\n' > "$shop/vendor/ui-kit/.git"
loaded "$deploy" > "$transcript"
expect "a main clone's skill is its repository's" '["shop"]' "$(repos)"
loaded "$sandbox/worktrees/shop/feature-x/.claude/skills/deploy" > "$transcript"
expect "a worktree's is its main repository's" '["shop"]' "$(repos)"
loaded "$shop/.claude/worktrees/fix-y/.claude/skills/deploy" > "$transcript"
expect "also when its gitdir is relative" '["shop"]' "$(repos)"
loaded "$sandbox/work/.claude/skills/deploy" > "$transcript"
expect "a folder outside git keeps its own name" '["work"]' "$(repos)"
loaded "$shop/vendor/ui-kit/.claude/skills/deploy" > "$transcript"
expect "and so does a submodule" '["ui-kit"]' "$(repos)"

{
  printf '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Read","input":{"file_path":"%s/SKILL\n' "$release"
  printf '["%s/SKILL.md"]\n' "$release"
  loaded "$deploy"
} > "$transcript"
expect "a broken line does not stop the rest" '["deploy"]' "$(names)"

said "hello" > "$sandbox/cleared.jsonl"
SESSION=s2 run "$sandbox/cleared.jsonl"
expect "a new session (a /clear) starts with none" '{"session":"s2","skills":[]}' "$(cat "$state")"
touch -t 202001010000 "$state"
before="$(mtime "$state")"
SESSION=s2 run "$sandbox/cleared.jsonl"
expect "a list that did not change leaves the file untouched" "$before" "$(mtime "$state")"
run "$sandbox/gone.jsonl"
expect "after a tool or a turn, a transcript that is not there leaves the file as it was" \
  "{\"session\":\"s2\",\"skills\":[]} $before" "$(cat "$state") $(mtime "$state")"
loaded "$deploy" > "$transcript"
run
SESSION=s3 EVENT=SessionStart run "$sandbox/gone.jsonl"
expect "a session starting before its transcript exists starts with none" '{"session":"s3","skills":[]}' "$(cat "$state")"

loaded "$deploy" > "$transcript"
run
mkdir "$state.lock"
FORGE_READY_TRIES=200 run_apart &
waiting=$!
sleep 0.5
loaded "$release" >> "$transcript"
rmdir "$state.lock"
wait "$waiting"
noise=$((noise + $(cat "$sandbox/apart-noise")))
expect "a run waits for the one before it in the same terminal, then reads the transcript as it is by then" \
  '["deploy","release"]' "$(jq -c '[.skills[].name]' "$state")"

# Claude Code writes a compaction's records after the session's SessionStart hooks have started.
{ loaded "$deploy"; loaded "$release"; } > "$transcript"
run
started=$SECONDS
FORGE_COMPACT_TRIES=40 SOURCE=compact EVENT=SessionStart run_apart &
waiting=$!
# Long enough for the run to have started on a busy machine, well under the bound below.
sleep 1.5
{ compacted; kept "$release"; } >> "$transcript"
wait "$waiting"
noise=$((noise + $(cat "$sandbox/apart-noise")))
expect "a compaction's run waits for its records, and keeps what the compaction kept" '["release"]' \
  "$(jq -c '[.skills[].name]' "$state")"
expect "as soon as they come" true "$([ $((SECONDS - started)) -lt 5 ] && echo true || echo false)"
loaded "$deploy" > "$transcript"
expect "if they never come, it keeps what the transcript says" '["deploy"]' \
  "$(FORGE_COMPACT_TRIES=2 SOURCE=compact EVENT=SessionStart names)"
started=$SECONDS
for source in startup resume clear; do FORGE_COMPACT_TRIES=40 SOURCE=$source EVENT=SessionStart run; done
expect "a session started, resumed or cleared waits for nothing" true "$([ $((SECONDS - started)) -lt 5 ] && echo true || echo false)"

mkdir "$sandbox/broken"
cat > "$sandbox/broken/jq" <<SH
#!/usr/bin/env bash
[ "\$1" != -nRc ] || { echo 'jq: error (at $transcript:3): boom' >&2; exit 5; }
exec "$(command -v jq)" "\$@"
SH
chmod +x "$sandbox/broken/jq"
before="$(cat "$state")"
loaded "$deploy" > "$transcript"
PATH="$sandbox/broken:$PATH" run 2> "$sandbox/stderr"
expect "a computation that fails says why, and leaves the file" "forgerdr: boom $before" "$(cat "$sandbox/stderr") $(cat "$state")"

FORGE_SKILLS_DIR='' XDG_STATE_HOME="$sandbox/state" run
expect "the files are kept in forgerdr's state folder by default" true "$(exists "$sandbox/state/forgerdr/skills/t7.json")"

loaded "$deploy" > "$transcript"
T='' FORGE_SKILLS_DIR="$sandbox/quiet" run
expect "outside herdr nothing is kept" false "$(exists "$sandbox/quiet")"
CLAUDE_CODE_ENTRYPOINT=sdk-cli FORGE_SKILLS_DIR="$sandbox/quiet" run
expect "nor for a claude -p run in a herdr terminal" false "$(exists "$sandbox/quiet")"
T=a/b FORGE_SKILLS_DIR="$sandbox/quiet" run
expect "nor for a terminal id that is not one" false "$(exists "$sandbox/quiet")"

printf '{}\n' > "$FORGE_SKILLS_DIR/t3.json"
printf '{}\n' > "$FORGE_SKILLS_DIR/t4.json"
touch -t "$(hours_ago 25)" "$FORGE_SKILLS_DIR/t3.json"
touch -t "$(hours_ago 23)" "$FORGE_SKILLS_DIR/t4.json"
# What a run killed mid-way leaves: its temporary file and its lock.
printf '{}\n' > "$FORGE_SKILLS_DIR/t5.json.Ab12Cd"
mkdir "$FORGE_SKILLS_DIR/t6.json.lock"
touch -t "$(hours_ago 25)" "$FORGE_SKILLS_DIR/t5.json.Ab12Cd" "$FORGE_SKILLS_DIR/t6.json.lock"
EVENT=SessionStart run
expect "a session starting clears what terminals left over a day ago, and keeps the rest" 'false true' \
  "$(exists "$FORGE_SKILLS_DIR/t3.json") $(exists "$FORGE_SKILLS_DIR/t4.json")"
expect "and what a run killed mid-way left a day ago" 'false false' \
  "$(exists "$FORGE_SKILLS_DIR/t5.json.Ab12Cd") $(exists "$FORGE_SKILLS_DIR/t6.json.lock")"

expect "no temporary file is left behind" '' "$(find "$FORGE_SKILLS_DIR" -type f ! -name '*.json')"
expect "the hook printed nothing and exited 0 every time" 0 "$noise"

[ "$failures" -eq 0 ] || { printf '%s failure(s)\n' "$failures"; exit 1; }
printf 'all good\n'
