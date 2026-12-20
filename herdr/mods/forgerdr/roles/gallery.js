// Every piece of the kit and the pixel art on one page, laid out like the design's 00 Components and 03 Sprites, to
// look at beside them. Open it as a tab of the dev mod:
//   herdr-app do tab.new --name gallery --mod forgerdr-dev --props '{"role":"gallery"}'
import { h_flex, v_flex } from "gpui-base";
import { div } from "gpui-kit";
import { ZONE } from "../changes.js";
import {
  FLOW_CELL,
  FLOW_MODE,
  FLOW_TYPE,
  progressOf,
  STRIP_STATE,
  TASK_CELL,
  TASK_MARK,
  tasksOf,
} from "../floor.js";
import { CHIP, graphRows, laneStart } from "../git-panel.js";
import { IDE_LABEL } from "../ide.js";
import {
  floorButton,
  inboxButton,
  KEY_BUTTON,
  kbdHint,
  keyButton,
  paletteHint,
  quietButton,
  settingsButton,
  startButton,
  updateChip,
} from "../kit/buttons.js";
import { foldMark, headTool, noteLine } from "../kit/changes.js";
import {
  agentChip,
  profileSwitch,
  skillsChip,
  statusChip,
} from "../kit/chips.js";
import {
  cardFrame,
  cardHead,
  cardWhere,
  discussPill,
  flowTags,
  forgeHeader,
  forgeSection,
  progressRow,
  stageCell,
  untrackedRow,
} from "../kit/floor.js";
import {
  branchRow,
  commitLine,
  commitMeta,
  conflictRow,
  sectionHead,
  stashRow,
} from "../kit/git-panel.js";
import { heatMeter, steppedBar } from "../kit/meters.js";
import { SIGN, sign } from "../kit/motion.js";
import {
  emptyState,
  gnomeHeader,
  indexLine,
  paneHeader,
  splitControls,
  toast,
} from "../kit/panels.js";
import {
  checkLine,
  commentBlock,
  diffLine,
  draftCard,
  fileHeader,
  findingFrame,
  findingRow,
  groupHead,
  hunkHead,
  proposalChip,
  roundChip,
  severityChip,
  severityColour,
  stillBox,
  stillText,
  threadCard,
  tickLabel,
} from "../kit/review.js";
import {
  actionToggle,
  fixCard,
  lockNote,
  securityDetail,
  securityToneColour,
} from "../kit/security.js";
import {
  ACCESSORY,
  BEARD,
  EYES,
  glyph,
  gnome,
  golem,
  HAT,
  ICON,
  icon,
  MOOD,
} from "../kit/sprites.js";
import { addTab, forgeTab, panelToggle, sessionTab } from "../kit/tabs.js";
import { text } from "../kit/text.js";
import { BRAND, TONE, tokens } from "../kit/tokens.js";
import {
  agentRow,
  prRow,
  pullRequestsRow,
  repoRow,
  subagentRow,
  submoduleRow,
  warningRow,
  worktreeRow,
} from "../kit/tree.js";
import { SECURITY_TONE } from "../security.js";
import { SPECIAL_LOOK } from "../specials.js";
import { SYNTAX_KIND } from "../syntax.js";

/** @typedef {import("./role.js").Role} Role */
/** @typedef {import("gpui-kit").NativeElement} NativeElement */
/** @typedef {import("../kit/sprites.js").GlyphName} GlyphName */
/** @typedef {import("../kit/sprites.js").GolemRole} GolemRole */
/** @typedef {import("../kit/sprites.js").HatColour} HatColour */
/** @typedef {import("../kit/sprites.js").Mood} Mood */
/** @typedef {import("../kit/tokens.js").Tone} Tone */
/** @typedef {import("../floor.js").StripCell} StripCell */
/** @typedef {import("../floor.js").FlowTasks} FlowTasks */

// In the design's order, not the sets' sorted keys.
/** @type {Tone[]} */
const TONES = [TONE.working, TONE.needs, TONE.done, TONE.failed, TONE.quiet];

