// The window's top bar (design 04): a forge tab per repository (its main checkout and its worktrees, which the sidebar
// lists; a space outside git is a forge of its own) with its gnome and what its golems do, the tab that opens a space,
// the forge floor, which opens over the window (roles/floor.js), the inbox of what waits on the human, which opens its
// drawer (roles/inbox.js), and the command palette. The bar drags the window; its controls do not.
// A forge tab does what the app's own space list does, on the space it shows (the open one, else the last one shown,
// else its main checkout's): a click shows it, its ✕ or a middle click closes it (the app confirms), and a right click
// opens its menu: the dialog of its gnome (roles/gnome.js), then what the app's space menu does (rename, worktrees,
// close). A double click renames the forge, which bears its main checkout's name, and dragging a forge onto another
// moves its spaces there together. When the tabs do not fit, the strip scrolls under the trackpad and with the arrows
// beside it. The bar, always shown, also sounds the crack of a golem an API error breaks (bridges/sounds.js).
import { h_flex, ScrollHandle } from "gpui-base";
import { div } from "gpui-kit";
import {
  checking,
  keys,
  nextCommand,
  panes,
  pickFolder,
  run,
  spaces,
} from "herdr";
import { followFlows } from "../bridges/flows.js";
import { readFolders, readSpacesGit } from "../bridges/git.js";
import { readGnomes } from "../bridges/gnomes.js";
import { followInbox, inboxOpen, toggleInbox } from "../bridges/inbox.js";
import { toggleLanes } from "../bridges/lanes.js";
import { logError } from "../bridges/log.js";
import { toggleMotion } from "../bridges/motion.js";
import { readNames } from "../bridges/names.js";
import { placeOf } from "../bridges/places.js";
import { playCracked } from "../bridges/sounds.js";
import { readAgents, readTerminals } from "../bridges/terminals.js";
import { floorCounts, floorOf } from "../floor.js";
import {
  crackedOf,
  forgeMoves,
  forgeState,
  groupForges,
  lookKeyOf,
  newlyCracked,
  spaceAt,
} from "../forges.js";
import { keyLabel } from "../format.js";
import { gnomeLookOf, nameOf } from "../identity.js";
import { cardsOf, quietAfter, quietNow } from "../inbox.js";
import {
  BAR_LINE,
  floorButton,
  inboxButton,
  paletteHint,
} from "../kit/buttons.js";
import { control } from "../kit/control.js";
import { ICON, iconButton } from "../kit/sprites.js";
import { addTab, dropMark, forgeTab, scrollArrow } from "../kit/tabs.js";
import { tokens } from "../kit/tokens.js";
import { arrowsOf, scrollTarget, stripState, wheeled } from "../strip.js";
import { openFloor } from "./floor.js";
import {
  newWorktreeOn,
  openForgeMenu,
  removeWorktreeOn,
} from "./forge-menu.js";
import { openManual } from "./manual.js";
import { openMode } from "./mode.js";
import { openStart } from "./start.js";

/** @typedef {import("herdr").AgentInfo} AgentInfo */
/** @typedef {import("../floor.js").Flow} Flow */
/** @typedef {import("herdr").SpaceInfo} SpaceInfo */
/** @typedef {import("gpui-kit").AsyncContext} AsyncContext */
/** @typedef {import("gpui-kit").Context} Context */
/** @typedef {import("gpui-kit").NativeElement} NativeElement */
/** @typedef {import("../forges.js").Forge} Forge */
/** @typedef {import("./role.js").Role} Role */

// Room for macOS's window buttons, which the layout draws over at traffic_lights.
const WINDOW_BUTTONS = 84;

const ADD_TAB = "forge-add";

// The + asks for a folder, as the empty work area does, and shows the space already open there rather than open another.
const lightForge = () =>
  void pickFolder({ prompt: "Light a forge" })
    .then((folder) => {
      if (folder === null) return;
      const open = spaceAt(
        folder,
        spaces(),
        readSpacesGit(),
        readFolders(),
        placeOf,
      );
      if (open === null) run("space.new", { folder, machine: "" });
      else run("space.select", { id: open.id });
    })
    .catch((error) => logError("topbar: a forge could not be lit", error));

