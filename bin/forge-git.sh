#!/usr/bin/env bash
# The git of the Git panel of the forgerdr mod: a repository's refs and graph, a commit's diff, and the closed list of
# operations the panel offers, the Changes panel's discards among them. Reads write nothing under .git (no index
# refresh, no lock, no fsmonitor cookie), which the Changes panel watches.
#   refs <repo>              JSON {repo, base, origin, head: {<top>: {branch, sha, op, conflicts}}, local: [{name, sha,
#                            upstream, ahead, behind, worktree, held, merged}], remote: [{name, sha}], tags: [{name,
#                            sha}], stashes: [{ref, sha, message}]}. A branch whose upstream origin deleted has none.
#                            head has one entry per checkout, the main one first:
#                            branch is null when detached; op is rebase, merge, cherry-pick, revert or null; conflicts
#                            are the paths git left unmerged. base is the forgerdr base (forge_base_branch); a branch is
#                            held when the base on origin (else the local one) holds it and it is not the base, and
#                            merged when it is held and no checkout has it open. remote lists origin's branches, its
#                            HEAD left out.
#   graph <repo> <skip> <max> JSON [{sha, parents, author, at, subject}]: the local branches', origin's and the tags',
#                            and a detached checkout's own, newest first in topological order; no other ref (the stash,
#                            a review round's snapshot, a pull ref); a batch of max commits after the first skip.
#   show <repo> <sha>        a commit's diff, a merge's against its first parent. A long one is cut at
#                            FORGE_GIT_DIFF_MAX lines (20000) or FORGE_GIT_DIFF_BYTES (4 MiB), its last line saying so,
#                            and a line past 4000 characters is cut too.
#   fetch <repo>             fetches origin, pruning what it deleted.
#   run <checkout> <op> ...  one operation of the panel, in a checkout's folder:
#                              switch <branch> [<worktree>] | track <origin/branch> (the local branch that follows it) |
#                              detach <commit> | rename <branch> <new name> | upstream <branch> <origin's branch> |
#                              unset-upstream <branch> | fast-forward <branch> (open nowhere, to origin's, never more) |
#                              branch <name> <commit> | tag <name> <commit> | rebase <onto> | merge <branch> | pull |
#                              push <branch> (its upstream set) | push-lease <branch> <sha origin had when it was seen> |
#                              push-force <branch> | delete <branch> [<worktree>] |
#                              delete-force <branch> [<worktree>] | delete-remote <branch> |
#                              clean <branch>... (each held by the base, on origin else local, checked before any goes) |
#                              delete-branches <ref> <sha>... | push-branches <branch>... | pull-branches <branch>... |
#                              cherry-pick <commit> | revert <commit> | reset <soft|mixed|hard> <commit> |
#                              stash-apply <stash> <sha> | stash-drop <stash> <sha> (refused when the stash at that
#                              place is no longer the commit read: every checkout and session shares the stack) |
#                              ours <path> | theirs <path> | resolve <path> | continue | abort |
#                              discard <path> | discard-hunk <path> <hunk file> | discard-lines <path> <lines file>
#                            switch, delete and delete-force given the linked worktree that has the branch open remove
#                            it first, as bin/forge-worktree-remove.sh does, which refuses uncommitted work; never the
#                            main checkout, nor the checkout acted in. Before it goes, switch is refused when the
#                            checkout acted in is in the middle of an operation or would lose local changes, and delete
#                            when it would not delete the branch. delete takes a branch the base holds whatever HEAD is
#                            on (nothing is lost), else as git branch -d does.
#                            delete-branches, push-branches and pull-branches act on branches chosen together and go on
#                            past one they cannot act on; they fail once done, saying how many of them were not and,
#                            one a line, each with why. delete-branches takes each branch by its full ref, a local one
#                            (refs/heads/) or origin's (refs/remotes/origin/), with the commit it was shown at, and
#                            deletes it only while it is still there: a local one by force, removing the linked worktree
#                            that has it open first as switch does (one open in the checkout acted in or the main
#                            checkout stays), and origin's in one push with a lease on that commit; one gone already
#                            counts as deleted. push-branches pushes them in one push, each to origin's of its name,
#                            setting its upstream; pull-branches pulls each where it is open, else as fast-forward does.
#                            discard, discard-hunk and discard-lines throw away what the Changes panel shows of a file,
#                            its diff from HEAD to what the checkout holds (bin/forge-changes.sh diff); the checkout is
#                            the one the file is in, a submodule's own for a file there, and the path is from its top.
#                            discard takes all of it: a file HEAD has goes back to HEAD's, staged and not; a new one,
#                            untracked or added, is deleted and leaves the index; a link is a link, never what it leads
#                            to. discard-hunk takes one hunk, which the hunk file holds as the panel showed it: its @@
#                            line whole, then its lines with their " ", "-" or "+", each ending in a newline; lines that
#                            start with "\" and empty ones are left out of the comparison, and a line past 4000
#                            characters is cut as the panel's diff cuts it. The hunk is found in the file's diff read
#                            again, else refused as changed since it was shown. The one hunk of a new file is all of it:
#                            the file goes as discard has it go. A file HEAD has loses the hunk from the checkout's file
#                            alone when nothing of the file is staged (the index holds HEAD's), from the index too when
#                            all of it is (the index holds the checkout's); a file staged in part, and one whose type
#                            changed (a file turned link), are refused, and git apply --check goes first, so nothing is
#                            left half done. discard-lines takes the lines chosen of one or more hunks, which the lines
#                            file holds as hunk files do, every line after an @@ line marked first with * when it is
#                            chosen and a space when it is not: an added line chosen goes, a removed one comes back, the
#                            others stay, and a context line chosen changes nothing; lines that change nothing at all
#                            are refused. A new file loses them and stays, or goes whole when they are all of it; a file
#                            deleted here, and a link, whose one line ends with no line break, are refused. Its hunks
#                            are found, and its index treated, as discard-hunk has them. A path with a line break in it,
#                            one that leads out of the checkout (absolute, through .. or a linked folder), a submodule,
#                            a folder, a file in conflict and one with no changes are refused. Before anything goes, a
#                            folder of its own keeps it, under
#                            ${XDG_STATE_HOME:-~/.local/state}/forgerdr/changes/discarded, both the user's alone (700),
#                            as are forgerdr/ and changes/ when this makes them (ones already there keep their mode); it
#                            is named <UTC time>-<checkout's folder>-<path made safe>.<random> and holds before, the
#                            file as it was, bytes and all, when it was there; staged, what the index held, when it was
#                            neither HEAD's nor the file's; discarded.patch, what went as git apply takes it back: the
#                            file's diff from HEAD, binary too, or the hunk or the lines with their file's header. When
#                            git cannot read the file, any of it cannot be kept, or git fails to throw it away, nothing
#                            goes and no folder is left.
#                            The answer, alone on stdout, is that folder's path.
#                            git's own words for one, on stderr, never an editor or a prompt: what talks to origin runs
#                            with GIT_TERMINAL_PROMPT=0. Exits 0 when done, 3 when origin asked for credentials nobody
#                            can type here (the panel offers a terminal), 1 otherwise.
# FORGE_GIT_PROMPT=1 lets git ask for credentials: the panel runs fetch or run so in a terminal tab when they were asked.
# shellcheck source-path=SCRIPTDIR/..
set -euo pipefail