/** @type {Mood[]} */
const MOODS = [
  MOOD.idle,
  MOOD.working,
  MOOD.needs,
  MOOD.done,
  MOOD.error,
  MOOD.asleep,
];

/** @type {GolemRole[]} */
const GOLEMS = ["iron", "reviewer", "warden", "stone", "clay"];

/** @type {GlyphName[]} */
const GLYPHS = ["flame", "needs", "spark", "smoke", "asleep"];

/** @type {HatColour[]} */
const HAT_COLOUR_NAMES = [
  "crimson",
  "forest",
  "indigo",
  "ochre",
  "plum",
  "teal",
];

/**
 * @param {string} title
 * @param {NativeElement[]} rows
 */
const section = (title, rows) => {
  const k = tokens();
  return v_flex()
    .gap(12)
    .child(text(title, "display", 10, BRAND.ember))
    .child(
      v_flex()
        .gap(14)
        .p(16)
        .bg(k.bg0)
        .border(1)
        .border_color(k.line)
        .children(rows),
    );
};

/** @param {NativeElement[]} pieces */
const row = (pieces) =>
  h_flex().flex_wrap().items_center().gap(12).children(pieces);

/**
 * @param {string} name
 * @param {NativeElement} piece
 */
const named = (name, piece) =>
  v_flex()
    .flex_none()
    .items_center()
    .gap(6)
    .child(piece)
    .child(text(name, "display", 8, tokens().muted));

const actions = () =>
  section("ACTIONS", [
    row([
      keyButton(KEY_BUTTON.primary, "Next: branches"),
      keyButton(KEY_BUTTON.stamp, "Stamp gnomemark", { key: "⌘⏎" }),
      keyButton(KEY_BUTTON.secondary, "Request changes", { key: "R" }),
      keyButton(KEY_BUTTON.ghost, "Release notes"),
      kbdHint("⌘"),
      inboxButton(2),
      inboxButton(0),
      inboxButton(0, true),
      floorButton(1),
      floorButton(0),
      paletteHint(),
    ]),
  ]);

const statusAndMeters = () => {
  const k = tokens();
  const band = { gap: 1, height: 9, share: 1, steps: 3, width: 6 };
  return section("STATUS AND METERS", [
    row(TONES.map((tone) => statusChip(tone))),
    row(TONES.map((tone) => agentChip(tone))),
    row([
      heatMeter({
        after: "WEEK 41%",
        detail: "62% · resets 1h 12m",
        label: "5H",
        percent: 62,
      }),
      heatMeter({ band: "warn", label: "5H", percent: 84 }),
      heatMeter({ band: "danger", label: "WEEK", percent: 96 }),
    ]),
    row([
      profileSwitch(["OAuth", "OpenRouter"], 0),
      updateChip("0.1.17"),
      quietButton("? Manual"),
    ]),
    row([
      steppedBar({ ...band, colour: k.ok }),
      text("under 80%", "ui", 12, k.muted),
      steppedBar({ ...band, colour: k.needs }),
      text("80% · gnome warns", "ui", 12, k.muted),
      steppedBar({ ...band, colour: k.failed }),
      text("95% · warns again", "ui", 12, k.muted),
    ]),
    row([steppedBar({ colour: k.working, share: 7 / 12, steps: 12 })]),
  ]);
};

