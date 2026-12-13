#!/usr/bin/env bash
# Smallest check that fails if the comment rule drifts. Run: bash test/comments.test.sh
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
failures=0
expect() {
  if [ "$2" = "$3" ]; then printf 'ok   %s\n' "$1"; else printf 'FAIL %s\n  expected: %s\n  actual:   %s\n' "$1" "$2" "$3"; failures=$((failures + 1)); fi
}
phrase="comments only where the standards' comment rule allows them, and none the diff left stale"
expect "the standards keep the comment rule" 1 "$(grep -c '^- \*\*Comments only where they are needed, and always current\.\*\*' "$root/rules/standards.md")"
expect "the reviewer names it" 1 "$(grep -cF "$phrase" "$root/agents/reviewer.md")"
expect "review-other names it" 1 "$(grep -cF "$phrase" "$root/skills/review-other/SKILL.md")"
own="$(cd "$root" && grep -rniE 'no comments in|comments only where they add|avoid comments unless' agents skills | cut -d: -f1,2 | tr '\n' ' ' || true)"
expect "no agent or skill keeps a comment rule of its own" "" "$own"

hook="$root/hooks/comment-check.sh"
sandbox="$(mktemp -d)"
trap 'rm -rf "$sandbox"' EXIT
# From inside the sandbox with relative names, so the expected lines do not depend on where mktemp put it.
check() { (cd "$sandbox" && bash "$hook" --all "$@"); }

printf '%s\n' 'const path = "x";' '// read the file' 'const text = readFile(path);' > "$sandbox/a.js"
expect "a comment that repeats the code below" "a.js:2: repeats the code below: read the file" "$(check a.js)"
printf '%s\n' '// read the file' 'const text = readFile(path);' > "$sandbox/a2.js"
expect "the file's leading block is never flagged" "" "$(check a2.js)"
printf '%s\n' '#!/usr/bin/env node' '// run the forge start' 'import { run } from "./forge-start.mjs";' > "$sandbox/sb.mjs"
expect "a shebang does not end the leading block" "" "$(check sb.mjs)"
printf '%s\n' 'let y = 0;' '// const old = compute(x);' 'const x = 1;' > "$sandbox/b.js"
expect "commented-out code" "b.js:2: commented-out code: const old = compute(x);" "$(check b.js)"
printf '%s\n' 'const first = 0;' \
  '/** Reads the file. */' 'export const readFile = (path) => path;' \
  '// eslint-disable-next-line no-console' 'console.log(1);' \
  '// forge: global lock; per-account locks if throughput matters' 'const lock = {};' \
  '// The app keeps 64 folders watched for every mod together.' 'const WATCHED = 24;' \
  '// the last one wins (as git does)' 'const last = 1;' \
  '/**' ' * read the file' ' */' 'const text = readFile(path);' \
  '/// read the file' 'const text = readFile(path);' \
  '// counter' 'let counter = 0;' > "$sandbox/c.js"
expect "doc comments, directives, forge marks, one-word comments and comments that say why are left alone" "" "$(check c.js)"
printf '%s\n' '#!/usr/bin/env bash' '# Usage: d.sh run' '#   d.sh run <thing>' 'set -euo pipefail' '' \
  '# install the plugin' 'install_plugin forgerdr' '# shellcheck disable=SC2016' 'shellcheck --disable=SC2016 d.sh' > "$sandbox/d.sh"
