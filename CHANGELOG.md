# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.45.0] - 2026-12-20

### Added

- In the herdr app, the header of each pane a Claude session runs in shows after its folder how many repository skills the session has in its context: `3 SKILLS`, `1 SKILL`. They are the skills of a repository's or a parent folder's `.claude/skills`, never your personal ones under `~/.claude/skills` nor a plugin's, that Claude loaded with the Skill tool, that you typed as `/<name>`, or whose `SKILL.md` it read, as forgerdr's session start asks it to for workspace and parent-folder skills. `0 SKILLS` shows quiet: the session has loaded none of its repository's skills. A click on the chip, when it counts any, opens a popup beside the pointer that lists each skill's name and repository, kept up to date while it is open; Esc or a click beside it closes it. The count is read again from the session's transcript when it starts, after every tool and at the end of each turn, so a compaction that does not keep a skill takes it off, and `/clear` and a new session start at 0. `hooks/skills.sh` keeps it in a file per herdr terminal, `~/.local/state/forgerdr/skills/<terminal>.json`, and takes away those a day old when a session starts; the herdr look's installer makes the folder. `FORGE_SKILLS_DIR` or `XDG_STATE_HOME` move where the hook writes, but the app always reads `~/.local/state/forgerdr/skills`, so with either set elsewhere the headers show no chip. Outside the herdr app and in `claude -p` nothing is kept. The panes of other agents, of sessions without forgerdr and of spaces on another machine show no chip.

### Fixed

- The sessions `/forgerdr:workitem` opens for several items run in your login interactive shell from the second one on, as the first does. The herdr app runs a new tab's program in that shell but a split pane's as it is, so every session after the first in a tab ran whatever `claude` the app's own PATH found, such as an older Homebrew copy, without the PATH your shell gives the tools it runs.

## [0.44.0] - 2026-12-14

### Added

- After every Write, Edit or MultiEdit, the agent is told of each comment it just added that repeats the code below it or is commented-out code, and of a comment it left in place above code it changed, with the line and the comment, so it removes or updates it in the same edit. It only warns, never blocks. `hooks/comment-check.sh --all <file>...` lists the first two over whole files: the comments that repeat the code below them and commented-out code. Both look only at the languages they know, by the file's extension, and skip the rest.
- The herdr app's mod writes every error it catches to `~/.local/state/forgerdr/mod.log`, which keeps the last 500, besides the console nobody sees in the app, so a view that misbehaves, such as Changes stuck on `reading its changes…`, leaves a trace to read.
- The IDE's ttt starts the language servers the IDE offers to install, once they are there: for TypeScript and JavaScript, Python, Go, Rust, Dockerfiles, and `.sh` and `.bash` files. forgerdr's own ttt profile, which the IDE runs ttt with instead of your own ttt settings, declared none. The IDE panel still offers to install a server that is missing; ttt does not tell of it as well.
- Each file's head in the Changes panel has an IDE button, its pinned head too, that opens the file in the IDE panel, in the checkout of the change; a file in a submodule opens in its superproject's checkout, which the IDE edits it from. A deleted, binary or submodule entry has none: there is no text file to open.
- While an operation the Git panel queues runs or waits its turn, the row it changes shows stepping dots, in the column and on its commit's row in the graph: lit while it runs, quiet while it waits, and what it is on a hover. The dots stay until the panel shows what the operation did, which it reads at once, so a checkout shows its branch as they go. That row is the branch, origin's branch, commit or stash the operation names; a merge, a rebase, a cherry-pick, a revert or a reset marks the branch it changes, and a new branch or tag the branch or commit it starts from. One that acts on no row, such as continuing or aborting a rebase or deleting the merged branches, or whose row went meanwhile, says `waiting: <operation>` in the panel's head while it waits, under the one running; past two, it names the first two and counts the rest (`+2 more waiting`). Before, only the head named the operation running, and nothing told of one queued behind it.
- The Git panel acts on several branches at once. A click with ⌘ held (Ctrl on Linux and Windows) chooses a branch of the column besides those chosen, or lets it go, and one with Shift held chooses every branch between the last one chosen and this one, local and origin's alike; Esc lets them go. A right click on one of them opens what applies to all of them: local branches alone are pulled, each where it is open or else as a fast-forward, pushed to origin in one push, each following origin's branch of its name from then on, and deleted, here or with origin's branch each one follows; origin's alone, and a mix, are deleted. Its question lists the branches, marks those whose commits are pushed nowhere and those whose worktree goes first, and names those that stay: a branch open in the checkout acted in or the main checkout, or one that follows no branch of origin for a pull. A branch it cannot act on, such as one that changed since the panel showed it or one origin refused, is left as it was while it goes on with the others, and what it tells afterwards lists each one not done and why. While it runs every one of its rows shows the stepping dots.
- forgerdr tells what in a folder keeps OpenSpec from working with it: OpenSpec's own Claude integration (`.claude/skills/openspec-*`, `.claude/commands/opsx/`, or OpenSpec 0.x's `.claude/commands/openspec/`), whose skills and commands compete with forgerdr's spec flow, in any mode; and in the `openspec` mode an `openspec/` in a folder that is no repository, which nothing commits, and an `openspec/` git ignores, where the change archived at ship never reaches the pull request. The first reply of a new or cleared conversation says it once, in plain words, with each fix; a resumed or compacted one, and an agent another session dispatched, are not told. `/forgerdr:setup` checks it, removing the integration on a yes and warning when git tracks its files that the removal is a change to commit on the base branch; `/forgerdr:mode` says it when it shows the mode or sets an `openspec` one; `/forgerdr:ship` proposes a store instead of archiving into an ignored `openspec/`; and Start work's OpenSpec tab shows a muted line under the changes for each. The same finding in many repositories is one line, which names the first three and counts the rest.
- In the `openspec` mode, OpenSpec is set up without a terminal where it is not yet: in a parent folder none of whose repositories has it, and in a repository that is its own forge and has none. A repository without it whose mode is its parent folder's is read as the folder is: the changes of the sibling that keeps the specs, which start from the folder as the folder's own Start work starts them, or the folder's notice, so it is never offered a second home for them. A worktree's notice offers its main checkout; once the main checkout has an `openspec/` the worktree's branch does not, it says to commit it on the base branch and bring it into the branch, and offers nothing. Start work's OpenSpec tab says `No repository of this folder has OpenSpec yet.` (or `This repository has no OpenSpec yet.`) with a button per repository, `Init OpenSpec in <repo>`, which runs `openspec init --tools none` there, shows `Working…` meanwhile, dims the other buttons, reads the changes again (`No changes yet.`, or from a worktree that the `openspec/` is not on its branch yet) and says to commit the new `openspec/` on the repository's base branch. `/forgerdr:mode`, setting `openspec` there, asks which repository keeps the specs, or a store instead, and does the same. It never switches a branch: a repository off its base branch, with uncommitted changes or with an `openspec/` already is refused, with what to do, and so is one off `main` whose base branch forgerdr cannot tell (no origin, or an origin that names no HEAD, as `git push -u` leaves it), with how to tell it; one on `main` with no origin is set up, `main` taken for its base. An init that fails leaves no half-made `openspec/` behind, so the next try runs. `bin/forge-start.sh openspec-init <repo>` does it for both. Start work's OpenSpec column scrolls when its changes, notes and queue pass its height, instead of drawing over the buttons. Before, the tab only said to run `openspec init` in the repository that keeps the specs, and a repository with none got OpenSpec's own error.
- A right click in the Changes panel throws changes away. On a file's head it takes all of that file's changes, staged or not: a new file is deleted, a deleted one comes back, and a binary file goes whole. On a hunk's head or any of its lines it takes that hunk alone, the file's other changes staying; the one hunk of a new or a deleted file is the whole file. A file of a submodule goes in the submodule's own checkout. There is no menu: the click opens the Git panel's question, which names the file and the hunk's lines, says a copy is kept first, and names the AI session at work in that checkout, in the one a submodule is in, or in a parent folder's space that holds it, without stopping the discard; Esc and Cancel leave everything as it was, and Enter never says yes. A file the IDE holds unsaved is refused, when the question opens and again on its yes, with word to save or close it there first, and the question says so when what the IDE holds could not be read. Once done, the panel's head says where the copy went, under `~/.local/state/forgerdr/changes/discarded/` unless `XDG_STATE_HOME` moves it, and the checkout's diff is read again; what failed shows git's words in a dialog. Nothing is offered on a submodule's entry in its superproject, nor on the last hunk of a diff too long to show whole, which may be cut short, nor on a hunk the panel's list ends in the middle of (its file still is). `bin/forge-git.sh run <checkout> discard <path>` and `run <checkout> discard-hunk <path> <hunk file>` do the work: a hunk is found again in the file's diff exactly as the panel showed it, else refused as changed since; a hunk of a file staged in part or whose type changed, a path that leads out of the checkout, a submodule, a folder, a file in conflict and one with no changes are refused, with what to do. Before anything goes, a folder of its own, yours alone, keeps the file as it was, what the index held when it was neither HEAD's nor the file's, and the patch that went, which `git apply` takes back; when any of it cannot be kept, nothing is thrown away. The panel hands a hunk over in a file of its own folder, removed once the discard ends; `forge-changes.sh own` takes away one a day old that an app stopped mid-discard left there.
- The Changes panel throws away lines of a file, not only its hunks. A changed line shows a discard button right after the comment's + under the pointer, and keeps it in view while a comment is written on that line; a click on it discards that line, or the lines chosen when it is one of them. A click on a line's numbers chooses that line alone; Shift+click chooses the lines from the last one clicked without Shift to this one, across the file's hunks; ⌘+click (Ctrl+click on Linux and Windows) takes a line in or out. Context lines are never chosen, nor the lines of a deleted file, of a submodule's entry or of a hunk the list or the diff's cap cuts short, and a line of another file starts the choice over there. The chosen lines' numbers are lit; a right click on one of them, or Delete or Backspace once they are chosen, discards them all, and Esc lets them go, as a click on a line's code does, which still opens a comment. An added line chosen goes, a removed one comes back, and the file's other changes stay. The question counts the lines and names them by side and number (`old line 12, new lines 12–14`); as for a hunk, a copy is kept first and Enter never says yes. A new file loses the lines and stays, or is deleted when they are all of it; a link and a file staged in part are refused. A read of the checkout that changes the file, and folding it, let its chosen lines go. `bin/forge-git.sh run <checkout> discard-lines <path> <lines file>` does the work: the lines file holds each hunk as the panel showed it, every line marked `*` when chosen and a space when not, and each hunk is found again in the file's diff, else refused as changed since it was shown.
- The code in the Changes panel and in a commit's diff in the Git panel is coloured by its syntax, in the IDE theme's colours: JavaScript, TypeScript, Python, Go, Rust, Bash, CSS, HTML, XML and SVG, JSON, YAML, Markdown and Dockerfiles, told by the file's extension or, for a Dockerfile, its name. Removed lines are read with the code they were in and the others with the code they are in now, so a block comment or a template string over several lines of a hunk is coloured whole, its removed lines too. A hunk draws plain until its colours are ready, a moment after it shows: those on screen come first, then the ones just below, a few at a time, so a long diff scrolls as before. A hunk too long to read at once, such as a new file's, is coloured a stretch of lines at a time, so a long new file is coloured whole; the stretch on screen is coloured first, so a long new file scrolled far colours where it is read before the rest; a block comment or a template string that runs across where it is cut may colour wrong past it. A stretch read again unchanged keeps its colours, even when the rest of its hunk changed, and the same lines in two checkouts are coloured once. A file in any other language, a line longer than 1,000 characters and a stretch too slow to colour stay plain; a stretch whose colouring the app had to cut short stays plain in that panel until the mod reloads, and the rest is still coloured. A file folded keeps its colours, so they show at once when it unfolds. Comments and headings take their colour, not the theme's italic or bold. A review round's diff is drawn as before.