plugin_root="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=bin/forge-lib.sh
. "$plugin_root/bin/forge-lib.sh"

readonly DIFF_MAX="${FORGE_GIT_DIFF_MAX:-20000}"
readonly DIFF_BYTES="${FORGE_GIT_DIFF_BYTES:-4194304}"
readonly LINE_MAX=4000
# A read that writes nothing under .git: no index refresh, no lock, no fsmonitor cookie.
readonly READ=(--no-optional-locks -c core.fsmonitor=false -c core.quotePath=false)
# How bin/forge-changes.sh diff prints a file's changes, which the Changes panel shows.
readonly SHOWN=(--no-color --no-ext-diff --no-textconv --src-prefix=a/ --dst-prefix=b/)
# git diff --no-index's exit when the two sides differ, which is no failure.
readonly DIFFERS=1
# The mode git gives a submodule's entry.
readonly GITLINK=160000
# The mark of a line chosen in a lines file (discard-lines).
readonly LINE_CHOSEN="*"
# What lines_patch exits with when a line chosen is not in the diff, and when none of them is added or removed: neither
# 1 nor 2, which awk exits with when it fails.
readonly LINE_ASTRAY=4
readonly LINE_UNCHANGED=5
# How many bytes of a path a backup's name keeps.
readonly NAME_PART_MAX=80
readonly USAGE="usage: forge-git.sh refs <repo> | graph <repo> <skip> <max> | show <repo> <sha> | fetch <repo> \
| run <checkout> <op> [<arg>...]"
# The exit when origin asked for credentials that nobody can type here.
readonly NEEDS_CREDENTIALS=3
# What git, ssh and the credential helpers say when they wanted to ask for a password, a username or a passphrase.
readonly CREDENTIALS='terminal prompts disabled|could not read (Username|Password)|Permission denied \(publickey|Host key verification failed|Authentication failed|passphrase'

top_of() {
  git -C "$1" rev-parse --show-toplevel 2>/dev/null || forge_die "not in a git repository: $1"
}

read_git() {
  local folder="$1"
  shift
  git -C "$folder" "${READ[@]}" "$@"
}

