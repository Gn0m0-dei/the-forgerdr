// The diffs' syntax colours (herdr/mods/forgerdr/syntax.js and tokenizer.js) under Node's own runner. Node is not herdr's runtime:
// herdr-app check covers that.
// Run: node --test test/herdr-syntax.test.mjs
// biome-ignore-all lint/suspicious/noTemplateCurlyInString: the inputs are Bash and JavaScript, whose ${ is their own
import { deepStrictEqual, ok, strictEqual } from "node:assert";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { LINE_KIND } from "../herdr/mods/forgerdr/round.js";

// Timed before tokenizer.js loads, since its patterns run through the exec they find there: the longest single run of a
// pattern is one herdr's time budget cannot cut short, so the time test below measures it too.
const nativeExec = RegExp.prototype.exec;
let slowestExec = 0;
RegExp.prototype.exec = new Proxy(nativeExec, {
  apply: (exec, regex, args) => {
    const start = performance.now();
    const found = Reflect.apply(exec, regex, args);
    slowestExec = Math.max(slowestExec, performance.now() - start);
    return found;
  },
});
const { LANGUAGE, languageOf, SYNTAX_KIND, SYNTAX_LIMIT } = await import(
  "../herdr/mods/forgerdr/syntax.js"
);
const { tokenizeHunk } = await import("../herdr/mods/forgerdr/tokenizer.js");

const VENDOR = new URL("../herdr/mods/forgerdr/vendor/prism/", import.meta.url);

/** @param {string} text */
const ctx = (text) => ({ kind: LINE_KIND.ctx, new: 1, old: 1, text });
/** @param {string} text */
const add = (text) => ({ kind: LINE_KIND.add, new: 1, old: null, text });
/** @param {string} text */
const del = (text) => ({ kind: LINE_KIND.del, new: null, old: 1, text });

/** A reporter that keeps what it is told, so a test can see nothing went wrong. */
const reporter = () => {
  /** @type {string[]} */
  const told = [];
  return {
    report: (/** @type {string} */ where) => told.push(where),
    told,
  };
};

/**
 * The runs of every line, with nothing reported.
 * @param {string} language
 * @param {object[]} lines
 */
const colour = (language, lines) => {
  const { report, told } = reporter();
  const runs = tokenizeHunk(language, lines, report);
  deepStrictEqual(told, []);
  return runs;
};

/**
 * The kind of the run that holds exactly this text.
 * @param {{ text: string, kind: string }[]} runs
 * @param {string} text
 */
const kindOf = (runs, text) => runs.find((run) => run.text === text)?.kind;

test("a file's language comes from its extension, whatever its case, and a Dockerfile's from its name", () => {
  const cases = [
    ["scripts/build.sh", LANGUAGE.bash],
    ["tools/release.bash", LANGUAGE.bash],
    ["home/prompt.zsh", LANGUAGE.bash],
    ["cmd/server/main.go", LANGUAGE.go],
    ["jobs/report.py", LANGUAGE.python],
    ["stubs/queue.pyi", LANGUAGE.python],
    ["src/lib.rs", LANGUAGE.rust],
    ["src/orders/total.ts", LANGUAGE.typescript],
    ["src/cart/Cart.tsx", LANGUAGE.typescript],
    ["build.config.mts", LANGUAGE.typescript],
    ["legacy/shim.cts", LANGUAGE.typescript],
    ["public/app.js", LANGUAGE.javascript],
    ["src/Badge.JSX", LANGUAGE.javascript],
    ["eslint.config.mjs", LANGUAGE.javascript],
    ["server/index.cjs", LANGUAGE.javascript],
    ["config/menu.json", LANGUAGE.json],
    [".github/workflows/ci.yaml", LANGUAGE.yaml],
    ["deploy/values.yml", LANGUAGE.yaml],
    ["styles/site.css", LANGUAGE.css],
    ["public/index.html", LANGUAGE.markup],
    ["legacy/page.htm", LANGUAGE.markup],
    ["feeds/news.xml", LANGUAGE.markup],
    ["icons/cart.svg", LANGUAGE.markup],
    ["docs/Guide.MD", LANGUAGE.markdown],
    ["notes.markdown", LANGUAGE.markdown],
    ["Dockerfile", LANGUAGE.docker],
    ["services/api/Dockerfile", LANGUAGE.docker],
    ["Dockerfile.dev", LANGUAGE.docker],
    ["images/worker.dockerfile", LANGUAGE.docker],
  ];
  for (const [path, language] of cases)
    strictEqual(languageOf(path), language, path);
});