### Changed

- The comment rule is now one rule in the standards: comments only where they are needed, and always current. A comment says what the code cannot, never repeats it, is never commented-out code nor a second copy of something kept elsewhere, and is updated or removed in the same edit as the code it describes. Comments a tool reads, directives, license headers, a script's `Usage:` header and the `forge:` mark stay outside it. Both reviewers check it in the same words, and the reviewer no longer speaks of front-end code only.
- The IDE's ttt shows a file's changes as one unified diff instead of side by side.
- An update of forgerdr's look merges a new version of the ttt profile's settings (`~/.config/forgerdr/ttt/settings.json`) into yours once you have changed them, by hand or through ttt, which writes all of its settings into the file on every save: a value you changed stays yours, one you left as forgerdr shipped it follows the new version, and a new one arrives. It tells them apart against a copy of the settings it last shipped, kept beside its record in `~/.local/state/forgerdr` and taken away by `--remove`; with no copy yet, on the first update with this version, every value in the file stays and only new ones arrive. Before, changed settings were kept as they were and named, never getting anything new, and `--force` replaced them with forgerdr's, keeping a copy; `--force` now merges them too. Settings that are not a JSON object are left as they are and named, with what to do; deleting the file brings forgerdr's back.
- Start work's work tab takes one item a field on Azure DevOps, GitHub and GitLab, as its Review tab takes pull requests: `+ Add another` opens a field last; Enter, or a space or `|` typed after an item, opens the next field right after it, focused; a ✕ drops one while another is left, and gives the keyboard to the field before it; and several items pasted into one field go a field each right after it, in order, the last one focused. ⌘↵ in a field starts the work, where in Review it opened an empty field too. Before, the work tab took the items in one box, a line each. A line with spaces in it now splits into items: items are separated by spaces, lines and `|`, as the skills' arguments are written, in both tabs, so `#12 | #15` makes two fields, where Review left the `|` a field of its own. What was written while the forge's mode was still being read, ideas queued too, moves into the fields once it is, a line a field, whole. What the preview shows and what starts are as before, and Chat and OpenSpec are as they were.
- In the `openspec` modes, `/forgerdr:spec` and `/forgerdr:setup` propose `openspec init --tools none` for a repository with no OpenSpec root, where they proposed `openspec init --tools claude`: forgerdr is the Claude integration, and the skills and commands OpenSpec writes for Claude (`.claude/skills/openspec-*`, `.claude/commands/opsx/`) competed with its spec flow.
- The inbox's `Discuss` hands the request to its session to talk over: the session is told you want to talk it over before it decides, so it picks no option, goes no further and asks in its chat what you want to discuss, a question that is not sent back to be asked as a dialog, and the inbox goes to its pane; the card goes, with no stamp. Before, `Discuss` only went to the pane and marked the card `DISCUSSING`, while the request still waited there for an answer. `Go to session`, a new button beside it, goes to the pane and leaves the card, as `Discuss` did; both show on every card with a request, a card that opens a review or security view included, an agent waiting in its pane keeps its `Go to its pane`, and a card too long to show whole says to see it with `Go to session`.
- Each question of an inbox card, a gate's too, has an `Other…` row after its options, which looks like one, in place of the card's one `Other…` button: a click opens the text field right under that row, for that question, with the answer kept for it before, to change it; a click on the row while its field is open keeps what is typed there, and one on another question's Other keeps it as the answer of the question it was typed for, and Enter or `Keep it` keeps it. The row then reads `Other: <your answer>` and shows chosen, as a picked option does. The last choice of a question wins: an answer of your own replaces the options picked for it, and an option picked afterwards replaces it, so what shows chosen is what is sent; an empty one takes back the answer kept and leaves the picks. The card's buttons give way to the field while it is open, and picking an option of its question closes it. Before, the one field kept its answer for the first question with nothing chosen yet, so an answer typed for the second question while the first was empty went to the first, and it showed under its question as `Your own answer: …` next to picks it replaced when sent.

### Fixed

- Start work starts the work with Ctrl+↵ on Linux and Windows, and its button says so, where it took ⌘↵, which there is the Windows key.
- Start work's Where, Flow and `Start the dev servers` go onto the next line, each whole, when its column is too narrow for them, where they ran over the preview.
- Changes and a commit's diff in the Git panel draw a file whose type changed, such as a file turned into a link, where the list went blank while it was in view: git shows it twice, gone and back, and the two rows shared one key.
- A checkout unfolded in Changes no longer stays on `reading its changes…` for good: an error while the panel reads its diffs is logged and the next read goes ahead, where before it stopped every read until the app restarted, and a checkout left with no read while the panel shows is read on the panel's next look, within half a second.
- Changes and a commit's diff in the Git panel show diffs of any size, where a checkout or a commit with a big diff broke them: a file with more than 1,000 diff lines starts folded, with a note under its header that says so, until it is unfolded by hand; and past 9,000 rows a list ends in a note that tells how many rows it left out, and to fold files (or checkouts, in Changes) to see the rest.
- A comment in Changes or in a review round can run over several lines: Shift+Enter starts a new line and Enter saves it, where before Shift+Enter saved the comment too. Enter no longer leaves a line break of its own, neither in the comment it saves when pressed mid-text nor in an empty field. A review round's comment field shows a few lines, as the one in Changes does.
- A forge floor card fits a narrow window, where before it ran out of the window sideways: its title is cut short with an ellipsis and, once it is cut to its narrowest, its tags, status, branch and discuss button go on to the next line whole, a branch too long for a line of its own cut short; a cell of its strip cuts its name short and keeps its ×N count whole; its progress row and the numbered squares of its steps and of its build's tasks wrap onto more lines; and the name of the test a red task is on is cut short on a line too narrow for it.
- The usage bar takes the number a session just heard, even a lower one, when Anthropic resets the use early and leaves the reset time as it was, as it does with the weekly window's fixed date: before, a lower number within the same period was taken for an old one an idle session repeats and dropped, so the bar stayed at, say, WEEK 99 % while Claude Code's `/usage` said less, until the reset time passed. `~/.local/state/forgerdr/usage/claude.json` now keeps what each session sent last, until every window it sent has reset, to tell a number the session just heard from one it repeats; a session repeating its old number no longer raises the bar back. A session's first number cannot be told fresh from old, so it still never lowers the bar: the bar follows the reset once a session that sent a number before hears a new one. The forge heat window's history counts the use spent after such a reset from the lower number, where before its bars showed none for the rest of the period, until the use passed the old peak.
- A file's header in Changes and in a commit's diff in the Git panel cuts a long path short at its start, so the file's name stays in view, and shows the whole path on hover, where before the path was cut at its end and a long one showed its folders but not the file. A review round's file headers are as they were.
- A checkout with many AI sessions at work fits in the Git panel: its chip in the graph and its branch in the column draw three golems, those waiting on you first and then those at work, and count the rest (`+14`), whose states show on a hover, where before every golem was drawn, over the commit's subject, author and age in the graph and in place of the branch's name in the column.
- The `+` of the forge bar asks for a folder and opens it as a forge, or shows the space already open there, where it opened another space in the folder in front, which joined that forge's tab and only added a row to its sidebar.

## [0.43.0] - 2026-11-29

### Added

- The Git panel checks out and deletes any local branch, not only the ones no checkout has open: a branch open in another worktree is checked out or deleted here by removing that worktree first, after asking, and only when it holds no uncommitted work, no unsaved file in its IDE and no golem at work; the main checkout is never removed, so its branch shows its space instead. A click on a branch or a stash in the column, left or right, lights it as a selection, so it shows what was taken; the branch of the checkout acted in shows by its lit icon alone. A double click checks out what it lands on: a branch in the column, local or origin's; in the graph, the branch whose label it lands on, else the commit (nothing on the commit the checkout is already on).
- More on a branch's right-click menu in the Git panel: rename it, set the branch of origin it follows or stop following one, pull a branch open in no checkout up to origin's when that is a fast-forward (and say so when it is not), and remove the worktree that has it open through the forge's own Remove worktree dialog. On origin's branch, check out the local branch of its name when there is one. On a commit, check it out, leaving the checkout on no branch.

### Changed

- In the Git panel, Switch to is called Check out, as on origin's branches, and checking out a branch or a commit asks first when an AI session is at work in the checkout, as a rebase or a reset does. The right-click menu grows wider for long branch names.
- When an operation in the Git panel cannot be done, a dialog says what could not be done and why, in git's own words with the files it names listed apart, and offers a terminal when origin asked for credentials, instead of a long message taking over the panel's head.

### Fixed

- The Git panel's dialogs that ask a name (a new branch or tag, a rename, an upstream) take the keyboard in their field as they open, and leave room between the field and the buttons.
- A diff line longer than the view, in Changes or in a commit's diff in the Git panel, no longer ends in an ellipsis with no way to read the rest: a sideways swipe on a trackpad, or the wheel with Shift held, over a file's lines scrolls that file's code, its line numbers staying in place, and each file keeps its own place.
- Deleting a branch the base already holds from the Git panel no longer fails when the checkout it runs in is on another branch, as with a pull request merged and deleted on origin: nothing is lost, so it goes.

## [0.42.0] - 2026-11-29

### Added