# The checkouts of a repository as lines of fields split by a unit separator: folder, branch ("" when detached), HEAD's
# sha. The main one comes first. Not tabs: read joins empty fields between whitespace separators.
readonly FIELD=$'\037'
checkouts_of() {
  git -C "$1" worktree list --porcelain | awk -v field="$FIELD" '
    function flush() { if (path != "" && !skip) printf "%s%s%s%s%s\n", path, field, branch, field, sha; path = ""; branch = ""; sha = ""; skip = 0 }
    /^worktree / { flush(); path = substr($0, 10) }
    /^HEAD / { sha = substr($0, 6) }
    /^branch / { branch = substr($0, 8); sub(/^refs\/heads\//, "", branch) }
    /^bare$/ || /^prunable/ { skip = 1 }
    END { flush() }'
}

# What a checkout is in the middle of: rebase, merge, cherry-pick, revert, or nothing.
op_of() {
  local dir
  dir="$(git -C "$1" rev-parse --path-format=absolute --git-dir)"
  if [ -d "$dir/rebase-merge" ] || [ -d "$dir/rebase-apply" ]; then echo rebase
  elif [ -f "$dir/MERGE_HEAD" ]; then echo merge
  elif [ -f "$dir/CHERRY_PICK_HEAD" ]; then echo cherry-pick
  elif [ -f "$dir/REVERT_HEAD" ]; then echo revert
  fi
}

# Each checkout as a JSON line: {top, branch, sha, op, conflicts}.
heads_of() {
  local top branch sha
  checkouts_of "$1" | while IFS="$FIELD" read -r top branch sha; do
    [ -d "$top" ] || continue
    read_git "$top" diff --name-only --diff-filter=U -z 2>/dev/null \
      | jq -cRs --arg top "$top" --arg branch "$branch" --arg sha "$sha" --arg op "$(op_of "$top")" \
        '{top: $top, branch: (if $branch == "" then null else $branch end), sha: $sha,
          op: (if $op == "" then null else $op end), conflicts: (split("\u0000") | map(select(length > 0)))}'
  done
}

# The ref the base is merged into: the base on origin, else the local one; none when neither is there. Named in full: a
# tag named origin/<base> or <base>, which a fetch brings from origin, would stand in for a short name.
merged_into() {
  local repo="$1" base="$2"
  if git -C "$repo" show-ref --verify --quiet "refs/remotes/origin/$base"; then echo "refs/remotes/origin/$base"
  elif git -C "$repo" show-ref --verify --quiet "refs/heads/$base"; then echo "refs/heads/$base"
  fi
}

refs() {
  local repo base origin=false into heads merged
  [ $# -eq 1 ] || forge_die "$USAGE"
  repo="$(top_of "$1")"
  base="$(forge_base_branch "$repo")"
  ! git -C "$repo" remote get-url origin >/dev/null 2>&1 || origin=true
  heads="$(heads_of "$repo" | jq -cs .)"
  into="$(merged_into "$repo" "$base")"
  merged="[]"
  # Names stripped of refs/heads/, refs/tags/ or refs/remotes/, never :short, which git prefixes (heads/main) when a
  # tag of the same name would stand in for it.
  [ -z "$into" ] || merged="$(read_git "$repo" branch --format='%(refname:lstrip=2)' --merged "$into" | jq -cRn '[inputs]')"
  read_git "$repo" for-each-ref --format='%(refname:lstrip=2)%09%(objectname)%09%(upstream:lstrip=2)%09%(upstream:track,nobracket)' refs/heads \
    | jq -cRn --arg base "$base" --argjson heads "$heads" --argjson merged "$merged" '
        def count($word): (capture($word + " (?<n>[0-9]+)").n // "0") | tonumber;
        [inputs | split("\t") | . as [$name, $sha, $upstream, $track]
          | ($heads | map(select(.branch == $name)) | first | .top) as $worktree
          | ($name != $base and ($merged | index([$name]) != null)) as $held
          | {name: $name, sha: $sha, upstream: (if $upstream == "" or $track == "gone" then null else $upstream end),
             ahead: ($track | count("ahead")), behind: ($track | count("behind")), worktree: $worktree,
             held: $held, merged: ($held and $worktree == null)}]' \
    > "$scratch/local"
  read_git "$repo" for-each-ref --format='%(refname)%09%(objectname)' refs/remotes/origin \
    | jq -cRn '[inputs | split("\t") | select(.[0] != "refs/remotes/origin/HEAD")
        | {name: (.[0] | ltrimstr("refs/remotes/")), sha: .[1]}]' > "$scratch/remote"
  # An annotated tag points at its commit through *objectname; a lightweight one is the commit itself.
  read_git "$repo" for-each-ref --format='%(refname:lstrip=2)%09%(*objectname)%09%(objectname)' refs/tags \
    | jq -cRn '[inputs | split("\t") | {name: .[0], sha: (if .[1] == "" then .[2] else .[1] end)}]' > "$scratch/tags"
  read_git "$repo" stash list --format='%gd%x09%H%x09%gs' 2>/dev/null \
    | jq -cRn '[inputs | split("\t") | {ref: .[0], sha: .[1], message: (.[2:] | join("\t"))}]' > "$scratch/stashes"
  jq -cn --arg repo "$repo" --arg base "$base" --argjson origin "$origin" --argjson heads "$heads" \
    --slurpfile local "$scratch/local" --slurpfile remote "$scratch/remote" --slurpfile tags "$scratch/tags" \
    --slurpfile stashes "$scratch/stashes" \
    '{repo: $repo, base: $base, origin: $origin,
      head: ($heads | map({key: .top, value: del(.top)}) | from_entries),
      local: $local[0], remote: $remote[0], tags: $tags[0], stashes: $stashes[0]}'
}

graph() {
  local repo skip max top branch sha detached=()
  [ $# -eq 3 ] || forge_die "$USAGE"
  repo="$(top_of "$1")"
  [[ "$2" =~ ^[0-9]+$ && "$3" =~ ^[0-9]+$ ]] || forge_die "skip and max are counts: $2 $3"
  skip="$2"
  max="$3"
  # A checkout on no branch (a rebase midway, a commit checked out) starts from its HEAD.
  while IFS="$FIELD" read -r top branch sha; do
    [ -n "$branch" ] || [ -z "$sha" ] || detached+=("$sha")
  done < <(checkouts_of "$repo")
  # An empty repository has nothing to start from.
  if [ -z "$(git -C "$repo" for-each-ref --count=1 refs/heads refs/remotes/origin refs/tags)" ] && [ ${#detached[@]} -eq 0 ]; then
    echo "[]"
    return
  fi
  # A field per line: an author's name, whoever wrote the commit, holds any byte but a newline, and %s folds the subject
  # onto one line.
  read_git "$repo" log --branches --remotes=origin --tags ${detached[@]+"${detached[@]}"} --topo-order -z \
    --skip="$skip" --max-count="$max" \
    --format='%H%n%P%n%at%n%an%n%s' \
    | jq -cRs 'split("\u0000") | map(select(length > 0) | split("\n")
        | {sha: .[0], parents: (.[1] | split(" ") | map(select(length > 0))), author: .[3], at: (.[2] | tonumber),
           subject: (.[4:] | join("\n"))})'
}

show() {
  local repo sha
  [ $# -eq 2 ] || forge_die "$USAGE"
  repo="$(top_of "$1")"
  sha="$(git -C "$repo" rev-parse --verify -q "$2^{commit}")" || forge_die "no such commit: $2"
  read_git "$repo" show --format= --no-color --no-ext-diff --no-textconv --diff-merges=first-parent \
    --src-prefix=a/ --dst-prefix=b/ "$sha" | forge_cut_diff "$DIFF_MAX" "$DIFF_BYTES" "$LINE_MAX"
}

# git, changing things, in a checkout: never an editor (a merge, a revert and a rebase take git's own message). Exits 1
# when it fails, its words on stderr.
change() {
  local top="$1"
  shift
  GIT_EDITOR=true git -C "$top" "$@" || exit 1
}

# git, talking to origin: never a prompt, nor a credential manager's window. Exits NEEDS_CREDENTIALS when it wanted one,
# 1 when it failed otherwise.
remote() {
  local top="$1" status=0
  shift
  if [ "${FORGE_GIT_PROMPT:-}" = 1 ]; then
    GIT_EDITOR=true git -C "$top" "$@" || exit 1
    return
  fi
  GIT_TERMINAL_PROMPT=0 GCM_INTERACTIVE=never GIT_EDITOR=true git -C "$top" "$@" 2> "$scratch/stderr" || status=$?
  cat "$scratch/stderr" >&2
  [ "$status" -eq 0 ] || { ! grep -qE "$CREDENTIALS" "$scratch/stderr" || exit "$NEEDS_CREDENTIALS"; exit 1; }
}

fetch() {
  local repo
  [ $# -eq 1 ] || forge_die "$USAGE"
  repo="$(top_of "$1")"
  git -C "$repo" remote get-url origin >/dev/null 2>&1 || forge_die "no origin in $repo"
  remote "$repo" fetch --prune --quiet origin
}

# The message git writes for a merge, naming the branch as git does: the panel passes full refs, which git would copy
# into the message as they are.
merge_message() {
  case "$1" in
    refs/remotes/*) printf "Merge remote-tracking branch '%s'" "${1#refs/remotes/}" ;;
    refs/heads/*) printf "Merge branch '%s'" "${1#refs/heads/}" ;;
    *) printf "Merge branch '%s'" "$1" ;;
  esac
}

# Each argument is a name, a commit or a stash, never an option git would take in its place, nor a forced refspec.
plain() {
  local arg
  for arg in "$@"; do
    case "$arg" in -* | +*) forge_die "not a name: $arg" ;; esac
  done
}

# Dies unless the stash at a place is still the commit read there.
same_stash() {
  [ "$(git -C "$1" rev-parse --verify -q "$2" 2>/dev/null)" = "$3" ] || forge_die "$2 is not the stash read any more: read again"
}

# Deletes branches the base holds, every one checked before any goes; git branch -d alone would ask HEAD or each
# branch's upstream instead.
clean() {
  local top="$1" into branch
  shift
  into="$(merged_into "$top" "$(forge_base_branch "$top")")"
  [ -n "$into" ] || forge_die "no base to tell merged branches by"
  for branch in "$@"; do
    git -C "$top" merge-base --is-ancestor "refs/heads/$branch" "$into" 2>/dev/null || forge_die "$into does not hold $branch"
  done
  change "$top" branch -D "$@"
}

# Why something was not done to one of several branches, on one line: git's and forgerdr's words without their prefix,
# nor the branch's name they may start with; without git's hints, nor what a pull's fetch and merge tell as they go.
reason_of() {
  local name="$1" said
  said="$(printf '%s\n' "$2" |
    sed -E -e '/^(hint:|From |Auto-merging )/d' -e '/^[[:space:]]+([0-9a-f]+\.\.\.?[0-9a-f]+|\* \[|\+ [0-9a-f])/d' \
      -e 's/^(error|fatal|warning|forgerdr): ?//' -e '/^[[:space:]]*$/d' |
    paste -sd"$FIELD" - | sed "s/$FIELD/; /g")"
  printf '%s' "${said#"$name "}"
}

# What git said first of why it failed as a whole, from what it wrote to stderr in a file.
first_said() {
  grep -m 1 -E '^(fatal|error):' "$1" || tail -n 1 "$1"
}

# Says how many of several branches were not done and why, one a line, and fails; says nothing when all were done.
not_done() {
  local verb="$1" total="$2"
  shift 2
  [ $# -gt 0 ] || return 0
  { printf '%s of %s not %s:\n' "$#" "$total" "$verb"; printf '\t%s\n' "$@"; } >&2
  exit 1
}

# What a push said of each ref it did not send, name: why, from its --porcelain lines on stdin.
refused_refs() {
  awk -F'\t' '$1 == "!" {
    to = $2; sub(/^[^:]*:refs\/heads\//, "", to)
    why = $3
    if (why ~ /\(stale info\)/) why = "origin has commits since it was shown: look again"
    else if (why ~ /\(fetch first\)|\(non-fast-forward\)/) why = "origin has commits it lacks: pull or rebase it first"
    print to ": " why
  }'
}

# Deletes branches chosen together, each still at the commit it was shown at (one gone already counts as deleted). A
# local one goes by force, the panel having asked about its unpushed commits, the linked worktree that has it open
# removed first as free_branch does; one open in the checkout acted in or in the main checkout stays. Origin's go in
# one push, each only while origin has the commit shown; one origin no longer has is not pushed, a lease on it being
# refused as one on a branch that moved is, and only the ref it was shown by goes. It goes on past a branch it cannot
# delete.
delete_branches() {
  local top="$1" ref sha name folder branch at main reason status=0 total
  local -a locals=() remotes=() failed=() leases=() specs=() unsent=()
  shift
  total=$(($# / 2))
  [ $# -gt 0 ] && [ $(($# % 2)) -eq 0 ] ||
    forge_die "delete-branches takes branches, each with the commit it was shown at"
  while [ $# -gt 0 ]; do
    ref="$1" sha="$2"
    shift 2
    [[ "$sha" =~ ^[0-9a-f]{40}([0-9a-f]{24})?$ ]] || forge_die "not a commit: $sha"
    case "$ref" in
      refs/heads/?*) locals+=("${ref#refs/heads/}" "$sha") ;;
      refs/remotes/origin/?*) remotes+=("${ref#refs/remotes/origin/}" "$sha") ;;
      *) forge_die "not a branch here or of origin: $ref" ;;
    esac
  done
  set -- "${locals[@]+"${locals[@]}"}"
  while [ $# -gt 0 ]; do
    name="$1" sha="$2"
    shift 2
    reason="$( (
      at="$(git -C "$top" rev-parse --verify -q "refs/heads/$name")" || exit 0
      [ "$at" = "$sha" ] || forge_die "changed since it was shown: look again"
      main=""
      while IFS="$FIELD" read -r folder branch at; do
        [ -n "$main" ] || main="$folder"
        [ "$branch" = "$name" ] || continue
        [ "$folder" != "$top" ] || forge_die "open in this checkout: switch it to another branch first"
        [ "$folder" != "$main" ] || forge_die "open in the main checkout, $folder"
        free_branch "$top" "$name" "$folder"
      done < <(checkouts_of "$top")
      change "$top" branch -D -- "$name" >/dev/null
    ) 2>&1)" || failed+=("$name: $(reason_of "$name" "$reason")")
  done
  if [ ${#remotes[@]} -gt 0 ]; then
    (remote "$top" ls-remote --heads origin) >"$scratch/heads" 2>"$scratch/said" || status=$?
    [ "$status" -ne "$NEEDS_CREDENTIALS" ] || { cat "$scratch/said" >&2; exit "$NEEDS_CREDENTIALS"; }
    set -- "${remotes[@]}"
    while [ $# -gt 0 ]; do
      if [ "$status" -ne 0 ]; then
        unsent+=("$1")
      elif awk -F'\t' -v ref="refs/heads/$1" '$2 == ref { found = 1 } END { exit !found }' "$scratch/heads"; then
        leases+=("--force-with-lease=refs/heads/$1:$2")
        specs+=(":refs/heads/$1")
      else
        git -C "$top" update-ref -d "refs/remotes/origin/$1" "$2" 2>/dev/null || true
      fi
      shift 2
    done
  fi
  if [ ${#specs[@]} -gt 0 ]; then
    (remote "$top" push --porcelain origin "${leases[@]}" "${specs[@]}") >"$scratch/pushed" 2>"$scratch/said" ||
      status=$?
    [ "$status" -ne "$NEEDS_CREDENTIALS" ] || { cat "$scratch/said" >&2; exit "$NEEDS_CREDENTIALS"; }
    while IFS= read -r reason; do failed+=("origin/$reason"); done < <(refused_refs <"$scratch/pushed")
    if [ "$status" -ne 0 ] && ! grep -q '^!' "$scratch/pushed"; then
      for ref in "${specs[@]}"; do unsent+=("${ref#:refs/heads/}"); done
    fi
  fi
  if [ ${#unsent[@]} -gt 0 ]; then
    reason="$(reason_of "" "$(first_said "$scratch/said")")"
    for name in "${unsent[@]}"; do failed+=("origin/$name: $reason"); done
  fi
  not_done deleted "$total" "${failed[@]+"${failed[@]}"}"
}

# Pushes branches chosen together in one push, each to origin's of its name and following it from then on; one origin
# refuses, or one gone here since it was shown, does not stop the others.
push_branches() {
  local top="$1" name reason status=0
  local -a specs=() failed=()
  shift
  [ $# -gt 0 ] || forge_die "push-branches takes the branches to push"
  for name in "$@"; do
    if git -C "$top" show-ref --verify -q "refs/heads/$name"; then
      specs+=("refs/heads/$name:refs/heads/$name")
    else
      failed+=("$name: no such branch here any more")
    fi
  done
  [ ${#specs[@]} -gt 0 ] || not_done pushed "$#" "${failed[@]}"
  (remote "$top" push --porcelain -u origin "${specs[@]}") >"$scratch/pushed" 2>"$scratch/said" || status=$?
  [ "$status" -ne "$NEEDS_CREDENTIALS" ] || { cat "$scratch/said" >&2; exit "$NEEDS_CREDENTIALS"; }
  while IFS= read -r reason; do failed+=("$reason"); done < <(refused_refs <"$scratch/pushed")
  if [ "$status" -ne 0 ] && ! grep -q '^!' "$scratch/pushed"; then
    reason="$(reason_of "" "$(first_said "$scratch/said")")"
    for name in "${specs[@]}"; do failed+=("${name##*:refs/heads/}: $reason"); done
  fi
  not_done pushed "$#" "${failed[@]+"${failed[@]}"}"
}

# Pulls branches chosen together, each as pull does one: in the checkout that has it open, else a fast-forward to
# origin's (fast_forward). It goes on past a branch it cannot pull; credentials asked for by any fail the whole, so it
# runs again where git can ask.
pull_branches() {
  local top="$1" name folder branch at open reason status credentials=""
  local -a failed=()
  shift
  [ $# -gt 0 ] || forge_die "pull-branches takes the branches to pull"
  for name in "$@"; do
    open=""
    while IFS="$FIELD" read -r folder branch at; do
      [ "$branch" != "$name" ] || open="$folder"
    done < <(checkouts_of "$top")
    status=0
    # A merge's conflicts are told on stdout.
    if [ -n "$open" ]; then
      reason="$( (remote "$open" pull --no-edit) 2>&1)" || status=$?
    else
      reason="$( (fast_forward "$top" "$name") 2>&1)" || status=$?
    fi
    [ "$status" -ne "$NEEDS_CREDENTIALS" ] || credentials="$reason"
    [ "$status" -eq 0 ] || failed+=("$name: $(reason_of "$name" "$reason")")
  done
  [ -z "$credentials" ] || { printf '%s\n' "$credentials" >&2; exit "$NEEDS_CREDENTIALS"; }
  not_done pulled "$#" "${failed[@]+"${failed[@]}"}"
}

# The branch of origin a local one follows, in full; dies when it follows none there.
origin_merge() {
  local top="$1" branch="$2"
  [ "$(git -C "$top" config "branch.$branch.remote" 2>/dev/null)" = origin ] || forge_die "$branch follows no branch of origin"
  git -C "$top" config "branch.$branch.merge" || forge_die "$branch follows no branch of origin"
}

# Dies when a checkout of the repository has a branch open.
open_nowhere() {
  local top="$1" branch="$2" folder name sha
  while IFS="$FIELD" read -r folder name sha; do
    [ "$name" != "$branch" ] || forge_die "$branch is open in $folder: pull it there"
  done < <(checkouts_of "$top")
}

# Brings a branch open nowhere to what origin has of the branch it follows, only when that is a fast-forward: git fetch
# refuses anything else.
fast_forward() {
  local top="$1" branch="$2" merge status=0
  # Exits on its own words: a caller in an || list, as pull_branches is, runs with errexit off.
  merge="$(origin_merge "$top" "$branch")" || exit 1
  open_nowhere "$top" "$branch"
  (remote "$top" fetch origin "$merge:refs/heads/$branch") || status=$?
  [ "$status" -ne 0 ] || return 0
  [ "$status" -ne "$NEEDS_CREDENTIALS" ] || exit "$NEEDS_CREDENTIALS"
  ! grep -qs 'non-fast-forward' "$scratch/stderr" || forge_die "$branch is not a fast-forward of origin's: rebase or merge it in a checkout"
  exit 1
}

# Removes the linked worktree that has a branch open, so the branch can be checked out or deleted elsewhere, as the
# forge's Remove worktree does: bin/forge-worktree-remove.sh refuses uncommitted work, a golem at work there and unsaved
# files in its IDE, and closes its spaces. Never the main checkout, nor a worktree that no longer has that branch open.
free_branch() {
  local top="$1" branch="$2" worktree="$3" folder name sha main=""
  [ "$worktree" != "$top" ] || forge_die "$worktree is the checkout this acts in; remove it from its space"
  while IFS="$FIELD" read -r folder name sha; do
    [ -n "$main" ] || main="$folder"
    [ "$folder" = "$worktree" ] || continue
    [ "$folder" != "$main" ] || forge_die "$worktree is the main checkout: change its branch in its own space"
    [ "$name" = "$branch" ] || forge_die "$worktree does not have $branch open any more: read again"
    "$plugin_root/bin/forge-worktree-remove.sh" "$worktree" >/dev/null || forge_die "$worktree stays, and so does $branch"
    return 0
  done < <(checkouts_of "$top")
  forge_die "$worktree is not a checkout of this repository"
}

# Whether the base (on origin, else the local one) holds a branch: deleting it loses nothing, whatever HEAD is on.
held_by_base() {
  local top="$1" branch="$2" into
  into="$(merged_into "$top" "$(forge_base_branch "$top")")"
  [ -n "$into" ] && git -C "$top" merge-base --is-ancestor "refs/heads/$branch" "$into" 2>/dev/null
}

# Dies unless delete would delete a branch: the base holds it, or git branch -d would take it (merged into its
# upstream when that is there, else into HEAD). Asked before its worktree goes, so a refusal leaves both.
deletable() {
  local top="$1" branch="$2" into
  ! held_by_base "$top" "$branch" || return 0
  into="$(git -C "$top" for-each-ref --format='%(upstream)' "refs/heads/$branch")"
  if [ -z "$into" ] || ! git -C "$top" show-ref --verify --quiet "$into"; then into=HEAD; fi
  git -C "$top" merge-base --is-ancestor "refs/heads/$branch" "$into" || forge_die "$branch is not fully merged; its worktree stays"
}

# Dies unless the checkout acted in can switch to a branch: in the middle of no operation, and no local change or
# untracked file there that the switch would overwrite (git read-tree's dry run, the merge git switch makes). Asked
# before the branch's worktree goes, so a refusal leaves it.
switchable() {
  local top="$1" branch="$2" state
  state="$(op_of "$top")"
  [ -z "$state" ] || forge_die "$top is in the middle of a $state: continue or abort it first; the worktree stays"
  git -C "$top" update-index -q --refresh >/dev/null 2>&1 || true
  git -C "$top" read-tree -m -u -n HEAD "refs/heads/$branch" || forge_die "the switch would overwrite changes in $top; the worktree stays"
}

# HEAD's commit, or the empty tree when the checkout has none yet: what its changes are read from.
head_of() {
  git -C "$1" rev-parse --verify -q 'HEAD^{commit}' || git -C "$1" hash-object -t tree /dev/null
}

# Dies unless a path given for a checkout stays in it: not absolute, no .. step, and the nearest folder on its way that
# is there, a link to a folder followed, inside the checkout's top.
inside() {
  local top="$1" path="$2" folder real
  case "/$path/" in //* | */../*) forge_die "$path leads out of $top" ;; esac
  folder="$(dirname -- "$path")"
  while [ ! -d "$top/$folder" ]; do folder="$(dirname -- "$folder")"; done
  real="$(cd "$top/$folder" && pwd -P)"
  case "$real/" in "$(cd "$top" && pwd -P)"/*) ;; *) forge_die "$path leads out of $top" ;; esac
}

# Whether a path is a submodule, in the index or in HEAD.
gitlink() {
  local entry
  while IFS= read -r -d '' entry; do
    [ "${entry%% *}" != "$GITLINK" ] || [ "${entry#*$'\t'}" != "$2" ] || return 0
  done < <(git -C "$1" --literal-pathspecs ls-files -s -z -- "$2"
    git -C "$1" --literal-pathspecs ls-tree -z HEAD -- "$2" 2>/dev/null)
  return 1
}

# The two letters git status gives a file of a checkout, the index's then the checkout's (?? when it is untracked);
# dies when the path holds a line break, leads out of the checkout, is a submodule or a folder, is in conflict or has no
# changes.
file_state() {
  local top="$1" path="$2" entry
  # Where it leads could not be told: $(dirname) drops the line breaks it ends with.
  case "$path" in *$'\n'*) forge_die "a path with a line break in it is refused: discard it in a terminal" ;; esac
  inside "$top" "$path"
  ! gitlink "$top" "$path" || forge_die "$path is a submodule: discard its changes in its own checkout"
  [ ! -d "$top/$path" ] || [ -L "$top/$path" ] || forge_die "$path is a folder: discard its files one by one"
  while IFS= read -r -d '' entry; do
    [ "${entry:3}" = "$path" ] || continue
    case "${entry:0:2}" in DD | AA | *U*) forge_die "$path is in conflict: resolve it first" ;; esac
    printf '%s\n' "${entry:0:2}"
    return
  done < <(git -C "$top" --literal-pathspecs status --porcelain=v1 -z --untracked-files=all --no-renames -- "$path")
  forge_die "$path has no changes in $top"
}

# Writes a file's diff as bin/forge-changes.sh diff prints it, from HEAD to what the checkout holds, a new file's against
# nothing; dies when git could not read it. Arguments: the checkout's top, what its changes are read from (head_of), the
# path, its state (file_state), the file to write, then git diff's own options.
file_diff() {
  local top="$1" from="$2" path="$3" state="$4" out="$5" status=0
  shift 5
  if [ "$state" = "??" ]; then
    read_git "$top" diff --no-index "${SHOWN[@]}" "$@" -- /dev/null "$path" > "$out" || status=$?
  else
    read_git "$top" --literal-pathspecs diff "${SHOWN[@]}" --no-renames "$@" "$from" -- "$path" > "$out" || status=$?
  fi
  # git diff --no-index exits DIFFERS when it could not read the file too, and a new file always has a diff.
  if [ "$status" -gt "$DIFFERS" ] || { [ "$state" = "??" ] && [ ! -s "$out" ]; }; then
    forge_die "could not read the changes of $path: nothing was discarded"
  fi
}

# Which hunk of a diff, counted from 1, a hunk file holds as the panel showed it; nothing when none is. Lines that start
# with "\" (no newline at the end, the diff cut) and empty ones are left out on both sides: the panel keeps neither.
# Compared as strings, line by line, a hunk dropped at its first line that differs.
hunk_number() {
  LC_ALL=C awk '
    function kept() { return $0 != "" && substr($0, 1, 1) != "\\" }
    function check() { if (n && same && at == wanted) { print n; found = 1; exit } }
    FILENAME == ARGV[1] { if (kept()) want[++wanted] = $0 ""; next }
    /^@@ / { check(); n++; at = 0; same = 1 }
    n && same && kept() { at++; same = at <= wanted && ($0 "") == want[at] }
    END { if (!found) check() }' "$1" "$2"
}

# A diff's header, but for a change of mode, which no hunk holds, and its hunk of a number.
one_hunk() {
  LC_ALL=C awk -v want="$1" '/^@@ / { n++ } !n && /^(old|new) mode / { next } !n || n == want' "$2"
}

safe() {
  printf '%s' "$1" | LC_ALL=C tr -c 'A-Za-z0-9._-' '_' | cut -c "1-$NAME_PART_MAX"
}

# Makes the folder a discard keeps what goes in, named by the time, the checkout and the path, and unlike any other,
# under ${XDG_STATE_HOME:-~/.local/state}/forgerdr/changes/discarded, the user's alone. The folders on the way that this
# makes are the user's alone too; the ones already there are left as they are. Prints it.
backup_folder() {
  local top="$1" path="$2" folder="${XDG_STATE_HOME:-$HOME/.local/state}" name
  mkdir -p "$folder" || return 1
  for name in forgerdr changes discarded; do
    folder="$folder/$name"
    [ -d "$folder" ] || mkdir -m 700 "$folder" || [ -d "$folder" ] || return 1
  done
  chmod 700 "$folder" \
    && mktemp -d "$folder/$(date -u +%Y%m%dT%H%M%SZ)-$(safe "${top##*/}")-$(safe "$path").XXXXXX"
}

# Dies, nothing discarded yet, when what goes could not be kept, taking away the folder made for it.
unkept() {
  rm -rf "$2"
  forge_die "could not keep $1 in $2: nothing was discarded"
}

# Keeps what is about to go of a file in a folder made for it: before, the file as it was, when it is there; staged,
# what the index holds, when it is neither HEAD's file nor the checkout's; discarded.patch, the patch of what goes.
# Prints the folder; dies when any of it cannot be kept, before anything goes.
keep() {
  local top="$1" path="$2" state="$3" patch="$4" backup
  backup="$(backup_folder "$top" "$path")" || forge_die "could not make a folder to keep $path in: nothing was discarded"
  [ ! -e "$top/$path" ] && [ ! -L "$top/$path" ] || cp -RP "$top/$path" "$backup/before" || unkept "$path" "$backup"
  case "$state" in
    [MAT][MTD]) git -C "$top" cat-file blob ":0:$path" > "$backup/staged" || unkept "$path" "$backup" ;;
  esac
  cp "$patch" "$backup/discarded.patch" || unkept "$path" "$backup"
  printf '%s\n' "$backup"
}

# Takes back what keep kept for a discard git failed to make, then exits.
unkeep() {
  rm -rf "$(cat "$scratch/kept")"
  exit 1
}

# Throws away all of a file's changes, kept first with their patch; prints where they were kept.
throw_away() {
  local top="$1" path="$2" state="$3" patch="$4"
  keep "$top" "$path" "$state" "$patch" > "$scratch/kept"
  case "$state" in
    "??") rm -f -- "$top/$path" || unkeep ;;
    A? | ?A) (change "$top" --literal-pathspecs rm -q -f -- "$path") >&2 || unkeep ;;
    *) (change "$top" --literal-pathspecs restore --source=HEAD --staged --worktree -- "$path") >&2 || unkeep ;;
  esac
  cat "$scratch/kept"
}

