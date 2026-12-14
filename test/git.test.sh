#!/usr/bin/env bash
# Smallest check that fails if the Git panel's git breaks: bin/forge-git.sh reads a repository's refs, its graph and a
# commit's diff without touching the index, and runs the closed list of operations the panel offers, each in the folder
# of its checkout.
# Run: bash test/git.test.sh
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
script="$root/bin/forge-git.sh"
sandbox="$(cd "$(mktemp -d)" && pwd -P)"
trap 'rm -rf "$sandbox"' EXIT
export GIT_CONFIG_GLOBAL="$sandbox/gitconfig"
git config --global user.name tester
git config --global user.email tester@example.com
git config --global init.defaultBranch main
git config --global protocol.file.allow always
git config --global advice.detachedHead false
# A worktree removed by the panel goes through bin/forge-worktree-remove.sh: no herdr app here, and its state in the
# sandbox.
export FORGE_HERDR_APP=false XDG_STATE_HOME="$sandbox/state"

failures=0
expect() {
  if [ "$2" = "$3" ]; then printf 'ok   %s\n' "$1"; else printf 'FAIL %s\n  expected: %s\n  actual:   %s\n' "$1" "$2" "$3"; failures=$((failures + 1)); fi
}
status_of() { local status=0; "$@" >/dev/null 2>&1 || status=$?; echo "$status"; }
git_() { bash "$script" "$@"; }
op() { bash "$script" run "$@" >/dev/null 2>&1; }
quiet() { "$@" >/dev/null 2>&1; }
exists() { if [ -e "$1" ]; then echo yes; else echo no; fi; }
commit() { printf '%s\n' "$1" >> "${2:-notes.txt}"; git add -A; git commit -qm "$1"; }

origin="$sandbox/origin.git"
git init -q --bare "$origin"
repo="$sandbox/api"
git clone -q "$origin" "$repo" 2>/dev/null
cd "$repo"
commit first
first_sha="$(git rev-parse HEAD)"
git push -q origin main
git switch -q -c feature/login
commit login login.txt
git push -q -u origin feature/login
git switch -q main
git merge -q --no-ff -m "merge login" feature/login
merge_sha="$(git rev-parse HEAD)"
git switch -q -c shipped
commit shipped shipped.txt
git switch -q main
git merge -q --ff-only shipped
git push -q origin main
git branch -q --set-upstream-to=origin/main main
# Someone else pushes two commits; main here makes one of its own.
other="$sandbox/other"
git clone -q "$origin" "$other" 2>/dev/null
(cd "$other" && commit theirs-1 theirs.txt && commit theirs-2 theirs.txt && git push -q origin main)
git fetch -q origin
commit "$(printf 'odd\037subject')"
git branch -q topic "$first_sha"
topic="$sandbox/api-topic"
git worktree add -q "$topic" topic
printf 'stashed\n' >> notes.txt
git stash -q
stash_sha="$(git rev-parse refs/stash)"
lone="$sandbox/lone"
git init -q "$lone"
(cd "$lone" && commit only)
cp .git/index "$sandbox/index.before"

refs="$(git_ refs "$repo")"
expect "refs names the base" main "$(jq -r '.base' <<<"$refs")"
expect "and the local branches, sorted" "feature/login main shipped topic" "$(jq -r '.local|map(.name)|join(" ")' <<<"$refs")"
expect "a branch open in a worktree says where" "$topic" "$(jq -r '.local[]|select(.name=="topic").worktree' <<<"$refs")"
expect "a branch open nowhere has no worktree" null "$(jq -r '.local[]|select(.name=="shipped").worktree' <<<"$refs")"
expect "ahead and behind its upstream" "1 2" "$(jq -r '.local[]|select(.name=="main")|"\(.ahead) \(.behind)"' <<<"$refs")"
expect "its upstream named" origin/main "$(jq -r '.local[]|select(.name=="main").upstream' <<<"$refs")"
expect "a branch with no upstream has none" null "$(jq -r '.local[]|select(.name=="topic").upstream' <<<"$refs")"
expect "a branch merged into the base and open nowhere is merged" true "$(jq -r '.local[]|select(.name=="shipped").merged' <<<"$refs")"
expect "the base itself is not" false "$(jq -r '.local[]|select(.name=="main").merged' <<<"$refs")"
expect "nor a branch open in a worktree" false "$(jq -r '.local[]|select(.name=="topic").merged' <<<"$refs")"
expect "though the base holds it, open or not" "true true" "$(jq -r '[.local[]|select(.name=="topic" or .name=="shipped").held]|join(" ")' <<<"$refs")"
expect "the base does not hold itself" false "$(jq -r '.local[]|select(.name=="main").held' <<<"$refs")"
expect "origin's branches, without its HEAD" "origin/feature/login origin/main" "$(jq -r '.remote|map(.name)|join(" ")' <<<"$refs")"
expect "a repository with origin says so" true "$(jq -r '.origin' <<<"$refs")"
expect "each checkout's branch" "main topic" "$(jq -r '[.head[]|.branch]|join(" ")' <<<"$refs")"
expect "and what it does: nothing" null "$(jq -r --arg top "$repo" '.head[$top].op' <<<"$refs")"
git worktree add -q --detach "$sandbox/api-detached" "$first_sha"
expect "a detached checkout has no branch, and its commit" "null $first_sha" \
  "$(git_ refs "$repo" | jq -r --arg top "$sandbox/api-detached" '.head[$top] | "\(.branch) \(.sha)"')"
rm -rf "$sandbox/api-detached"
git worktree prune
expect "stashes are listed" "1 stash@{0}" "$(jq -r '"\(.stashes|length) \(.stashes[0].ref)"' <<<"$refs")"
git tag v1 "$first_sha"
expect "tags are listed with their commit" "v1 $first_sha" "$(git_ refs "$repo" | jq -r '.tags[0]|"\(.name) \(.sha)"')"
expect "a repository with no origin says so" false "$(git_ refs "$lone" | jq -r '.origin')"
expect "and its base is main" main "$(git_ refs "$lone" | jq -r '.base')"

graph="$(git_ graph "$repo" 0 500)"
expect "the graph is topo-ordered, newest first" "$(git rev-parse HEAD)" "$(jq -r '.[0].sha' <<<"$graph")"
expect "a merge lists both parents" 2 "$(jq -r --arg sha "$merge_sha" '.[]|select(.sha==$sha).parents|length' <<<"$graph")"
expect "a root lists none" 0 "$(jq -r --arg sha "$first_sha" '.[]|select(.sha==$sha).parents|length' <<<"$graph")"
expect "author and time come along" "tester true" "$(jq -r '.[0]|"\(.author) \(.at > 0)"' <<<"$graph")"
expect "a subject with a unit separator stays whole" "$(printf 'odd\037subject')" "$(jq -r '.[0].subject' <<<"$graph")"
expect "stashes are not drawn" 0 "$(jq --arg sha "$stash_sha" 'map(select(.sha==$sha))|length' <<<"$graph")"
expect "every branch is drawn, origin's too" 7 "$(jq 'length' <<<"$graph")"
expect "a batch skips and stops" "2 $(jq -r '.[2].sha' <<<"$graph")" "$(git_ graph "$repo" 2 2 | jq -r '"\(length) \(.[0].sha)"')"
expect "past the end, nothing" 0 "$(git_ graph "$repo" 500 10 | jq 'length')"
# A review round's snapshot (refs/forgerdr/rounds), GitHub's pull refs and the like are no branch: not drawn. A
# detached checkout's own commits are.
snapshot="$(git commit-tree -p HEAD -m "forgerdr snapshot" "$(git rev-parse 'HEAD^{tree}')")"
git update-ref refs/forgerdr/rounds/r1 "$snapshot"
git worktree add -q --detach "$sandbox/api-loose" HEAD
(cd "$sandbox/api-loose" && git commit -q --allow-empty -m "loose work")
loose="$(git -C "$sandbox/api-loose" rev-parse HEAD)"
graph="$(git_ graph "$repo" 0 500)"
expect "refs that are no branch, origin's or a tag are not drawn" 0 \
  "$(jq --arg sha "$snapshot" 'map(select(.sha==$sha))|length' <<<"$graph")"
expect "a detached checkout's commits are" 1 "$(jq --arg sha "$loose" 'map(select(.sha==$sha))|length' <<<"$graph")"
rm -rf "$sandbox/api-loose"
git worktree prune
git update-ref -d refs/forgerdr/rounds/r1
expect "an empty repository has no graph" "[]" "$(git init -q "$sandbox/empty" && git_ graph "$sandbox/empty" 0 10)"
git init -q "$sandbox/odd"
(cd "$sandbox/odd" && GIT_AUTHOR_NAME="$(printf 'ev\037il')" commit odd)
expect "an author with a unit separator stays whole, and so does the time" "$(printf 'ev\037il') true" \
  "$(git_ graph "$sandbox/odd" 0 10 | jq -r '.[0]|"\(.author) \(.at > 0)"')"