- A Git panel in the forgerdr layout, beside the IDE and Changes: the shown forge's repository as a graph of its commits, every branch's, origin's and the tags', drawn in lanes with their merges, beside a column of its local branches (how far each is from origin, ↓ to bring and ↑ to send, the worktree that has it open and the golems at work there), origin's branches and its stashes. A long history is read in batches as the graph scrolls. The line between the graph and the column drags to give either more room; the column's width is kept. A click on a commit shows its files and its diff below; a click on a branch goes to its commit. The panel opens in the panes' place, a choice kept apart from the IDE's and Changes'. Its switch on the session bar tells how far the shown space's branch is from origin (↓3 ↑1).
- With several repositories in the forge, a list at the top of the Git panel, with a search, picks the one shown; it follows the space on show until one is picked by hand there, and each repository in it tells how far its open branches are from origin and whether an operation stopped in one of its checkouts.
- A right click in the Git panel offers what applies there, always in the checkout of the space on show: on a branch, switch to it (or show the space of the worktree that has it open), rebase onto it, merge it, pull, push, force push with lease (only when origin still has what the panel last read) or without, a new branch from it, a new worktree on it and delete it; on origin's branch, check it out as a local branch that follows it, a new worktree on it, rebase onto it, merge it and delete it on origin; on a commit, cherry-pick, revert, reset (soft, mixed, hard), a new branch or tag there; on a stash, apply or drop; on the local branches' head, delete the branches merged into the base that no checkout has open. There is no undo, so a hard reset, a force push, deleting a branch with commits pushed nowhere or origin's branch, cleaning the merged branches, dropping a stash, and a rebase or a reset of a checkout an AI session is at work in ask first, naming what is lost.
- origin is fetched in the background every five minutes while the window shows, for the shown forge's repositories. A fetch, a pull or a push that asks for a password or a passphrase never waits on a prompt nobody sees: the panel says so and offers to run it in a terminal tab, where git may ask.
- When a rebase, a merge, a cherry-pick or a revert stops on conflicts, the Git panel lists the files, each with Open in the IDE (the IDE switches to that checkout and its ttt opens the file), Open in Zed or VS Code (the ones installed), Keep mine, Keep theirs (mine is always the checkout's own branch, a rebase included, where git swaps them) and Mark resolved; Send to the session asks an AI session of the forge, in one prompt, to resolve them (it lists them from git itself, so no file name reaches its prompt), Continue goes on once none is left, and Abort puts everything back.

### Changed

- The Changes panel no longer reads the forge again when only git's own files change under `.git` (a fetch, a gc), what a checkout stands on aside: its index, its HEAD and its branches, a worktree's included.

### Fixed

- A tag on origin named like a branch (`main`, `origin/main`) no longer stands in for it: new worktrees, Claude Code's worktrees and Start work read the base and the ref they start from by their full names.

## [0.41.0] - 2026-11-28

### Added

- An IDE panel in the forgerdr layout, in the place of the herdr app's Files panel: [ttt](https://github.com/eugenioenko/ttt) (MIT), a terminal IDE with go to definition (F12), references, hover and types through language servers, runs inside the app, one per checkout. A right click in it opens ttt's own menu (Shift+right click, the app's). Each stays alive when you leave it, so its tabs and its cursor are where you left them when you come back. The panel opens in the panes' place, a choice kept apart from the Changes panel's.
- A list at the top of the IDE, with a search, names the shown forge's repositories, checkouts and worktrees as the sidebar does. The IDE follows the space on show until you pick a checkout by hand; the pick is kept for that space.
- `Rendered`, at the top of the IDE while the file open in ttt is markdown, shows that file with the app's own markdown view, and follows it as it is saved.
- Unsaved files are never lost behind your back. Changing the IDE's checkout (from the sidebar, the forge tabs, the app's keys or the IDE's own list) asks nothing: the ttt left stays alive with its unsaved files. Before Remove worktree, a ttt that holds unsaved files lists them in a dialog: `Save` saves them all, `Discard` closes that ttt and they are lost, `Cancel` leaves everything as it was; a ttt whose state cannot be read asks too, with `Discard` and `Cancel` only.
- Language servers: the IDE offers the ones the checkout's languages need and the machine lacks (TypeScript and JavaScript, with `typescript@6`, since TypeScript 7 dropped the tsserver they run; Python's pyright; Go's gopls, into `~/.local/bin`; Rust's rust-analyzer; Dockerfile; Bash; TypeScript's, Rust's and Bash's servers must also answer `--version`, so rustup's rust-analyzer proxy without its component counts as missing), in a notice under the IDE's checkout, each with an `Install` button that runs its command in a new tab in your home folder, where the IDE looks for the servers (in the checkout, rustup would add rust-analyzer to a toolchain the checkout pins, which the IDE never looks at), or the program that command needs (npm, go, rustup) when that is missing too. Nothing is installed without that click. `Check again` looks once the install is done, as showing the panel again does; the notice's ✕ hides what it lists for that checkout, and a server it did not list shows again.
- ttt runs with a profile of forgerdr's own, in `~/.config/forgerdr/ttt`: the forge-night theme, no menu bar, icons, and its own Changes tab last. Your `~/.config/ttt` is never touched. It is part of forgerdr's look: `bin/forge-herdr-install.sh` installs and updates it with the rest, and `--remove` takes it away.
- `Open in Zed` and `Open in VS Code` in the sidebar's right-click menu, on a repository, a checkout or a worktree; only the editors installed show.
- ttt is a piece of `install.sh`: from its Homebrew tap, `eugenioenko/ttt`, on macOS; on openSUSE, its release binary into `~/.local/bin`, once its sha256 matches the release's checksums. One older than 1.14.0, the version the IDE needs, is updated. `uninstall.sh` lists it. Without ttt, or with an older one, the IDE says so and offers to run `install.sh` in a tab.
- `install.sh --update`, the mode Update now runs: no banner and no question, a line a piece as it goes.
- `bin/forge-ide.sh`, which the IDE panel runs: `ensure` starts a checkout's ttt, `order <checkout> save` has it save the files it holds unsaved and prints the order's id, which its state carries once it answered, `dir` tells the folder of the states and makes it, `stop [--discard]` ends it and refuses while it holds unsaved files or while its state cannot be read, `servers` lists the language servers a checkout lacks, `editors` and `open` find and open the editors installed.
- Known limits of the IDE: an untitled ttt tab is not tracked as unsaved, so what is typed in one is lost when its ttt stops; `ctrl-tab`, `ctrl-shift-tab` and `ctrl-1` to `ctrl-9` belong to the app, not to ttt; Ctrl+click on a symbol does not go to its definition (F12 and the right click do).

### Changed

- The forgerdr layout no longer shows the herdr app's own Files panel: the IDE takes its place, and the switch on the session bar reads IDE.
- Update now completes what forgerdr needs. After updating the plugin it runs the new version's `install.sh --update`, which asks nothing: it leaves what is fine, installs what is missing, updates ttt when it is older than forgerdr needs, and refreshes the look (the ttt profile now among it) and the status line. Installing or refreshing the look there writes no alert sounds and switches no layout under you: the sounds stay as you have them. What you remove on purpose with `uninstall.sh` from this release on does not come back by itself (it is kept in `~/.local/state/forgerdr/removed.json`); `install.sh` run by hand offers it again. What an older `uninstall.sh` removed is installed again like anything missing. What needs your password (openSUSE's packages, a global npm prefix you cannot write to) is left for `Finish in a tab`, which opens `install.sh` in a tab where you type it.
- The gnome's notice shows each piece as Update now checks it, then a summary: what was updated, what was installed, and what is missing or failed, with why. The update runs on its own, detached, so closing the notice does not stop it.
- The first Update now from 0.40.0 to this release is run by 0.40.0's own updater, which only refreshes the look: that hop does not install ttt. The IDE offers to install it when it opens.
- `bin/forge-worktree-remove.sh`, which removes a worktree from a session (`/forgerdr:ship`, `/forgerdr:worktree`), refuses while the worktree's ttt holds unsaved files, naming them, or while its state cannot be read, unless `--discard` or `--force`, and stops that ttt before git removes the folder. Claude Code's own worktrees (`hooks/worktree.sh`, on `WorktreeRemove` and when a session ends) do the same, with no way past it: one whose ttt holds unsaved files, or a state that cannot be read, stays, and the hook says why.
- `/forgerdr:setup` checks ttt and its version, and points to `install.sh` when it is missing or older than forgerdr needs; it installs no programs itself.

## [0.40.0] - 2026-11-27

### Added

- A Changes panel of the forgerdr's own, in the place of the herdr app's. It shows everything the shown forge holds uncommitted at once, new files included, folding by repository, by checkout (the main one, each worktree, a submodule with changes) and by file, every file open; in a parent folder of repositories, all of them. The checkout of the space shown starts unfolded, and the panel follows the files as they change. Only the rows on screen are drawn, so a long diff scrolls as a short one.
- While the list is scrolled, the heads of what shows at its top stay pinned over it: the repository, the checkout and the file. A click on one folds it without scrolling back, and the list stays where it was. A checkout's head has a `+` and a `−` that unfold and fold all its files.
- Comments on the changes, as on a pull request: the pointer over a line shows a `+`, a click opens a field of several lines under it, and the comment stays under its line. A click on a comment opens its words again; its ✕ discards it. Comments are kept on disk, each in the forge it was written in, until they are sent or discarded, through the panel closing and the app restarting. Their folder is the user's alone, since they hold lines of code.
- A list to search names the AI sessions open in the forge that can take a prompt, each with its repository, its branch and what it is doing; a session parked behind a view (a review, a security triage) is not among them. `Send comments` types all the forge's comments into the session picked, as one prompt that quotes each file by its whole path, its line and its code (a long line or path by its start, as the panel shows it, and neither with characters that hide or reorder text), and only then are they gone. A session that waits on a question cannot be picked, and the panel says why when the comments cannot go.
- The Changes switch on the session bar tells how many files the forge changed with the panel shut, in another colour while comments wait to be sent.
- The Changes panel can take the panes' place, between the sidebar and the inbox, with the button in its head: the choice is kept, so the panel opens that way until it is pressed again. The side panel can now be dragged as wide as the window allows.
- `bin/forge-changes.sh`, which the panel reads: `tree <repo>...` lists each repository's checkouts with the files each changed, `diff <folder>` prints a checkout's diff from its HEAD and its new files, writing nothing under `.git`, and `own <folder>` makes the comments' folder the user's alone. A file git cannot read (no permission, a pipe, a folder with a repository of its own or one that cannot be entered) is told in the diff and at the top of its checkout in the panel, and hides no other.

### Changed

- The forgerdr layout no longer shows the herdr app's own Changes panel, and with it its commit box: commits stay with the session that made the changes, behind its commit gate.

## [0.39.0] - 2026-11-26

### Added

- The forgerdr's website, <https://gn0m0-dei.github.io/the-forgerdr/>: a landing page with a walkthrough of the herdr app at work, and the documentation, page by page. It is built from the `site` branch, which the plugin's installed copies never carry.
- Forges of several repositories: a folder that is not a repository and holds repositories, opened in the herdr app, is one forge with one tab and one gnome. The sidebar shows the folder with its own sessions, every repository under it with its own New worktree (one with nothing open opens its main checkout on a click) and the worktrees of each, wherever they live. Its golem lanes gather the golems of all its spaces, each told by its repository's name. Without the folder open, a repository is a forge of its own, as before.
- Git submodules: a new worktree comes with its submodules filled (`bin/forge-worktree.sh --no-submodules` skips it), the worktrees Claude Code makes too; a space open inside a submodule shows as a folder under the checkout that holds it; and `references/submodules.md` tells `/forgerdr:workitem`, `/forgerdr:build` and `/forgerdr:ship` how to branch, commit and open pull requests inside one, the submodule first.
- Working from a parent folder: Start work there takes the issues of any of its repositories on GitHub and GitLab (a number alone, with a backlog named in Forge mode), lists the OpenSpec changes of its store or of each repository that has OpenSpec, and once the folder's forge is indexed, every session in one of its repositories, however it was opened, takes the folder's key, mode, backlog, skills and `CLAUDE.md`. `references/workspaces.md` tells every skill of the pipeline how a session there works: the repositories an item touches, their skills, a branch and a pull request in each, an external backlog decided per repository.
- Indexing a forge. Under its gnome's name the sidebar says how it stands: `NOT INDEXED · CLICK` beside a blinking warning, `INDEXING` while it runs, `INDEXED` once done, `INDEX FAILED · CLICK` with a notice saying why when the code index refuses it. A click indexes it, in a run of its own (`bin/forge-start.sh index <dir>`, with `indexed`, `index-start` and `unindex` beside it): each repository of a parent folder records the folder in its own git config (`forgerdr.workspace`, never committed, shared by its worktrees), and the code of the whole forge is indexed as one codebase-memory project, which a session is then told at its start. A repository added to the folder later makes it not indexed again.
- A settings button beside Start work, which opens the gnome's dialog.
- A session is told, by path, the skills only the main checkout of its repository has (kept out of git, so no worktree gets them), and inside a submodule those of the checkout that holds it, beside the workspace's and each repository's.

### Changed

- The README is short: what the forgerdr is, how to install it and where the documentation lives; everything it explained is on the website now. Its banner is the forge-night one, with the gnome, its golems and the gnomemark.
- `homepage` in `package.json` and in the plugin manifest points at the website.

### Fixed

- A worktree with git submodules can be removed: git refuses one even when clean. `bin/forge-worktree-remove.sh`, the Remove worktree dialog and the worktree hook now look inside every submodule's clone, which goes with the worktree, for uncommitted files and for commits no remote has (on a branch, under a tag, in a stash or only in the reflog, in a submodule that is no longer checked out too), refuse when there is one and name it, and force git otherwise. `--plan` answers `forced`, and the dialog warns that such a removal is by force.
- A folder outside git is its own memory project key and never its parent's, and the home folder is not a workspace for the `.claude` Claude Code keeps there: a repository or a parent folder right under it keeps its own key.
- A review asked from inside a repository, or from one of its worktrees, of a pull request of another repository of the same parent folder starts in that repository's clone, with its code and its skills; it started where the session stood.

## [0.38.0] - 2026-11-22

### Added