test("a file of any other name or extension has no language: its code stays plain", () => {
  for (const path of [
    "Makefile",
    "notes.txt",
    "LICENSE",
    "dist/archive.tar.gz",
    ".bashrc",
    "src.go/README",
    "Dockerfile/notes",
    "toString",
    "lib/a.constructor",
  ])
    strictEqual(languageOf(path), LANGUAGE.plain, path);
});

test("a TypeScript hunk colours its keywords, strings, comments and numbers", () => {
  const [imports, label, size] = colour(LANGUAGE.typescript, [
    ctx('import { join } from "node:path";'),
    add('const label = "orders"; // the queue'),
    add("export const size = 42;"),
  ]);
  strictEqual(kindOf(imports, "import"), SYNTAX_KIND.keyword);
  strictEqual(kindOf(imports, '"node:path"'), SYNTAX_KIND.string);
  strictEqual(kindOf(label, "const"), SYNTAX_KIND.keyword);
  strictEqual(kindOf(label, '"orders"'), SYNTAX_KIND.string);
  strictEqual(kindOf(label, "// the queue"), SYNTAX_KIND.comment);
  strictEqual(kindOf(size, "42"), SYNTAX_KIND.number);
});

test("a nested token takes its own kind: a class name is a type, a template's interpolation is code again; a run takes in the next of its kind", () => {
  const [queue, greeting] = colour(LANGUAGE.typescript, [
    ctx("class Queue {}"),
    add(`const greeting = \`hi \${name}\`;`),
  ]);
  strictEqual(kindOf(queue, "Queue"), SYNTAX_KIND.type);
  strictEqual(kindOf(greeting, "`hi "), SYNTAX_KIND.string);
  strictEqual(kindOf(greeting, "${"), SYNTAX_KIND.interpolation);
  strictEqual(kindOf(greeting, "name"), SYNTAX_KIND.plain);
});

test("a token's own type wins over its alias: a YAML key is a property and its true a constant", () => {
  const [line] = colour(LANGUAGE.yaml, [add("enabled: true")]);
  strictEqual(kindOf(line, "enabled"), SYNTAX_KIND.property);
  strictEqual(kindOf(line, "true"), SYNTAX_KIND.constant);
});

test("a grammar inside another is coloured by its own: YAML front matter in Markdown, CSS inside HTML", () => {
  const [, title] = colour(LANGUAGE.markdown, [
    ctx("---"),
    ctx("title: Release notes"),
    ctx("---"),
  ]);
  strictEqual(kindOf(title, "title"), SYNTAX_KIND.property);
  const [style] = colour(LANGUAGE.markup, [
    add("<style>.badge { color: red }</style>"),
  ]);
  strictEqual(kindOf(style, ".badge"), SYNTAX_KIND.selector);
});

test("a block comment opened in a context line stays a comment on the added line that continues it", () => {
  const [opened, continued, after] = colour(LANGUAGE.typescript, [
    ctx("/* The retry budget,"),
    add("   counted in attempts. */"),
    add("const retries = 3;"),
  ]);
  deepStrictEqual(opened, [
    { kind: SYNTAX_KIND.comment, text: "/* The retry budget," },
  ]);
  deepStrictEqual(continued, [
    { kind: SYNTAX_KIND.comment, text: "   counted in attempts. */" },
  ]);
  strictEqual(kindOf(after, "const"), SYNTAX_KIND.keyword);
});

test("removed lines are coloured with the old side, added ones with the new: neither sees the other's lines", () => {
  const [before, after, closing] = colour(LANGUAGE.typescript, [
    del("const before = `one"),
    add("const after = 1;"),
    del("two`;"),
  ]);
  strictEqual(kindOf(before, "`one"), SYNTAX_KIND.string);
  strictEqual(kindOf(after, "const"), SYNTAX_KIND.keyword);
  strictEqual(kindOf(closing, "two`"), SYNTAX_KIND.string);
});