expect "shell: the header and directives left alone" "d.sh:6: repeats the code below: install the plugin" "$(check d.sh)"
printf '%s\n' 'local path = "x"' '-- open the file' 'local file = open_file(path)' '--- open the file' 'local file = open_file(path)' > "$sandbox/e.lua"
expect "lua comments" "e.lua:2: repeats the code below: open the file" "$(check e.lua)"
printf '%s\n' 'const x = 0;' "// the session's main thread (the one the user sees);" 'const thread = 1;' > "$sandbox/l.js"
expect "prose with a parenthesis that goes on to the next line is not code" "" "$(check l.js)"
printf '%s\n' 'const x = 0;' '// if (ready) {' 'go();' '// for (const a of b) {' 'go();' > "$sandbox/m.js"
expect "a commented-out control statement" "m.js:2: commented-out code: if (ready) {
m.js:4: commented-out code: for (const a of b) {" "$(check m.js)"
printf '%s\n' 'items = []' '# compute the total' 'total = compute_total(items)' > "$sandbox/f.py"
expect "python comments" "f.py:2: repeats the code below: compute the total" "$(check f.py)"
printf '%s\n' 'items = []' '# register(firstArgument, secondArgument, thirdArgument, fourthArgument, fifthArgument)' > "$sandbox/k.py"
expect "a lone call is commented-out code, cut at 80 characters" "k.py:2: commented-out code: register(firstArgument, secondArgument, thirdArgument, fourthArgument, fifthArgu" "$(check k.py)"
printf '%s\n' 'body { margin: 0; }' '/* button color */' '.button { color: red; }' > "$sandbox/g.css"
expect "css comments" "g.css:2: repeats the code below: button color" "$(check g.css)"
printf '%s\n' 'Intro.' '<!-- read the file -->' 'readFile' > "$sandbox/h.md"
printf '%s\n' '{ "read": "the file" }' > "$sandbox/i.json"
expect "other languages ignored" "" "$(check h.md i.json)"
printf 'x = 1;\n// read the file\0\nconst text = readFile(path);\n' > "$sandbox/bin.js"
expect "a binary file is skipped" "" "$(check bin.js)"
expect "a missing file is skipped" "" "$(check nope.js 2>&1)"
expect "candidates still exit 0" 0 "$(check a.js b.js >/dev/null; printf '%s' "$?")"
expect "several files, in order" "a.js:2: repeats the code below: read the file
b.js:2: commented-out code: const old = compute(x);" "$(check a.js c.js b.js)"

printf '%s\n' 'let loading = false;' '// set isLoading to true' 'setIsLoading(true);' > "$sandbox/n.js"
expect "the comment's words split on camelCase like the code's" "n.js:2: repeats the code below: set isLoading to true" "$(check n.js)"
printf '%s\n' 'items = []' '# total = compute_total(items)' '# count += 1' 'print(items)' > "$sandbox/o.py"
expect "a commented-out assignment where lines end without a semicolon" "o.py:2: commented-out code: total = compute_total(items)
o.py:3: commented-out code: count += 1" "$(check o.py)"
printf '%s\n' 'let x = 0;' '// call readFile on the path' 'const t = readFile(path);' > "$sandbox/call.js"
expect "a verb that only says the line calls something is no word of its own" "call.js:2: repeats the code below: call readFile on the path" "$(check call.js)"
printf '%s\n' 'items = []' '# Writes the labels as' '# key=value words.' 'run()' \
  '# The profile keeps its settings;' '# manifest=no leaves the file out of it.' 'run()' \
  '# total = a + b' 'run()' > "$sandbox/prose.py"
expect "prose after a name=value is no assignment, an expression is" "prose.py:8: commented-out code: total = a + b" "$(check prose.py)"
printf 'x = 1;\n// read the file \xff\nconst text = readFile(path);\n' > "$sandbox/bad.js"
expect "a file that is not UTF-8 is skipped" "" "$(check bad.js)"
printf '%s\n' 'const x = 0;' '// if the token expired we refresh it;' 'refresh();' > "$sandbox/p.js"
expect "prose that starts with a keyword is not code" "" "$(check p.js)"
printf '%s\n' 'const path = "x";' '// read the file' '' 'const text = readFile(path);' '// const old = compute(x);' '' 'const y = 1;' > "$sandbox/q.js"
expect "a blank line parts a comment from the code below, commented-out code still counts" "q.js:5: commented-out code: const old = compute(x);" "$(check q.js)"
printf '%s\n' 'select 1;' '--- select the rows' 'select * from rows;' > "$sandbox/r.sql"
expect "--- is a plain comment in sql" "r.sql:2: repeats the code below: select the rows" "$(check r.sql)"
printf '%s\n' 'package client' '' '// Client is a client.' 'type Client struct{}' '// new client' 'func NewClient() *Client { return &Client{} }' > "$sandbox/s.go"
expect "a go doc comment that starts with the name it declares is left alone" "s.go:5: repeats the code below: new client" "$(check s.go)"
printf '%s\n' 'fn main() {}' '//! read the file' 'let text = read_file(path);' > "$sandbox/t.rs"
expect "//! doc comments are left alone" "" "$(check t.rs)"
printf '%s\n' 'const x = 0;' '// await save(record);' 'done();' > "$sandbox/u.js"
expect "a call is code even with no = in it" "u.js:2: commented-out code: await save(record);" "$(check u.js)"
# Each directive's next line names the directive's own words, so only the exemption keeps it from repeating the code.
printf '%s\n' 'const x = 0;' \
  '// eslint-disable-next-line no-console' 'eslintDisableNextLine(console);' \
  '// biome-ignore lint: noisy' 'biomeIgnoreLint(noisy);' \
  '// @ts-expect-error wrong type' 'expectErrorWrongType();' \
  '// prettier-ignore' 'prettierIgnore();' \
  '// SPDX-License-Identifier: MIT' 'spdxLicenseIdentifier(mit);' \
  '// Copyright the authors' 'copyrightAuthors();' \
  '// forge: one lock' 'forgeLock();' > "$sandbox/v.js"
printf '%s\n' 'import os' '# noqa: unused import' 'import noqa_unused' > "$sandbox/w.py"
expect "every directive is left alone" "" "$(check v.js w.py)"
expect "without --all it prints the usage" "Usage: comment-check.sh --all <file>..." "$(bash "$hook" a.js 2>&1 >/dev/null)"
expect "without --all it exits 2" 2 "$(bash "$hook" a.js 2>/dev/null; printf '%s' "$?")"
[ "$failures" -eq 0 ] || exit 1
