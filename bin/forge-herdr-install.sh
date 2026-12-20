#!/usr/bin/env bash
# Installs forgerdr's look into the herdr app: the forgerdr layout, the forge-night theme and the forgerdr mod with its
# fonts, from this plugin's herdr/ folder into the app's home (HERDR_APP_HOME, ~/.config/herdr-app by default), and the
# ttt profile the IDE panel runs ttt with (herdr/ttt) into a folder of forgerdr's own, its TTT_CONFIG_DIR
# (${XDG_CONFIG_HOME:-~/.config}/forgerdr/ttt); the person's own ~/.config/ttt is never touched. A file it installed
# and nobody changed since is updated; one changed by hand, or there before with other content, is left as it is and
# named, unless --force, which keeps a copy beside it first. The profile's settings.json is the person's too, changed by
# hand or by ttt, which writes all of its settings into it on every save: changed, it is merged with the new version
# three ways, against a copy of the last one shipped kept beside the record, with --force as well: a value the person
# changed stays, one they left as shipped follows forgerdr, a new one arrives; one that is not a JSON object is left as
# it is and named. The IDE panel writing the layout again (in its own formatting, with the terminal its ide-term block
# shows) is no change by hand. A file a newer version no longer ships is removed when unchanged. The app's own layouts,
# mods and keys.json are never touched. It also makes the folder of the pane headers' skills (hooks/skills.sh), the
# user's alone; --remove leaves it, as it leaves forgerdr's other state.
# --dev installs this checkout beside it as forgerdr-dev: a copy of the mod under that name and a layout whose forgerdr
# blocks use it. --watch keeps that copy in step with the checkout until Ctrl-C, so the app reloads the mod as it is
# edited (the app does not see edits through a link). ctrl-shift-l switches layouts; ctrl-alt-shift-escape always goes
# back to the app's own main layout.
# --sounds makes the app's alert sounds the forge's (settings.json "sounds"): blocked, the hammer on the anvil; done,
# the quench. A sound of the person's own is kept and named, unless --force. Ask the person first: settings.json is
# theirs. The mod plays its third sound itself, when a golem cracks.
# --remove takes away what it installed (with --dev, the forgerdr-dev pieces only), the forge's sounds among them,
# except the theme, which any layout may use; the profile's folder goes only when nothing else is left in it (ttt keeps
# its own state.json there). --switch shows the layout after.
# Usage: forge-herdr-install.sh [--dev [--watch]] [--sounds] [--remove] [--force] [--switch]
set -euo pipefail

# shellcheck source-path=SCRIPTDIR
# shellcheck source=forge-lib.sh
. "$(cd "$(dirname "$0")" && pwd)/forge-lib.sh"

readonly MOD=forgerdr
readonly DEV_MOD=forgerdr-dev
readonly TTT_SETTINGS=ttt/settings.json
# The layout block whose content (the terminal it shows) the IDE panel rewrites at run time.
readonly IDE_BLOCK=ide-term
# The stack ide-term sits in, first.
readonly IDE_VIEW=ide-view
dev=0
watch=0
remove=0
force=0
switch=0
sounds=0
while [ $# -gt 0 ]; do
  case "$1" in
    --dev) dev=1; shift ;;
    --watch) watch=1; shift ;;
    --remove) remove=1; shift ;;
    --force) force=1; shift ;;
    --switch) switch=1; shift ;;
    --sounds) sounds=1; shift ;;
    -h|--help) sed -n '2,25p' "$0"; exit 0 ;;
    *) forge_die "unknown option $1" ;;
  esac
done
[ "$watch" = 0 ] || [ "$dev" = 1 ] || forge_die "--watch goes with --dev"

src="${FORGE_HERDR_SRC:-$(cd "$(dirname "$0")/../herdr" && pwd -P)}"
# The plugin (or checkout) the herdr folder belongs to.
root="$(cd "$src/.." && pwd -P)"
[ -d "$src/mods/$MOD" ] || forge_die "no herdr/mods/$MOD in $src"
home="$(forge_app_home)"
# The folder ttt runs from in the IDE panel (its TTT_CONFIG_DIR).
profile="$(forge_ttt_profile)"
# What the stable install put in place, "key -> digest", to tell its files from changed ones: a path relative to the
# app's home, or ttt/<path relative to the profile>.
manifest="${XDG_STATE_HOME:-$HOME/.local/state}/forgerdr/herdr-installed.json"
# The profile's settings as last shipped, beside the record: what tells the values the person changed from the rest.
last_settings="${manifest%/*}/herdr-ttt-settings.json"
# The folder of the pane headers' skills the mod watches: the default path, since a mod sees neither XDG_STATE_HOME nor
# FORGE_SKILLS_DIR. The hook writes to forge_skills_dir, which they move.
watched_skills="$HOME/.local/state/forgerdr/skills"
# Seconds between two looks at the checkout under --watch.
watch_pause="${FORGE_WATCH_PAUSE:-1}"
kept=()
# The profile's settings.json, when it is not a JSON object to merge into.
unmerged=""
changed=0