test("a context line takes its runs from the new side", () => {
  const [, , kept] = colour(LANGUAGE.typescript, [
    del("/* gone"),
    add("const fresh = 1;"),
    ctx("still here */"),
  ]);
  ok(!kept.some((run) => run.kind === SYNTAX_KIND.comment));
});

test("a line longer than its language's limit stays plain, and the lines around it are still coloured", () => {
  const long = `const blob = "${"x".repeat(SYNTAX_LIMIT.typescript.lineChars)}";`;
  const [first, plain, last] = colour(LANGUAGE.typescript, [
    ctx("const a = 1;"),
    add(long),
    add("const b = 2;"),
  ]);
  strictEqual(kindOf(first, "const"), SYNTAX_KIND.keyword);
  deepStrictEqual(plain, [{ kind: SYNTAX_KIND.plain, text: long }]);
  strictEqual(kindOf(last, "const"), SYNTAX_KIND.keyword);
});

test("a hunk side larger than its language's limit stays plain", () => {
  const line = `const value = ${"1".repeat(90)};`;
  const count = Math.ceil(SYNTAX_LIMIT.typescript.sideChars / line.length) + 1;
  const runs = colour(
    LANGUAGE.typescript,
    Array.from({ length: count }, () => add(line)),
  );
  ok(
    runs.every((runsOfLine) =>
      runsOfLine.every((run) => run.kind === SYNTAX_KIND.plain),
    ),
  );
});

test("every language with a grammar has limits of its own", () => {
  for (const language of Object.values(LANGUAGE).filter(
    (language) => language !== LANGUAGE.plain,
  )) {
    const limit = SYNTAX_LIMIT[language];
    ok(limit.lineChars > 0 && limit.sideChars >= limit.lineChars, language);
  }
});

test("a hunk Prism throws on, here for running out of time, is reported once and drawn plain", () => {
  const { report, told } = reporter();
  const lines = [
    ctx("const kept = 1;"),
    del("const gone = 2;"),
    add("const fresh = 3;"),
  ];
  const runs = tokenizeHunk(LANGUAGE.typescript, lines, report, 0);
  strictEqual(told.length, 1);
  deepStrictEqual(
    runs,
    lines.map((line) => [{ kind: SYNTAX_KIND.plain, text: line.text }]),
  );
});