show="$(git_ show "$repo" "$merge_sha")"
expect "a merge shows what it brought, against its first parent" 'login.txt' \
  "$(grep -E '^diff --git ' <<<"$show" | sed -E 's/^diff --git a\/(.*) b\/.*$/\1/' | tr '\n' ',' | sed 's/,$//')"
expect "a commit shows its lines" '+theirs-1' "$(git_ show "$repo" "$(git rev-parse origin/main~1)" | grep -E '^\+theirs-1$')"
expect "a long diff is cut, saying so" '\ forgerdr: cut at 3 lines' \
  "$(FORGE_GIT_DIFF_MAX=3 git_ show "$repo" "$merge_sha" | tail -n 1)"
expect "an unknown commit is refused" 1 "$(status_of git_ show "$repo" deadbeef)"

expect "reads touch no index" same "$(cmp -s .git/index "$sandbox/index.before" && echo same || echo changed)"
expect "a folder outside git is refused" 1 "$(status_of git_ refs "$sandbox")"
expect "an unknown command is refused" 1 "$(status_of git_ nope)"

ops="$sandbox/ops"
git clone -q "$origin" "$ops" 2>/dev/null
cd "$ops"
expect "an unknown operation is refused" 1 "$(status_of git_ run "$ops" nope)"
expect "an argument that reads as an option is refused" 1 "$(status_of git_ run "$ops" switch --orphan)"
op "$ops" branch fix/x "$first_sha"
expect "branch makes one at a commit, staying where it was" "$first_sha main" \
  "$(git rev-parse fix/x) $(git branch --show-current)"
op "$ops" tag v2 "$first_sha"
expect "tag tags a commit" "$first_sha" "$(git rev-parse 'v2^{commit}')"
op "$ops" switch fix/x
expect "switch changes the checkout's branch" fix/x "$(git branch --show-current)"
op "$ops" switch main
op "$ops" track refs/remotes/origin/feature/login
expect "track makes the local branch that follows origin's" "feature/login origin/feature/login" \
  "$(git branch --show-current) $(git rev-parse --abbrev-ref '@{upstream}')"
git switch -q main
op "$ops" detach "$first_sha"
expect "detach leaves the checkout on no branch, at the commit" " $first_sha" "$(git branch --show-current) $(git rev-parse HEAD)"
git switch -q main
op "$ops" rename feature/login feature/sign-in
expect "rename renames a branch, keeping what it follows" "feature/sign-in origin/feature/login" \
  "$(git branch --list 'feature/*' --format='%(refname:short) %(upstream:short)')"
op "$ops" rename feature/sign-in feature/login
git branch -q --no-track loose "$first_sha"
op "$ops" upstream loose main
expect "upstream sets origin's branch that a branch follows" origin/main "$(git rev-parse --abbrev-ref 'loose@{upstream}')"
expect "only one origin has" 1 "$(status_of git_ run "$ops" upstream loose nope)"
op "$ops" unset-upstream loose
expect "unset-upstream leaves it following none" "" "$(git for-each-ref --format='%(upstream)' refs/heads/loose)"
op "$ops" upstream loose main
op "$ops" fast-forward loose
expect "fast-forward brings a branch open nowhere to origin's" "$(git --git-dir="$origin" rev-parse main)" "$(git rev-parse loose)"
git switch -q -c apart "$first_sha" && commit apart apart.txt && git switch -q main
apart_sha="$(git rev-parse apart)"
op "$ops" upstream apart main
expect "a branch that went its own way is not fast-forwarded" 1 "$(status_of git_ run "$ops" fast-forward apart)"
expect "saying so" 1 "$(git_ run "$ops" fast-forward apart 2>&1 | grep -c 'not a fast-forward')"
expect "and it stays where it was" "$apart_sha" "$(git rev-parse apart)"
expect "a branch open in a checkout is pulled there, not fast-forwarded" 1 "$(status_of git_ run "$ops" fast-forward main)"
expect "nor one that follows nothing on origin" 1 "$(status_of git_ run "$ops" fast-forward fix/x)"
git branch -q -D loose apart

git switch -q -c wip
commit wip wip.txt
git switch -q main
expect "a name that git would read as a forced push is refused" 1 "$(status_of git_ run "$ops" push +wip)"
op "$ops" push wip
expect "push sends a branch and sets its own upstream" "$(git rev-parse wip) origin/wip" \
  "$(git --git-dir="$origin" rev-parse wip) $(git rev-parse --abbrev-ref 'wip@{upstream}')"
seen="$(git rev-parse origin/wip)"
(cd "$other" && git fetch -q && git switch -q wip && commit meanwhile wip.txt && git push -q origin wip)
git switch -q wip
git commit -q --amend -m "wip again"
git switch -q main
expect "push-lease refuses when origin moved since it was seen" 1 "$(status_of git_ run "$ops" push-lease wip "$seen")"
expect "and leaves origin where it was" "$(cd "$other" && git rev-parse wip)" "$(git --git-dir="$origin" rev-parse wip)"
git fetch -q origin
op "$ops" push-lease wip "$(git rev-parse origin/wip)"
expect "push-lease sends when origin is where it was seen" "$(git rev-parse wip)" "$(git --git-dir="$origin" rev-parse wip)"
git switch -q wip && git commit -q --amend -m "wip forced" && git switch -q main
op "$ops" push-force wip
expect "push-force sends whatever origin holds" "$(git rev-parse wip)" "$(git --git-dir="$origin" rev-parse wip)"
op "$ops" delete-remote wip
expect "delete-remote deletes origin's branch" 1 "$(status_of git --git-dir="$origin" rev-parse --verify -q refs/heads/wip)"
git fetch -q --prune origin
expect "a branch whose upstream origin deleted has none" "null 0" \
  "$(git_ refs "$ops" | jq -r '.local[]|select(.name=="wip")|"\(.upstream) \(.ahead)"')"

git branch -q side
git worktree add -q "$sandbox/ops-side" side
expect "delete refuses a branch open in another checkout" 1 "$(status_of git_ run "$ops" delete side)"
expect "saying why, as git does" 1 "$(git_ run "$ops" delete side 2>&1 | grep -c "used by worktree\|checked out")"
echo dirty > "$sandbox/ops-side/dirty.txt"
expect "switch refuses to take a branch from a worktree with uncommitted work" 1 \
  "$(status_of git_ run "$ops" switch side "$sandbox/ops-side")"
expect "which keeps the worktree, and the checkout where it was" "yes main" "$(exists "$sandbox/ops-side") $(git branch --show-current)"
rm "$sandbox/ops-side/dirty.txt"
expect "nor takes a branch from the main checkout" 1 \
  "$(git_ run "$sandbox/ops-side" switch main "$ops" 2>&1 | grep -c 'is the main checkout')"
expect "nor removes the worktree it acts in" 1 \
  "$(git_ run "$sandbox/ops-side" switch side "$sandbox/ops-side" 2>&1 | grep -c 'acts in')"
git branch -q not-side
expect "nor from a worktree that has another branch open" 1 "$(status_of git_ run "$ops" switch not-side "$sandbox/ops-side")"
expect "nor from a folder that is no checkout of it" 1 "$(status_of git_ run "$ops" switch side "$sandbox")"
git branch -q -D not-side
(cd "$sandbox/ops-side" && commit "side moves notes")
echo mine >> notes.txt
expect "nor goes on when local changes here would be overwritten, before its worktree goes" 1 \
  "$(status_of git_ run "$ops" switch side "$sandbox/ops-side")"
expect "so the worktree stays, and the changes" "yes 1" \
  "$(exists "$sandbox/ops-side") $(git status --porcelain notes.txt | wc -l | tr -d ' ')"
git checkout -q -- notes.txt
git rev-parse HEAD > .git/MERGE_HEAD
expect "nor while the checkout acted in is in the middle of a merge" 1 "$(status_of git_ run "$ops" switch side "$sandbox/ops-side")"
expect "which keeps the worktree too" yes "$(exists "$sandbox/ops-side")"
rm .git/MERGE_HEAD
op "$ops" switch side "$sandbox/ops-side"
expect "switch takes a branch from its worktree, which goes first" "no side" "$(exists "$sandbox/ops-side") $(git branch --show-current)"
git switch -q main
git worktree add -q "$sandbox/ops-side" side
(cd "$sandbox/ops-side" && commit "side only" side.txt)
expect "delete refuses a branch git would not delete, before its worktree goes" 1 \
  "$(status_of git_ run "$ops" delete side "$sandbox/ops-side")"