const navigation = () =>
  section("NAVIGATION", [
    row([
      forgeTab({
        active: true,
        badge: { content: "3", tone: TONE.working },
        name: "forgerdr",
      }),
      forgeTab({
        badge: { content: "!", tone: TONE.needs },
        look: { colour: "forest" },
        name: "acme-shop",
      }),
      forgeTab({ look: { colour: "indigo" }, name: "dotfiles" }),
      addTab(),
    ]),
    row([
      sessionTab({
        active: true,
        icon: ICON.golem,
        label: "claude · main",
        tone: TONE.working,
      }),
      sessionTab({ icon: ICON.server, label: "dev server" }),
      sessionTab({ icon: ICON.terminal, label: "shell" }),
      splitControls(),
      panelToggle(IDE_LABEL.panel, true),
      panelToggle("Changes", false),
    ]),
    v_flex()
      .w(300)
      .bg(tokens().bg1)
      .child(
        h_flex()
          .gap(6)
          .p(8)
          .child(settingsButton())
          .child(startButton().flex_1()),
      )
      .child(
        v_flex()
          .gap(6)
          .p(8)
          .child(indexLine("none"))
          .child(indexLine("failed"))
          .child(indexLine("indexing"))
          .child(indexLine("ready")),
      )
      .child(repoRow("forgerdr"))
      .child(worktreeRow({ branch: "main", selected: true }))
      .child(submoduleRow("src/core"))
      .child(
        agentRow({
          context: 61,
          name: "claude · main",
          selected: true,
          tone: TONE.working,
          unseen: true,
        }),
      )
      .child(subagentRow({ context: 34, name: "explore", tone: TONE.working }))
      .child(subagentRow({ name: "code review", tone: TONE.done }))
      .child(
        worktreeRow({
          branch: "feature/#42-login",
          dirty: true,
          item: "#42",
          port: 3001,
          sync: "↑2 ↓1",
        }),
      )
      .child(
        agentRow({ context: 93, name: "claude · login", tone: TONE.needs }),
      )
      .child(warningRow("claude · login asks about src/cart.rs"))
      .child(agentRow({ name: "claude · resize", tone: TONE.failed }))
      .child(
        agentRow({ context: 52, name: "claude · checkout", tone: TONE.done }),
      )
      .child(
        subagentRow({
          chip: SPECIAL_LOOK.security.chip,
          context: 48,
          name: "Security #18",
          role: SPECIAL_LOOK.security.golem,
          tone: TONE.needs,
        }),
      )
      .child(pullRequestsRow())
      .child(
        prRow({
          chip: SPECIAL_LOOK.review.chip,
          context: 22,
          line: "#42 review · @quench-dev",
          role: SPECIAL_LOOK.review.golem,
          selected: true,
          tone: TONE.done,
        }),
      )
      .child(
        prRow({
          chip: SPECIAL_LOOK.mine.chip,
          line: "#40 mine · 4 threads",
          role: SPECIAL_LOOK.mine.golem,
          tone: TONE.working,
        }),
      ),
  ]);

const containers = () =>
  section("CONTAINERS AND FEEDBACK", [
    v_flex()
      .w(640)
      .child(
        paneHeader({
          folder: "~/projects/forgerdr",
          skills: skillsChip(3),
          title: "claude · main",
          tone: TONE.working,
        }),
      )
      .child(
        paneHeader({
          folder: "~/projects/acme-shop",
          skills: skillsChip(0),
          title: "claude · checkout",
          tone: TONE.quiet,
        }),
      )
      .child(
        paneHeader({
          folder: "cargo xtask dev",
          running: true,
          title: "dev server",
        }),
      ),
    row([
      v_flex()
        .w(272)
        .bg(tokens().bg1)
        .child(
          gnomeHeader({
            forge: "forgerdr",
            mood: "working · 3 golems",
            name: "Brother Anvilbeard",
            tone: TONE.working,
          }),
        ),
      v_flex()
        .w(389)
        .child(
          toast({
            from: "Brother Anvilbeard · forgerdr",
            message: "claude · login needs your mark: git push",
          }),
        ),
    ]),
    v_flex()
      .w(421)
      .h(300)
      .child(
        emptyState({
          caption: "Empty inbox",
          sub: "Brother Anvilbeard will knock when a golem needs you.",
          title: "Nothing waits on your mark.",
        }),
      ),
  ]);