// The patterns tokenizer.js rewrites so they stop early, each still colouring the ordinary code it coloured: [language,
// lines, [line, text, kind] of each run expected].
const REWRITTEN = [
  [
    LANGUAGE.bash,
    [add("cat <<EOF"), add("hello world"), add("EOF")],
    [[1, "hello world", SYNTAX_KIND.string]],
  ],
  [
    LANGUAGE.bash,
    [add('echo "first line \\'), add('second line"')],
    [
      [0, '"first line \\', SYNTAX_KIND.string],
      [1, 'second line"', SYNTAX_KIND.string],
    ],
  ],
  [
    LANGUAGE.bash,
    [add('dir="$(dirname "$0")" ${name:-$fallback} $((count + 1))')],
    [
      [0, "$(", SYNTAX_KIND.variable],
      [0, "$0", SYNTAX_KIND.variable],
      [0, "${name", SYNTAX_KIND.variable],
      [0, "$fallback}", SYNTAX_KIND.variable],
      [0, "$((count ", SYNTAX_KIND.variable],
    ],
  ],
  [
    LANGUAGE.bash,
    [
      add('for file in ${files[@]+"${files[@]}"}; do'),
      add("echo ${NAME:-${DEFAULT}}"),
    ],
    [
      [0, "${files", SYNTAX_KIND.variable],
      [1, "${NAME", SYNTAX_KIND.variable],
      [1, "${DEFAULT}}", SYNTAX_KIND.variable],
    ],
  ],
  [
    LANGUAGE.bash,
    [add("deploy-app() {")],
    [[0, "deploy-app", SYNTAX_KIND.function]],
  ],
  [
    LANGUAGE.javascript,
    [add('throw new Error("use `npm ci` here");')],
    [[0, '"use `npm ci` here"', SYNTAX_KIND.string]],
  ],
  [
    LANGUAGE.typescript,
    [
      add(
        "const message = `build failed: ${error.message || `exit ${error.code}`}`;",
      ),
    ],
    [
      [0, "`build failed: ", SYNTAX_KIND.string],
      [0, "`exit ", SYNTAX_KIND.string],
    ],
  ],
  [
    LANGUAGE.typescript,
    [add("const total = (items) => sum(items.map((item) => item.price));")],
    [
      [0, "total", SYNTAX_KIND.function],
      [0, "sum", SYNTAX_KIND.function],
      [0, "map", SYNTAX_KIND.function],
    ],
  ],
  [
    LANGUAGE.typescript,
    [
      add("const pick = <T>(list: T[]): T => list[0];"),
      add("first<Item>(rows);"),
    ],
    [[1, "first", SYNTAX_KIND.function]],
  ],
  [
    LANGUAGE.css,
    [add(".card,"), add(".badge:hover {"), add("  color: red;"), add("}")],
    [
      [0, ".card,", SYNTAX_KIND.selector],
      [1, ".badge:hover", SYNTAX_KIND.selector],
    ],
  ],
  [
    LANGUAGE.css,
    [add("@import url(theme.css) screen;"), add("/* the cards */")],
    [
      [0, "@import", SYNTAX_KIND.keyword],
      [1, "/* the cards */", SYNTAX_KIND.comment],
    ],
  ],
  [
    LANGUAGE.markup,
    [
      add('<?xml version="1.0"?>'),
      add('<a href="/cart" data-id=7 hidden>Cart</a>'),
      add("<![CDATA[ raw ]]>"),
      add("<!DOCTYPE html>"),
      add('<script type="module">'),
      add("let count = 1;"),
      add("</script>"),
    ],
    [
      [0, '<?xml version="1.0"?>', SYNTAX_KIND.comment],
      [1, "href", SYNTAX_KIND.attribute],
      [1, "7", SYNTAX_KIND.string],
      [2, "<![CDATA[ raw ]]>", SYNTAX_KIND.comment],
      [5, "let", SYNTAX_KIND.keyword],
    ],
  ],
  [
    LANGUAGE.markdown,
    [
      add("Release notes"),
      add("============="),
      add("See [the guide][guide] and [a link](https://example.com)."),
      add("[guide]: https://example.com/guide"),
      add("```sh"),
      add("make build"),
      add("```"),
    ],
    [
      [0, "Release notes", SYNTAX_KIND.heading],
      [2, "[a link](https://example.com)", SYNTAX_KIND.link],
      [3, " https://example.com/guide", SYNTAX_KIND.link],
      [5, "make build", SYNTAX_KIND.code],
    ],
  ],
  [
    LANGUAGE.yaml,
    [add("- name: build"), add("  with: { node: 22 }"), add("? complex")],
    [
      [0, "name", SYNTAX_KIND.property],
      [1, "with", SYNTAX_KIND.property],
      [1, "node", SYNTAX_KIND.property],
    ],
  ],
  [
    LANGUAGE.rust,
    [add('let raw = r#"a "quoted" word"#;')],
    [[0, 'r#"a "quoted" word"#', SYNTAX_KIND.string]],
  ],
];

test("the patterns rewritten to stop early still colour ordinary code", () => {
  for (const [language, lines, expected] of REWRITTEN) {
    const runs = colour(language, lines);
    for (const [index, text, kind] of expected)
      strictEqual(
        kindOf(runs.at(index) ?? [], text),
        kind,
        `${language}: ${JSON.stringify(text)}`,
      );
  }
});

test("a Bash command substitution inside another, in a double-quoted string, leaves the string whole", () => {
  const [runs] = colour(LANGUAGE.bash, [
    add('root="$(cd "$(dirname "$0")/.." && pwd)"'),
  ]);
  const quote = { kind: SYNTAX_KIND.string, text: '"' };
  deepStrictEqual([runs.at(2), runs.at(-1)], [quote, quote]);
});

test("a CSS comment the hunk does not close is a comment to the end of its side, as in JavaScript", () => {
  const [, open, rest] = colour(LANGUAGE.css, [
    ctx(".card { color: red }"),
    add("/* the cards,"),
    add("   and the badges"),
  ]);
  deepStrictEqual(open, [{ kind: SYNTAX_KIND.comment, text: "/* the cards," }]);
  deepStrictEqual(rest, [
    { kind: SYNTAX_KIND.comment, text: "   and the badges" },
  ]);
});