expect "which stays" yes "$(exists "$sandbox/ops-side")"
op "$ops" delete-force side "$sandbox/ops-side"
expect "delete-force removes its worktree first, then the branch" "no 1" \
  "$(exists "$sandbox/ops-side") $(status_of git rev-parse --verify -q refs/heads/side)"
git branch -q merged-side
git worktree add -q "$sandbox/ops-side" merged-side
op "$ops" delete merged-side "$sandbox/ops-side"
expect "and delete one git would delete" "no 1" \
  "$(exists "$sandbox/ops-side") $(status_of git rev-parse --verify -q refs/heads/merged-side)"
git switch -q -c unmerged && commit unmerged unmerged.txt && git switch -q main
expect "delete refuses a branch with commits merged nowhere" 1 "$(status_of git_ run "$ops" delete unmerged)"
op "$ops" delete-force unmerged
expect "delete-force deletes it" 1 "$(status_of git rev-parse --verify -q refs/heads/unmerged)"
git branch -q gone-1 && git branch -q gone-2 && git branch -q stays
# Merged into the base on origin, whatever the checkout is on: git branch -d alone would look at HEAD.
git switch -q -c elsewhere "$first_sha"
op "$ops" clean gone-1 gone-2
expect "clean deletes the branches named, merged into the base, and only them" "stays" \
  "$(git branch --format='%(refname:short)' --list 'gone-*' 'stays' | tr '\n' ' ' | sed 's/ $//')"
# A pull request merged on origin and deleted there: no upstream, the base holds it, HEAD does not.
git branch -q --no-track landed origin/main~1
quiet git_ run "$ops" delete landed || true
expect "delete deletes a branch the base holds, whatever the checkout is on" 1 "$(status_of git rev-parse --verify -q refs/heads/landed)"
git branch -q --no-track landed-too origin/main~1
git worktree add -q "$sandbox/ops-landed" landed-too
quiet git_ run "$ops" delete landed-too "$sandbox/ops-landed" || true
expect "and with the worktree that has it open" "no 1" \
  "$(exists "$sandbox/ops-landed") $(status_of git rev-parse --verify -q refs/heads/landed-too)"
git switch -q main
git switch -q -c not-merged && commit not-merged not-merged.txt && git switch -q main
git branch -q gone-3
expect "clean refuses a branch the base does not hold" 1 "$(status_of git_ run "$ops" clean gone-3 not-merged)"
expect "and deletes none of them" "gone-3 not-merged" \
  "$(git branch --format='%(refname:short)' --list 'gone-3' 'not-merged' | tr '\n' ' ' | sed 's/ $//')"
git branch -q -D gone-3 not-merged elsewhere

# Several branches at once, from a selection of the panel's column: each one at the commit it was shown at.
gone() { status_of git rev-parse --verify -q "refs/heads/$1"; }
on_origin() { status_of git --git-dir="$origin" rev-parse --verify -q "refs/heads/$1"; }
sha_of() { git rev-parse "$1"; }
git branch -q bulk-1
git switch -q -c bulk-2 && commit bulk-2 bulk.txt && git switch -q main
git branch -q bulk-3 && git worktree add -q "$sandbox/ops-bulk-3" bulk-3
git branch -q bulk-4 && bulk_4_shown="$(sha_of bulk-4)"
git switch -q bulk-4 && commit bulk-4-later bulk.txt && git switch -q main
git switch -q -c bulk-5 && commit bulk-5 bulk.txt && git push -q -u origin bulk-5 2>/dev/null && git switch -q main
git branch -q bulk-6 && git worktree add -q "$sandbox/ops-bulk-6" bulk-6 && echo dirty > "$sandbox/ops-bulk-6/dirty.txt"
said="$(git_ run "$ops" delete-branches refs/heads/bulk-1 "$(sha_of bulk-1)" refs/heads/bulk-2 "$(sha_of bulk-2)" \
  refs/heads/bulk-3 "$(sha_of bulk-3)" refs/heads/bulk-4 "$bulk_4_shown" refs/heads/main "$(sha_of main)" \
  refs/heads/bulk-5 "$(sha_of bulk-5)" refs/remotes/origin/bulk-5 "$(sha_of origin/bulk-5)" \
  refs/heads/bulk-6 "$(sha_of bulk-6)" 2>&1 >/dev/null)" || true
expect "delete-branches deletes each branch still at the commit shown, unpushed ones too, by force" "1 1 1" \
  "$(gone bulk-1) $(gone bulk-2) $(gone bulk-5)"
expect "removing first the worktree that has one open" "no 1" "$(exists "$sandbox/ops-bulk-3") $(gone bulk-3)"
expect "and origin's branch named, in the same go" 1 "$(on_origin bulk-5)"
expect "it goes on past those it cannot delete, which stay" "0 0 0 yes" \
  "$(gone bulk-4) $(gone main) $(gone bulk-6) $(exists "$sandbox/ops-bulk-6")"
expect "and says which and why, one a line, after what it did" "3 of 8 not deleted:|bulk-4: changed since it was shown" \
  "$(printf '%s\n' "$said" | sed -n '1p;/bulk-4/p' | sed 's/^\t//' | sed 's/: look again$//' | paste -sd'|' -)"
expect "the branch open in the checkout acted in among them" 1 "$(printf '%s\n' "$said" | grep -c '^	main: ')"
expect "and the one whose worktree has uncommitted work" 1 "$(printf '%s\n' "$said" | grep -c '^	bulk-6: ')"
expect "failing as a whole" 1 "$(status_of git_ run "$ops" delete-branches refs/heads/bulk-4 "$bulk_4_shown")"
rm "$sandbox/ops-bulk-6/dirty.txt"
git switch -q -c bulk-7 && commit bulk-7 bulk.txt && git push -q -u origin bulk-7 2>/dev/null && git switch -q main
bulk_7_seen="$(sha_of origin/bulk-7)"
(cd "$other" && git fetch -q && git switch -q bulk-7 && commit bulk-7-theirs theirs.txt && git push -q origin bulk-7)
said="$(git_ run "$ops" delete-branches refs/remotes/origin/bulk-7 "$bulk_7_seen" 2>&1 >/dev/null)" && deleted=0 ||
  deleted=$?
expect "origin's branch goes only while origin has the commit it was shown at" \
  "1|origin/bulk-7: origin has commits since it was shown: look again" "$deleted|$(printf '%s\n' "$said" | sed -n '2s/^\t//p')"
expect "so another's push since then stays there" 0 "$(on_origin bulk-7)"
op "$ops" delete-branches refs/heads/bulk-4 "$(sha_of bulk-4)" refs/heads/bulk-6 "$(sha_of bulk-6)" \
  refs/heads/bulk-7 "$(sha_of bulk-7)"
expect "and when every one goes, it succeeds" "1 1 1 no" \
  "$(gone bulk-4) $(gone bulk-6) $(gone bulk-7) $(exists "$sandbox/ops-bulk-6")"
git push -q origin main:refs/heads/bulk-8 main:refs/heads/bulk-9 2>/dev/null && git fetch -q origin
bulk_8_seen="$(sha_of origin/bulk-8)"
git --git-dir="$origin" update-ref -d refs/heads/bulk-8
git update-ref refs/heads/-r HEAD
expect "a branch gone already, here or from origin, counts as deleted; one named like an option goes as a name" "0 1 1" \
  "$(status_of git_ run "$ops" delete-branches refs/heads/never "$first_sha" refs/remotes/origin/bulk-8 "$bulk_8_seen" \
    refs/remotes/origin/bulk-9 "$(sha_of origin/bulk-9)" refs/heads/-r "$(sha_of main)") $(on_origin bulk-9) $(gone -r)"
expect "and origin's branch gone already leaves the column too" "1 1" \
  "$(status_of git rev-parse --verify -q refs/remotes/origin/bulk-8) $(status_of git rev-parse --verify -q refs/remotes/origin/bulk-9)"
git worktree add -q -b side "$sandbox/ops-side" main
said="$(git_ run "$sandbox/ops-side" delete-branches refs/heads/main "$(sha_of main)" 2>&1 >/dev/null)" || true
expect "acting in a linked worktree, the main checkout's branch stays, saying so" "0|main: open in the main checkout," \
  "$(gone main)|$(printf '%s\n' "$said" | sed -n '2s/^\t//p' | cut -d' ' -f1-6)"
op "$ops" delete-branches refs/heads/side "$(sha_of side)"
expect "a branch and no commit is refused" 1 "$(status_of git_ run "$ops" delete-branches refs/heads/main)"
expect "so is a ref that is no branch, here or origin's" 1 \
  "$(status_of git_ run "$ops" delete-branches refs/tags/v2 "$first_sha")"