// The room above the bar's buttons, which the open inbox's button keeps as it runs down into its drawer.
const BUTTON_TOP = 4;

/** @param {string} id */
const closeSpace = (id) => run("space.close", { id });

/**
 * @param {AsyncContext} cx
 * @returns {Role}
 */
export const topbar = (cx) => {
  const strip = ScrollHandle.new();
  // The mod's own key commands come here, the one copy that is always shown, each by its name after "forgerdr.".
  /** @type {Readonly<Record<string, () => void>>} */
  const handlers = Object.freeze({
    floor: openFloor,
    inbox: toggleInbox,
    lanes: toggleLanes,
    manual: openManual,
    mode: () => modeShown(),
    motion: toggleMotion,
    start: () => startShown(),
    "worktree-new": () => worktreeShown(newWorktreeOn, false),
    "worktree-remove": () => worktreeShown(removeWorktreeOn, true),
  });
  const commands = checking()
    ? null
    : cx.spawn(async (cx) => {
        for (;;) {
          handlers[await nextCommand()]?.();
          cx.notify();
        }
      });
  // A golem an API error cracks sounds its crack (bridges/sounds.js), once: the golems cracked at the first look, from
  // before this copy started, do not.
  /** @type {Set<string> | null} */
  let crackedBefore = null;
  // What waits in the inbox (hooks/inbox.sh), which INBOX counts with the agents waiting in their panes.
  /** @type {import("../inbox.js").InboxRequest[]} */
  let requests = [];
  // Sessions whose request just went are not counted as waiting while the app catches up (inbox.js quietAfter).
  /** @type {Map<string, number>} */
  let quiet = new Map();
  const inbox = checking()
    ? null
    : followInbox(cx, (read) => {
        quiet = quietAfter(quiet, requests, read, Date.now());
        requests = read;
      });
  // The flows of the items the sessions work (bin/forge-flow.sh), which FLOOR counts by what waits on the human.
  /** @type {Flow[]} */
  let flows = [];
  const flowing = checking()
    ? null
    : followFlows(cx, (read) => {
        flows = read;
      });
  const cracks = checking()
    ? null
    : cx.timer.every(1000, () => {
        const now = crackedOf(readTerminals());
        if (
          crackedBefore !== null &&
          newlyCracked(crackedBefore, now).length > 0
        )
          playCracked();
        crackedBefore = now;
      });

  // What a copy knows of its strip: each tab's width, the strip's width and how far it is scrolled, kept in step with
  // the trackpad, the arrows and the active forge, since the app's scroll handle tells neither.
  /** @type {Map<string, number>} by forge key */
  const widths = new Map();
  let visible = 0;
  let scrolled = 0;
  let shownActive = "";
  /** @type {{ from: string | null, over: string | null }} forge keys */
  const drag = { from: null, over: null };
  /** @type {Map<string, string>} the space each forge showed last, by forge key */
  const lastShown = new Map();

  /**
   * @param {string} id
   * @param {number} width
   * @param {Context} cx
   */
  const measure = (id, width, cx) => {
    if (widths.get(id) === width) return;
    widths.set(id, width);
    cx.notify();
  };

  /** @param {string[]} order */
  const geometry = (order) =>
    stripState(
      order.map((id) => widths.get(id) ?? 0),
      visible,
      scrolled,
    );

  /**
   * Scrolls the strip to show a tab, as the app's handle does (the least scroll), and follows where it lands.
   * @param {string[]} order
   * @param {number} index
   */
  const reveal = (order, index) => {
    strip.scroll_to_item(index);
    scrolled = geometry(order).after(index);
  };

  /**
   * The space a forge's tab acts on: the open one, else the last one shown, else its main checkout's.
   * @param {Forge} forge
   */
  const shownIn = (forge) =>
    forge.spaces.find((space) => space.active) ??
    forge.spaces.find((space) => space.id === lastShown.get(forge.key)) ??
    forge.main;

  const forgeShown = () =>
    groupForges(spaces(), readSpacesGit(), readFolders()).find((one) =>
      one.spaces.some((space) => space.active),
    );

  const startShown = () => {
    const forge = forgeShown();
    if (forge !== undefined) openStart(forge, shownIn(forge));
  };

  const modeShown = () => {
    const forge = forgeShown();
    if (forge !== undefined)
      openMode({ dir: placeOf(shownIn(forge)), forge: forge.main.name });
  };

  /**
   * A worktree dialog of the forge shown, on the space it shows: in git, and Remove only on a worktree's.
   * @param {(space: import("herdr").SpaceInfo, forge: string) => void} open
   * @param {boolean} onWorktree
   */
  const worktreeShown = (open, onWorktree) => {
    const forge = forgeShown();
    const shown = forge === undefined ? undefined : shownIn(forge);
    const git =
      shown === undefined ? null : (readSpacesGit()[shown.id] ?? null);
    if (
      forge !== undefined &&
      shown !== undefined &&
      git !== null &&
      (git.linked || !onWorktree)
    )
      open(shown, forge.main.name);
  };

  /**
   * @param {Forge} forge
   * @param {Forge[]} forges
   * @param {AgentInfo[]} everyone
   * @param {string[]} order the spaces' ids, in the app's order
   * @param {Set<string>} cracked the terminals of the golems an API error cracked
   */
  const forgeOf = (forge, forges, everyone, order, cracked) => {
    const ids = new Set(forge.spaces.map((space) => space.id));
    const state = forgeState(
      everyone
        .filter((agent) => ids.has(agent.space))
        .map((agent) => ({
          status: cracked.has(agent.address) ? "cracked" : agent.status,
        })),
    );
    const shown = shownIn(forge);
    const active = shown.active;
    const key = lookKeyOf(forge);
    const close = control(
      iconButton(ICON.close, tokens().muted),
      `forge-close-${forge.key}`,
      () => closeSpace(shown.id),
    );
    const from = forges.findIndex((other) => other.key === drag.from);
    const here = forges.indexOf(forge);
    const dragging =
      drag.from !== null && drag.from !== forge.key && drag.over === forge.key;
    return forgeTab({
      active,
      badge: state.badge,
      close: active ? close : undefined,
      look: { ...gnomeLookOf(key, readGnomes()[key]), mood: state.mood },
      name: forge.main.name,
    })
      .id(`forge-${forge.key}`)
      .cursor_pointer()
      .when(drag.from === forge.key && drag.over !== forge.key, (el) =>
        el.opacity(0.5),
      )
      .when(dragging, (el) =>
        el.child(dropMark(from < here ? "right" : "left")),
      )
      .on_size_change((size, cx) => measure(forge.key, size.width, cx))
      .on_mouse_down("left", (_event, cx) => {
        cx.stop_propagation();
        drag.from = forge.key;
        drag.over = forge.key;
      })
      .on_mouse_move((_event, cx) => {
        // A space moves among the spaces of its own machine only, so a forge does too.
        const source = forges.find((other) => other.key === drag.from);
        const over =
          source !== undefined && source.main.machine === forge.main.machine
            ? forge.key
            : null;
        if (drag.from === null || drag.over === over) return;
        drag.over = over;
        cx.notify();
      })
      .on_mouse_up("left", (_event, cx) => {
        if (
          drag.from !== null &&
          drag.from !== forge.key &&
          drag.over === forge.key
        ) {
          for (const move of forgeMoves(order, forges, drag.from, forge.key))
            run("space.move", move);
        }
        drag.from = null;
        drag.over = null;
        cx.notify();
      })
      .on_mouse_down("middle", (_event, cx) => {
        cx.stop_propagation();
        closeSpace(shown.id);
      })
      .on_mouse_down("right", (_event, cx) => {
        cx.stop_propagation();
        openForgeMenu({
          forge: forge.main.name,
          key,
          main: forge.main.id,
          name: nameOf(key, readNames()),
          rename: forge.main.id,
          space: shown.id,
        });
      })
      .on_click((event) =>
        event.click_count === 2
          ? run("space.rename", { id: forge.main.id })
          : run("space.select", { id: shown.id }),
      );
  };

  /** @param {Context} _cx */
  const render = (_cx) => {
    const k = tokens();
    const all = spaces();
    const forges = groupForges(all, readSpacesGit(), readFolders());
    const everyone = readAgents();
    // A golem marked cracked (hooks/golem-state.sh) breaks its forge's mood.
    const cracked = crackedOf(readTerminals());
    const open = inboxOpen();
    const waiting = cardsOf(requests, readTerminals(), {
      quiet: quietNow(quiet, Date.now()),
    }).length;
    const palette = keys().find((binding) => binding.action === "app.palette");
    const floorWaiting = floorCounts(
      floorOf({
        flows,
        forges,
        panes: panes(),
        requests,
        terminals: readTerminals(),
      }),
    ).waiting;
    const order = [...forges.map((forge) => forge.key), ADD_TAB];
    const activeAt = forges.findIndex((forge) =>
      forge.spaces.some((space) => space.active),
    );
    const activeForge = forges[activeAt];
    if (activeForge !== undefined) {
      lastShown.set(activeForge.key, shownIn(activeForge).id);
      if (activeForge.key !== shownActive) {
        shownActive = activeForge.key;
        reveal(order, activeAt);
      }
    }
    const at = geometry(order);
    /**
     * @param {"left" | "right"} side
     * @param {number | null} target
     */
    const arrow = (side, target) =>
      control(
        scrollArrow(side, target !== null),
        `forge-scroll-${side}`,
        (cx) => {
          if (target === null) return;
          reveal(order, target);
          cx.notify();
        },
      );
    // The line under the bar closes the forge's frame from above: the active forge tab sits on it, in the frame's
    // colour, as the active session tab sits on the session bar's.
    return (
      h_flex()
        .id("topbar")
        .size_full()
        .items_end()
        .gap(12)
        .pl(WINDOW_BUTTONS)
        .pr(16)
        .bg(k.bg0)
        .pb(BAR_LINE)
        .on_mouse_up("left", (_event, cx) => {
          drag.from = null;
          drag.over = null;
          cx.notify();
        })
        .on_mouse_down_out((_event, cx) => {
          if (drag.from === null) return;
          drag.from = null;
          drag.over = null;
          cx.notify();
        })
        // The line under the bar, drawn first so that the open inbox's button can run down over it into its drawer (a
        // border would be drawn over it).
        .child(
          div().absolute().left(0).right(0).bottom(0).h(BAR_LINE).bg(k.line),
        )
        .when(at.overflows, (el) =>
          el.child(arrow("left", scrollTarget(at, "left"))),
        )
        .child(
          h_flex()
            .id("forge-tabs")
            .flex_1()
            .min_w(0)
            .items_end()
            .overflow_x_scroll()
            .track_scroll(strip)
            .on_size_change((size, cx) => {
              if (visible === size.width) return;
              visible = size.width;
              // A narrower strip may hide the active forge: bring it back.
              if (activeAt !== -1) reveal(order, activeAt);
              cx.notify();
            })
            // The arrows redraw only when what they bring in changes, not on every step of a swipe.
            .on_scroll_wheel((event, cx) => {
              const before = geometry(order);
              scrolled = wheeled(before, event.delta);
              if (arrowsOf(before) !== arrowsOf(geometry(order))) cx.notify();
            })
            .children(
              forges.map((forge) =>
                forgeOf(
                  forge,
                  forges,
                  everyone,
                  all.map((space) => space.id),
                  cracked,
                ),
              ),
            )
            .child(
              control(addTab(), ADD_TAB, lightForge).on_size_change(
                (size, cx) => measure(ADD_TAB, size.width, cx),
              ),
            ),
        )
        .when(at.overflows, (el) =>
          el.child(arrow("right", scrollTarget(at, "right"))),
        )
        .child(
          h_flex()
            .flex_none()
            .h_full()
            .items_start()
            .pt(BUTTON_TOP)
            .gap(8)
            .child(control(floorButton(floorWaiting), "floor", openFloor))
            .child(
              control(inboxButton(waiting, open), "inbox", () => toggleInbox())
                // Open, it runs down to the bar's line, into the drawer under it.
                .when(open, (el) => el.self_stretch()),
            )
            .when(palette !== undefined, (el) =>
              el.child(
                control(paletteHint(keyLabel(palette.keys)), "palette", () =>
                  run("app.palette"),
                ),
              ),
            ),
        )
    );
  };

  return {
    close: () => {
      commands?.cancel();
      cracks?.cancel();
      flowing?.cancel();
      inbox?.cancel();
      strip.release();
    },
    render,
  };
};