- `Check for updates` at the foot of the smith's manual, beside forgerdr's version: it looks for a release at once (`bin/forge-update.sh check`, which the status bar runs only every six hours) and, when there is one, opens the gnome's notice with its `Update now` in place of the manual, even when the notice already opened for that release; otherwise it reads `Up to date`, or `Could not check · try again`.

## [0.37.0] - 2026-11-22

### Added

- A ✕ on the inbox's open card, when it is a request, takes it out with no answer, for one answered elsewhere that stayed in the inbox. It counts once the card is armed, as its approval does. `bin/forge-inbox.sh dismiss` removes the request, its hook leaves with no decision and the pane's own dialog still asks it, so a session that still waits there comes back as an agent waiting in its pane.

### Changed

- The inbox lists its cards oldest first, as a queue: a request that comes goes under the rest, so the card being read never moves for it, and the oldest opens first.

### Fixed

- Every write to Azure Boards in spec mode `azure` waits for its gate. `/forgerdr:build`'s ledger is `mem_save` in every mode: a task done changes its work item's state only on the yes of a `Gate state`, and the milestones go on the requirement as a progress comment, offered at a blocker and once at the end, only on the yes of a `Gate comment`. azdospec's procedures (`/azdo:propose`, `/azdo:apply`, `/azdo:archive`) follow forgerdr's gates over their own wording: their questions go through `AskUserQuestion`, and their writes wait for a `Gate item`, `Gate comment`, `Gate state`, `Gate push` or `Gate PR`, one per step, so they reach the herdr app's inbox. `/forgerdr:plan` has `/azdo:apply` create the tasks only after the plan is approved, and the `Gate PR` of its pull request names the work items its merge closes.
- A `/clear` in a security session no longer leaves its triage in the security view: the new session forgets the triage of the one before it (`bin/forge-security.sh forget`, run by the session start hook), and the view says the triage is over (once stamped, that the golem is done) and keeps its tab.
- `/forgerdr:security` run again in a security session whose triage went (after a `/clear`, or a `done` that left its tab open) opens the next triage in the same view, which before went on saying the triage was over while the session waited on its stamp.
- A `claude -p` run in a herdr terminal (by hand, from a script or from another session's Bash) is no longer taken for an interactive session, since nobody is at it and it ends with its answer: a turn of it that ends on a question is no longer sent back to ask it with `AskUserQuestion`, which it does not have; a permission it needs no longer waits in the inbox, where it held the run for up to a day, and is denied as in any `claude -p`; it no longer marks the terminal's golem, writes a flow for the forge floor, or starts the review rounds afresh, which wiped those of the session whose Bash started it; started from an agent's Bash, it no longer takes over the agent's record nor is told to report for it; and its agents run inside it and `/forgerdr:security` triages in its chat, instead of in panes and tabs whose reports would come after it ended. It still opens tabs, as `/forgerdr:workitem` and `/forgerdr:review` do. forgerdr tells it apart by `CLAUDE_CODE_ENTRYPOINT`, which Claude Code sets to `sdk-cli` for `claude -p` (`sdk-ts` or `sdk-py` for the Agent SDK).
- Opening the inbox again arms its open card again: a click approves only half a second after the drawer shows, as it does after the card opens, whichever button or key opened it.
- A request that arrives while a stamp shows no longer pushes the stamped card down by a closed card's height.

## [0.36.0] - 2026-11-22

### Added

- The smith's manual in the forgerdr layout (design 08), which `? MANUAL` on the status bar opens over the window: every key the app answers to, read from `keys.json` and grouped into forges and panes, golems and sessions, the forge and the terminal, each named as the manual names it and shown in keycaps, among them the forgerdr mod's own commands with no key yet, which read `no key` and the name `keys.json` binds them by, then forgerdr's commands from the cheat sheet `/forgerdr:help` prints; the search at its top narrows them as you type. It only reads the keys, which stay yours.
- forgerdr's updates from the herdr app: `bin/forge-update.sh check` looks for a newer release (the installed version from `claude plugin list`, the newest `vX.Y.Z` tag from `git ls-remote`, and the release notes since yours from its `CHANGELOG.md`) when the status bar starts and its last look is an hour old, then every six hours, and keeps what it finds in `~/.local/state/forgerdr/update/`. The first time it finds one, the gnome's notice opens (design 10b): the gnome of the forge on show tells the new version, `vA → vB`, with its release notes below, and `FORGERDR x.y.z` beside Herdr's update on the status bar opens it again. Nothing updates by itself: `Update now` runs `bin/forge-update.sh apply`, which updates the marketplace and the plugin and installs the new version's herdr look, leaving what you changed by hand; the chip reads `forging…` meanwhile, and the notice says when it is in (new sessions load its rules and hooks) or which step stopped it, with `Try again`.
- Keys for the forgerdr layout's buttons: `bin/forge-setup-keys.sh`, which `/forgerdr:setup` offers, also adds a `layout:forgerdr` section to the app's `keys.json`, read only while that layout shows: `Cmd+Alt+S` Start work, `Cmd+Alt+F` the forge floor, `Cmd+Alt+I` the inbox, `Cmd+Alt+L` the golem lanes, `Cmd+Alt+M` the forge's mode and `Cmd+Alt+/` the smith's manual (Ctrl+Alt on Linux), each left out, and named, when you already use it; `--remove` takes them away. The manual answers its own command, `forgerdr.manual`.
- Arrows on the session bar of the forgerdr layout, as the forge tabs have: when the session tabs do not fit, they show on the strip's sides, each brings in the next tab cut off on its side and goes quiet when there is none, and the active tab is brought back into view when the bar narrows.

### Changed

- The top bar's `INBOX` shows when its drawer is open: its words light up, in forge gold (in the needs colour while something waits), and it becomes part of the drawer, on its grey and edged in its line, running down over the bar's line into the drawer below as a tab opens into its panel. The bar's line is drawn under its buttons for that.
- The session bar no longer changes the tab shown on the wheel or a swipe of the trackpad, which a sideways scroll set off by mistake: the strip scrolls, and only a click changes the tab.

### Fixed

- The arrows of the forge tabs follow a vertical mouse wheel, which scrolls the strip too, and redraw as soon as a click or the wheel changes what they bring in.
- The inbox's foot now starts at the folded golem lanes' top line, as the sidebar's footer does on the other side.

## [0.35.0] - 2026-11-22

### Added

- The security view in the forgerdr layout (design 06d): `/forgerdr:security` inside the herdr app, which the auto flow's `security` stage runs too, runs in a new Claude session of its own, parked behind its security view in a tab of their own, `Security #18`, as a review runs behind its view; the session that ran the command says in one line that the security session works in its Security tab, waits for its report (what was fixed, its commits, the delta of the auditor's re-run) and relays it in its chat. The view shows the audit's scope, the auditor's counts, how many findings a verifier checked and that it all stays on the machine, then the findings grouped `CONFIRMED · CRITICAL` to `LOW`, `NEEDS VALIDATION` and `REJECTED`, each opening to who, input, control, path, effect, fix and test (the fact and how to check it, or why it was rejected) with the verifier's decision (`VERIFIER: DOWNGRADED FROM HIGH`). Confirmed findings are ticked one by one, never all at once and none for you (a critical one is tagged `RECOMMENDED`); one that needs validation takes `Remember`, and `Note on the issue` when the audit is for a work item. `FIX PLAN · N PICKED` shows the fixes with their regression tests, and `Stamp: fix N` answers the session's `Security fix` question, with the inbox's stamp and its thump. The view then stays while the golem fixes your picks one at a time, with `Discuss with the golem` to watch; once it has re-run the auditor and sent its report, the session closes the tab, which ends it, unless the tab holds more than the view or is its space's last. Nothing in the view is published, and the findings never leave the machine. Outside the forgerdr layout the triage stays in the chat of the session that ran the command.
- A Security tab in Start work: it audits one of the forge's checkouts or worktrees, picked, with its work item when you give one, in the same security session parked behind its view (`bin/forge-prompt.sh security`), with nobody waiting on its report.
- `bin/forge-security.sh` launches the security session (`launch`, with `--report-to` the address of the session that waits on its report) and keeps each triage in `~/.local/state/forgerdr/security/`, a file per herdr terminal: `open` with the audit, `findings` with every finding and the verifier's decision, `done` once the fixes are in and the report sent, and `show` for the mod; `references/reviews.md` gives the formats and the `Security fix` question.
- Two new golems in the sidebar's tree and rail: the reviewer, with a lens, for a session reviewing a pull request, and the warden, with a visor and a shield, for the security session `/forgerdr:security` launches behind its security view, once it opens its triage. That session hangs in the tree under the session that launched it from the start (among its space's sessions when Start work launched it), and in the golem lanes it is one of that session's golems; as the warden it reads `TRIAGE` in the colour of what it does; a click opens its Security tab.
- A `PULL REQUESTS` group under each forge's tree in the sidebar: a row for each review session parked behind its view, `#42 review · @author` with `TRIAGE` for a colleague's pull request and `#40 mine · 4 threads` with `THREADS` for yours, by its reviewer golem in the colour of what it does; a click goes to its review's tab. A review session moves there from the agent tree once it opens its review (`bin/forge-pr.sh open` labels its terminal) and goes back to the tree after it publishes (`results` clears the label); it still counts as one of the forge's golems.
- The session bar draws a tab that holds a special session's view alone with the view's icon, a pull request for a review and the new shield for a security triage once its session opens it, in the colour of what the session behind it does.

### Changed

- The inbox's button on a question a view answers reads `Open its view` instead of `Open the review`, and goes to the session's pane once the view's tab is gone. A security session's `Security fix` question waits in its view; its other questions stay in the inbox.
- `hooks/golem-state.sh` forgets a session's security view (`forge.view`) as it forgets its review view when a new session starts in the terminal.
- `/forgerdr:security` inside the herdr app no longer audits in the session that runs it: it launches a security session of its own and waits for its report. That session, a context that did not write the code, audits the scope itself, so `Discuss with the golem` shows the golem at work; the verifiers, and the auditor's re-run after its fixes, stay agents of their own. Outside the app, in another layout, or in an agent forgerdr dispatched, it audits and triages in the session as before.
- The auto flow's security review has one owner: the work item's `security` stage runs `/forgerdr:security`, which fixes only the findings you pick in the triage (a critical one is tagged `RECOMMENDED`) instead of always fixing the critical and high ones, and inside the herdr app launches its security session and waits for its report. `/forgerdr:ship` no longer runs the security auditor itself in the auto flow, and outside it still suggests `/forgerdr:security` when the diff touches sensitive areas.

## [0.34.1] - 2026-11-22

### Fixed

- A question answered in its pane with `Chat about this` stayed in the herdr app's inbox, its hook waiting, for a day: Claude Code neither ends that hook nor runs the tool, so nothing settled it. `hooks/inbox.sh stop` now takes away, at the session's next `Stop`, every request its main thread still asks, and their hooks leave without a decision; a subagent's requests stay, told apart by the `agent_id` each request now records.

## [0.34.0] - 2026-11-21

### Added

- `hooks/inbox.sh stop`, on Claude Code's `Stop`: inside the herdr app, a turn whose final message asks a question typed in the chat (outside fenced code, inline code and links), which no inbox sees, is sent back once to ask it with `AskUserQuestion`. An agent forgerdr dispatched asks the session that dispatched it instead.
- `Gate item`: creating a work item or writing any of its fields is a gate that leaves the machine, asked like the others.

### Changed