expect "and one that reads as an option" 1 "$(status_of git_ run "$ops" delete-branches --all "$first_sha")"

git switch -q -c push-1 && commit push-1 push.txt
git switch -q -c push-2 && commit push-2 push.txt
git switch -q -c push-3 && commit push-3 push.txt && git push -q -u origin push-3 2>/dev/null
(cd "$other" && git fetch -q && git switch -q push-3 && commit push-3-theirs theirs.txt && git push -q origin push-3)
git commit -q --amend -m "push-3 again"
git switch -q main
said="$(git_ run "$ops" push-branches push-1 push-2 push-3 2>&1 >/dev/null)" && pushed=0 || pushed=$?
expect "push-branches sends every branch it can in one push, each setting its own upstream" \
  "$(sha_of push-1) $(sha_of push-2) origin/push-1 origin/push-2" \
  "$(git --git-dir="$origin" rev-parse push-1 push-2 | tr '\n' ' ')$(git rev-parse --abbrev-ref 'push-1@{upstream}' 'push-2@{upstream}' | tr '\n' ' ' | sed 's/ $//')"
expect "a rejected one stays as origin has it, and fails the whole" "$(cd "$other" && git rev-parse push-3) 1" \
  "$(git --git-dir="$origin" rev-parse push-3) $pushed"
expect "saying which and why, one a line" "1 of 3 not pushed:|push-3: origin has commits it lacks: pull or rebase it first" \
  "$(printf '%s\n' "$said" | sed -n '1p;/push-3/p' | sed 's/^\t//' | paste -sd'|' -)"
expect "a name read as a forced push is refused" 1 "$(status_of git_ run "$ops" push-branches push-1 +push-2)"
op "$ops" push-branches push-1 push-2
expect "and branches origin has already succeed" 0 "$(status_of git_ run "$ops" push-branches push-1 push-2)"
git switch -q -c push-4 && commit push-4 push.txt && git switch -q main
said="$(git_ run "$ops" push-branches push-4 nope 2>&1 >/dev/null)" || true
expect "a branch gone here since it was shown stops none of the others" \
  "$(sha_of push-4)|1 of 2 not pushed:|nope: no such branch here any more" \
  "$(git --git-dir="$origin" rev-parse push-4)|$(printf '%s\n' "$said" | sed 's/^\t//' | paste -sd'|' -)"
git remote set-url origin "$sandbox/nowhere.git"
expect "when origin cannot be reached, each branch says so" "1 1" \
  "$(git_ run "$ops" push-branches push-4 2>&1 | grep -c '^	push-4: .*does not appear to be a git repository') $(
    git_ run "$ops" delete-branches refs/remotes/origin/push-4 "$(sha_of push-4)" 2>&1 |
      grep -c '^	origin/push-4: .*does not appear to be a git repository')"
git remote set-url origin "$origin"
git branch -q -D push-1 push-2 push-3 push-4

(cd "$other" && git switch -q main && commit main-ahead theirs.txt && git push -q origin main)
git fetch -q origin
git branch -q --track pull-1 origin/main && git branch -q -f pull-1 origin/main~1
git branch -q --track pull-2 origin/main && git branch -q -f pull-2 origin/main~1
git worktree add -q "$sandbox/ops-pull-2" pull-2
git branch -q --no-track pull-3 origin/main~1
said="$(git_ run "$ops" pull-branches pull-1 pull-2 pull-3 2>&1 >/dev/null)" && pulled=0 || pulled=$?
expect "pull-branches fast-forwards a branch open nowhere, and pulls one in the worktree that has it open" \
  "$(git rev-parse origin/main) $(git rev-parse origin/main)" "$(sha_of pull-1) $(cd "$sandbox/ops-pull-2" && sha_of HEAD)"
expect "going on past one it cannot pull, which fails the whole" "1 $(git rev-parse origin/main~1)" "$pulled $(sha_of pull-3)"
expect "saying which, one a line" "1 of 3 not pulled:|pull-3: follows no branch of origin" \
  "$(printf '%s\n' "$said" | sed -n '1p;/pull-3/p' | sed 's/^\t//' | paste -sd'|' -)"
op "$ops" pull-branches pull-1 pull-2
expect "and when every one is pulled, it succeeds" 0 "$(status_of git_ run "$ops" pull-branches pull-1 pull-2)"
op "$ops" delete-branches refs/heads/pull-2 "$(sha_of pull-2)"
expect "a branch open in a linked worktree goes with it, the worktree first" "no 1" \
  "$(exists "$sandbox/ops-pull-2") $(gone pull-2)"
git worktree add -q -b pull-4 "$sandbox/ops-pull-4" origin/main~1
git -C "$sandbox/ops-pull-4" branch -q --set-upstream-to=origin/main
(cd "$sandbox/ops-pull-4" && commit mine theirs.txt)
git config pull.rebase false
expect "a pull that stops on conflicts says so" 1 \
  "$(git_ run "$ops" pull-branches pull-4 2>&1 | grep -c '^	pull-4: CONFLICT (.*): Merge conflict in theirs.txt; Automatic merge failed; fix')"
git config --unset pull.rebase
git -C "$sandbox/ops-pull-4" merge --abort
op "$ops" delete-branches refs/heads/pull-4 "$(sha_of pull-4)"
git branch -q -D pull-1 pull-3
git merge -q --ff-only origin/main

git switch -q -c pick
commit picked picked.txt
picked="$(git rev-parse HEAD)"
git switch -q main
op "$ops" cherry-pick "$picked"
expect "cherry-pick brings a commit in" picked "$(git log -1 --format=%s)"
op "$ops" revert HEAD
expect "revert undoes it without an editor" 'Revert "picked"' "$(git log -1 --format=%s)"
op "$ops" reset soft HEAD~1
expect "reset soft keeps the changes staged" "D  picked.txt" "$(git status --porcelain)"
op "$ops" reset hard HEAD
expect "reset hard throws them away" "" "$(git status --porcelain)"
expect "reset takes only soft, mixed or hard" 1 "$(status_of git_ run "$ops" reset keep HEAD)"
git switch -q -c merged-in HEAD~1
commit merged merged.txt
git switch -q main
op "$ops" merge refs/heads/merged-in
expect "a merge's message names the branch as git does, not its full ref" "Merge branch 'merged-in'" \
  "$(git log -1 --format=%s)"
expect "merge brings a branch in without an editor" "merged.txt 2" \
  "$(git diff --name-only 'HEAD^1' HEAD) $(git rev-list --parents -n 1 HEAD | wc -w | awk '{print $1 - 1}')"
(cd "$other" && git switch -q -c theirs-side main && commit side side.txt && git push -q origin theirs-side && git switch -q main)
git fetch -q origin
op "$ops" merge refs/remotes/origin/theirs-side
expect "and origin's branch as git does" "Merge remote-tracking branch 'origin/theirs-side'" "$(git log -1 --format=%s)"

(cd "$other" && git switch -q main && git pull -q && commit later later.txt && git push -q origin main)
git reset -q --hard origin/main
op "$ops" pull
expect "pull brings origin's commits" later "$(git log -1 --format=%s)"

printf 'base\n' > 'a file.txt' && git add -A && git commit -qm "a file"
git switch -q -c mine
printf 'mine\n' > 'a file.txt' && git commit -qam mine
git switch -q main
printf 'theirs\n' > 'a file.txt' && git commit -qam theirs
git switch -q mine
expect "a rebase that conflicts fails" 1 "$(status_of git_ run "$ops" rebase refs/heads/main)"
refs="$(git_ refs "$ops")"
expect "and the checkout says it is rebasing" rebase "$(jq -r --arg top "$ops" '.head[$top].op' <<<"$refs")"
expect "with the file in conflict, spaces and all" '["a file.txt"]' "$(jq -c --arg top "$ops" '.head[$top].conflicts' <<<"$refs")"
op "$ops" theirs 'a file.txt'
expect "in a rebase, theirs is the branch being rebased" mine "$(cat 'a file.txt')"
op "$ops" resolve 'a file.txt'
op "$ops" continue
expect "continue ends the rebase without an editor" "null mine" \
  "$(git_ refs "$ops" | jq -r --arg top "$ops" '.head[$top].op') $(git log -1 --format=%s)"
git switch -q main
before="$(git rev-parse HEAD)"
git switch -q -c other-side "$(git rev-parse HEAD~1)"
printf 'other\n' > 'a file.txt' && git commit -qam other
git switch -q main
expect "a merge that conflicts fails" 1 "$(status_of git_ run "$ops" merge other-side)"
op "$ops" ours 'a file.txt'
expect "in a merge, ours is the checkout's branch" theirs "$(cat 'a file.txt')"
op "$ops" abort
expect "abort puts it back" "null $before" "$(git_ refs "$ops" | jq -r --arg top "$ops" '.head[$top].op') $(git rev-parse HEAD)"
expect "continue with nothing going on is refused" 1 "$(status_of git_ run "$ops" continue)"