sha() {
  if [ "$1" = - ]; then forge_sha256; else forge_sha256 < "$1"; fi
}

# Where the file a manifest key names goes: the profile's into the profile, the rest into the app's home.
target() {
  case "$1" in
    ttt/*) printf '%s/%s\n' "$profile" "${1#ttt/}" ;;
    *) printf '%s/%s\n' "$home" "$1" ;;
  esac
}

# What the manifest records of a file: its sha256; for a layout, that of its canonical JSON without the content of the
# IDE block, so the IDE panel writing it again (its formatting and key order, the terminal the block shows) is no change,
# nor the app deleting the block once the terminal it shows ends, until the panel writes it back: a block of that id,
# with no content, stands first in its stack then. Any other field of the block counts. A layout that is no longer JSON
# gets its plain sha256, so it counts as changed.
# forge: the block put back is the shipped one, id and type alone; were a release to give ide-term other fields, a layout
# caught in the moment the app has taken it away would read as changed by hand. Record a second digest, without the
# block, if that ever ships.
digest() {
  local canonical
  case "$1" in
    layouts/*.json)
      # shellcheck disable=SC2016 # a jq filter
      canonical="$(jq -cS --arg block "$IDE_BLOCK" --arg view "$IDE_VIEW" '
        walk(if type == "object" and .id? == $block then del(.content)
          elif type == "object" and .id? == $view and (any(.children[]?; .id? == $block) | not)
          then .children = [{id: $block, type: "block"}] + (.children // [])
          else . end)' "$2" 2>/dev/null)" &&
        { printf '%s\n' "$canonical" | sha -; return 0; } ;;
  esac
  sha "$2"
}

# Whether a file is the one it installed, by what the manifest recorded: its digest, or its plain sha256, as versions
# before the layout's digest recorded every file.
untouched() {
  local rel="$1" to="$2" was="$3"
  [ -n "$was" ] && { [ "$(digest "$rel" "$to")" = "$was" ] || [ "$(sha "$to")" = "$was" ]; }
}

recorded() {
  [ -f "$manifest" ] || return 0
  jq -r --arg rel "$1" '.files[$rel] // empty' "$manifest"
}

record() {
  [ -f "$manifest" ] || { mkdir -p "$(dirname "$manifest")"; printf '{"files":{}}\n' > "$manifest"; }
  # shellcheck disable=SC2016 # a jq filter
  forge_json_update "$manifest" --arg rel "$1" --arg sha "$2" '.files[$rel] = $sha'
}

forget() {
  [ -f "$manifest" ] || return 0
  # shellcheck disable=SC2016 # a jq filter
  forge_json_update "$manifest" --arg rel "$1" 'del(.files[$rel])'
}

# Records a file as placed; for the ttt settings, also keeps the copy shipped beside the record, the next merge's base.
placed() {
  record "$1" "$2"
  [ "$1" != "$TTT_SETTINGS" ] || cp "$3" "$last_settings"
}

# Merges a new version of the ttt settings into the person's three ways: their values that still equal the last shipped
# copy (a value that is not an object, an array being one) are dropped, with every object that leaves empty, then the
# new version goes under the rest (jq's *: objects merge deep, their other values win). With no copy, every value of
# theirs stays. Writes the file only when that changes it.
# forge: a key forgerdr starts to ship that ttt already wrote with its own default cannot be told from the person's
# choice, so the file's value stays. ttt prints no defaults (1.14.0 has no flag for it); its repository keeps them in
# config/settings.json and internal/config/settings.go, which would tell them apart for the version installed. A shipped
# key the person deletes comes back on every update: ttt drops the keys it does not know when it saves, so an absence
# is no choice.
merge_settings() {
  local from="$1" to="$2" new="$3" last=/dev/null merge
  if ! jq -e 'type == "object"' "$to" >/dev/null 2>&1; then
    unmerged="$to"
    return 0
  fi
  [ ! -f "$last_settings" ] || last="$last_settings"
  # shellcheck disable=SC2016 # jq filters
  merge='def leaves: if type == "object" then to_entries[] as $entry | $entry.value | leaves | [$entry.key] + . else [] end;
    def drop($path): delpaths([$path])
      | if ($path | length) > 1 and getpath($path[:-1]) == {} then drop($path[:-1]) else . end;
    def theirs: reduce leaves as $path (.;
      if getpath($path) == ($last[0] | try getpath($path) catch null) then drop($path) else . end);
    def merged: $shipped[0] * (if $last == [] then . else theirs end);'
  if ! jq -e --slurpfile shipped "$from" --slurpfile last "$last" "$merge merged == ." "$to" >/dev/null; then
    forge_json_update "$to" --slurpfile shipped "$from" --slurpfile last "$last" "$merge merged"
    changed=$((changed + 1))
  fi
  # The shipped file's digest, never the merged one's: it never reads as untouched, so every version merges again.
  placed "$TTT_SETTINGS" "$new" "$from"
}

# Puts one file where its manifest key says, as the rules above say.
place() {
  local from="$1" rel="$2" to new
  to="$(target "$rel")"
  new="$(digest "$rel" "$from")"
  if [ -e "$to" ]; then
    if [ "$(digest "$rel" "$to")" = "$new" ]; then
      placed "$rel" "$new" "$from"
      return 0
    fi
    if ! untouched "$rel" "$to" "$(recorded "$rel")"; then
      if [ "$rel" = "$TTT_SETTINGS" ]; then
        merge_settings "$from" "$to" "$new"
        return 0
      fi
      if [ "$force" = 0 ]; then
        kept+=("$rel")
        return 0
      fi
      cp -p "$to" "$to.forgerdr-$(date +%Y%m%d%H%M%S)"
    fi
  fi
  mkdir -p "$(dirname "$to")"
  cp "$from" "$to.forgerdr-tmp"
  mv "$to.forgerdr-tmp" "$to"
  placed "$rel" "$new" "$from"
  changed=$((changed + 1))
}

# Removes a file it installed, unless it changed since; says so when it leaves one.
unplace() {
  local rel="$1" to
  to="$(target "$rel")"
  if [ -e "$to" ]; then
    if untouched "$rel" "$to" "$(recorded "$rel")"; then
      rm -f "$to"
      changed=$((changed + 1))
    else
      kept+=("$rel")
    fi
  fi
  forget "$rel"
}

# The files of the mod in the checkout, relative to its folder, without what the app or this script writes there.
mod_files() {
  (cd "$src/mods/$MOD" && find . -type f ! -name name.js ! -name '*.d.ts' ! -name '.*' | sed 's|^\./||' | LC_ALL=C sort)
}

# The files of the ttt profile in the checkout, as the manifest names them.
profile_files() {
  (cd "$src" && find ttt -type f ! -name '.*' | LC_ALL=C sort)
}

# The files the stable install ships: the layout, the theme, the ttt profile and the mod.
shipped() {
  (cd "$src" && find layouts themes -type f ! -name '.*' | LC_ALL=C sort)
  profile_files
  mod_files | sed "s|^|mods/$MOD/|"
}

# Writes name.js to a path: the plugin the mod came from (its references, such as the cheat sheet the manual shows) and
# the name of the folder the mod runs from (herdr/mods/forgerdr/assets.js).
name_file() {
  {
    printf '// Written by bin/forge-herdr-install.sh: the plugin this mod came from and the folder it runs from.\n'
    printf 'export const ROOT = "%s";\nexport const MOD = "%s";\n' "$root" "$1"
  } > "$2"
}

# Takes away the type files the app writes into the mods it loads, then the folders left empty.
clear_mod_folder() {
  [ -d "$1" ] || return 0
  find "$1" -type f \( -name gpui-kit.d.ts -o -name herdr.d.ts \) -delete
  find "$1" -depth -type d -empty -delete
}

# Shows the app's own main layout when the one about to go is shown.
leave_layout() {
  local shown
  shown="$(forge_app status 2>/dev/null | jq -r '.layout // empty' 2>/dev/null || true)"
  [ "$shown" != "$1" ] || forge_do layout.switch --name main >/dev/null 2>&1 || true
}

# Checks an installed mod with the app, when the app is there.
check_mod() {
  command -v "${FORGE_HERDR_APP:-herdr-app}" >/dev/null 2>&1 || return 0
  forge_app check "$home/mods/$1" >/dev/null 2>&1 || forge_die "herdr-app check failed for $home/mods/$1: run it to see why"
}

settings="$home/settings.json"

# A sound the mod ships, as settings.json names it: relative to the app's home.
sound_of() { printf 'mods/%s/sounds/%s.mp3' "$1" "$2"; }

# Points the app's alert sounds at a copy of the mod's, keeping a sound of the person's own unless --force.
use_sounds() {
  local mod="$1" alert current
  [ -f "$settings" ] || printf '{}\n' > "$settings"
  jq -e 'type == "object"' "$settings" >/dev/null 2>&1 || forge_die "$settings is not valid JSON; fix it first"
  for alert in blocked "done"; do
    current="$(jq -r --arg alert "$alert" '.sounds[$alert] // ""' "$settings")"
    case "$current" in
      ""|"mods/$MOD/sounds/"*|"mods/$DEV_MOD/sounds/"*) ;;
      *)
        if [ "$force" = 0 ]; then
          printf '  kept your own %s sound: %s (--force replaces it)\n' "$alert" "$current"
          continue
        fi ;;
    esac
    # shellcheck disable=SC2016 # a jq filter
    forge_json_update "$settings" --arg alert "$alert" --arg sound "$(sound_of "$mod" "$alert")" '.sounds[$alert] = $sound'
  done
}

# Takes the alert sounds that point at a copy of the mod away, so the app plays its own again.
drop_sounds() {
  [ -f "$settings" ] && jq -e 'type == "object"' "$settings" >/dev/null 2>&1 || return 0
  # shellcheck disable=SC2016 # a jq filter
  forge_json_update "$settings" --arg from "mods/$1/sounds/" \
    'if (.sounds | type) == "object" then .sounds |= with_entries(select((.value | type) != "string" or (.value | startswith($from) | not))) else . end'
}

report() {
  local rel
  printf 'forgerdr: %s, %d file(s) changed in %s and %s\n' "$1" "$changed" "$home" "$profile"
  for rel in ${kept[@]+"${kept[@]}"}; do
    printf '  kept as it is (changed by hand, or not installed by forgerdr): %s\n' "$rel"
  done
  [ ${#kept[@]} -eq 0 ] || [ "$remove" = 1 ] || printf '  --force replaces them, keeping a copy beside each\n'
  [ -z "$unmerged" ] ||
    printf '  not a JSON object, so kept as it is: %s (fix it, or delete it to get forgerdr'\''s, then run this again)\n' "$unmerged"
}

# Brings the dev copy of the mod in step with the checkout: the files that changed or are new, the ones gone, and
# name.js. Prints how many files it touched.
sync_dev_mod() {
  local to="$home/mods/$DEV_MOD" rel touched=0
  mkdir -p "$to"
  while IFS= read -r rel; do
    if [ ! -e "$to/$rel" ] || [ "$src/mods/$MOD/$rel" -nt "$to/$rel" ] || [ "$to/$rel" -nt "$src/mods/$MOD/$rel" ]; then
      mkdir -p "$(dirname "$to/$rel")"
      cp -p "$src/mods/$MOD/$rel" "$to/$rel"
      touched=$((touched + 1))
    fi
  done < <(mod_files)
  while IFS= read -r rel; do
    [ -e "$src/mods/$MOD/$rel" ] || { rm -f "$to/$rel"; touched=$((touched + 1)); }
  done < <(cd "$to" && find . -type f ! -name name.js ! -name '*.d.ts' | sed 's|^\./||')
  if ! grep -qs "\"$DEV_MOD\"" "$to/name.js" || ! grep -qsF "ROOT = \"$root\"" "$to/name.js"; then
    name_file "$DEV_MOD" "$to/name.js"
    touched=$((touched + 1))
  fi
  printf '%s\n' "$touched"
}

# Writes the dev layout from the checkout's: its forgerdr blocks, toasts and terminal menu use the dev mod.
sync_dev_layout() {
  local to="$home/layouts/$DEV_MOD.json"
  [ ! -e "$to" ] || [ "$src/layouts/$MOD.json" -nt "$to" ] || return 0
  # shellcheck disable=SC2016 # a jq filter
  jq --arg from "$MOD" --arg to "$DEV_MOD" 'walk(if type == "object" then with_entries(
      if (.key == "mod" or .key == "toast" or .key == "terminal_menu") and .value == $from then .value = $to else . end)
    else . end)' "$src/layouts/$MOD.json" > "$to.forgerdr-tmp"
  mv "$to.forgerdr-tmp" "$to"
}

# Makes the skills' folders, before a copy of the mod watches one: herdr does not say what a watch on a folder that is
# not there does, and the hook makes its own only when a Claude session first runs it. One it cannot make is told and
# the rest goes on: the hook makes it again.
skills_folders() {
  local dir
  for dir in "$watched_skills" "$(forge_skills_dir)"; do
    [ -d "$dir" ] || { mkdir -p "$dir" && chmod 700 "$dir"; } || printf 'forgerdr: could not make %s\n' "$dir" >&2
  done
}

if [ "$dev" = 1 ] && [ "$remove" = 1 ]; then
  leave_layout "$DEV_MOD"
  rm -f "$home/layouts/$DEV_MOD.json"
  if [ -L "$home/mods/$DEV_MOD" ]; then
    rm -f "$home/mods/$DEV_MOD"
  elif [ -d "$home/mods/$DEV_MOD" ]; then
    grep -qs "\"$DEV_MOD\"" "$home/mods/$DEV_MOD/name.js" || forge_die "$home/mods/$DEV_MOD was not made by forgerdr; left as it is"
    rm -rf "$home/mods/$DEV_MOD"
  fi
  drop_sounds "$DEV_MOD"
  printf 'forgerdr: removed the %s layout and mod from %s\n' "$DEV_MOD" "$home"
  exit 0
fi

if [ "$remove" = 1 ]; then
  leave_layout "$MOD"
  if [ -f "$manifest" ]; then
    while IFS= read -r rel; do
      case "$rel" in themes/*) forget "$rel" ;; *) unplace "$rel" ;; esac
    done < <(jq -r '.files | keys[]' "$manifest")
    rm -f "$manifest"
  fi
  rm -f "$last_settings"
  clear_mod_folder "$home/mods/$MOD"
  [ ! -d "$profile" ] || find "$profile" -depth -type d -empty -delete
  drop_sounds "$MOD"
  report "removed the $MOD layout, mod and ttt profile (the forge-night theme stays: any layout may use it)"
  exit 0
fi

skills_folders

if [ "$dev" = 1 ]; then
  # The theme, the layout's picture and the ttt profile come from the stable install, shared by both layouts.
  place "$src/themes/forge-night.json" themes/forge-night.json
  place "$src/layouts/$MOD.svg" "layouts/$MOD.svg"
  while IFS= read -r rel; do
    place "$src/$rel" "$rel"
  done < <(profile_files)
  if [ -L "$home/mods/$DEV_MOD" ]; then
    rm -f "$home/mods/$DEV_MOD"
  elif [ -e "$home/mods/$DEV_MOD" ] && ! grep -qs "\"$DEV_MOD\"" "$home/mods/$DEV_MOD/name.js"; then
    [ "$force" = 1 ] || forge_die "$home/mods/$DEV_MOD was not made by forgerdr; --force moves it aside"
    mv "$home/mods/$DEV_MOD" "$home/mods/$DEV_MOD.forgerdr-$(date +%Y%m%d%H%M%S)"
  fi
  mkdir -p "$home/layouts"
  sync_dev_mod >/dev/null
  sync_dev_layout
  check_mod "$DEV_MOD"
  [ "$sounds" = 0 ] || use_sounds "$DEV_MOD"
  [ "$switch" = 0 ] || forge_do layout.switch --name "$DEV_MOD" >/dev/null 2>&1 || true
  report "installed the $DEV_MOD layout and mod from $src"
  [ "$watch" = 1 ] || exit 0
  printf 'forgerdr: watching %s; Ctrl-C stops\n' "$src"
  trap 'printf "\nforgerdr: stopped watching\n"; exit 0' INT TERM
  while :; do
    sleep "$watch_pause"
    touched="$(sync_dev_mod)"
    [ "$touched" = 0 ] || printf '%s %s file(s) synced\n' "$(date +%H:%M:%S)" "$touched"
    sync_dev_layout
  done
fi

current=()
while IFS= read -r rel; do
  current+=("$rel")
  place "$src/$rel" "$rel"
done < <(shipped)
named="$(mktemp)"
name_file "$MOD" "$named"
place "$named" "mods/$MOD/name.js"
rm -f "$named"
current+=("mods/$MOD/name.js")
# What an earlier version installed and this one no longer ships.
if [ -f "$manifest" ]; then
  while IFS= read -r rel; do
    case " ${current[*]} " in *" $rel "*) ;; *) unplace "$rel" ;; esac
  done < <(jq -r '.files | keys[]' "$manifest")
fi
check_mod "$MOD"
[ "$sounds" = 0 ] || use_sounds "$MOD"
[ "$switch" = 0 ] || forge_do layout.switch --name "$MOD" >/dev/null 2>&1 || true
report "installed the $MOD layout, theme, mod and ttt profile"