// The inputs that took Prism past herdr's 500 ms in QuickJS, or near it, or that read a text once for each place a
// token could start, by language. Each is tried at its language's limits, both sides of the hunk full: as lines as
// long as a line may be, and of 150 and of 40 characters. Blank lines, and lines of only spaces or a tab, are tried
// in every language.
const WORST = [
  [
    LANGUAGE.bash,
    [
      '`"',
      '"`a',
      "<<a ",
      '"$(',
      "${",
      "$((",
      "-a",
      '<a b="',
      "$($(",
      "${${",
      '"$($(',
      '"${${',
    ],
  ],
  [LANGUAGE.css, ["@a (", "a ", "/* ", "a,", "%{", "[[ "]],
  [LANGUAGE.docker, ["RUN \\", "${a"]],
  [LANGUAGE.go, ["%%", "](", "`"]],
  [
    LANGUAGE.javascript,
    ['"`a', "`${ ", "$a", "_", "a(", "`", "`${`${", "${`", "`${a||`", "}`"],
  ],
  [LANGUAGE.json, [",", "[", '"a']],
  [
    LANGUAGE.markdown,
    [
      "[a [b [c",
      "<a ",
      "When a<b and b<c the order holds, x<y too. ",
      "```a",
      "-",
      "**a*",
      "~~a",
      "/*",
    ],
  ],
  [
    LANGUAGE.markup,
    ["<a <a ", "<![CDATA[ ", "<script>", "<style ", "<? ", "<!DOCTYPE "],
  ],
  [LANGUAGE.python, ['f"{', '""" ', "@a", "/*"]],
  [LANGUAGE.rust, ['r#" ', "(a", "/* ", "'a "]],
  [
    LANGUAGE.typescript,
    ['"`a', "`${ ", "$a", "`", "a<", "`${`${", "${`", "`${a||`", "}`"],
  ],
  [LANGUAGE.yaml, ["<?", "- ", "--- ", "{{ ", "?", "|"]],
];
const BLANK_LINES = ["", " ", "\t", "    "];

// Ordinary code of each language, which the slowest inputs are measured against in the same run, so the test holds
// on a slower machine.
const ORDINARY = {
  [LANGUAGE.bash]: [
    'if [ -n "$name" ]; then',
    '  echo "hello, $name" >> "$log_file"',
    "fi",
  ],
  [LANGUAGE.css]: [
    ".card { color: #333; margin: 0 auto; }",
    "@media (max-width: 600px) {",
    "  .card:hover { padding: 8px; }",
    "}",
  ],
  [LANGUAGE.docker]: [
    "FROM node:22-alpine",
    "WORKDIR /app",
    "COPY package.json ./",
    "RUN npm ci --omit=dev",
  ],
  [LANGUAGE.go]: [
    "func add(left int, right int) int {",
    "\treturn left + right",
    "}",
  ],
  [LANGUAGE.javascript]: [
    "const total = items.reduce((sum, item) => sum + item.price, 0);",
    "export const greet = (name) => `hello ${name}`;",
  ],
  [LANGUAGE.json]: ['{ "name": "demo", "version": "1.2.3", "private": true },'],
  [LANGUAGE.markdown]: [
    "## Getting started",
    "Run `make build` and open [the guide](https://example.com/guide).",
    "- a list item with **bold** text",
  ],
  [LANGUAGE.markup]: [
    '<div class="card" id="main">',
    '  <a href="/docs">Read the docs</a>',
    "</div>",
  ],
  [LANGUAGE.python]: [
    "def greet(name: str) -> str:",
    '    return f"hello {name}"',
  ],
  [LANGUAGE.rust]: [
    "fn add(left: u32, right: u32) -> u32 {",
    "    left + right",
    "}",
  ],
  [LANGUAGE.typescript]: [
    "const total: number = items.reduce((sum, item) => sum + item.price, 0);",
    "export interface Item { name: string; price: number }",
  ],
  [LANGUAGE.yaml]: [
    "name: build",
    "on: [push, pull_request]",
    "jobs:",
    "  test:",
    "    runs-on: ubuntu-latest",
  ],
};