- Whatever a session needs from the user is asked with `AskUserQuestion`, so it reaches the herdr app's inbox, the gates of understanding too: a verdict, a proposal, a design or a plan is written in the chat and its approval asked under a `Verdict`, `Proposal`, `Design` or `Plan` header. A `! <command>` the work waits on is told in a plain line, and a `/rename` hint is a passing line. The skills and references follow `rules/standards.md`.
- The forge floor names a gate of understanding from its question's header (`WAITING · PLAN GATE`) instead of `WAITING · QUESTION`.
- The forgerdr layout gives the open forge a frame of its own grey: forge-night's canvas (`#111015`) is the shelf under the forge tabs, chrome (`#18171c`) the open forge's frame (the sidebar, the session bar, the room around the panes, the golem lanes, the status bar, the inbox drawer and the active forge tab), and background stays the terminals'. A line under the top bar closes the sidebar and the inbox from above, and the active forge tab sits on it. The status bar is 33 px tall, so the folded golem lanes' top line meets the sidebar footer's, and the sign beside the sidebar's gnome leaves room before the forge's name.
- In the inbox, no card opens while a stamp shows: the next one opens as the stamped card goes.

### Fixed

- The inbox's stamp was centred on the whole card, out of sight on a long card answered at its buttons. It now lands over the middle of what shows of the card. The stamped card's room also keeps its height at any zoom, so the cards below no longer drop while it slides off.

## [0.33.0] - 2026-11-21

### Added

- Review views in the forgerdr layout (designs 06b and 06c): each pull request opens in a tab of its own, `#42 review` or `#40 mine`, showing the forgerdr mod's view alone while its review session works out of sight (`Discuss with the golem` peeks at it; closing the tab ends it; the sidebar lists it as a golem of the forge), the gnome thinking while it reads, drafts or publishes, and the tab closing by itself once every thread is published. A colleague's pull request shows its findings by severity, each opening to its rule, what happens, what to change, the code and the sketch, ticked one by one; the drafts are edited in place, a draft that names AI or its tools keeps the stamp back, and `Stamp gnomemark and publish N` freezes the drafts and answers the session's comment gate, so it publishes exactly those. Your own pull request shows a card per open thread with its fix, reply or question and its reply drafted, and one stamp publishes the replies and resolves the fixed threads. `review-other` and `review-own` use the view when `FORGE_REVIEW_VIEW` is set and the chat otherwise; the inbox sends their picks and comment gate to the view.
- `bin/forge-pr.sh` keeps each review in `~/.local/state/forgerdr/reviews/`, a file per herdr terminal that the review session and the mod write under its lock; `references/reviews.md` gives the formats and the questions.
- Review rounds (design 06): the review icon on an agent's pane header snapshots what it changed into a round and opens its rounds in a tab: every changed file with its lines numbered on both sides, viewed marks, the strip of rounds, what changed since the round before or since the base, and comments on lines that follow them from round to round. `Request changes` sends the open comments to the agent as one prompt, `Stamp gnomemark` makes the round its new base. `bin/forge-round.sh` pins the snapshots under `refs/forgerdr/rounds/<terminal>/` without touching the index, HEAD or stash, taking the base when a session starts.

### Changed

- Start work's Review tab takes a field per pull request and `Add another` for one more, instead of a box of lines.
- `bin/forge-review.sh` opens each pull request in a tab of its own with its review view, instead of tabs named `Reviews` with as many agents as fit; `--mod` picks the copy of the mod the views run in.

## [0.32.0] - 2026-11-21

### Added

- The forge floor: `FLOOR`, beside `INBOX` in the forgerdr layout's top bar (or `forgerdr.floor`), opens over the window every item the Claude sessions work, in every forge, as an accordion with a section per forge (its gnome, its name, its counts) that folds on a click, all open at first and remembered. Each item is a card: its key and title, its type and mode, what it waits on or does (`WAITING · COMMIT GATE`, `FORGING · BUILD`, `CRACKED`, `DONE · PR #40`, `ENDED`), its branch and its dev server's port, and the cells of its flow. An auto flow shows the cells its pipeline will run; a manual one shows every step that can be launched, lit only where it was; a step that will not run shows a ✕. A cell launched more than once says how often (`×3`), and `REVIEW` counts every reviewing agent. Under the strip, its progress pass by pass, a square each (`8 OF 10 DONE`: three reviews are three passes), and, while the build runs, its tasks red or green. `WAITING` opens the inbox, or the item's pane when what it waits on is asked there; `discuss` goes to the pane; a finished item leaves once its session ends; the agent sessions that report no flow come last. `FLOOR` counts the items that wait on you.
- `bin/forge-flow.sh` keeps each item's flow in `~/.local/state/forgerdr/flows/`, a file per herdr terminal that only its own session writes. `hooks/flow.sh` records every `/forgerdr:<command>` typed in a session, the dispatch hooks count every reviewing agent, and the skills report what only they know (the item's key and type, the stages of the auto flow, the build tasks, the pull request), as `references/flows.md` says. Outside the herdr app nothing is written.

## [0.31.0] - 2026-11-20

### Fixed

- `install.sh` stopped halfway when a tool could not be installed: zypper failing on `azure-cli` was only noted, and the azure-devops extension step then failed on the missing `az` and ended the run. A failed step is now noted and the rest still run, a step that needs a missing tool is skipped, and the run ends by checking every piece, naming what is still missing and failing. On openSUSE, Node.js comes from `nodejs-default` and `npm-default` together, since Tumbleweed no longer ships `nodejs22` and `nodejs-default` alone brings an `npm` that does not run; the global npm packages go through `sudo`, since npm's prefix there is `/usr`; and the Maple Mono NF font comes from its release, which openSUSE does not package. `~/.local/bin` is added to the PATH in the login shell's rc instead of a note asking for it.
- `install.sh` left the setup half done: the plugin, forgerdr's look in the herdr app and the sign-ins were steps to run by hand afterwards. It now installs the `forgerdr` and `azdo` plugins with their marketplaces, forgerdr's layout, theme, mod and alert sounds, and its status line, and offers the sign-ins it finds missing; every piece is skipped when it is there, so another run changes nothing. Claude Code, the herdr app and git are prerequisites it checks first, and no longer installs.
- `install.sh` poured every command's output on the terminal. It now opens with the forgerdr logo in the forge's colours, checks the prerequisites, shows each piece as here or to install and asks before it starts, then gives a line a piece with a spinner meanwhile and a summary at the end; the commands' output goes to `~/.local/state/forgerdr/install.log`, and a piece that fails shows the last lines it left there. On openSUSE, sudo is asked once at the start. `NO_COLOR` turns the colours off.
- There was no way back: `uninstall.sh` lists the pieces on the machine now, removes the ones ticked, in an order that keeps what each needs until it is gone, and names what could not be removed. Claude Code, the herdr app, git and the person's data stay.

## [0.30.0] - 2026-11-20

### Added

- The approval inbox: a drawer of the forgerdr layout, opened from `INBOX` in the top bar or `forgerdr.inbox`, with what waits on your mark in every session, a card each, by clicks: a tool's permission (`Allow once`, `Deny with reason`), a question (its options, an answer of your own), one of forgerdr's gates (`Stamp`), a plan (`Approve plan` into auto mode or approving each edit, `Revise`), and an agent waiting in its pane. Each card shows its forge's gnome and name, the branch and the session, and every field of what an allow applies, whole; `Discuss` goes to its pane. An answer stamps the card with the gnomemark (gold for a yes, red for a no) and its sound, a rubber stamp synthesised by `herdr/tools/sounds.mts`, drawn by `herdr/tools/sprites.mts`; the card trembles, then slides away. `hooks/inbox.sh` puts the requests there on Claude Code's `PermissionRequest`, for a session in a herdr terminal, and turns the answer into Claude Code's decision; the pane's own dialog stays open and whichever answers first wins, and a card answered in the pane goes. `bin/forge-inbox.sh` lists the requests and writes the answers. A convenience, not a lock: the drawer says so.

### Changed

- The gates on what leaves the machine (a commit, a push, a pull request, a comment or a reply to publish, a work item's state or assignment) are asked with `AskUserQuestion`, headed `Gate <kind>` with the draft beside the yes, so they reach the inbox; the gates of understanding stay in the chat (standards, Gates).
- `INBOX` in the top bar counts what waits in the inbox and opens it, instead of going to the first agent waiting.

### Fixed

- The sidebar's tree listed only two levels: a session and the agents it dispatched. An agent dispatched by an agent, and the subagents inside an agent's session (a Task, a background shell), were missing; the golem lanes showed them. The tree now goes as deep as they do, a step further in each level.

## [0.29.0] - 2026-11-19

### Added

- The forge's sounds: `bin/forge-herdr-install.sh --sounds` makes the app's alerts the hammer working the piece on the anvil (blocked) and the hiss of a quench (done), keeping a sound of the person's own unless `--force`; `--remove` takes them away. The mod sounds a golem's crack when an API error breaks it, while the app's sounds are on. Synthesised by `herdr/tools/sounds.mts`, with no one else's licence, and offered by `/forgerdr:setup`.

### Fixed

- The ✕ of a forge tab, a session tab, a pane's header and the forge heat and manual dialogs, and the chevron that folds the sidebar, did nothing: they were controls on a bare icon, an svg, where the app never wires a click. They are icons wrapped in a div now (`iconButton`), and a test fails on a control put on a bare icon. A control also stops its click as the app's own buttons do, so a ✕ no longer sets off the tab or header under it, and a session tab acts on a release only when the press started on it.

## [0.28.0] - 2026-11-19

### Added

- The forge's own New and Remove worktree dialogs, from the `+` beside the repository in the sidebar, a forge's menu, and `forgerdr.worktree-new` and `forgerdr.worktree-remove`. New worktree takes an optional issue or work item and a title, previews the branch forgerdr names, its folder, its base and its dev server's free port as you type, and opens it as a space with a shell. Remove worktree lists the panes that close and keeps the branch; it lists the uncommitted files and offers to discard them with it, and removes nothing while a golem is at work or waiting on you there.
- `Start the dev servers` in Start work when the items start in worktrees, and `--no-dev` for `/forgerdr:worktree` and `bin/forge-worktree.sh`.
- `--plan` for `bin/forge-worktree.sh` and `bin/forge-worktree-remove.sh`, which say what a run would make and make nothing, and `--kind feature|fix` with `--title`, which names an item's branch without asking the provider.
- Three more branch kinds, as Conventional Branch names them, picked by hand in the New worktree dialog or with `--kind`: `chore`, `hotfix` (from the production branch, `main` or `master`, instead of the base) and `release` (named by its version, `release/v1.2.0`). The skills still name an item's branch `fix` or `feature`, and open a `hotfix/` or `release/` branch's pull request to the production branch, then one back into the base.
- `--discard` for `bin/forge-worktree-remove.sh`: it throws uncommitted work away and, unlike `--force`, still refuses while an agent is at work in one of the worktree's spaces.
- Icons for a new worktree and for removing one, in the icons' pixel style.

### Changed

- A right click on a checkout's row of the sidebar opens the forge's menu on that space, with forgerdr's worktree dialogs, instead of the app's space menu.
- A worktree's dev server gets the first free port from 3000, so it no longer takes the main clone's.
- `bin/forge-worktree.sh` and `bin/forge-worktree-remove.sh` open and close the app's spaces whenever the app answers, also from outside its terminals, and a worktree given as `--repo` stands for its repository.

### Fixed

- Branch names from a title failed in a shell with no UTF-8 locale, as the herdr app runs its mods' commands: `forge_slug` now spells accented letters in ASCII in any locale.
- A branch that versions a symlink where the clone keeps an ignored env file, or in its way, could have the env file written outside the new worktree: the copy now skips it and names it.
- Removing a worktree could close a space of another machine open on the same path: only this machine's spaces are closed.
- An item id typed in lowercase (`ab#12`) named no branch.
- An item typed as forgerdr writes one of an external backlog, `EXT-231`, was refused: it names an `EXT-231` branch.

## [0.27.0] - 2026-11-19

### Added

- The forge's mode, at the foot of the sidebar where the forge heat was: Chat, OpenSpec (in the repository, or in another folder registered or made as an OpenSpec store), Azure DevOps, GitHub or GitLab, each with the backlog its work comes from: the origin's project or repository on that provider, else the one named with `Work with another backlog` by any URL of it (issues on GitLab for code on GitHub, work items of another organization). On Azure DevOps the backlog `/azdo:init` keeps in the clone's git config is read, shown filled in and editable, and changed there. The sidebar's foot shows the mode and the backlog's organization or owner, and the code's too, a line each, when the work comes from elsewhere. Its dialog keeps it per project with `bin/forge-config.sh`, whose new `mode` and `backlog` settings set the spec mode the skills read; `Forge mode…` in a forge's menu and `forgerdr.mode` open it too.
- Start work, from `START WORK` under the forge's gnome (a hammer on the folded sidebar), `Start work…` in a forge's menu or `forgerdr.start`: what the forge's mode takes (what to work on in Chat, issues by URL or #number in GitHub and GitLab, work items by URL or id in Azure DevOps, changes to tick and new ones to spec in OpenSpec), here or in worktrees, manual or auto, as `/forgerdr:workitem`, `/forgerdr:worktree` or `/forgerdr:spec`; and Review, the same in every mode, for pull request URLs of any provider. A preview says what each line starts and skips what it cannot.
- `forge_openspec` in `bin/forge-lib.sh` runs the OpenSpec CLI through mise when it is not on the PATH, as in a shell that is not interactive, and `bin/forge-start.sh` reads a forge's mode and its OpenSpec changes and stores.
- Icons for the hammer, OpenSpec, the board, pull requests and ideas, in the icons' pixel style.

### Changed

- The sidebar's foot shows the forge's mode instead of its heat: what its golems do is in the gnome's mood and the golem lanes.
- `bin/forge-prompt.sh review` takes the pull request URLs as arguments too, and then closes its tab once the reviews are open.

### Fixed

- An Azure DevOps origin through an ssh alias of `~/.ssh/config` (`git@<alias>:v3/<org>/<project>/<repository>`) was taken for an unknown provider: `forge_provider` reads any `:v3/` path as Azure DevOps.

## [0.26.0] - 2026-11-19

### Added

- The gnome's dialog, so each project keeps a face of its own: its name, each part (hat, colour, eyes, beard, accessory) turned by hand through its options with a live preview, a re-roll for a whole new gnome and the way back to the one its repository rolls. What you keep lasts across restarts, by the repository (by the space outside git). A double click on the sidebar's gnome opens it.
- A forge's menu, on a right click on its tab or on the sidebar's gnome: `Edit gnome…`, then what the app's space menu does: rename the forge (as a double click on its tab), new, open and remove worktree, close.

### Fixed

- Gnomes no longer show a passing face after a restart: the sidebar no longer forgets what git said of each space before the app has loaded them, and keeps it until git answers again, so every forge shows its own gnome from the first frame. A new space is asked about at once instead of at the next poll.
- A forge outside git takes its gnome from its space, not from the folder the app gives the space, which is where its new terminals start and not where it is.

## [0.25.0] - 2026-11-19

### Added

- Each forge's gnome is whole from the forge's key: its hat and the hat's colour, its beard, its eyes and what it wears over them, the same on every start and machine. A double click on the sidebar's gnome renames it; an empty name gives it back its brother's.
- The gnome's moods follow its golems: needs you, cracked (with smoke beside it), working, done, idle, and asleep with no golem.
- The forge's own notifications (the layout's `toast`): the gnome of the forge a notification is about tells it, in its level's colour and mood, coming in three 90 ms steps and leaving the same way when clicked, never taking the keyboard.
- Golems by kind: iron for a session, stone for an agent in a terminal of its own, clay for a subagent inside its session, which the tree now lists under it too.

