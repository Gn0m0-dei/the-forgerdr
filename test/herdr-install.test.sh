#!/usr/bin/env bash
# Smallest check that fails if installing forgerdr's look into the herdr app breaks (bin/forge-herdr-install.sh): what
# the stable install copies and records, what it updates, keeps and removes (the layout as the IDE panel rewrites it is
# not changed by hand), the ttt profile it puts in a folder of forgerdr's own, and the forgerdr-dev copy --dev makes and
# --watch keeps in step, and the folder of the pane headers' skills it makes, in a sandboxed home and app home against a
# copy of herdr/ and a fake herdr-app (test/fakes.sh). The real app is checked by hand.
# Run: bash test/herdr-install.test.sh
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
sandbox="$(cd "$(mktemp -d)" && pwd -P)"
watcher=""
trap '[ -z "$watcher" ] || kill "$watcher" 2>/dev/null; rm -rf "$sandbox"' EXIT
# shellcheck source=test/fakes.sh
. "$root/test/fakes.sh"
fakes_install "$sandbox/fakes"
export HOME="$sandbox/home" XDG_STATE_HOME="$sandbox/state" HERDR_APP_HOME="$sandbox/app" FORGE_HERDR_SRC="$sandbox/src"
unset XDG_CONFIG_HOME FORGE_SKILLS_DIR
mkdir -p "$HOME"
cp -R "$root/herdr" "$sandbox/src"
rm -f "$sandbox/src/mods/forgerdr/name.js" "$sandbox/src"/mods/forgerdr/*.d.ts
install="$root/bin/forge-herdr-install.sh"
app="$sandbox/app"
manifest="$sandbox/state/forgerdr/herdr-installed.json"
last="$sandbox/state/forgerdr/herdr-ttt-settings.json"
profile="$HOME/.config/forgerdr/ttt"
layout="$app/layouts/forgerdr.json"
# The folder of the pane headers' skills: where the mod watches it, which no setting moves, and where the hook writes.
watched_skills="$HOME/.local/state/forgerdr/skills"
hook_skills="$sandbox/state/forgerdr/skills"

failures=0
expect() {
  if [ "$2" = "$3" ]; then printf 'ok   %s\n' "$1"; else printf 'FAIL %s\n  expected: %s\n  actual:   %s\n' "$1" "$2" "$3"; failures=$((failures + 1)); fi
}
exists() { [ -e "$1" ] && echo yes || echo no; }
status_of() { "$@" >/dev/null 2>&1 && echo 0 || echo $?; }
mode_of() { stat -c %a "$1" 2>/dev/null || stat -f %Lp "$1" 2>/dev/null; }
contains() { [[ "$1" == *"$2"* ]] && echo yes || echo no; }
sha_of() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi
}
# Rewrites a JSON file of the sandbox through a jq filter, with jq's options before it.
rewrite() { local file="${*: -1}"; jq "${@:1:$#-1}" "$file" > "$sandbox/rewrite.json" && mv "$sandbox/rewrite.json" "$file"; }
kept_line="kept as it is (changed by hand, or not installed by forgerdr)"

out="$(bash "$install")"
expect "the layout, its picture and the theme are installed" "yes yes yes" \
  "$(exists "$app/layouts/forgerdr.json") $(exists "$app/layouts/forgerdr.svg") $(exists "$app/themes/forge-night.json")"
expect "the mod with its fonts and their licences" "yes yes yes" \
  "$(exists "$app/mods/forgerdr/main.js") $(exists "$app/mods/forgerdr/fonts/PixelifySans-Regular.ttf") $(exists "$app/mods/forgerdr/fonts/LICENSES/silkscreen.txt")"
expect "the mod knows the folder it runs from" 'export const MOD = "forgerdr";' "$(tail -n 1 "$app/mods/forgerdr/name.js")"
expect "the ttt profile goes to a folder of forgerdr's own" "yes yes" \
  "$(exists "$profile/settings.json") $(exists "$profile/themes/forge-night.json")"
expect "as shipped" yes "$(cmp -s "$sandbox/src/ttt/settings.json" "$profile/settings.json" && echo yes || echo no)"
expect "recorded under ttt/" true "$(jq '.files | has("ttt/settings.json") and has("ttt/themes/forge-night.json")' "$manifest")"
expect "with a copy of the settings beside the record, the base of a merge" yes \
  "$(cmp -s "$sandbox/src/ttt/settings.json" "$last" && echo yes || echo no)"
expect "the person's own ttt settings are not touched" no "$(exists "$HOME/.config/ttt")"
expect "every file is recorded" "$(( $(cd "$app" && find layouts themes mods -type f | wc -l) + $(find "$profile" -type f | wc -l) ))" \
  "$(jq '.files | length' "$manifest")"
expect "it says what it did" yes "$(contains "$out" "installed the forgerdr layout")"
expect "the mod is checked by the app" yes "$(called herdr-app check "$app/mods/forgerdr")"
expect "the app's own layouts are left alone" no "$(exists "$app/layouts/main.json")"
expect "the folder the mod watches for the pane headers' skills is made, the user's alone, and the one the hook writes" \
  "700 700" "$(mode_of "$watched_skills") $(mode_of "$hook_skills")"

fakes_reset
expect "run again, it changes nothing" "0 file(s) changed" "$(bash "$install" | grep -o '[0-9]* file(s) changed')"

# A new version: what nobody touched is updated, what the user changed is kept, what it no longer ships goes.
printf '{"background":"#000000","foreground":"#ffffff","selection":"#222222","ansi":[]}\n' > "$app/themes/forge-night.json"
jq '.gap = 9' "$sandbox/src/layouts/forgerdr.json" > "$sandbox/l.json" && mv "$sandbox/l.json" "$sandbox/src/layouts/forgerdr.json"
jq '.colors = {"accent": "#ffffff"}' "$sandbox/src/themes/forge-night.json" > "$sandbox/t.json" && mv "$sandbox/t.json" "$sandbox/src/themes/forge-night.json"
rm "$sandbox/src/mods/forgerdr/fonts/Silkscreen-Bold.ttf"
rewrite '.sidebar.width = 40' "$sandbox/src/ttt/settings.json"
rm -rf "$watched_skills"
out="$(bash "$install")"
expect "an update makes the skills' folder again when it is gone" 700 "$(mode_of "$watched_skills")"
expect "an untouched file is updated" 9 "$(jq .gap "$app/layouts/forgerdr.json")"
expect "the profile's untouched settings too" 40 "$(jq .sidebar.width "$profile/settings.json")"
expect "and recorded" "$(sha_of "$sandbox/src/ttt/settings.json")" "$(jq -r '.files["ttt/settings.json"]' "$manifest")"
expect "a file the user changed is kept" "#000000" "$(jq -r .background "$app/themes/forge-night.json")"
expect "and named" yes "$(contains "$out" "$kept_line: themes/forge-night.json")"
expect "a file no longer shipped is removed" no "$(exists "$app/mods/forgerdr/fonts/Silkscreen-Bold.ttf")"
expect "and forgotten" null "$(jq '.files["mods/forgerdr/fonts/Silkscreen-Bold.ttf"]' "$manifest")"
bash "$install" --force >/dev/null
expect "--force replaces it" "#ffffff" "$(jq -r .colors.accent "$app/themes/forge-night.json")"
expect "keeping a copy beside it" 1 "$(find "$app/themes" -name 'forge-night.json.forgerdr-*' | wc -l | tr -d ' ')"

# The profile's settings the person changed, by hand or through ttt, which writes all of its settings into them on every
# save, its defaults too, are merged three ways against a copy of the last shipped ones: a value the person changed stays,
# one they left as shipped follows forgerdr, a new one arrives. Objects merge deep; an array is one value. Never replaced,
# not even by --force; settings that are not a JSON object are left as they are.
theirs() { jq -r '"\(.theme) \(.sidebar.width) \(.sidebar.tabStyle) \(.sidebar.panelOrder | join(","))"' "$profile/settings.json"; }
as_last() { cmp -s "$sandbox/src/ttt/settings.json" "$last" && echo yes || echo no; }
rewrite '.theme = "monokai" | .sidebar.tabStyle = "none" | .sidebar.panelOrder = ["explorer"]' "$profile/settings.json"
rewrite '.sidebar.width = 41 | .sidebar.tabStyle = "text" | .editor.wordWrap = true' "$sandbox/src/ttt/settings.json"
out="$(bash "$install")"
expect "the person's values stay, theirs where forgerdr changed them too, and one they left follows forgerdr" \
  "monokai 41 none explorer" "$(theirs)"
expect "a new one arrives, inside an object too" "true unified" \
  "$(jq -r '"\(.editor.wordWrap) \(.editor.diffMode)"' "$profile/settings.json")"
expect "the copy is the new shipped one, and the settings are not named" "yes no" "$(as_last) $(contains "$out" "ttt/settings.json")"
out="$(bash "$install")"
expect "run again, the merged settings change nothing" "0 file(s) changed monokai 41 none explorer" \
  "$(grep -o '[0-9]* file(s) changed' <<< "$out") $(theirs)"
rewrite '.editor.lineNumbers = "relative"' "$sandbox/src/ttt/settings.json"
bash "$install" >/dev/null
expect "a later version merges again" "monokai 41 none explorer relative" "$(theirs) $(jq -r .editor.lineNumbers "$profile/settings.json")"
# An object the new version drops or turns into a value goes with it where the person left it as shipped, with nothing
# emptied left behind; changed, it keeps what is theirs. An empty object of their own stays.
rewrite '.lsp.servers.rust.command = ["my-rust-analyzer"] | .appearance.icons = "none" | .debug.adapters = {}' "$profile/settings.json"
rewrite 'del(.lsp.servers.go, .lsp.servers.rust) | .keyboard = "control" | .appearance = "plain"' "$sandbox/src/ttt/settings.json"
bash "$install" >/dev/null
expect "an object the new version drops, left as shipped, is gone" false "$(jq '.lsp.servers | has("go")' "$profile/settings.json")"
expect "one it turns into a value gets the value" control "$(jq -r .keyboard "$profile/settings.json")"
expect "changed by the person, they keep theirs" '{"command":["my-rust-analyzer"]} {"icons":"none"}' \
  "$(jq -c '.lsp.servers.rust, .appearance' "$profile/settings.json" | paste -sd ' ' -)"
expect "and an empty object of their own stays" '{}' "$(jq -c .debug.adapters "$profile/settings.json")"
rewrite '.sidebar.width = 42 | .editor.cursorStyle = "bar"' "$sandbox/src/ttt/settings.json"
out="$(bash "$install" --force)"
expect "--force merges them too" "monokai 42 none explorer bar" "$(theirs) $(jq -r .editor.cursorStyle "$profile/settings.json")"
expect "keeping no copy, naming nothing" "0 no" \
  "$(find "$profile" -name 'settings.json.forgerdr-*' | wc -l | tr -d ' ') $(contains "$out" "ttt/settings.json")"
# With no copy of the last shipped settings (the first run after a version that kept none, or the copy lost), every value
# in the file stays.
rm -f "$last"
rewrite '.sidebar.width = 43 | .editor.softTabs = true' "$sandbox/src/ttt/settings.json"
bash "$install" >/dev/null
expect "without the copy, the file's values all stay and a new one arrives" "monokai 42 none explorer true" \
  "$(theirs) $(jq -r .editor.softTabs "$profile/settings.json")"
expect "and the copy is kept again" yes "$(as_last)"
for broken in '{ "theme": "monokai", }' '[]'; do
  printf '%s\n' "$broken" > "$profile/settings.json"
  cp "$profile/settings.json" "$sandbox/broken.json"
  out="$(bash "$install" --force)"
  expect "settings that are not a JSON object ($broken) are left as they are, --force or not" yes \
    "$(cmp -s "$sandbox/broken.json" "$profile/settings.json" && echo yes || echo no)"
  expect "and named, with what to do" yes \
    "$(contains "$out" "not a JSON object, so kept as it is: $profile/settings.json (fix it, or delete it")"
done
rm "$profile/settings.json"
bash "$install" >/dev/null
expect "deleted, they come back as shipped" yes "$(cmp -s "$sandbox/src/ttt/settings.json" "$profile/settings.json" && echo yes || echo no)"

# The IDE panel rewrites the layout when it shows another terminal in its ide-term block: in another formatting and
# key order, with only that block's content changed. That is no change by hand.
rewrite --indent 4 '((.. | objects | select(.id? == "ide-term")) |= (.content = {"terminal": "ide-x"} | to_entries | reverse | from_entries))
  | to_entries | reverse | from_entries' "$layout"
out="$(bash "$install")"
expect "a run with no new version leaves the IDE panel's rewrite as it is" ide-x \
  "$(jq -r '.. | objects | select(.id? == "ide-term") | .content.terminal' "$layout")"
expect "without naming the layout" no "$(contains "$out" "$kept_line: layouts/forgerdr.json")"
rewrite '.gap = 10' "$sandbox/src/layouts/forgerdr.json"
out="$(bash "$install")"
expect "a new version replaces the layout as the IDE panel rewrote it" 10 "$(jq .gap "$layout")"
expect "with the shipped file itself" yes "$(cmp -s "$sandbox/src/layouts/forgerdr.json" "$layout" && echo yes || echo no)"
# The app deletes ide-term from the layout once the terminal it shows ends, until the IDE panel writes it back: no change
# by hand either.
rewrite 'walk(if type == "object" and (.children? | type) == "array" then .children |= map(select(.id? != "ide-term")) else . end)' "$layout"
out="$(bash "$install")"
expect "a run with no new version leaves the layout the app took ide-term from as it is" no \
  "$(jq -e '.. | objects | select(.id? == "ide-term")' "$layout" >/dev/null && echo yes || echo no)"
expect "without naming it" no "$(contains "$out" "$kept_line: layouts/forgerdr.json")"
rewrite '.gap = 12' "$sandbox/src/layouts/forgerdr.json"
out="$(bash "$install")"
expect "a new version replaces it, ide-term back" "yes yes" \
  "$(cmp -s "$sandbox/src/layouts/forgerdr.json" "$layout" && echo yes || echo no) $(jq -e '.. | objects | select(.id? == "ide-term")' "$layout" >/dev/null && echo yes || echo no)"
# Only ide-term's content is the IDE panel's: a new version that changes its other fields is a change.
rewrite '(.. | objects | select(.id? == "ide-term")) |= (.min = 40)' "$sandbox/src/layouts/forgerdr.json"
out="$(bash "$install")"
expect "a new version that changes only ide-term's other fields is installed" 40 \
  "$(jq '.. | objects | select(.id? == "ide-term") | .min' "$layout")"
rewrite '.gap = 99' "$layout"
rewrite '.gap = 11' "$sandbox/src/layouts/forgerdr.json"
out="$(bash "$install")"
expect "a layout changed by hand anywhere else is kept" 99 "$(jq .gap "$layout")"
expect "and named" yes "$(contains "$out" "$kept_line: layouts/forgerdr.json")"
printf 'not json\n' > "$layout"
out="$(bash "$install")"
expect "so is one that is no longer JSON" "not json" "$(cat "$layout")"
expect "named too" yes "$(contains "$out" "$kept_line: layouts/forgerdr.json")"

# A manifest written by an earlier version recorded the layout's plain sha256.
rm -rf "$app" "$manifest" "$profile"
bash "$install" >/dev/null
# shellcheck disable=SC2016 # a jq filter
rewrite --arg sha "$(sha_of "$layout")" '.files["layouts/forgerdr.json"] = $sha' "$manifest"
rewrite '.gap = 12' "$sandbox/src/layouts/forgerdr.json"
out="$(bash "$install")"
expect "it still counts the untouched layout as unchanged" 12 "$(jq .gap "$layout")"
expect "without naming it" no "$(contains "$out" "$kept_line: layouts/forgerdr.json")"

# A file that was there before with other content is not the install's to replace.
rm -rf "$app" "$manifest" "$profile"
mkdir -p "$app/themes"
printf '{"background":"#123456"}\n' > "$app/themes/forge-night.json"
bash "$install" >/dev/null
expect "a theme of the same name made by hand is kept" "#123456" "$(jq -r .background "$app/themes/forge-night.json")"
cp "$sandbox/src/themes/forge-night.json" "$app/themes/forge-night.json"
bash "$install" >/dev/null
expect "one with the same content is taken over" yes "$([ -n "$(jq -r '.files["themes/forge-night.json"] // empty' "$manifest")" ] && echo yes || echo no)"

printf 'changed\n' >> "$app/mods/forgerdr/main.js"
printf '// types\n' > "$app/mods/forgerdr/gpui-kit.d.ts"
printf '{}\n' > "$profile/state.json"
rewrite '.theme = "monokai"' "$profile/settings.json"
fakes_reset
printf '{"layout":"forgerdr"}\n' > "$FAKE_DIR/status.json"
out="$(bash "$install" --remove)"
expect "removing shows the app's main layout first" yes "$(called herdr-app "do" layout.switch --name main)"
expect "removing takes the layout and its picture" "no no" "$(exists "$app/layouts/forgerdr.json") $(exists "$app/layouts/forgerdr.svg")"
expect "and leaves the theme, which any layout may use" yes "$(exists "$app/themes/forge-night.json")"
expect "and a file the user changed" yes "$(exists "$app/mods/forgerdr/main.js")"
expect "saying so" yes "$(contains "$out" "$kept_line: mods/forgerdr/main.js")"
expect "the type files the app wrote go with the mod" no "$(exists "$app/mods/forgerdr/gpui-kit.d.ts")"
expect "with its record gone" no "$(exists "$manifest")"
expect "and the copy of the last shipped settings" no "$(exists "$last")"
expect "removing takes the ttt profile's files" no "$(exists "$profile/themes")"
expect "and leaves the state ttt keeps beside them" yes "$(exists "$profile/state.json")"
expect "and its settings the person changed, saying so" "monokai yes" \
  "$(jq -r .theme "$profile/settings.json") $(contains "$out" "$kept_line: ttt/settings.json")"
expect "and leaves forgerdr's state, the skills' folders among it" "yes yes" \
  "$(exists "$watched_skills") $(exists "$hook_skills")"
rm -rf "$app" "$profile" "$watched_skills" "$hook_skills"

jq '.toast = "forgerdr"' "$sandbox/src/layouts/forgerdr.json" > "$sandbox/l.json" &&
  mv "$sandbox/l.json" "$sandbox/src/layouts/forgerdr.json"
fakes_reset
bash "$install" --dev --switch >/dev/null
dev="$app/mods/forgerdr-dev"
expect "the dev mod is a folder of its own, not a link" "yes no" "$(exists "$dev/main.js") $([ -L "$dev" ] && echo yes || echo no)"
expect "which knows it runs as forgerdr-dev" 'export const MOD = "forgerdr-dev";' "$(tail -n 1 "$dev/name.js")"
expect "nothing is written into the checkout" no "$(exists "$sandbox/src/mods/forgerdr/name.js")"
expect "the dev layout's blocks and toasts use it" "forgerdr-dev forgerdr-dev forgerdr-dev" \
  "$(jq -r '[(.. | objects | select(.id? == "topbar" or .id? == "forge") | .content.mod), .toast] | join(" ")' \
    "$app/layouts/forgerdr-dev.json")"
expect "the app's own mods keep their names" "workspace-chrome" \
  "$(jq -r '.. | objects | select(.id? == "sidebar-footer") | .content.mod' "$app/layouts/forgerdr-dev.json")"
expect "with the shared theme and picture" "yes yes" "$(exists "$app/themes/forge-night.json") $(exists "$app/layouts/forgerdr.svg")"
expect "and the shared ttt profile" "yes yes" "$(exists "$profile/settings.json") $(exists "$profile/themes/forge-night.json")"
expect "whose settings it keeps a copy of too" yes "$(exists "$last")"
expect "and the dev layout shown with --switch" yes "$(called herdr-app "do" layout.switch --name forgerdr-dev)"
expect "the stable mod is not installed by --dev" no "$(exists "$app/mods/forgerdr")"
expect "the skills' folders are made by --dev too" "700 700" "$(mode_of "$watched_skills") $(mode_of "$hook_skills")"

printf '// edited\n' >> "$sandbox/src/mods/forgerdr/main.js"
touch -t 203001010000 "$sandbox/src/mods/forgerdr/main.js"
printf 'export const x = 1;\n' > "$sandbox/src/mods/forgerdr/extra.js"
rm "$sandbox/src/mods/forgerdr/assets.js"
bash "$install" --dev >/dev/null
expect "an edited file is copied again" "// edited" "$(tail -n 1 "$dev/main.js")"
expect "a new file is copied, a removed one goes" "yes no" "$(exists "$dev/extra.js") $(exists "$dev/assets.js")"
expect "its name.js stays" 'export const MOD = "forgerdr-dev";' "$(tail -n 1 "$dev/name.js")"

FORGE_WATCH_PAUSE=0.1 bash "$install" --dev --watch > "$sandbox/watch.log" 2>&1 &
watcher=$!
for _ in $(seq 1 50); do grep -qs 'watching' "$sandbox/watch.log" && break; sleep 0.1; done
printf 'export const y = 2;\n' > "$sandbox/src/mods/forgerdr/later.js"
for _ in $(seq 1 50); do grep -qs 'file(s) synced' "$sandbox/watch.log" && break; sleep 0.1; done
expect "--watch copies what changes in the checkout" yes "$(exists "$dev/later.js")"
expect "and says what it synced" yes "$(contains "$(cat "$sandbox/watch.log")" "1 file(s) synced")"
kill -TERM "$watcher" 2>/dev/null || true
wait "$watcher" 2>/dev/null || true
watcher=""
expect "it stops on TERM" yes "$(contains "$(cat "$sandbox/watch.log")" "stopped watching")"
expect "--watch needs --dev" 1 "$(status_of bash "$install" --watch)"

rm -rf "$dev"
mkdir -p "$dev"
expect "a folder of that name it did not make is not replaced" 1 "$(status_of bash "$install" --dev)"
rm -rf "$dev"
bash "$install" --dev >/dev/null
bash "$install" --dev --remove >/dev/null
expect "--dev --remove takes the dev mod and layout" "no no" "$(exists "$dev") $(exists "$app/layouts/forgerdr-dev.json")"
expect "leaving the checkout as it is" yes "$(exists "$sandbox/src/mods/forgerdr/main.js")"

settings="$app/settings.json"
printf '{"zoom":1,"sounds":{"enabled":true}}\n' > "$settings"
bash "$install" --sounds >/dev/null
expect "the forge's sounds for both alerts" "mods/forgerdr/sounds/blocked.mp3 mods/forgerdr/sounds/done.mp3" \
  "$(jq -r '"\(.sounds.blocked) \(.sounds.done)"' "$settings")"
expect "shipped with the mod" "yes yes yes" \
  "$(exists "$app/mods/forgerdr/sounds/blocked.mp3") $(exists "$app/mods/forgerdr/sounds/done.mp3") $(exists "$app/mods/forgerdr/sounds/cracked.mp3")"
expect "the rest of the person's settings stay" "1 true" "$(jq -r '"\(.zoom) \(.sounds.enabled)"' "$settings")"
jq '.sounds.blocked = "sounds/my-bell.mp3"' "$settings" > "$sandbox/s" && mv "$sandbox/s" "$settings"
out="$(bash "$install" --sounds)"
expect "a sound of the person's own is kept" "sounds/my-bell.mp3" "$(jq -r '.sounds.blocked' "$settings")"
expect "and named" yes "$(contains "$out" "kept your own blocked sound: sounds/my-bell.mp3")"
bash "$install" --sounds --force >/dev/null
expect "unless --force" "mods/forgerdr/sounds/blocked.mp3" "$(jq -r '.sounds.blocked' "$settings")"
bash "$install" >/dev/null
expect "an install without --sounds leaves them as they are" "mods/forgerdr/sounds/done.mp3" "$(jq -r '.sounds.done' "$settings")"
jq '.sounds.done = "sounds/my-chime.mp3"' "$settings" > "$sandbox/s" && mv "$sandbox/s" "$settings"
bash "$install" --remove >/dev/null
expect "--remove takes the forge's sounds away, and keeps the person's own" '{"enabled":true,"done":"sounds/my-chime.mp3"}' \
  "$(jq -c '.sounds' "$settings")"
expect "and the ttt profile with its folder, left empty" no "$(exists "$profile")"
bash "$install" --dev --sounds >/dev/null
expect "--dev points them at the dev copy" "mods/forgerdr-dev/sounds/blocked.mp3" "$(jq -r '.sounds.blocked' "$settings")"
bash "$install" --dev --remove >/dev/null
expect "and --dev --remove takes those" null "$(jq -c '.sounds.blocked' "$settings")"
printf '{ "zoom": 1, // a comment\n}\n' > "$settings"
expect "settings that are not plain JSON are refused" 1 "$(status_of bash "$install" --sounds)"
expect "and left as they were" yes "$(contains "$(cat "$settings")" "// a comment")"

export XDG_CONFIG_HOME="$sandbox/config home"
bash "$install" >/dev/null
expect "with XDG_CONFIG_HOME set, the profile goes under it" "yes yes" \
  "$(exists "$XDG_CONFIG_HOME/forgerdr/ttt/settings.json") $(exists "$XDG_CONFIG_HOME/forgerdr/ttt/themes/forge-night.json")"
bash "$install" --remove >/dev/null
expect "and --remove takes it from there" no "$(exists "$XDG_CONFIG_HOME/forgerdr/ttt")"
unset XDG_CONFIG_HOME

rm -rf "$watched_skills"
printf 'not a folder\n' > "$watched_skills"
status=0
said="$(bash "$install" 2>&1 >/dev/null)" || status=$?
expect "a skills' folder it cannot make is told, and the look still installs" \
  "0 yes yes" "$status $(grep -qxF "forgerdr: could not make $watched_skills" <<<"$said" && echo yes || echo no) $(exists "$app/mods/forgerdr/main.js")"

[ "$failures" -eq 0 ] || { printf '%s failure(s)\n' "$failures"; exit 1; }
printf 'all good\n'