discard() {
  local top="$1" path="$2" state
  state="$(file_state "$top" "$path")"
  file_diff "$top" "$(head_of "$top")" "$path" "$state" "$scratch/patch" --binary
  throw_away "$top" "$path" "$state" "$scratch/patch"
}

# Takes a patch of a file's changes off it, kept first: from the checkout's file alone when nothing of the file is
# staged, from the index too when all of it is; prints where it was kept. Arguments: the checkout, the path, its state,
# HEAD, the patch, and what to say when it no longer comes off cleanly.
take_patch() {
  local top="$1" path="$2" state="$3" from="$4" patch="$5" refused="$6" where=()
  # Stat times brought up to date, or git apply --index would take a file the index holds as changed.
  git -C "$top" update-index -q --refresh >/dev/null 2>&1 || true
  if ! git -C "$top" --literal-pathspecs diff --cached --quiet "$from" -- "$path"; then
    git -C "$top" --literal-pathspecs diff --quiet -- "$path" || forge_die "$path has changes staged and changes that \
are not: discard the whole file, or stage or unstage all of it first"
    where=(--index)
  fi
  git -C "$top" apply --check -R --whitespace=nowarn ${where[@]+"${where[@]}"} "$patch" || forge_die "$refused"
  keep "$top" "$path" "$state" "$patch" > "$scratch/kept"
  (change "$top" apply -R --whitespace=nowarn ${where[@]+"${where[@]}"} "$patch") >&2 || unkeep
  cat "$scratch/kept"
}