const sprites = () =>
  section("SPRITES", [
    row(MOODS.map((mood) => named(mood, gnome({ mood, scale: 4 })))),
    row([
      ...Object.values(HAT).map((hat) => named(hat, gnome({ hat, scale: 4 }))),
      ...Object.values(BEARD).map((beard) =>
        named(beard, gnome({ beard, scale: 4 })),
      ),
      ...Object.values(EYES).map((eyes) =>
        named(eyes, gnome({ eyes, scale: 4 })),
      ),
      ...Object.values(ACCESSORY).map((accessory) =>
        named(accessory, gnome({ accessory, scale: 4 })),
      ),
    ]),
    row(
      HAT_COLOUR_NAMES.map((colour) =>
        named(colour, gnome({ colour, scale: 4 })),
      ),
    ),
    ...GOLEMS.map((role) =>
      row(
        TONES.map((tone) =>
          named(`${role} ${tone}`, golem(role, tone, role === "clay" ? 6 : 4)),
        ),
      ),
    ),
    row(GLYPHS.map((name) => named(name, glyph(name, 4)))),
    row(
      Object.values(SIGN).map((name) => named(`${name} moving`, sign(name, 4))),
    ),
  ]);

const icons = () =>
  section("ICONS · 12×12 · ONE INK, TINTED BY STATE", [
    row(
      Object.values(ICON).map((name) =>
        named(
          name,
          h_flex()
            .items_end()
            .gap(6)
            .child(icon(name, tokens().fg, 3))
            .child(icon(name, tokens().fg, 1)),
        ),
      ),
    ),
  ]);

// Every state a cell of the floor's strip can show, and a count.
/** @type {StripCell[]} */
const FLOOR_STRIP = [
  { cell: FLOW_CELL.workitem, runs: 1, state: STRIP_STATE.done },
  { cell: FLOW_CELL.spec, runs: 0, state: STRIP_STATE.pending },
  { cell: FLOW_CELL.plan, runs: 1, state: STRIP_STATE.waiting },
  { cell: FLOW_CELL.build, runs: 2, state: STRIP_STATE.running },
  { cell: FLOW_CELL.review, runs: 3, state: STRIP_STATE.done },
  { cell: FLOW_CELL.security, runs: 1, state: STRIP_STATE.failed },
  { cell: FLOW_CELL.ship, runs: 0, state: STRIP_STATE.skipped },
];

// A card as narrow as the floor in a narrow window. Its title, too long for the room, is cut short and keeps at least
// its narrowest width, so the status chip, the branch and the discuss pill go on to the next lines; the branch, longer
// than a line, is cut short too. Every cell ran more than once, so each name is cut beside its whole count, and the
// steps of those runs and the build's tasks wrap.
const NARROW_CARD_WIDTH = 360;

/** @type {StripCell[]} */
const NARROW_STRIP = [
  { cell: FLOW_CELL.workitem, runs: 2, state: STRIP_STATE.done },
  { cell: FLOW_CELL.research, runs: 2, state: STRIP_STATE.done },
  { cell: FLOW_CELL.rootCause, runs: 3, state: STRIP_STATE.done },
  { cell: FLOW_CELL.spec, runs: 2, state: STRIP_STATE.done },
  { cell: FLOW_CELL.plan, runs: 2, state: STRIP_STATE.waiting },
  { cell: FLOW_CELL.build, runs: 12, state: STRIP_STATE.running },
  { cell: FLOW_CELL.review, runs: 3, state: STRIP_STATE.failed },
  { cell: FLOW_CELL.security, runs: 4, state: STRIP_STATE.done },
  { cell: FLOW_CELL.ship, runs: 2, state: STRIP_STATE.done },
];

/** @type {FlowTasks} */
const NARROW_TASKS = {
  marks: [
    ...Array.from({ length: 9 }, () => TASK_MARK.reviewed),
    ...Array.from({ length: 2 }, () => TASK_MARK.green),
    TASK_MARK.red,
  ],
  name: "restore_reattaches_every_pane_after_daemon_restart",
  of: 30,
};