printf 'stash me\n' >> notes.txt
git stash -q
mine_stash="$(git rev-parse 'stash@{0}')"
op "$ops" stash-apply 'stash@{0}' "$mine_stash"
expect "stash-apply brings it back, keeping the stash" "1 1" "$(git status --porcelain | wc -l | tr -d ' ') $(git stash list | wc -l | tr -d ' ')"
git checkout -q -- notes.txt
# Another session stashes meanwhile: stash@{0} is not the one the panel read any more.
printf 'theirs\n' >> notes.txt
git stash -q
expect "a stash that moved since it was read is not dropped" 1 "$(status_of git_ run "$ops" stash-drop 'stash@{0}' "$mine_stash")"
expect "nor applied" 1 "$(status_of git_ run "$ops" stash-apply 'stash@{0}' "$mine_stash")"
expect "and both stay" 2 "$(git stash list | wc -l | tr -d ' ')"
op "$ops" stash-drop 'stash@{1}' "$mine_stash"
expect "stash-drop drops the one read, by its commit" "1 $(git rev-parse 'stash@{0}')" \
  "$(git stash list | wc -l | tr -d ' ') $(git stash list --format=%H | head -1)"
git stash drop -q

(cd "$other" && commit fetched fetched.txt && git push -q origin main)
quiet git_ fetch "$ops"
expect "fetch brings origin's refs" fetched "$(git log -1 --format=%s origin/main)"
expect "fetch with no origin is refused" 1 "$(status_of git_ fetch "$lone")"
# A git that asks for a password where nobody can answer: the panel offers a terminal instead.
mkdir -p "$sandbox/bin"
real_git="$(command -v git)"
cat > "$sandbox/bin/git" <<EOF
#!/usr/bin/env bash
case " \$* " in
  *" fetch "*|*" push "*|*" ls-remote "*) printf '%s\n' "\${GIT_TERMINAL_PROMPT:-unset}" > "$sandbox/prompt"
    echo "fatal: could not read Username for 'https://example.invalid': terminal prompts disabled" >&2; exit 128 ;;
esac
exec "$real_git" "\$@"
EOF
chmod +x "$sandbox/bin/git"
expect "a fetch that needs credentials exits 3" 3 "$(PATH="$sandbox/bin:$PATH" status_of git_ fetch "$ops")"
expect "with git told never to ask" 0 "$(cat "$sandbox/prompt")"
expect "so does a push" 3 "$(PATH="$sandbox/bin:$PATH" status_of git_ run "$ops" push main)"
git push -q origin main:refs/heads/asked 2>/dev/null && git fetch -q origin && git branch -q --track asked origin/asked
expect "and several branches' push, delete from origin and pull, with git's words" "3 3 3 1" \
  "$(PATH="$sandbox/bin:$PATH" status_of git_ run "$ops" push-branches main) $(
    PATH="$sandbox/bin:$PATH" status_of git_ run "$ops" delete-branches refs/remotes/origin/asked "$(sha_of origin/asked)") $(
    PATH="$sandbox/bin:$PATH" status_of git_ run "$ops" pull-branches asked) $(
    PATH="$sandbox/bin:$PATH" git_ run "$ops" pull-branches asked 2>&1 | grep -c 'could not read Username')"
expect "leaving origin's branch there" 0 "$(on_origin asked)"
git branch -q -D asked && git push -q origin :refs/heads/asked 2>/dev/null
PATH="$sandbox/bin:$PATH" FORGE_GIT_PROMPT=1 status_of git_ fetch "$ops" >/dev/null
expect "in a terminal, git may ask" unset "$(cat "$sandbox/prompt")"

# A conflicted file named like pathspec magic (:!x, every path but x) is taken as the name it is.
git switch -q main
printf 'base\n' > ':!x' && printf 'base\n' > b.txt && git add -A && git commit -qm "magic base"
git switch -q -c magic-theirs
printf 'theirs\n' > ':!x' && printf 'theirs\n' > b.txt && git commit -qam "magic theirs"
git switch -q main
printf 'mine\n' > ':!x' && printf 'mine\n' > b.txt && git commit -qam "magic mine"
quiet git merge magic-theirs || true
printf 'resolved by hand\n' > b.txt
op "$ops" ours ':!x'
expect "keep mine on a file named like pathspec magic leaves the other files alone" "resolved by hand" "$(cat b.txt)"
op "$ops" resolve ':!x'
expect "and mark resolved stages that file alone" "b.txt" "$(git diff --name-only --diff-filter=U)"
quiet git merge --abort

# A tag named like origin's base shadows it in git's short names, so the base is named in full. With no origin/HEAD (a
# remote added by hand and fetched), the base is main.
git remote set-head origin -d
git switch -q -c shadowed && commit shadowed shadowed.txt && git switch -q main
git tag origin/main shadowed
expect "a tag named like origin's base marks no branch merged" false \
  "$(git_ refs "$ops" 2>/dev/null | jq -r '.local[]|select(.name=="shadowed").merged')"
expect "nor lets clean delete it" 1 "$(status_of git_ run "$ops" clean shadowed)"
# A tag named like a local branch: git's short names would read heads/main.
git tag main "$first_sha"
refs="$(git_ refs "$ops" 2>/dev/null)"
expect "a branch a tag shadows keeps its name, its checkout and its upstream" "$ops false origin/main" \
  "$(jq -r '.local[]|select(.name=="main")|"\(.worktree) \(.merged) \(.upstream)"' <<<"$refs")"
git tag -d main >/dev/null
# Origin holds a tag v9 and no branch v9 any more, which this checkout has not fetched yet.
git push -q origin "$first_sha:refs/tags/v9"
git update-ref refs/remotes/origin/v9 "$first_sha"
quiet git_ run "$ops" delete-remote v9 || true
expect "delete-remote deletes a branch, never a tag of the same name" "$first_sha" \
  "$(git --git-dir="$origin" rev-parse --verify -q refs/tags/v9)"

# Discarding a file's changes, or one hunk of them, as the Changes panel shows them: what goes is kept first, in a
# folder of its own under the state folder, which the answer names.
discarded="$sandbox/state/forgerdr/changes/discarded"
library="$sandbox/library"
git init -q "$library"
(cd "$library" && commit "library" lib.txt)
desk="$sandbox/desk"
git init -q "$desk"
cd "$desk"
seq 1 20 > numbers.txt
printf 'kept\n' > kept.txt
printf 'one\n' > 'with space.txt'
git add -A && git commit -qm "desk"
git submodule add -q "$library" library 2>/dev/null
git commit -qm "library"
# Lines 2 and 18 of numbers.txt changed: two hunks, three lines of context apart.
two_hunks() {
  awk '{ if (NR == 2) print "two"; else if (NR == 18) print "eighteen"; else print }' numbers.txt > numbers.new
  mv numbers.new numbers.txt
}
# A hunk of a file as the panel shows it: its @@ line and its lines, from bin/forge-changes.sh diff.
hunk_of() {
  bash "$root/bin/forge-changes.sh" diff "$desk" \
    | awk -v path="$1" -v want="$2" '
        /^diff --git / { here = ($0 == "diff --git a/" path " b/" path); n = 0; next }
        here && /^@@ / { n++ }
        here && n == want' > "$sandbox/hunk"
}

printf 'changed\n' >> kept.txt
backup="$(git_ run "$desk" discard kept.txt)"
expect "discard puts a changed file back as HEAD has it" "" "$(git status --porcelain kept.txt)"
expect "and answers with where it kept what went, under the state folder" "$discarded" "$(dirname "$backup")"
expect "which is the user's alone" "$discarded" "$(find "$discarded" -maxdepth 0 -perm 700)"
expect "the file as it was" "kept changed" "$(tr '\n' ' ' < "$backup/before" | sed 's/ $//')"
expect "and the patch of what went" 1 "$(grep -c '^+changed$' "$backup/discarded.patch")"
printf 'changed\n' >> kept.txt
expect "two discards of the same file never share a folder" different \
  "$(again="$(git_ run "$desk" discard kept.txt)" && [ "$again" != "$backup" ] && echo different)"
expect "a file with no changes is refused, saying so" 1 "$(git_ run "$desk" discard kept.txt 2>&1 | grep -c 'no changes')"
printf 'staged\n' >> kept.txt && git add kept.txt && printf 'unstaged\n' >> kept.txt
backup="$(git_ run "$desk" discard kept.txt)"
expect "staged and unstaged changes both go" "" "$(git status --porcelain kept.txt)"
expect "the staged version is kept too, when it was neither HEAD's nor the file's" "kept staged" \
  "$(tr '\n' ' ' < "$backup/staged" | sed 's/ $//')"