// Here the slowest inputs take up to 5 times as long as ordinary code, and no single pattern a twentieth of it. A pattern
// that reads again from every place it could start lands far above: Markdown's blank lines took 60 times, with one
// pattern 13 times, and Bash's strings, before they were rewritten, 500 times.
const ORDINARY_TIMES = 20;

/**
 * A hunk whose removed and added lines fill each side up to the language's limit, going round these lines.
 * @param {string} language
 * @param {string[]} texts
 */
const fullHunk = (language, texts) => {
  const { sideChars } = SYNTAX_LIMIT[language];
  const side = [];
  let length = -1;
  for (const text of Array.from({ length: sideChars + 1 }, (_, index) =>
    texts.at(index % texts.length),
  )) {
    length += text.length + 1;
    if (length > sideChars) break;
    side.push(text);
  }
  return side.flatMap((text) => [del(text), add(text)]);
};

/**
 * The best of three runs over a hunk, after one that warms up, and the shortest of their longest single runs of a
 * pattern.
 * @param {string} language
 * @param {object[]} lines
 */
const timed = (language, lines) => {
  const { report, told } = reporter();
  tokenizeHunk(language, lines, report);
  const runs = Array.from({ length: 3 }, () => {
    slowestExec = 0;
    const start = performance.now();
    tokenizeHunk(language, lines, report);
    return { execMs: slowestExec, ms: performance.now() - start };
  });
  return {
    execMs: Math.min(...runs.map((run) => run.execMs)),
    ms: Math.min(...runs.map((run) => run.ms)),
    told,
  };
};

test(`the slowest inputs known take at most ${ORDINARY_TIMES} times as long as ordinary code at their language's limits, and no single pattern as long as all of it`, () => {
  const slow = [];
  for (const [language, units] of WORST) {
    const ordinary = timed(language, fullHunk(language, ORDINARY[language])).ms;
    const { lineChars } = SYNTAX_LIMIT[language];
    const inputs = [
      ...units.flatMap((unit) =>
        [lineChars, 150, 40].map((width) =>
          unit.repeat(Math.max(1, Math.floor(width / unit.length))),
        ),
      ),
      ...BLANK_LINES,
    ];
    for (const text of inputs) {
      const { execMs, ms, told } = timed(language, fullHunk(language, [text]));
      if (ms > ORDINARY_TIMES * ordinary || execMs > ordinary || told.length)
        slow.push(
          `${language} ${JSON.stringify(text.slice(0, 12))} ×${text.length}: ${ms.toFixed(1)} ms, one pattern ${execMs.toFixed(1)} ms, ordinary code ${ordinary.toFixed(1)} ms ${told.join(" ")}`,
        );
    }
  }
  deepStrictEqual(slow, []);
});

test("a file with no language is one plain run a line, with its text", () => {
  const lines = [ctx("all: build"), del("\tmake old"), add("\tmake new")];
  deepStrictEqual(
    colour(LANGUAGE.plain, lines),
    lines.map((line) => [{ kind: SYNTAX_KIND.plain, text: line.text }]),
  );
});

const FIXTURES = [
  [
    LANGUAGE.bash,
    [
      ctx("#!/usr/bin/env bash"),
      add(`name="\${1:-world}" # who`),
      add('echo "hi $name" | tr a-z A-Z\r'),
    ],
  ],
  [
    LANGUAGE.docker,
    [ctx("FROM node:22-alpine"), add('RUN npm ci && echo "ok"')],
  ],
  [
    LANGUAGE.go,
    [
      ctx("func main() {"),
      del('\tfmt.Println("hi")'),
      add('\tfmt.Printf("%d items 📦\\n", len(items))'),
      ctx("}"),
    ],
  ],
  [
    LANGUAGE.python,
    [
      ctx("@dataclass"),
      add('def total(self) -> int:  """Sum of the lines.'),
      add('    """'),
      add('    return f"{self.count:>4}" + r"\\d"'),
    ],
  ],
  [
    LANGUAGE.rust,
    [
      ctx("#[derive(Debug)]"),
      add("fn first<'a>(items: &'a [u8]) -> Option<&'a u8> {"),
      add('    println!("{:?}", items); items.first()'),
      ctx("}"),
    ],
  ],
  [
    LANGUAGE.javascript,
    [
      add("const re = /^[a-z]+$/giu; // ids"),
      add(`export default async () => \`n=\${1 + 2}\`;`),
    ],
  ],
  [LANGUAGE.json, [ctx("{"), add('  "name": "shop", "port": 8080,'), ctx("}")]],
  [
    LANGUAGE.yaml,
    [ctx("jobs:"), add("  build: # main"), add("    runs-on: [ubuntu-24.04]")],
  ],
  [
    LANGUAGE.css,
    [
      ctx("@media (width > 40em) {"),
      add("  .card:hover { color: #f0607a !important; }"),
      ctx("}"),
    ],
  ],
  [
    LANGUAGE.markup,
    [
      ctx('<a href="/cart" class="btn">Cart &amp; more</a>'),
      add("<style>.btn { margin: 0 }</style>"),
      add("<script>let n = 1;</script>"),
    ],
  ],
  [
    LANGUAGE.markdown,
    [
      ctx("# Release notes"),
      add(
        "- **Bold** and _italic_ with `code` and [a link](https://example.com)",
      ),
      add("```ts"),
      add("const x = 1;"),
      add("```"),
      add("> quoted"),
    ],
  ],
  [LANGUAGE.typescript, [ctx(""), add("type Id = string;"), add(""), del("")]],
];