# Throws away the hunk of a file HEAD has, which the diff read holds at a number, as take_patch has a patch go.
take_hunk() {
  one_hunk "$5" "$scratch/diff" > "$scratch/hunk.patch"
  take_patch "$1" "$2" "$3" "$4" "$scratch/hunk.patch" "this hunk no longer comes off $2 cleanly: look again"
}

discard_hunk() {
  local top="$1" path="$2" hunk="$3" state from number
  [ -f "$hunk" ] && [ -r "$hunk" ] || forge_die "no hunk to read in $hunk"
  # awk would take a name with = in it for an assignment, and - for what it reads.
  case "$hunk" in /*) ;; *) hunk="./$hunk" ;; esac
  state="$(file_state "$top" "$path")"
  # Its diff deletes one file and adds another of the same name.
  case "$state" in T? | ?T) forge_die "$path changed its type: discard the whole file" ;; esac
  from="$(head_of "$top")"
  file_diff "$top" "$from" "$path" "$state" "$scratch/diff"
  forge_cut_diff "$DIFF_MAX" "$DIFF_BYTES" "$LINE_MAX" < "$scratch/diff" > "$scratch/shown"
  number="$(hunk_number "$hunk" "$scratch/shown")"
  [ -n "$number" ] || forge_die "this hunk changed since it was shown: look again"
  case "$state" in
    # A new file's one hunk is all of it.
    "??" | A? | ?A)
      file_diff "$top" "$from" "$path" "$state" "$scratch/patch" --binary
      throw_away "$top" "$path" "$state" "$scratch/patch" ;;
    *) take_hunk "$top" "$path" "$state" "$from" "$number" ;;
  esac
}

# Splits a lines file into one hunk file a hunk, as hunk_number reads them (<prefix>.<n>), and the lines chosen in each,
# "<n> <line>" a line, counted as hunk_number counts them (<prefix>.chosen). Prints how many hunks it holds; exits 1
# on a line marked with anything but the two marks.
split_lines() {
  LC_ALL=C awk -v out="$2" -v chosen="$LINE_CHOSEN" '
    function kept(line) { return line != "" && substr(line, 1, 1) != "\\" }
    BEGIN { printf "" > (out ".chosen") }
    /^@@ / { if (n) close(file); n++; file = out "." n; print > file; at = 0; next }
    !n { exit 1 }
    {
      mark = substr($0, 1, 1)
      if (mark != chosen && mark != " ") exit 1
      line = substr($0, 2)
      print line > file
      if (!kept(line)) next
      at++
      if (mark == chosen) print n " " at > (out ".chosen")
    }
    END { print n + 0 }' "$1"
}

# The patch of the lines chosen of a file's diff, which git apply -R takes off it: in each hunk a line chosen keeps its
# sign, an added one not chosen stays as context and a removed one not chosen is left out, the counts and starts made
# again; a context line chosen changes nothing. A "\" line goes with the line it follows, but a removed line's, which
# says it ended the old side, is left out once a line after it stays there: the line comes back with its line break. A
# new file's header becomes a change's, since the file stays. An empty line is a context line diff.suppressBlankEmpty
# left blank. Arguments: the lines chosen ("<hunk> <line>", counted as hunk_number counts them), the diff, 1 for a new
# file; exits LINE_ASTRAY when a line chosen is not in the diff, LINE_UNCHANGED when the patch would change nothing:
# none of them is added or removed, or they are a removed line and the same line added again.
lines_patch() {
  LC_ALL=C awk -v new="$3" -v astray="$LINE_ASTRAY" -v unchanged="$LINE_UNCHANGED" '
    function flush(  start, k, sign, side, olds, news) {
      if (!keep || !any) return
      start = from + offset + (taken == 0 && put > 0 ? -1 : 0) + (put == 0 && taken > 0 ? 1 : 0)
      printf "@@ -%d,%d +%d,%d @@%s\n", start, taken, from, put, rest
      for (k = 1; k <= count; k++) {
        if (k in dropped) continue
        print body[k]
        sign = substr(body[k], 1, 1)
        if (sign != "\\") side = sign
        if (side != "+") olds = olds body[k] "\n"
        if (side != "-") news = news body[k] "\n"
      }
      # A "\" line is the side of the line it follows; a removed line and an added one of the same text are the same.
      gsub(/(^|\n)[-+ ]/, "\n", olds); gsub(/(^|\n)[-+ ]/, "\n", news)
      if (olds != news) changed = 1
      offset += taken - put
    }
    function stays(line) {
      body[++count] = line; taken++
      if (ended) { dropped[ended] = 1; ended = 0 }
    }
    FILENAME == ARGV[1] { wanted[$1 " " $2] = 1; hunks[$1] = 1; total++; next }
    /^@@ / {
      flush()
      n++; at = 0; count = 0; any = 0; taken = 0; put = 0; last = ""; ended = 0; keep = n in hunks
      split("", dropped)
      split($3, plus, ",")
      from = substr(plus[1], 2) + 0
      rest = substr($0, index(substr($0, 3), "@@") + 4)
      next
    }
    !n {
      if (/^(old|new) mode /) next
      if (new && (/^new file mode / || /^index / || /^--- /)) next
      if (new && /^\+\+\+ "b\//) print "--- \"a/" substr($0, 8)
      else if (new && /^\+\+\+ b\//) print "--- a/" substr($0, 7)
      print
      next
    }
    !keep { next }
    /^\\/ {
      if (last == "") next
      body[++count] = $0
      if (last == "-") ended = count
      next
    }
    $0 == "" { stays(" "); put++; last = " "; next }
    {
      sign = substr($0, 1, 1)
      at++
      chosen = (n " " at) in wanted
      if (chosen) found++
      if (chosen && sign != " ") any = 1
      if (sign == "+" && chosen) { body[++count] = $0; put++; last = "+" }
      else if (sign == "+") { stays(" " substr($0, 2)); put++; last = " " }
      else if (sign == "-" && chosen) { stays($0); last = "-" }
      else if (sign == "-") last = ""
      else { stays($0); put++; last = " " }
    }
    END { flush(); if (found != total) exit astray; if (!changed) exit unchanged }' "$1" "$2"
}

# Throws away the lines chosen of a file's hunks, which a lines file holds: each hunk as the panel showed it, as a hunk
# file holds one, every line after its @@ line marked first, * when it is chosen, a space when it is not. A file HEAD
# has loses them as take_hunk has a hunk go; a new file loses them and stays, unless they are all of it, when it goes
# whole as discard has it go. Prints where they were kept.
discard_lines() {
  local top="$1" path="$2" lines="$3" state from count number k taken all new=0
  [ -f "$lines" ] && [ -r "$lines" ] || forge_die "no lines to read in $lines"
  case "$lines" in /*) ;; *) lines="./$lines" ;; esac
  state="$(file_state "$top" "$path")"
  case "$state" in
    T? | ?T) forge_die "$path changed its type: discard the whole file" ;;
    D? | ?D) forge_die "$path is deleted here: bring back its hunk or all of it" ;;
  esac
  count="$(split_lines "$lines" "$scratch/want")" || forge_die "$lines is no lines file: look again"
  [ -s "$scratch/want.chosen" ] || forge_die "no changed line chosen in $lines"
  from="$(head_of "$top")"
  file_diff "$top" "$from" "$path" "$state" "$scratch/diff"
  forge_cut_diff "$DIFF_MAX" "$DIFF_BYTES" "$LINE_MAX" < "$scratch/diff" > "$scratch/shown"
  : > "$scratch/chosen"
  for ((k = 1; k <= count; k++)); do
    number="$(hunk_number "$scratch/want.$k" "$scratch/shown")"
    [ -n "$number" ] || forge_die "these lines changed since they were shown: look again"
    awk -v k="$k" -v number="$number" '$1 == k { print number, $2 }' "$scratch/want.chosen" >> "$scratch/chosen"
  done
  # A hunk given twice chooses its lines once.
  LC_ALL=C sort -u -o "$scratch/chosen" "$scratch/chosen"
  case "$state" in
    "??" | A? | ?A)
      # A new file's one hunk is all of it: every line of it chosen, it goes whole.
      taken="$(grep -c '' "$scratch/chosen")"
      all="$(awk '/^@@ /{ n++; next } n && $0 != "" && substr($0, 1, 1) != "\\"' "$scratch/diff" | grep -c '')"
      if [ "$taken" -eq "$all" ]; then
        file_diff "$top" "$from" "$path" "$state" "$scratch/patch" --binary
        throw_away "$top" "$path" "$state" "$scratch/patch"
        return
      fi
      new=1 ;;
  esac
  # A link's one line is where it leads, with no line break after it: a part of it would lead somewhere else.
  if awk '/^@@ /{ exit } /^index .* 120000$/ || /^(new file |deleted file |old |new )mode 120000$/{ link = 1 }
      END { exit !link }' "$scratch/diff"; then
    forge_die "$path is a link: discard its hunk or all of it"
  fi
  lines_patch "$scratch/chosen" "$scratch/diff" "$new" > "$scratch/lines.patch" || case $? in
    "$LINE_UNCHANGED") forge_die "the lines chosen in $lines change nothing: choose others" ;;
    "$LINE_ASTRAY") forge_die "these lines changed since they were shown: look again" ;;
    *) forge_die "could not make the patch of these lines: nothing was discarded" ;;
  esac
  take_patch "$top" "$path" "$state" "$from" "$scratch/lines.patch" \
    "these lines no longer come off $path cleanly: look again"
}

takes() {
  [ "$1" -eq "$2" ] || forge_die "$3 takes $1 argument(s)"
}

run_op() {
  local top op state
  [ $# -ge 2 ] || forge_die "$USAGE"
  top="$(top_of "$1")"
  op="$2"
  shift 2
  case "$op" in
    ours | theirs | resolve | discard) takes 1 $# "$op" ;;
    discard-hunk | discard-lines) takes 2 $# "$op" ;;
    *) plain "$@" ;;
  esac
  case "$op" in
    switch | delete | delete-force)
      [ $# -eq 1 ] || [ $# -eq 2 ] || forge_die "$op takes a branch, and the worktree that has it open when it goes first"
      if [ $# -eq 2 ]; then
        case "$op" in
          switch) switchable "$top" "$1" ;;
          delete) deletable "$top" "$1" ;;
        esac
        free_branch "$top" "$1" "$2"
      fi
      case "$op" in
        switch) change "$top" switch "$1" ;;
        # git branch -d looks at HEAD or the upstream alone: a branch the base holds goes too.
        delete) if held_by_base "$top" "$1"; then change "$top" branch -D "$1"; else change "$top" branch -d "$1"; fi ;;
        *) change "$top" branch -D "$1" ;;
      esac ;;
    track) takes 1 $# "$op"; change "$top" switch --track "$1" ;;
    detach) takes 1 $# "$op"; change "$top" switch --detach "$1" ;;
    rename) takes 2 $# "$op"; change "$top" branch -m "$1" "$2" ;;
    upstream)
      takes 2 $# "$op"
      git -C "$top" show-ref --verify --quiet "refs/remotes/origin/$2" || forge_die "origin has no branch $2"
      change "$top" branch --set-upstream-to="refs/remotes/origin/$2" "$1" ;;
    unset-upstream) takes 1 $# "$op"; change "$top" branch --unset-upstream "$1" ;;
    fast-forward) takes 1 $# "$op"; fast_forward "$top" "$1" ;;
    branch) takes 2 $# "$op"; change "$top" branch --no-track "$1" "$2" ;;
    tag) takes 2 $# "$op"; change "$top" tag "$1" "$2" ;;
    rebase) takes 1 $# "$op"; change "$top" rebase "$1" ;;
    merge) takes 1 $# "$op"; change "$top" merge --no-edit -m "$(merge_message "$1")" "$1" ;;
    pull) takes 0 $# "$op"; remote "$top" pull --no-edit ;;
    push) takes 1 $# "$op"; remote "$top" push -u origin "refs/heads/$1:refs/heads/$1" ;;
    push-lease)
      takes 2 $# "$op"
      remote "$top" push --force-with-lease="refs/heads/$1:$2" origin "refs/heads/$1:refs/heads/$1" ;;
    push-force) takes 1 $# "$op"; remote "$top" push --force origin "refs/heads/$1:refs/heads/$1" ;;
    # Origin's branch by its full name: a short one deletes origin's tag of that name once its branch is gone.
    delete-remote) takes 1 $# "$op"; remote "$top" push origin --delete "refs/heads/$1" ;;
    clean) [ $# -gt 0 ] || forge_die "clean takes the branches to delete"; clean "$top" "$@" ;;
    delete-branches) delete_branches "$top" "$@" ;;
    push-branches) push_branches "$top" "$@" ;;
    pull-branches) pull_branches "$top" "$@" ;;
    cherry-pick) takes 1 $# "$op"; change "$top" cherry-pick "$1" ;;
    revert) takes 1 $# "$op"; change "$top" revert --no-edit "$1" ;;
    reset)
      takes 2 $# "$op"
      case "$1" in soft | mixed | hard) ;; *) forge_die "reset is soft, mixed or hard, not $1" ;; esac
      change "$top" reset "--$1" "$2" ;;
    stash-apply) takes 2 $# "$op"; same_stash "$top" "$1" "$2"; change "$top" stash apply "$1" ;;
    stash-drop) takes 2 $# "$op"; same_stash "$top" "$1" "$2"; change "$top" stash drop "$1" ;;
    # A path as it is: -- stops options, not pathspec magic (a file named :!x would be every path but x).
    ours | theirs) change "$top" --literal-pathspecs checkout "--$op" -- "$1" ;;
    resolve) change "$top" --literal-pathspecs add -- "$1" ;;
    discard) discard "$top" "$1" ;;
    discard-hunk) discard_hunk "$top" "$1" "$2" ;;
    discard-lines) discard_lines "$top" "$1" "$2" ;;
    continue | abort)
      takes 0 $# "$op"
      state="$(op_of "$top")"
      [ -n "$state" ] || forge_die "nothing to $op in $top"
      change "$top" "$state" "--$op" ;;
    *) forge_die "unknown op: $op" ;;
  esac
}

scratch="$(mktemp -d)"
# shellcheck disable=SC2064 # the folder made now
trap "rm -rf '$scratch'" EXIT

command="${1:-}"
[ $# -eq 0 ] || shift
case "$command" in
  refs) refs "$@" ;;
  graph) graph "$@" ;;
  show) show "$@" ;;
  fetch) fetch "$@" ;;
  run) run_op "$@" ;;
  *) forge_die "$USAGE" ;;
esac