const narrowCard = () =>
  v_flex()
    .w(NARROW_CARD_WIDTH)
    .child(
      cardFrame([
        cardHead(
          "#27",
          "nested manifest entries drop their order after a cold reload",
          [
            flowTags(FLOW_TYPE.bug, FLOW_MODE.auto),
            statusChip(TONE.working, "FORGING · BUILD"),
            cardWhere(
              "fix/#27-nested-manifest-entries-drop-order-on-cold-reload · :4102",
            ),
            discussPill(),
          ],
        ),
        h_flex().gap(6).children(NARROW_STRIP.map(stageCell)),
        progressRow(progressOf(NARROW_STRIP), tasksOf(NARROW_TASKS, true)),
      ]),
    );

const floorPieces = () =>
  section("FORGE FLOOR", [
    forgeSection(
      forgeHeader({
        brother: "Brother Anvilbeard",
        counts: { cracked: 1, done: 1, forging: 2, waiting: 2 },
        forge: "orders",
        look: { colour: "crimson", mood: MOOD.needs },
        open: true,
      }),
      [
        untrackedRow({
          space: "orders",
          status: "idle",
          title: "claude · docs",
        }),
      ],
      true,
    ),
    cardFrame([
      h_flex()
        .gap(10)
        .child(text("#18 session restore after reboot", "ui", 15, tokens().fg))
        .child(flowTags(FLOW_TYPE.feature, FLOW_MODE.manual)),
      h_flex().gap(6).children(FLOOR_STRIP.map(stageCell)),
      progressRow(
        {
          done: 4,
          of: 7,
          steps: [
            STRIP_STATE.done,
            STRIP_STATE.done,
            STRIP_STATE.skipped,
            STRIP_STATE.done,
            STRIP_STATE.running,
            STRIP_STATE.pending,
            STRIP_STATE.pending,
          ],
        },
        {
          at: 5,
          building: true,
          marks: [
            TASK_CELL.reviewed,
            TASK_CELL.reviewed,
            TASK_CELL.green,
            TASK_CELL.green,
            TASK_CELL.red,
            TASK_CELL.pending,
            TASK_CELL.pending,
            TASK_CELL.pending,
          ],
          name: "restore_reattaches_after_daemon_restart",
          of: 8,
          red: true,
        },
      ),
    ]),
    narrowCard(),
    untrackedRow({ space: "dotfiles", status: "idle", title: "shell" }),
  ]);

