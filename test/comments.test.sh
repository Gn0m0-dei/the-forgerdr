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
[ "$failures" -eq 0 ] || exit 1