## [0.24.0] - 2026-11-19

### Added

- The golem lanes under the panes, an accordion that stays whatever tab shows: the golems every session of the active space spawned (agents in terminals of their own and subagents inside a session), the most urgent first, each with what it is doing now, its context, how long its current task has taken and its status. Folded, one line with how many there are and the most urgent; unfolded, every lane. A lane goes to its terminal on a click; `forgerdr.lanes` folds and unfolds them from a key.
- CRACKED: `hooks/golem-state.sh` labels a session's herdr terminal when its turn ends in an API error (Claude Code's `StopFailure`, with the error's kind), and the tree, the lanes and the forge's heat show it until the human writes to that session again. It also keeps when each task started and stopped, which the lanes time.

### Changed

- Agents forgerdr dispatches open in a tab of agents of the session, next to its tab, as many panes as fit, then another tab: the session's own pane is never split.
- An agent forgerdr dispatches knows the terminal of the session that dispatched it (`FORGE_PARENT_TERMINAL`) and labels its own terminal with it at its start, so the sidebar's tree and the lanes list it under that session.

### Fixed

- The status line lost the sessions' contexts when many sessions wrote at once (their golems showed no context): each session now keeps its context in a file of its own terminal (`usage/sessions/<terminal>.json`), and every file the status line writes is written whole.

## [0.23.0] - 2026-11-18

### Added

- The forgerdr layout's status bar, in place of the app's: the account's profile, the subscription's forge heat (the 5-hour window and the week, each with its steps and its reset, coloured from 80 % and 95 % with a notification the first time each is crossed in a window), Herdr's update when one is ready and `? MANUAL`, which opens the forgerdr cheat sheet over the window. A window whose reset has passed is hidden rather than shown at 0 %.
- Golems that show their session's context: the percentage in grey before each golem in the sidebar, and its chest as a crucible that fills from the bottom with molten metal, a quarter at a time (a half on a clay golem), white hot from 80 % and blinking from 90 %. The status line keeps each session's context by the herdr terminal it runs in (`sessions.json`).
- The forge heat window, which the status bar's profile opens: each window with its stepped bar, its use, when it resets on the local clock and its history, a bar per half hour of the 5 hours and a bar a day of the week.
- `bin/forge-statusline.sh`, Claude Code's status line for forgerdr: it keeps the subscription's windows, merged across sessions (each window's newest period and the highest use any session sent), and a week of samples in `~/.local/state/forgerdr/usage/` and hands the same JSON on to the status line the user had, whose output still shows. `install` (offered by `/forgerdr:setup`) and `remove` change `settings.json` after a backup; `status` says what it hands on to and what it last saw.

### Changed

- The forgerdr mod knows the plugin it came from (`name.js` has its root), so it can read the plugin's references.

## [0.22.0] - 2026-11-18

### Added

- Motion, after the design's motion table, in steps and never eased: a flame beside the gnome of a forge at work, a blinking `!` beside it and on its tab while a golem waits on the human, a spark when one is done, and a rising zZ over a forge with no golem and over the empty state. The signs are the frames of a font of forgerdr's own, `ForgerdrGlyphs.ttf`, which `herdr/tools/glyphs.mts` writes from `herdr/tools/design/motion-frames.txt` with no dependency; the app steps them natively, so they stop while the window is not drawn. `forgerdr.motion` (a key in `keys.json`, or `herdr-app do forgerdr.motion`) turns motion off and on.

## [0.21.0] - 2026-11-18

### Added

- The forgerdr layout's session bar, in place of the app's tab bar: a tab per session of the open space with the icon of what runs in it, coloured by what its golem does, the tab that opens a session, the Files and Changes switches (each space keeps its panel) and the controls that split and zoom the focused pane. A session tab shows, renames (double click), closes (✕), reorders (drag) and opens the app's tab menu (right click); the wheel goes from tab to tab.
- Pane headers in the forgerdr look: the pane's name, its folder and its golem's status, or `RUNNING` for a program that is not a shell; a ✕ under the pointer closes the pane.
- The forge's empty state: with no space left, the work area shows the sleeping gnome and a button that opens a folder as a forge with the system's folder picker.

### Changed

- Pane frames follow the design: square, in the line colour, in the accent while the pane has the keyboard. The sidebar's tree scrolls with the theme's scrollbar.

## [0.20.0] - 2026-11-18

### Added

- The forgerdr layout's sidebar, in place of the app's spaces and agents lists: the forge's gnome and brother with what its golems do, the tree of the forge on show (the repository, its main checkout and worktrees with their branch, work item and how far each is from its upstream, the agents in each and their sub-agents, each with its status) and the forge's heat at its foot. Its rows show, rename and open the app's space menu for a space, and go to an agent's pane; a chevron folds it to a rail of the gnome and its golems. The app's Settings and Add machine stay at its foot.

### Changed

- The top bar shows a forge tab per repository, its main checkout and worktrees together, instead of one per space. A tab acts on the space it shows, its double click renames the forge, and dragging it moves the forge's spaces together.

## [0.19.0] - 2026-11-18

### Added

- The forgerdr layout's top bar: a forge tab per space with its gnome and a badge of what its golems do, the tab that opens a space, the inbox of agents waiting on the human, which goes to the first, and the command palette with the key it has in `keys.json`. A forge tab shows, renames (double click), closes (✕ or middle click) and reorders (drag) its space, and opens the app's own space menu on a right click; when the tabs do not fit, the strip scrolls with the trackpad and with arrows that appear on its sides. The bar drags the window and leaves room for macOS's window buttons; the app's own panels stay under it.

## [0.18.0] - 2026-11-18

### Added

- The forgerdr mod's kit and pixel art, from the forgnome design: chips, key buttons, forge and session tabs, tree rows, pane headers, the gnome's header, the empty state, the toast and the meters, drawn in the design's faces and the theme's colours; 21 pixel icons, gnome heads in parts and the iron, clay and stone golems, generated as SVG layers by `herdr/tools/sprites.mts` from the design's exports, so hat colours and theme tones tint them. A `gallery` role shows them all.

## [0.17.0] - 2026-11-18

### Added

- The `forgerdr` layout for the herdr app, drawn from the forgnome design: the `forge-night` theme, Pixelify Sans and Silkscreen for the panels (SIL OFL, in `herdr/mods/forgerdr/fonts/`) and Maple Mono NF for the terminals, over the app's own window for now. `bin/forge-herdr-install.sh` installs it into the app's home, updates what it installed and leaves what the user changed; `--dev [--watch]` installs a checkout beside it as `forgerdr-dev` and keeps it in step; `/forgerdr:setup` offers it. The look's mods come as roles of one `forgerdr` mod, since a herdr app mod cannot read another mod's files.
- `install.sh` installs Maple Mono NF on macOS.
- `pnpm typecheck:herdr` checks the mod's JavaScript against the type files the herdr app writes.

## [0.16.0] - 2026-11-18

### Changed

- `/forgerdr:review` and `/forgerdr:workitem` with several items open their sessions in new tabs of their own, named `Reviews` and `Work items` (`Reviews 2` and on when the name is taken in the space), never in the tab they are launched from: the first session fills a tab, each next one splits the largest pane that leaves both halves at least 80×15, and the group goes on in a new tab when none does. The tabs are shown while they fill, because the app sizes the panes of the shown tab only, and the first session is shown at the end. `forge-session.sh` takes `--group NAME` and several `--title TITLE <prompt>` pairs for it.
- A dispatched agent gets a pane next to the session again, as in the herdr TUI: the first one halves the session's pane, each next one the largest agent pane that keeps both halves at least 80×15, so they form an even grid, and once none can be halved the agent opens a tab of agents (`agents · <session>`) in the background, which the next ones fill the same way. The panes are split with `pane.split`, which runs the agent as it is, so its terminal ends with it, and the user keeps the pane they were in. The app sizes the panes of the shown tab only: a pane in another tab is taken at the size the dispatch gave it. A session with no pane of its own still starts its agents as sub-agents, listed under it in the Agents sidebar; one with `isolation: "worktree"` is still a pane of its worktree's space.

## [0.15.0] - 2026-11-17

### Changed

- **Breaking: forgerdr drives the herdr desktop app instead of the herdr TUI.** The app (`herdr-app`) and herdr-core (`hc`), which runs its terminals and agents, replace the `herdr` CLI everywhere; the TUI and the app run separate servers and share nothing, so forgerdr supports one of them. The TUI version stays on the `tui` branch as 0.14.x, installed with `/plugin marketplace add Gn0m0-dei/the-forgerdr#tui`. The fan-outs and the agent dispatch work inside a terminal of the app (`HC_TERMINAL_ID` set); outside it the worktree hook keeps making plain git worktrees.
- A dispatched agent runs as a sub-agent of the session in a herdr-core terminal of its own, which the app lists under the session in its Agents sidebar with its live status, instead of a pane in a grid next to the session or a tab of agents: the app gives a tab its added terminals as ever-thinner splits, so no grid holds. One with `isolation: "worktree"` is a pane of its worktree's space. It starts through the user's login shell, as the app starts agents, so it gets the user's environment (a login `sh` with the session's `PATH` for a shell neither of the sh family nor fish, such as nushell); hc types no note about it into the session; the folder trust prompt is accepted once from its reported status, and an agent that reports nothing within a minute, or a terminal that cannot be ended, never also runs in-process. A reopened agent keeps its name and resumes its Claude session.
- The agent's state lives only in its record: the app shows working, blocked and done from what Claude Code reports by itself, so the `▶ working` / `⏸ waiting` / `✓ done` pane labels and the `PermissionRequest` and `AskUserQuestion` hooks that set them are gone.
- `/forgerdr:worktree` makes each worktree with git where the app keeps its own (`worktrees.directory` in the app's settings, `~/.herdr/worktrees` by default) and opens it as a space that does not take the focus, named after the item, with the titled agent in its first tab and the dev server in a second tab, `dev :<port>`. A worktree path already taken stops the run before anything is made.
- `/forgerdr:review` opens one tab per pull request, the first one shown, instead of one tab split into a grid; `/forgerdr:workitem` opens its tabs with `herdr-app` and shows only the first of several (`forge-session.sh --no-focus`).
- Claude Code's own worktrees (`hooks/worktree.sh`) are git worktrees opened as app spaces in the background; forgerdr records the spaces it opens and closes them with their worktrees, and as orphans once their folder is gone, when a session starts or ends. While the app does not answer, the record stays and the space is closed later.
- The scripts moved from `herdr/bin/` to `bin/`.

### Added

- `bin/forge-worktree-remove.sh [--force] <path>`: removes a linked worktree and then closes its spaces, keeping its branch; it refuses a path that is not the top of a linked worktree, uncommitted work, the worktree the session stands in, the space it runs in, and a space where an agent is at work, and leaves the spaces open when git refuses. A space counts as at work whenever the app's answer does not say otherwise. The Bash guard points to it when it refuses `git worktree remove` inside the app, and `/forgerdr:ship` uses it.
- `bin/forge-setup-keys.sh`: two keys in the app's `keys.json`, Cmd+Alt+P (review pull requests) and Cmd+Alt+T (items in worktrees), Ctrl+Alt on Linux, each opening a prompt tab that closes when done. It keeps every other key, refuses one already in use, finds the installed plugin when the key runs, and `--remove` takes its keys away. `/forgerdr:setup` offers it and says that the app then stops adding its new default keys to an edited `keys.json`.
- `test/fakes.sh`, fake `hc` and `herdr-app` that log every call, and `test/herdr-app.test.sh` for the library functions over them and the scripts; the dispatch and worktree tests run against them.

### Fixed

- `/forgerdr:review` no longer stops on a pull request whose host is neither Azure DevOps, GitHub nor GitLab: `forge_pr_is_mine` compared variables it never set, which bash 5 refuses under `set -u`.

### Removed

- The herdr TUI plugin (`herdr/herdr-plugin.toml`, its actions and panes) and its keys in `~/.config/herdr/config.toml`; `/forgerdr:setup` reports them as leftovers.
- `herdr notification show` after a fan-out: the app already notifies when an agent finishes or needs you.

## [0.14.0] - 2026-11-16

### Added

- Work items of an external backlog: an Azure DevOps organization other than the repository's remote, as when a client hosts the code and another company runs the backlog. Everything that stays in the repository names such an item `EXT-<id>`: the branch (`feature/EXT-<id>-<slug>`), the commit footer (`Refs: EXT-<id>`, never `#<id>`, which Azure Repos links to the item with that id in the repository's organization) and the pull request title, with no `--work-items` and no backlog URL. `forge_item_external` detects it from the item's URL, `/forgerdr:worktree` names the branch, and existing `EXT-<id>` branches are reused. Where the backlog is lives in `git config azdospec.organization` and `azdospec.project`, the keys azdospec's `/azdo:init` writes; without azdospec, the first external item worked offers to save them.