printf 'fresh\n' > new.txt
backup="$(git_ run "$desk" discard new.txt)"
expect "a new file is deleted" no "$(exists new.txt)"
expect "its content kept" fresh "$(cat "$backup/before")"
printf 'added\n' > added.txt && git add added.txt
backup="$(git_ run "$desk" discard added.txt)"
expect "an added file is deleted and leaves the index" "no " "$(exists added.txt) $(git ls-files added.txt)"
expect "its content kept" added "$(cat "$backup/before")"
printf 'two\n' >> 'with space.txt'
quiet git_ run "$desk" discard 'with space.txt'
expect "a path with spaces is taken whole" "" "$(git status --porcelain)"

two_hunks
hunk_of numbers.txt 2
backup="$(git_ run "$desk" discard-hunk numbers.txt "$sandbox/hunk")"
expect "discard-hunk takes the hunk shown away, and the other stays" "two 18" "$(sed -n 2p numbers.txt) $(sed -n 18p numbers.txt)"
expect "keeping the hunk and the file as it was" "1 eighteen" \
  "$(grep -c '^+eighteen$' "$backup/discarded.patch") $(sed -n 18p "$backup/before")"
hunk_of numbers.txt 1
awk '{ if (NR == 3) print "three"; else print }' numbers.txt > numbers.new && mv numbers.new numbers.txt
cp numbers.txt "$sandbox/numbers.before"
expect "a hunk that changed since it was shown is refused, saying so" 1 \
  "$(git_ run "$desk" discard-hunk numbers.txt "$sandbox/hunk" 2>&1 | grep -c 'changed since it was shown')"
expect "and the file is untouched" same "$(cmp -s numbers.txt "$sandbox/numbers.before" && echo same || echo changed)"
git checkout -q -- numbers.txt
two_hunks
git add numbers.txt
hunk_of numbers.txt 2
quiet git_ run "$desk" discard-hunk numbers.txt "$sandbox/hunk"
expect "a hunk staged whole goes from the index too, the other stays staged" "two 18 18 0" \
  "$(git show :numbers.txt | sed -n 2p) $(git show :numbers.txt | sed -n 18p) $(sed -n 18p numbers.txt) $(git diff --name-only | wc -l | tr -d ' ')"
two_hunks
git add numbers.txt
printf 'twenty-one\n' >> numbers.txt
hunk_of numbers.txt 1
expect "a file staged in part is refused, saying why" 1 \
  "$(git_ run "$desk" discard-hunk numbers.txt "$sandbox/hunk" 2>&1 | grep -c 'stage or unstage all of it')"
expect "and stays as it was" "two two" "$(git show :numbers.txt | sed -n 2p) $(sed -n 2p numbers.txt)"
git reset -q --hard
two_hunks
chmod +x numbers.txt
hunk_of numbers.txt 2
backup="$(git_ run "$desk" discard-hunk numbers.txt "$sandbox/hunk")"
expect "a file's mode is no hunk: it stays" "yes eighteen" "$([ -x numbers.txt ] && echo yes) $(sed -n 18p "$backup/before")"
git reset -q --hard

mkdir -p "$sandbox/outside"
printf 'out\n' > "$sandbox/outside/x.txt"
ln -s "$sandbox/outside" outward
expect "a path out of the checkout is refused, through .., absolute or a linked folder, saying so" 3 \
  "$({ git_ run "$desk" discard ../outside/x.txt; git_ run "$desk" discard /etc/hosts; git_ run "$desk" discard outward/x.txt; } 2>&1 | grep -c 'out of')"
expect "and what is there stays" yes "$(exists "$sandbox/outside/x.txt")"
rm outward
printf 'mine\n' >> library/lib.txt
quiet git_ run "$desk/library" discard lib.txt
expect "a file in a submodule goes in the submodule's checkout" "" "$(git -C library status --porcelain)"
(cd library && commit "moved on" lib.txt)
expect "a submodule itself is refused, saying so" 1 "$(git_ run "$desk" discard library 2>&1 | grep -c 'submodule')"
expect "and keeps its commit" "moved on" "$(git -C library log -1 --format=%s)"

# What a discard cannot keep, it does not throw away; nor what it cannot read. No backup is left of a discard that did
# not happen.
folders() { find "$discarded" -mindepth 1 -maxdepth 1 | wc -l | tr -d ' '; }
mkdir "$sandbox/locked" && chmod 500 "$sandbox/locked"
printf 'unkept\n' >> kept.txt
two_hunks
hunk_of numbers.txt 2
expect "a discard whose backup cannot be made is refused, saying so" 1 \
  "$(XDG_STATE_HOME="$sandbox/locked" git_ run "$desk" discard kept.txt 2>&1 | grep -c 'nothing was discarded')"
expect "and so is a discard-hunk" 1 \
  "$(XDG_STATE_HOME="$sandbox/locked" git_ run "$desk" discard-hunk numbers.txt "$sandbox/hunk" 2>&1 | grep -c 'nothing was discarded')"
expect "and both files stay as they were" "unkept eighteen" "$(tail -n 1 kept.txt) $(sed -n 18p numbers.txt)"
git reset -q --hard
mkdir -p "$sandbox/no-cp"
printf '#!/usr/bin/env bash\nexit 1\n' > "$sandbox/no-cp/cp"
chmod +x "$sandbox/no-cp/cp"
printf 'new\n' > uncopied.txt
count="$(folders)"
expect "a discard that cannot copy the file is refused" 1 "$(PATH="$sandbox/no-cp:$PATH" status_of git_ run "$desk" discard uncopied.txt)"
expect "keeping the file, and leaving no half backup" "yes $count" "$(exists uncopied.txt) $(folders)"
rm uncopied.txt
printf 'secret\n' >> kept.txt && chmod 000 kept.txt
expect "a file git cannot read is refused" 1 "$(status_of git_ run "$desk" discard kept.txt)"
expect "leaving no backup of a discard that never happened" "$count" "$(folders)"
chmod 644 kept.txt
git checkout -q -- kept.txt
printf 'unreadable\n' > unreadable.txt && chmod 000 unreadable.txt
expect "nor a new one, which stays" "1 yes $count" \
  "$(status_of git_ run "$desk" discard unreadable.txt) $(exists unreadable.txt) $(folders)"
chmod 644 unreadable.txt && rm unreadable.txt
printf 'locked out\n' >> kept.txt
touch .git/index.lock
expect "a discard whose git step fails is refused" 1 "$(status_of git_ run "$desk" discard kept.txt)"
expect "keeping the file, and taking back its backup" "locked out $count" "$(tail -n 1 kept.txt) $(folders)"
rm .git/index.lock
git checkout -q -- kept.txt
# git diff --no-index exits 1, as when the sides differ, when it cannot read the file.
cat > "$sandbox/bin/git" <<EOF
#!/usr/bin/env bash
case " \$* " in
  *" --no-index "*) echo "error: Could not access 'vanished.txt'" >&2; exit 1 ;;
esac
exec "$real_git" "\$@"
EOF
printf 'vanished\n' > vanished.txt
expect "a new file whose diff cannot be read is refused, and stays" "1 yes $count" \
  "$(PATH="$sandbox/bin:$PATH" status_of git_ run "$desk" discard vanished.txt) $(exists vanished.txt) $(folders)"
rm vanished.txt
expect "a read needs no home" 0 "$(status_of env -u HOME -u XDG_STATE_HOME bash "$script" refs "$desk")"
printf 'fresh\n' >> kept.txt
XDG_STATE_HOME="$sandbox/fresh-state" quiet git_ run "$desk" discard kept.txt
expect "the folders a discard makes on its way are the user's alone" 2 \
  "$(find "$sandbox/fresh-state/forgerdr" "$sandbox/fresh-state/forgerdr/changes" -maxdepth 0 -perm 700 | wc -l | tr -d ' ')"
mkdir -p "$sandbox/open-state/forgerdr" && chmod 755 "$sandbox/open-state/forgerdr"
printf 'open\n' >> kept.txt
XDG_STATE_HOME="$sandbox/open-state" quiet git_ run "$desk" discard kept.txt
expect "and one already there keeps its mode" "$sandbox/open-state/forgerdr" \
  "$(find "$sandbox/open-state/forgerdr" -maxdepth 0 -perm 755)"

# New files, files deleted here, links, long lines and odd names.
printf 'ita\n' > ita.txt && git add -N ita.txt
hunk_of ita.txt 1
quiet git_ run "$desk" discard-hunk ita.txt "$sandbox/hunk"
expect "discard-hunk of a file only meant to be added deletes it and leaves the index" "no " \
  "$(exists ita.txt) $(git status --porcelain ita.txt)"