// The review views' pieces (designs 06, 06b, 06c), with made-up data.
const reviewPieces = () =>
  section("REVIEWS AND ROUNDS", [
    row([
      severityChip("blocker", 1),
      severityChip("should", 4),
      severityChip("nit", 2),
      severityChip("question", 1),
      severityChip("info", 0),
      proposalChip("fix"),
      proposalChip("reply"),
      proposalChip("ask"),
    ]),
    findingRow({
      actions: [],
      colour: severityColour("should"),
      label: "[2-6]",
      open: false,
      picked: true,
      place: "resize.rs:22 · pane.rs:64",
      tags: [{ text: "GROUP · 2" }],
      tick: stillBox(true),
      title: "magic 16 ms → named debounce constant",
    }),
    draftCard({
      body: stillText(
        "A full channel panics the daemon here. Keep the newest size and drop the rest on Full.",
      ),
      drop: null,
      flagged: [],
      label: "[1]",
      place: "resize.rs:48",
      suggestion: "Ok(()) | Err(TrySendError::Full(_)) => {}",
      threads: 1,
    }),
    threadCard({
      author: "tinker-ana",
      commit: "7c41e2a · fix(ui): virtualize the inbox list · 52 tests passed",
      detail: "Render only the visible cards: two call sites change.",
      picked: true,
      place: "drawer.rs:88",
      proposal: "fix",
      reply: stillText("Done in 7c41e2a: only visible cards are laid out now."),
      request:
        "Can this list virtualize? With 200 items the drawer lays out every card each frame.",
      tick: stillBox(true),
    }),
    checkLine(true, "no tooling mentions in any draft"),
    checkLine(false, "1 draft names AI or its tools"),
    row([
      roundChip(
        "R1",
        "changes requested · 3 comments, all resolved",
        tokens().failed,
        false,
      ),
      roundChip("R2", "open · 4d08bf6..a91c8e0", tokens().needs, true),
    ]),
    v_flex()
      .w_full()
      .child(
        div()
          .h(46)
          .child(
            fileHeader({
              adds: 46,
              comments: 1,
              dels: 15,
              open: true,
              path: "crates/daemon/src/gate.rs",
              status: "M",
              viewed: tickLabel(false, "viewed"),
            }),
          ),
      )
      .child(
        div().h(24).child(hunkHead("@@ -10,10 +10,12 @@ pub struct GateStore")),
      )
      .child(
        div()
          .h(20)
          .child(
            diffLine({
              kind: "ctx",
              new: 11,
              old: 11,
              text: "    pending: HashMap<GateId, Gate>,",
            }),
          ),
      )
      .child(
        div()
          .h(20)
          .child(
            diffLine({
              kind: "del",
              new: null,
              old: 12,
              text: "    resolved: Vec<GateId>,",
            }),
          ),
      )
      .child(
        div()
          .h(20)
          .child(
            diffLine({
              kind: "add",
              new: 12,
              old: null,
              runs: [
                { kind: SYNTAX_KIND.plain, text: "    resolved" },
                { kind: SYNTAX_KIND.punctuation, text: ":" },
                { kind: SYNTAX_KIND.plain, text: " " },
                { kind: SYNTAX_KIND.type, text: "HashMap" },
                { kind: SYNTAX_KIND.operator, text: "<" },
                { kind: SYNTAX_KIND.type, text: "GateId" },
                { kind: SYNTAX_KIND.punctuation, text: "," },
                { kind: SYNTAX_KIND.plain, text: " " },
                { kind: SYNTAX_KIND.type, text: "Resolution" },
                { kind: SYNTAX_KIND.operator, text: ">" },
                { kind: SYNTAX_KIND.punctuation, text: "," },
              ],
              text: "    resolved: HashMap<GateId, Resolution>,",
            }),
          ),
      )
      .child(
        div()
          .h(20)
          .child(
            diffLine({
              kind: "add",
              new: 12,
              old: null,
              text: "    resolved: HashMap<GateId, Resolution>,",
            }),
          ),
      )
      // Two lines chosen to discard, the first with its + and its discard button showing, as under a comment.
      .child(
        div()
          .h(20)
          .child(
            diffLine({
              chosen: true,
              drop: { id: "gallery-drop-del", words: "Discard 2 lines" },
              drops: true,
              held: true,
              kind: "del",
              new: null,
              old: 13,
              plus: "gallery-plus-del",
              text: "    expired: Vec<GateId>,",
            }),
          ),
      )
      .child(
        div()
          .h(20)
          .child(
            diffLine({
              chosen: true,
              drop: { id: "gallery-drop-add", words: "Discard 2 lines" },
              drops: true,
              kind: "add",
              new: 13,
              old: null,
              plus: "gallery-plus-add",
              text: "    expired: HashSet<GateId>,",
            }),
          ),
      )
      .child(
        commentBlock({
          actions: [text("Resolve", "ui", 12, tokens().fg)],
          body: "Return the gate's origin with the resolution, so the inbox can jump to the session.",
          state: "open",
          where: "round 2 · new line 12",
        }),
      ),
    div()
      .w(420)
      .h(46)
      .child(
        fileHeader({
          adds: 12,
          comments: 0,
          cutStart: "gallery-long-path",
          dels: 3,
          open: false,
          path: "packages/orchard/src/harvest/schedulers/seasonal/__fixtures__/late-frost-window.test.ts",
          status: "M",
          viewed: div(),
        }),
      ),
  ]);