### Fixed

- `forge_azure_org` reads the organization of a legacy `https://<org>.visualstudio.com/...` URL and of a git remote, including an SSH remote whose host is an alias of `~/.ssh/config`, instead of returning nothing.
- Pull request threads, work item comments and work item types work in an Azure DevOps organization reached only with a personal access token, such as a guest account in a client's organization: the providers reference reaches them through `az devops invoke` instead of `az rest`, which signs in with `az login` alone. The thread list also skips deleted threads, which the API returns.
- The providers reference resolves an SSH host alias with `ssh -G` before choosing the provider, takes the organization and project from the URL at hand before the remote's, decodes the project (`%20`), always passes `--organization`, and documents a personal access token per organization (`az devops login --organization`) next to `az login`.

## [0.13.1] - 2026-11-15

### Fixed

- A herdr workspace no longer stays open after its Claude Code worktree is removed where no hook sees it, with `git worktree remove` or `rm` from Bash or a terminal. Inside herdr, `hooks/worktree.sh` closes the workspaces of `.claude/worktrees/` checkouts gone from disk when a session starts or ends, and when Claude Code asks to remove a worktree that is already gone; the one the session stands in and one where an agent is still working or asking stay.
- `hooks/guard-bash.sh` refuses `git worktree remove` inside herdr and points to `herdr worktree remove --workspace <id>`, which closes the workspace with the worktree; the standards say the same.

## [0.13.0] - 2026-11-06

### Added

- A dispatched agent's herdr pane label shows its state and its current task: `▶ working · <task>`, `⏸ waiting · <task>` while it waits for a permission, an answer or agents of its own, and `✓ done · <task>` once it has reported. `hooks/agent-state.sh` (which replaces `hooks/agent-report.sh`) keeps it up to date from the agent's own SessionStart, UserPromptSubmit, PermissionRequest, AskUserQuestion and Stop hooks.
- `hooks/agent-message.sh` on PreToolUse for SendMessage: a message to an agent the session dispatched, addressed by its herdr agent name, goes to that agent's session. To an agent that is done it is its next task: worded with the same report instructions as the first one, its label taking the message's summary. To one still on its task, such as an answer to its question, it goes as it is. When its pane was closed, the agent is reopened in a new pane of the grid, resuming its Claude session (`claude --resume`) with its own model, tools and permission mode, and the call is answered with a reason that says so. Each dispatched agent's record (its pane, task, Claude session, message address and arguments) lives in `~/.local/state/forgerdr/worktrees/<session>.agents/` and goes with the session's sweep.

### Changed

- The standards forbid personal or sensitive data (an email, a name, an account id, a token, a hostname or a local path) in a `User-Agent`, `From` or custom client header, in code, scripts and commands; a site that asks automated clients to identify themselves gets a generic client name, and a demand for a personal contact goes to the user. The security audit's general classes check outgoing request headers for the same leak.
- The report reminder counts from the agent's current task, not its first one: an agent given a second pass that ends its turn without reporting is reminded again, and is shown as waiting if it ends it once more.
- The build skill and the standards send a fix pass, or a second review of a reviewer's own findings, to the agent that did the first one instead of a fresh agent; a new task, a final review and a security verification still get a new agent.

## [0.12.0] - 2026-11-06

### Added

- A dispatched agent that has sent its report says so in its pane, `✅ DONE: report delivered … You can close this pane now`, and its herdr pane title becomes `✓ done · <task>`, so finished agents are easy to spot and close by hand. Talking to it afterwards does not repeat either.

### Changed

- Agents dispatched inside herdr form an even grid instead of one ever thinner column: each new agent halves the largest agent pane of the session along its longer side (a row counts as two columns), never below 80 columns by 15 rows, and the session keeps its half of the tab. When no agent pane can be halved, the agent opens a new tab, `agents · <session>`, in the same workspace without taking the focus, and the grid goes on there; a tab whose agents are all closed by the sweep goes with them.

### Fixed

- `test/agent-dispatch.test.sh` no longer reaches the real herdr or the session running it: it clears the herdr and messaging variables and routes every herdr call to its fake.

## [0.11.0] - 2026-11-06

### Added

- `hooks/agent-dispatch.sh` on PreToolUse for Agent: inside herdr every subagent runs as its own Claude session in a herdr pane instead of inside the session, so it can be watched and talked to. One with `isolation: "worktree"` opens in its herdr worktree's workspace; any other in a new pane of the current tab, stacked in one column. The agent gets its definition (instructions through `--append-system-prompt-file`, its own tool list through `--tools` plus what reporting needs, no MCP servers unless the list names them), the dispatching session's permission mode, and its model unless the call or the definition names one; it reports back with SendMessage. Nested agents work the same way. A fork, a type it cannot reproduce or that is not a plain name, a session that cannot receive messages, and every agent outside herdr stay in-process; inside herdr each fallback is logged to `~/.local/state/forgerdr/worktrees/dispatch.log`.
- `hooks/agent-report.sh` on Stop: a dispatched agent that has not sent its report yet is reminded once per turn; once it has, talking to it in its pane brings no reminder.
- The SessionEnd sweep closes the agent panes the session opened while they still hold that agent and it is done, and leaves worktrees where an agent is still at work.
- `FORGE_CLAUDE_ARGS` adds its words to every `claude` the scripts and hooks start.

### Fixed

- Starting an agent in a new herdr pane no longer fails while the pane's shell is still starting (`agent_pane_busy`), which a slow login shell such as nushell made common in `/forgerdr:worktree`, `workitem` tabs and the new dispatch.

## [0.10.0] - 2026-11-05

### Added

- `hooks/worktree.sh` on `WorktreeCreate`, `WorktreeRemove` and `SessionEnd`: Claude Code's own worktrees (`EnterWorktree`, subagents with `isolation: "worktree"`, `claude --worktree`) open as herdr workspaces inside herdr, nested ones included, and as plain git worktrees outside it, under the main checkout's `.claude/worktrees/<name>` on branch `worktree-<name>`, with no upstream. The base follows Claude Code's `worktree.baseRef`: `fresh` starts from the forgerdr base on origin, `head` from the asking directory's HEAD. Ignored `.env*` files and the files `.worktreeinclude` names are copied, non-ASCII names included, and `.claude/worktrees/` is excluded locally. Removing one closes its herdr workspace, refuses while uncommitted work remains, and deletes only the worktree's own branch, while it still points where it started or once it is merged. When a session ends, the worktrees it created with no change and no commit are removed from herdr and git, detached so the cleanup outlives Claude Code and logged to `~/.local/state/forgerdr/worktrees/sweep.log`; worktrees with work, the one the session stands in and one another session also holds stay.

### Changed

- The worktree rule in the standards: Claude Code's own worktrees are allowed again, since the hook routes them through herdr; `git worktree add` from Bash stays forbidden.
- Ignored file names with non-ASCII characters are copied into `/forgerdr:worktree` worktrees too (git no longer quotes them).
- Biome 2.6: the configuration is migrated and Markdown stays unformatted, since Biome does not recognise the YAML frontmatter of skills and agents.

### Fixed