printf 'loose\n' > loose.txt
hunk_of loose.txt 1
backup="$(git_ run "$desk" discard-hunk loose.txt "$sandbox/hunk")"
expect "the one hunk of an untracked file takes all of it, kept" "no loose" "$(exists loose.txt) $(cat "$backup/before")"
rm kept.txt
hunk_of kept.txt 1
quiet git_ run "$desk" discard-hunk kept.txt "$sandbox/hunk"
expect "the hunk of a file deleted here brings it back" kept "$(cat kept.txt)"
{ printf 'x\n'; head -c 5000 /dev/zero | tr '\0' y; printf '\n'; } > long.txt
git add long.txt && git commit -qm long
{ printf 'x\n'; head -c 5000 /dev/zero | tr '\0' y; printf 'z\n'; } > long.txt
hunk_of long.txt 1
expect "a line too long to show whole is in the hunk as the panel cut it" 2 "$(grep -c 'line cut' "$sandbox/hunk")"
quiet git_ run "$desk" discard-hunk long.txt "$sandbox/hunk"
expect "and comes off whole" "" "$(git status --porcelain long.txt)"
ln -s "$sandbox/outside/x.txt" escape
backup="$(git_ run "$desk" discard escape)"
expect "a new link that leads out is deleted, not what it leads to, and kept as a link" "no yes yes" \
  "$(exists escape) $(exists "$sandbox/outside/x.txt") $([ -L "$backup/before" ] && echo yes)"
ln -s numbers.txt link && git add link && git commit -qm link
ln -sfn "$sandbox/outside/x.txt" link
quiet git_ run "$desk" discard link
expect "a link turned to lead out is put back, what it led to untouched" "numbers.txt out" \
  "$(readlink link) $(cat "$sandbox/outside/x.txt")"
rm kept.txt && ln -s numbers.txt kept.txt
hunk_of kept.txt 1
expect "discard-hunk refuses a file that changed its type, saying so" 1 \
  "$(git_ run "$desk" discard-hunk kept.txt "$sandbox/hunk" 2>&1 | grep -c 'changed its type')"
quiet git_ run "$desk" discard kept.txt
expect "which discard puts back whole" "kept no" "$(cat kept.txt) $([ -L kept.txt ] && echo yes || echo no)"
# Lines that read as the same number are not the same line.
printf '1\n' > number.txt && git add number.txt && git commit -qm number
printf '1.0\n' > number.txt
hunk_of number.txt 1
printf '1e0\n' > number.txt
expect "a hunk whose lines changed to the same number is refused" 1 \
  "$(git_ run "$desk" discard-hunk number.txt "$sandbox/hunk" 2>&1 | grep -c 'changed since it was shown')"
git checkout -q -- number.txt
expect "a path with a line break is refused, saying so" 1 \
  "$(git_ run "$desk" discard "$(printf 'evil\nname')" 2>&1 | grep -c 'line break')"