test("the runs of a line give back its text exactly, with no empty run and only known kinds", () => {
  const kinds = new Set(Object.values(SYNTAX_KIND));
  for (const [language, lines] of FIXTURES) {
    const runs = colour(language, lines);
    strictEqual(runs.length, lines.length, language);
    lines.forEach((line, index) => {
      const runsOfLine = runs.at(index) ?? [];
      strictEqual(
        runsOfLine.map((run) => run.text).join(""),
        line.text,
        `${language}: ${line.text}`,
      );
      ok(
        runsOfLine.every((run) => run.text && kinds.has(run.kind)),
        `${language}: ${line.text}`,
      );
    });
  }
});

test("every kind but plain is a syntax colour of the IDE's theme", () => {
  const theme = JSON.parse(
    readFileSync(
      new URL("../herdr/ttt/themes/forge-night.json", import.meta.url),
      "utf8",
    ),
  );
  const missing = Object.values(SYNTAX_KIND).filter(
    (kind) => kind !== SYNTAX_KIND.plain && !Object.hasOwn(theme.syntax, kind),
  );
  deepStrictEqual(missing, []);
});

test("the vendored Prism files are the ones the vendor README lists, byte for byte", () => {
  const readme = readFileSync(new URL("README.md", VENDOR), "utf8");
  const listed = Object.fromEntries(
    [...readme.matchAll(/^([0-9a-f]{64}) {2}(\S+)$/gm)].map(
      ([, hash, file]) => [file, hash],
    ),
  );
  const vendored = Object.fromEntries(
    ["lib", "lang"].flatMap((folder) =>
      readdirSync(new URL(`${folder}/`, VENDOR))
        .filter((name) => name.endsWith(".js"))
        .map((name) => [
          `${folder}/${name}`,
          createHash("sha256")
            .update(readFileSync(new URL(`${folder}/${name}`, VENDOR)))
            .digest("hex"),
        ]),
    ),
  );
  deepStrictEqual(vendored, listed);
  ok(/Prism\]\(https:\/\/prismjs\.com\) 1\.30\.0/.test(readme));
  ok(/refractor\]\([^)]+\) 5\.0\.0/.test(readme));
});

test("Prism loads only when a hunk is coloured: tokenizer.js alone imports vendor/, and only highlight.js loads it, in a task", () => {
  const mod = new URL("../herdr/mods/forgerdr/", import.meta.url);
  const sources = readdirSync(mod, { recursive: true })
    .map(String)
    .filter((name) => name.endsWith(".js") && !name.startsWith("vendor/"))
    .map((name) => [name, readFileSync(new URL(name, mod), "utf8")]);
  /** @param {RegExp} pattern */
  const holding = (pattern) =>
    sources.filter(([, source]) => pattern.test(source)).map(([name]) => name);
  deepStrictEqual(holding(/from "[./]*vendor\//), ["tokenizer.js"]);
  deepStrictEqual(holding(/from "[./]*tokenizer\.js"/), []);
  deepStrictEqual(holding(/(?<!typeof )import\("\.\/tokenizer\.js"\)/), [
    "highlight.js",
  ]);
});