// The security view's pieces (design 06d), with made-up data.
const securityPieces = () => {
  const critical = securityToneColour(SECURITY_TONE.failed);
  return section("SECURITY TRIAGE", [
    groupHead("CONFIRMED · CRITICAL", 1, critical),
    findingFrame(
      findingRow({
        actions: [],
        colour: critical,
        label: "S1",
        open: true,
        picked: true,
        place: "relay/src/listener.rs:57",
        tags: [
          { colour: critical, text: "RECOMMENDED" },
          {
            colour: securityToneColour(SECURITY_TONE.ok),
            text: "VERIFIER: CONFIRMED",
          },
        ],
        tick: stillBox(true),
        title: "the socket is world-connectable until chmod runs",
      }),
      securityDetail([
        { label: "WHO", text: "Another local user on the same machine." },
        { label: "INPUT", text: "A connection to the relay's socket path." },
        {
          label: "PATH",
          text: "bind() creates the socket under the default umask → listen() → chmod(0600) a few ms later.",
        },
        {
          label: "FIX",
          text: "Bind inside a 0700 runtime folder with the umask set before bind.",
        },
        { label: "TEST", text: "socket_is_private_before_listen" },
      ]),
      critical,
    ),
    groupHead("NEEDS VALIDATION", 1, securityToneColour(SECURITY_TONE.accent)),
    findingRow({
      actions: [
        actionToggle("Note on the issue", true),
        actionToggle("Remember", false),
      ],
      colour: securityToneColour(SECURITY_TONE.accent),
      label: "N1",
      open: false,
      picked: false,
      place: "release/src/sign.rs",
      tags: [],
      tick: null,
      title:
        "is the signing key kept only in the CI secrets? Check the repository's secret list.",
    }),
    groupHead("REJECTED", 1, securityToneColour(SECURITY_TONE.muted)),
    findingRow({
      actions: [],
      colour: securityToneColour(SECURITY_TONE.muted),
      label: "R1",
      open: false,
      picked: false,
      place: "",
      tags: [],
      tick: null,
      title:
        "path traversal in the export viewer: refuted, paths are canonicalized first",
    }),
    fixCard({
      id: "S1",
      test: "socket_is_private_before_listen",
      title: "socket world-connectable",
    }),
    lockNote(
      "Findings never leave this machine. Nothing here can be published: a note on the issue is a separate draft you stamp.",
    ),
  ]);
};

// A small history drawn as the Git panel draws it: a merge, the branch it brought in, and a tip of its own.
const GALLERY_GRAPH = graphRows(
  [
    {
      at: 0,
      author: "Gn0m0-dei",
      parents: ["b", "f"],
      sha: "m",
      subject: "merge feature/login",
    },
    {
      at: 0,
      author: "Gn0m0-dei",
      parents: ["e"],
      sha: "f",
      subject: "login form",
    },
    {
      at: 0,
      author: "Gn0m0-dei",
      parents: ["a"],
      sha: "t",
      subject: "topic of its own",
    },
    {
      at: 0,
      author: "Gn0m0-dei",
      parents: ["a"],
      sha: "e",
      subject: "login api",
    },
    {
      at: 0,
      author: "Gn0m0-dei",
      parents: ["a"],
      sha: "b",
      subject: "fix the header",
    },
    { at: 0, author: "Gn0m0-dei", parents: [], sha: "a", subject: "first" },
  ],
  laneStart(),
).rows;

const GALLERY_SUBJECTS = [
  "merge feature/login",
  "login form",
  "topic of its own",
  "login api",
  "fix the header",
  "first",
];

/** @type {Record<string, import("../git-panel.js").Chip[]>} */
const GALLERY_CHIPS = {
  a: [{ kind: CHIP.tag, name: "v1.0.0" }],
  f: [{ kind: CHIP.remote, name: "origin/feature/login" }],
  m: [
    { kind: CHIP.local, name: "main", worktree: "/r/api" },
    { kind: CHIP.remote, name: "origin/main" },
  ],
  t: [{ kind: CHIP.local, name: "topic", worktree: "/r/api-topic" }],
};

// The sample's queue in the graph, by the commit each order marks: topic pushed, main pulled after it.
/** @type {Record<string, import("../kit/git-panel.js").RowBusy>} */
const GALLERY_BUSY = {
  m: { id: "busy-m", label: "Pull main", waiting: true },
  t: { id: "busy-t", label: "Push topic", waiting: false },
};