two_hunks
hunk_of numbers.txt 2
cp "$sandbox/hunk" "$sandbox/the=hunk"
(cd "$sandbox" && quiet bash "$script" run "$desk" discard-hunk numbers.txt the=hunk) || true
expect "a hunk file named with = is read as a file, from a relative path" 18 "$(sed -n 18p numbers.txt)"
git reset -q --hard
two_hunks
hunk_of numbers.txt 2
backup="$(git_ run "$desk" discard-hunk numbers.txt "$sandbox/hunk")"
git apply "$backup/discarded.patch"
expect "git apply of a hunk's backup brings it back" eighteen "$(sed -n 18p numbers.txt)"
git reset -q --hard
head -c 256 /dev/urandom > blob.bin && git add blob.bin && git commit -qm blob
head -c 256 /dev/urandom > blob.bin && cp blob.bin "$sandbox/blob.changed"
backup="$(git_ run "$desk" discard blob.bin)"
git apply "$backup/discarded.patch"
expect "and of a binary file's" same "$(cmp -s blob.bin "$sandbox/blob.changed" && echo same)"
git reset -q --hard
mkdir stray && printf 'a\n' > stray/a.txt
expect "a folder is refused, saying so" 1 "$(git_ run "$desk" discard stray 2>&1 | grep -c 'is a folder')"
rm -rf stray
# discard-lines: the lines chosen of the hunks shown, marked * in a copy of each hunk, the rest marked with a space.
# Arguments: the path, then for each hunk its number and the numbers of the lines chosen in it, counted from 1 over the
# hunk's lines as forge-changes.sh prints them, its "\" lines too.
lines_of() {
  local path="$1"
  shift
  : > "$sandbox/lines"
  while [ $# -gt 0 ]; do
    hunk_of "$path" "$1"
    awk -v chosen=" $2 " 'NR == 1 { print; next } { print (index(chosen, " " (NR - 1) " ") ? "*" : " ") $0 }' \
      "$sandbox/hunk" >> "$sandbox/lines"
    shift 2
  done
}
# A file's bytes, a line break shown as \n: what tr would lose at its end.
bytes() { od -An -c "$1" | tr -s ' \n' ' ' | sed 's/^ //; s/ $//'; }
printf '1\n2\n3\n4\n5\n6\n' > lines.txt && git add lines.txt && git commit -qm lines
printf '1\n2\nadded a\nadded b\n3\n5\n6\n' > lines.txt
lines_of lines.txt 1 3
backup="$(git_ run "$desk" discard-lines lines.txt "$sandbox/lines")"
expect "discard-lines takes an added line chosen away, and the others stay" "1 2 added b 3 5 6" \
  "$(tr '\n' ' ' < lines.txt | sed 's/ $//')"
expect "keeping the file as it was" "added a" "$(sed -n 3p "$backup/before")"
git apply "$backup/discarded.patch"
expect "git apply of its backup brings the line back" "1 2 added a added b 3 5 6" \
  "$(tr '\n' ' ' < lines.txt | sed 's/ $//')"
lines_of lines.txt 1 "6"
quiet git_ run "$desk" discard-lines lines.txt "$sandbox/lines"
expect "a removed line chosen comes back, the added ones stay" "1 2 added a added b 3 4 5 6" \
  "$(tr '\n' ' ' < lines.txt | sed 's/ $//')"
git checkout -q -- lines.txt
two_hunks
lines_of numbers.txt 1 "2 3" 2 "4"
quiet git_ run "$desk" discard-lines numbers.txt "$sandbox/lines"
expect "lines chosen in two hunks go together: all of one, the removed line of the other" "2 18 eighteen" \
  "$(sed -n 2p numbers.txt) $(sed -n 18,19p numbers.txt | tr '\n' ' ' | sed 's/ $//')"
git checkout -q -- numbers.txt
awk '{ print; if (NR == 2) print "extra a\nextra b" }' numbers.txt | sed 's/^18$/eighteen/' > numbers.new
mv numbers.new numbers.txt
lines_of numbers.txt 1 "3" 2 "4"
backup="$(git_ run "$desk" discard-lines numbers.txt "$sandbox/lines")"
expect "a hunk after one that lost lines starts where the lines before it left it" "@@ -16,7 +17,6 @@" \
  "$(grep '^@@' "$backup/discarded.patch" | sed -n 2p)"
expect "and both go" "extra b 18 eighteen" \
  "$(sed -n 3p numbers.txt) $(sed -n 19,20p numbers.txt | tr '\n' ' ' | sed 's/ $//')"
git checkout -q -- numbers.txt
two_hunks
lines_of numbers.txt 1 "1 3"
quiet git_ run "$desk" discard-lines numbers.txt "$sandbox/lines"
expect "a context line chosen with a changed one leaves only the changed one to go" "1 3" \
  "$(sed -n 1,2p numbers.txt | tr '\n' ' ' | sed 's/ $//')"
git checkout -q -- numbers.txt
two_hunks
git add numbers.txt
lines_of numbers.txt 2 "4 5"
quiet git_ run "$desk" discard-lines numbers.txt "$sandbox/lines"
expect "lines of a file staged whole go from the index too" "18 18 two" \
  "$(git show :numbers.txt | sed -n 18p) $(sed -n 18p numbers.txt) $(git show :numbers.txt | sed -n 2p)"
git reset -q --hard
two_hunks
git add numbers.txt
printf 'twenty-one\n' >> numbers.txt
lines_of numbers.txt 1 "3"
expect "a file staged in part is refused, saying why" 1 \
  "$(git_ run "$desk" discard-lines numbers.txt "$sandbox/lines" 2>&1 | grep -c 'stage or unstage all of it')"
git reset -q --hard
two_hunks
lines_of numbers.txt 1 "3"
awk '{ if (NR == 3) print "three"; else print }' numbers.txt > numbers.new && mv numbers.new numbers.txt
cp numbers.txt "$sandbox/numbers.before"
expect "lines of a hunk that changed since it was shown are refused, saying so" 1 \
  "$(git_ run "$desk" discard-lines numbers.txt "$sandbox/lines" 2>&1 | grep -c 'changed since they were shown')"
expect "and the file is untouched" same "$(cmp -s numbers.txt "$sandbox/numbers.before" && echo same || echo changed)"
git checkout -q -- numbers.txt
two_hunks
lines_of numbers.txt 1 ""
expect "a lines file with no line chosen is refused" 1 \
  "$(git_ run "$desk" discard-lines numbers.txt "$sandbox/lines" 2>&1 | grep -c 'no changed line chosen')"
lines_of numbers.txt 1 "1 4"
expect "and so is one whose lines chosen are all context" 1 \
  "$(git_ run "$desk" discard-lines numbers.txt "$sandbox/lines" 2>&1 | grep -c 'change nothing')"
expect "the file untouched" two "$(sed -n 2p numbers.txt)"
git checkout -q -- numbers.txt
printf 'a\nb\nc\n' > fresh.txt
lines_of fresh.txt 1 "2"
backup="$(git_ run "$desk" discard-lines fresh.txt "$sandbox/lines")"
expect "a new file loses the lines chosen and stays, untracked" "a c ??" \
  "$(tr '\n' ' ' < fresh.txt)$(git status --porcelain fresh.txt | cut -c1-2)"
expect "kept as it was" "a b c" "$(tr '\n' ' ' < "$backup/before" | sed 's/ $//')"
git apply "$backup/discarded.patch"
expect "git apply of its backup brings them back" "a b c" "$(tr '\n' ' ' < fresh.txt | sed 's/ $//')"
lines_of fresh.txt 1 "1"
cat "$sandbox/lines" "$sandbox/lines" > "$sandbox/twice"
quiet git_ run "$desk" discard-lines fresh.txt "$sandbox/twice"
expect "a hunk given twice chooses its lines once" "b c" "$(tr '\n' ' ' < fresh.txt | sed 's/ $//')"
printf 'a\nb\nc\n' > fresh.txt
lines_of fresh.txt 1 "1 2 3"
quiet git_ run "$desk" discard-lines fresh.txt "$sandbox/lines"
expect "every line of a new file chosen takes all of it" no "$(exists fresh.txt)"
printf 'x\ny\n' > staged.txt && git add staged.txt
lines_of staged.txt 1 "1"
quiet git_ run "$desk" discard-lines staged.txt "$sandbox/lines"
expect "an added file loses the lines chosen from the index too" "y y" "$(cat staged.txt) $(git show :staged.txt)"
git rm -qf staged.txt
printf 'p\nq\n' > meant.txt && git add -N meant.txt
lines_of meant.txt 1 "1"
quiet git_ run "$desk" discard-lines meant.txt "$sandbox/lines"
expect "a file added with --intent-to-add loses the lines chosen and stays" "q" "$(cat meant.txt)"
git rm -qf meant.txt
printf 'a\nb\n' > "$sandbox/tabbed"
printf '@@ -0,0 +1,2 @@\n*+a\n +b\n' > "$sandbox/tabbed.lines"
cp "$sandbox/tabbed" "odd	name.txt"
quiet git_ run "$desk" discard-lines "odd	name.txt" "$sandbox/tabbed.lines"
expect "a new file whose name git quotes loses the lines chosen" "b" "$(cat "odd	name.txt")"
rm "odd	name.txt"
printf 'a\nb' > tail.txt && git add tail.txt && git commit -qm tail
printf 'a\nb\nc' > tail.txt
lines_of tail.txt 1 "5"
quiet git_ run "$desk" discard-lines tail.txt "$sandbox/lines"
expect "an added last line with no newline after it comes off, the line before it keeping its line break" \
  "a \n b \n" "$(bytes tail.txt)"
git checkout -q -- tail.txt
printf 'a\nb\nc' > tail.txt
lines_of tail.txt 1 "2"
backup="$(git_ run "$desk" discard-lines tail.txt "$sandbox/lines")"
expect "a removed last line with no newline after it comes back with one, before the added lines" \
  "a \n b \n b \n c" "$(bytes tail.txt)"
git apply "$backup/discarded.patch"
expect "and git apply of its backup takes it back off" "a \n b \n c" "$(bytes tail.txt)"
lines_of tail.txt 1 "2 4"
expect "the removed last line and the same line added again change nothing, and are refused" 1 \
  "$(git_ run "$desk" discard-lines tail.txt "$sandbox/lines" 2>&1 | grep -c 'change nothing')"
expect "the file untouched" "a \n b \n c" "$(bytes tail.txt)"
git checkout -q -- tail.txt
printf 'p\n\nq\nr\n' > blank.txt && git add blank.txt && git commit -qm blank
printf 'p\n\nq\nnew\nr\n' > blank.txt
git config diff.suppressBlankEmpty true
lines_of blank.txt 1 "4"
quiet git_ run "$desk" discard-lines blank.txt "$sandbox/lines"
git config --unset diff.suppressBlankEmpty
expect "a blank context line diff.suppressBlankEmpty leaves empty stays context" "p  q r" \
  "$(tr '\n' ' ' < blank.txt | sed 's/ $//')"
git checkout -q -- blank.txt
ln -s old-target pointer && git add pointer && git commit -qm pointer
rm pointer && ln -s new-target pointer
lines_of pointer 1 "1"
expect "a link is refused, saying to take its hunk or all of it" 1 \
  "$(git_ run "$desk" discard-lines pointer "$sandbox/lines" 2>&1 | grep -c 'is a link')"
expect "and still leads where it did" new-target "$(readlink pointer)"
git checkout -q -- pointer
printf 'x\n' > "named mode 120000" && git add "named mode 120000" && git commit -qm named
printf 'x\ny\n' > "named mode 120000"
lines_of "named mode 120000" 1 "2"
quiet git_ run "$desk" discard-lines "named mode 120000" "$sandbox/lines"
expect "a file whose name ends as a link's mode line does is no link" x "$(cat "named mode 120000")"
git checkout -q -- "named mode 120000"
printf 'x\n' > kind.txt && git add kind.txt && git commit -qm kind
rm kind.txt && ln -s elsewhere kind.txt
lines_of kind.txt 1 "1"
expect "a file turned link is refused" 1 \
  "$(git_ run "$desk" discard-lines kind.txt "$sandbox/lines" 2>&1 | grep -c 'changed its type')"
rm kind.txt && git checkout -q -- kind.txt
two_hunks
lines_of numbers.txt 1 "2 3"
cp "$sandbox/lines" ./-odd=lines
quiet git_ run "$desk" discard-lines numbers.txt -odd=lines
expect "a lines file named with = and a leading - is read as a file" 2 "$(sed -n 2p numbers.txt)"
rm ./-odd=lines
git checkout -q -- numbers.txt
{ printf 'x\n'; head -c 5000 /dev/zero | tr '\0' y; printf '\n'; } > wide.txt
git add wide.txt && git commit -qm wide
{ printf 'x\nnew\n'; head -c 5000 /dev/zero | tr '\0' y; printf 'z\n'; } > wide.txt
lines_of wide.txt 1 "2 4"
quiet git_ run "$desk" discard-lines wide.txt "$sandbox/lines"
expect "lines too long to show whole, chosen as the panel cut them, come off and back whole" "x 5000 new" \
  "$(sed -n 1p wide.txt) $(sed -n 2p wide.txt | tr -d '\n' | wc -c | tr -d ' ') $(sed -n 3p wide.txt)"
git checkout -q -- wide.txt
two_hunks
lines_of numbers.txt 1 "3"
sed 's/^\*/!/' "$sandbox/lines" > "$sandbox/marked"
expect "a lines file marked otherwise is refused" 1 \
  "$(git_ run "$desk" discard-lines numbers.txt "$sandbox/marked" 2>&1 | grep -c 'no lines file')"
git checkout -q -- numbers.txt
rm lines.txt
lines_of lines.txt 1 "1"
expect "a file deleted here is refused, saying to take its hunk or all of it" 1 \
  "$(git_ run "$desk" discard-lines lines.txt "$sandbox/lines" 2>&1 | grep -c 'deleted')"
git checkout -q -- lines.txt

git switch -q -c clash && printf 'theirs\n' > kept.txt && git commit -qam clash && git switch -q main
printf 'mine\n' > kept.txt && git commit -qam mine
quiet git merge clash || true
expect "a file in conflict is refused, saying so" 1 "$(git_ run "$desk" discard kept.txt 2>&1 | grep -c 'in conflict')"
git merge --abort

[ "$failures" -eq 0 ] || { printf '%s failure(s)\n' "$failures"; exit 1; }
printf 'all passed\n'