- The cheat sheet listed a `--manual` flag that does not exist: the manual flow is the default and needs no flag.
- `workitem` opening one tab per item now passes `--auto` on to them in its example too, as its flow section says.

## [0.9.0] - 2026-10-23

### Changed

- The spec mode decides what `workitem` and `worktree` take as an item and how its branch is named (`references/items.md`, standards "Branch names"): in `openspec`, an OpenSpec change or a work item URL, the branch built from the change (`feature/#<id>-<slug>` when it references a work item, `feature/<change>` otherwise); in `azure`, a work item URL and `<kind>/AB<id>-<slug>`; in `chat`, a work item URL or free text, the branch asked with two or three proposals. A branch that already carries the work is reused; for a work item, any branch with its id.
- Several items are separated by `|`, and only by `|`, so free text with spaces is one item.
- `workitem` on an OpenSpec change continues from its stage: `spec` while the proposal, specs or design are open, then `plan`, `build` and `ship`.
- `forge-worktree.sh` takes `--branch` and `--title` before an item, resolves every branch before creating anything and stops when one is checked out elsewhere, reuses a branch that carries the item's id and a branch the remote already has instead of starting a new one from the base, and in spec mode `openspec` copies an uncommitted OpenSpec change from the main clone into the worktree.
- The herdr `worktree` action reads items up to an empty line and starts a Claude session running `/forgerdr:worktree` on them, so it follows the spec mode too.
- Every worktree inside herdr is a herdr worktree, created the way `/forgerdr:worktree` creates them and removed with `herdr worktree remove`; never `git worktree add`, `EnterWorktree` or a subagent isolated in its own worktree. `build` in agent mode keeps every implementer in the branch's worktree, strictly sequential.
- `spec`, `plan`, `build` and `ship` find the change of the current work from the arguments or the branch, take "no change" for a work item that has none or for new work instead of an unrelated active change, and ask when nothing decides, never picking an active change on their own; `spec` continues an existing change instead of creating it again; `build` names the branch by the spec mode. Every `openspec` command takes `--store` in `openspec:<store>`.
- `Closes: #<id>` follows the work's work item, from the branch or from the OpenSpec change.

### Fixed

- `/forgerdr:worktree <change>` failed with "no item id": every argument was read as a work item URL.
- `workitem` would have opened tabs in a loop for an item without an id: the session title is checked against the item's key, and free text goes on in any titled session.
- Agent names in `forge-worktree.sh` and `forge-session.sh` always fit herdr's rule (`[a-z][a-z0-9_-]{0,31}`) and are unique per item: the work item id, or a checksum of the branch or the title. Items without an id no longer stop the run at `agent start`, and one prompt can no longer reach another item's agent.
- `forge-worktree.sh` stops before creating anything when two items resolve to the same branch, and keeps the upstream of a reused branch that tracks itself on `origin`.
- `review-other` no longer reports a missing id or work item on a pull request whose branch has none by design, and reviews the diff against the OpenSpec change it carries.

## [0.8.0] - 2026-10-21

### Added

- `hooks/guard-bash.sh` strips AI attribution (`Co-Authored-By` naming a vendor product or a bot address, "Generated with/by <vendor>", the robot emoji) from commit and pull request commands when it sits on its own line, tells the agent what it stripped, and refuses the command otherwise, including inside `-F` and `--body-file` files. Human co-authors who share a first name with a model are left alone.
- `hooks/scrub-unicode.sh`: PostToolUse on Write, Edit and MultiEdit that strips zero-width, bidi, tag and stray BOM characters from the written file, keeps joiners next to emoji or non-Latin text, reports NBSP and exotic spaces, and skips binaries and invalid UTF-8.

## [0.7.0] - 2026-10-11

### Changed

- Spec mode `openspec` runs on the OpenSpec 1.x CLI end to end: `openspec new change <id>-<slug>`, each artifact written from `openspec instructions <artifact> --json`, `openspec validate --strict` before showing anything, `tasks.md` ticked during `build`, and `openspec archive --yes` on the branch before the pull request, so code, updated specs and the archived change merge together. The hand-written fallback is gone: its format failed `validate --strict`. A repository without `openspec/` is not initialized on a feature branch; `openspec init --tools claude` is proposed on the base branch.
- `openspec:<path>` becomes `openspec:<store>`: an OpenSpec store registered with `openspec store register`, used through `--store`. Reset a previous `openspec:<path>` value with `/forgerdr:mode`.
- Spec mode `azure`: branches follow azdospec's naming, `feature/AB<id>-<slug>` and `fix/AB<id>-<slug>`, in `worktree`, `workitem` and the standards; `/azdo:apply` is told to use that branch and the current working tree instead of creating its own branch and per-stream worktrees. Pull request titles drop either id form from the slug.
- `forge-config.sh` moves to `herdr/bin/`, next to the scripts that read it.

### Fixed

- Spec mode `azure` with work that starts from an existing backlog item no longer runs `/azdo:propose`, which would have created a second Feature for it: the item is the requirement, its missing acceptance criteria and task checklist are drafted and written to it on a yes, and `/azdo:apply` runs on it.
- `worktree` described the agent as starting in the root pane; it starts in its own pane since 0.3.0.

### Added

- `test/openspec.test.sh`: smoke test of the OpenSpec CLI contract (init, new change, status, instructions, strict validation, archive, stores) in a throwaway `HOME`; required in CI.
- `install.sh` installs the OpenSpec CLI; `/forgerdr:setup` checks it, the store registration and the repository initialization in the `openspec` modes.
- CONTRIBUTING: a tool is supported only after reading its docs and running its CLI for real, and every change walks the mode × command matrix.


## [0.6.0] - 2026-10-09

### Changed

- Security review reworked: the `security-auditor` reports only findings it can trace from a lower-trust actor through a failing control to a concrete effect, graded confirmed (critical, high, medium, low with explicit anchors), needs-validation (the decisive fact is outside the code, no severity) or rejected, each with the smallest fix and its regression test; it follows sibling paths and sad paths and skips checklist gaps without a reachable effect. Domain references under `references/security/` (general, web and auth, client side, supply chain, data isolation, availability, cloud and config, AI and agents) are read when they apply.

### Added

- `security-verifier` agent: every confirmed critical or high finding is challenged by a fresh agent before the user triages it.

## [0.5.2] - 2026-10-07

### Fixed

- A session started at a workspace root now gets the skills inside each repository below it listed by repository, with their paths; Claude Code only loads the root's.
- Internal function names mangled by the 0.4.0 rename (`forge_worktreespace_root`, `forge_worktreetree_of`) are back to `forge_workspace_root` and `forge_worktree_of`.

## [0.5.1] - 2026-10-07

### Fixed

- Project skills were only loaded by `review-other`. A standards rule now makes every step that writes, changes, plans or reviews code load the project's skills that cover it (repository, workspace and plugin), with the loaded/loading/not applicable table, and pass their paths to every subagent; `workitem`, `spec`, `plan`, `build`, `debug` and `ship` point to it, and the `reviewer` and `security-auditor` agents read the skills they are given before the diff.

## [0.5.0] - 2026-10-07

### Added

- `--auto` on `workitem` and `worktree`: chains the pipeline after the brief: a bug goes root cause → fix → security → ship; a backlog item goes spec (the item is the spec) → research → plan → build → security → ship. Without it, the manual flow stops after the proposal and suggests the next command.
- `ship` runs the security auditor on the branch diff in the auto flow and suggests `/forgerdr:security` in the manual flow when the diff touches sensitive areas.
- `/forgerdr:help`: the cheat sheet of commands, flows, settings and herdr keys, answered by a `UserPromptSubmit` hook from `references/cheatsheet.txt` without reaching the model.

## [0.4.0] - 2026-10-06

### Changed

- `workitem` takes one URL or many and opens one titled herdr tab per item (`herdr/bin/forge-session.sh`) in the current directory, continuing in place only when the session is already titled for the single item given; `worktree` stays the worktree path.
- `review` picks the skill per pull request: one authored by the signed-in user runs `review-own`, any other runs `review-other`; one URL or many.

## [0.3.0] - 2026-10-06

### Added

- Session titles with the item number: `review` and `worktree` start each agent with `FORGE_SESSION_TITLE` (`PR <id>: <title>`, `#<id> <title>`) and the session start hook sets the session title from it, the same as `/rename`; a standards rule asks, once, for `/rename` in any session that gains a number without carrying it in its title. The hook now answers in JSON (`additionalContext` plus `sessionTitle`).
- `worktree` starts the agent in its own pane, to the right of the worktree's shell, with the dev server below.

## [0.2.2] - 2026-10-06

### Added

- Multi-repository workspaces: the session start lists the skills under the workspace root's `.claude/skills` and prints the workspace `CLAUDE.md` when they sit above the git tree, so agents in a repository or a worktree read them by path; `review-other` counts them as loadable skills.

### Fixed

- The memory project key of a linked git worktree is resolved through its main checkout, so agents started by `worktree` share the workspace's memory and spec mode.

## [0.2.1] - 2026-10-05

### Changed

- Reply language instead of a fixed one: the `language` set in Claude Code, or the language the user writes in, printed at session start and used in chat, work items and their comments, review comments, thread replies and reports; repository content stays in English.
- `workitem` opens with a brief of the item before reproducing it, and looks environments up in the project's `CLAUDE.md`, memory and project files before asking once.

## [0.2.0] - 2026-10-05

### Added

- Spec mode setting (`chat`, `openspec`, `openspec:<path>`, `azure`) in `~/.config/forgerdr/config.toml`, global or per project, shown or changed with `/forgerdr:mode` and printed at session start; `spec`, `plan`, `build` and `ship` keep the design and the tasks where it says, wrapping the azdospec plugin or the `openspec` CLI when installed and falling back to `az` or the OpenSpec layout otherwise.

### Fixed

- The MCP servers are declared in `mcp-servers.json`, referenced from `plugin.json`, so working inside this repository no longer loads them a second time as project config. `install.sh` trusts the engram Homebrew tap before installing.

## [0.1.0] - 2026-10-05

### Added

- Claude Code plugin `forgerdr`: rules injected at session start (standards, terse communication, lazy build philosophy, engram memory protocol with a workspace-level project key), a Bash guard that refuses tracking branches, hard and mixed resets, force pushes and pattern kills.
- Skills `/forgerdr:setup`, `/forgerdr:spec`, `/forgerdr:plan`, `/forgerdr:build` (inline or one fresh implementer and reviewer per task), `/forgerdr:debug`, `/forgerdr:security`, `/forgerdr:research`, `/forgerdr:ship`, `/forgerdr:review-other`, `/forgerdr:review-own`, `/forgerdr:workitem`, `/forgerdr:review` and `/forgerdr:worktree`.
- Agents `forgerdr:reviewer`, `forgerdr:security-auditor` and `forgerdr:researcher`, read-only, dispatched by the skills for a fresh context.
- herdr plugin `gn0m0dei.forgerdr`: actions and panes that fan out pull request reviews and backlog items across worktrees, env files copied, dev servers started, one Claude agent per pane; `setup-keys` action for the keybindings.
- Provider reference for Azure DevOps, GitHub and GitLab through their CLIs.
- Banner and pixel-art logo under `assets/`, claim "Forge once. Herd many."
- `install.sh` for macOS and openSUSE Tumbleweed: git, jq, node, pnpm, az with azure-devops, gh, glab, engram, herdr, Claude Code and codebase-memory-mcp, each step idempotent.
- `mcp-servers.json` declaring engram (scoped to the memory project key through `bin/engram-mcp.sh`), codebase-memory, context7 and chrome-devtools, with hooks that start the engram server, register and close sessions, restore memory context after compaction, capture subagent output and augment Grep/Glob with the code graph. The engram and codebase-memory plugins and hand-registered MCP servers are no longer needed.