/** @type {import("../changes.js").SessionOption[]} */
const GALLERY_SESSIONS = [
  {
    kind: "session",
    sendable: true,
    status: "working",
    terminal: "t1",
    title: "claude · topic",
    where: "api-topic · topic",
  },
];

// A checkout crowded with AI sessions: its chip and its row draw the first golems and count the rest.
/** @type {readonly import("herdr").Status[]} */
const CROWD_STATES = ["done", "working", "idle", "blocked", "done", "working"];

/** @type {import("../changes.js").SessionOption[]} */
const GALLERY_CROWD = CROWD_STATES.map((status, index) => ({
  kind: "subagent",
  sendable: status !== "blocked",
  status,
  terminal: `t${index + 10}`,
  title: `agent ${index + 1}`,
  where: "api · main",
}));

const gitPieces = () =>
  section("GIT", [
    v_flex()
      .w(640)
      .bg(tokens().bg1)
      .children(
        GALLERY_GRAPH.map((graphRow, index) =>
          commitLine({
            age: ["2h", "3h", "1d", "1d", "2d", "3w"][index] ?? "",
            author: "Gn0m0-dei",
            busy: GALLERY_BUSY[graphRow.sha] ?? null,
            chips: GALLERY_CHIPS[graphRow.sha] ?? [],
            current: "main",
            lanes: 3,
            row: graphRow,
            selected: index === 1,
            sessionsAt: (top) =>
              top === "/r/api-topic"
                ? GALLERY_SESSIONS
                : top === "/r/api"
                  ? GALLERY_CROWD
                  : [],
            subject: GALLERY_SUBJECTS[index] ?? "",
          }),
        ),
      ),
    v_flex()
      .w(300)
      .bg(tokens().bg1)
      .child(sectionHead("Local", 3, true))
      .child(
        branchRow({
          busy: { id: "busy-branch:main", label: "Pull main", waiting: true },
          current: true,
          mark: "↓2 ↑1",
          name: "main",
          remote: false,
          sessions: GALLERY_CROWD,
          worktree: "api",
        }),
      )
      .child(
        branchRow({
          busy: {
            id: "busy-branch:topic",
            label: "Push topic",
            waiting: false,
          },
          current: false,
          mark: "",
          name: "topic",
          remote: false,
          sessions: GALLERY_SESSIONS,
          worktree: "api-topic",
        }),
      )
      .child(sectionHead("Origin", 2, false))
      .child(sectionHead("Stashes", 1, true))
      .child(
        stashRow({
          busy: {
            id: "busy-stash:s1",
            label: "Apply stash@{0}",
            waiting: true,
          },
          message: "WIP on main: 1a2b3c4 fix the header",
          ref: "stash@{0}",
        }),
      )
      .child(conflictRow("src/login/form.tsx")),
    v_flex()
      .w(420)
      .child(
        commitMeta({
          age: "3h",
          author: "Gn0m0-dei",
          parents: 2,
          sha: "1a2b3c4d5e6f7a8b",
          subject: "merge feature/login",
        }),
      ),
  ]);

const changesPieces = () =>
  section("CHANGES", [
    row([foldMark("+"), foldMark("−"), headTool(IDE_LABEL.panel, ZONE.ide)]),
    v_flex()
      .w(360)
      .bg(tokens().bg1)
      .child(noteLine("Folded for its size: 1200 lines", false))
      .child(noteLine("The diff is too long: it is cut short.", true)),
  ]);

const page = () =>
  v_flex()
    .id("gallery")
    .size_full()
    .overflow_y_scrollbar()
    .bg(tokens().bg1)
    .p(24)
    .gap(24)
    .child(text("COMPONENTS", "display", 16, BRAND.forgeGold))
    .child(actions())
    .child(statusAndMeters())
    .child(navigation())
    .child(containers())
    .child(floorPieces())
    .child(reviewPieces())
    .child(securityPieces())
    .child(gitPieces())
    .child(changesPieces())
    .child(sprites())
    .child(icons());

/** @returns {Role} */
export const gallery = () => ({ render: page });
