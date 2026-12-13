// Syntax colours for the code of the diffs: Prism's grammars, vendored in vendor/prism, read a hunk's lines
// into runs of text of one syntax kind each, which the Changes panel and the Git panel draw in the IDE theme's colours.
// The only module that imports Prism. Pure: Node tests it (test/herdr-syntax.test.mjs).

import { LINE_KIND } from "./round.js";
import bash from "./vendor/prism/lang/bash.js";
import css from "./vendor/prism/lang/css.js";
import docker from "./vendor/prism/lang/docker.js";
import go from "./vendor/prism/lang/go.js";
import javascript from "./vendor/prism/lang/javascript.js";
import json from "./vendor/prism/lang/json.js";
import markdown from "./vendor/prism/lang/markdown.js";
import markup from "./vendor/prism/lang/markup.js";
import python from "./vendor/prism/lang/python.js";
import rust from "./vendor/prism/lang/rust.js";
import typescript from "./vendor/prism/lang/typescript.js";
import yaml from "./vendor/prism/lang/yaml.js";
import { Prism } from "./vendor/prism/lib/prism-core.js";

/** @typedef {import("./round.js").DiffLine} DiffLine */
/** @typedef {import("./log.js").ReportError} ReportError */
// What syntax.js reads of a Prism token. Prism's own JSDoc types its Token as a plain function, which no checker
// takes for a class.
/** @typedef {{ type: string, alias?: string | string[], content: PrismStream }} PrismToken */
/** @typedef {string | (string | PrismToken)[]} PrismStream */
/** @typedef {{ pattern: RegExp, greedy?: boolean, inside?: Grammar }} PrismPattern */
/** @typedef {{ [token: string]: RegExp | PrismPattern | (RegExp | PrismPattern)[] | Grammar }} Grammar */
/** @typedef {{ languages: { [language: string]: Grammar }, register: (grammar: (prism: PrismHost) => void) => void, tokenize: (text: string, grammar: Grammar) => PrismStream }} PrismHost */

// The languages the diffs colour, each by its Prism grammar's name; plain is a file with none.
export const LANGUAGE = Object.freeze({
  bash: "bash",
  css: "css",
  docker: "docker",
  go: "go",
  javascript: "javascript",
  json: "json",
  markdown: "markdown",
  markup: "markup",
  plain: "plain",
  python: "python",
  rust: "rust",
  typescript: "typescript",
  yaml: "yaml",
});

/** @typedef {typeof LANGUAGE[keyof typeof LANGUAGE]} Language */

// What a run of code is, each kind named after the IDE theme's syntax colour that draws it
// (herdr/ttt/themes/forge-night.json); plain is drawn in the text's own colour.
export const SYNTAX_KIND = Object.freeze({
  attribute: "attribute",
  bold: "bold",
  builtin: "builtin",
  code: "code",
  comment: "comment",
  constant: "constant",
  decorator: "decorator",
  escape: "escape",
  function: "function",
  heading: "heading",
  interpolation: "interpolation",
  italic: "italic",
  keyword: "keyword",
  link: "link",
  namespace: "namespace",
  number: "number",
  operator: "operator",
  parameter: "parameter",
  plain: "plain",
  property: "property",
  punctuation: "punctuation",
  quote: "quote",
  regexp: "regexp",
  selector: "selector",
  string: "string",
  tag: "tag",
  type: "type",
  variable: "variable",
});

/** @typedef {typeof SYNTAX_KIND[keyof typeof SYNTAX_KIND]} SyntaxKind */

/** @typedef {{ text: string, kind: SyntaxKind }} Run */

/** @typedef {{ lineChars: number, sideChars: number }} SyntaxLimit */

// What Prism reads of a hunk, by language: a longer line stays plain, and so does a side longer than sideChars (a side
// being the hunk's context lines with its removed lines, or with its added ones). Measured in herdr-app 0.1.21, ordinary
// code with both sides at the limit takes up to about 70 ms (Bash, whose grammar lists some 200 commands, is the
// slowest for its size), so it fits the time budget below; denser text is cut by it.
/** @type {Readonly<Record<Exclude<Language, typeof LANGUAGE.plain>, Readonly<SyntaxLimit>>>} */
export const SYNTAX_LIMIT = Object.freeze({
  bash: Object.freeze({ lineChars: 1000, sideChars: 2500 }),
  css: Object.freeze({ lineChars: 1000, sideChars: 6000 }),
  docker: Object.freeze({ lineChars: 1000, sideChars: 6000 }),
  go: Object.freeze({ lineChars: 1000, sideChars: 6000 }),
  javascript: Object.freeze({ lineChars: 1000, sideChars: 4000 }),
  json: Object.freeze({ lineChars: 1000, sideChars: 8000 }),
  markdown: Object.freeze({ lineChars: 1000, sideChars: 6000 }),
  markup: Object.freeze({ lineChars: 1000, sideChars: 2500 }),
  python: Object.freeze({ lineChars: 1000, sideChars: 5000 }),
  rust: Object.freeze({ lineChars: 1000, sideChars: 3000 }),
  typescript: Object.freeze({ lineChars: 1000, sideChars: 4000 }),
  yaml: Object.freeze({ lineChars: 1000, sideChars: 8000 }),
});

// How long Prism may read one hunk, both sides, before tokenizeHunk draws it plain; herdr interrupts a call past about
// 500 ms. Prism stops at the first pattern that starts past the budget, so a hunk ends within the budget and one
// pattern's run, about 40 ms at most at these limits: the slowest inputs known, both sides full, take up to 143 ms, and
// sides of nothing but blank lines up to 105 ms.
export const SYNTAX_BUDGET_MS = 100;

const EXTENSION_LANGUAGE = new Map([
  ["bash", LANGUAGE.bash],
  ["cjs", LANGUAGE.javascript],
  ["css", LANGUAGE.css],
  ["cts", LANGUAGE.typescript],
  ["go", LANGUAGE.go],
  ["htm", LANGUAGE.markup],
  ["html", LANGUAGE.markup],
  ["js", LANGUAGE.javascript],
  ["json", LANGUAGE.json],
  ["jsx", LANGUAGE.javascript],
  ["markdown", LANGUAGE.markdown],
  ["md", LANGUAGE.markdown],
  ["mjs", LANGUAGE.javascript],
  ["mts", LANGUAGE.typescript],
  ["py", LANGUAGE.python],
  ["pyi", LANGUAGE.python],
  ["rs", LANGUAGE.rust],
  ["sh", LANGUAGE.bash],
  ["svg", LANGUAGE.markup],
  ["ts", LANGUAGE.typescript],
  ["tsx", LANGUAGE.typescript],
  ["xml", LANGUAGE.markup],
  ["yaml", LANGUAGE.yaml],
  ["yml", LANGUAGE.yaml],
  ["zsh", LANGUAGE.bash],
]);

const DOCKERFILE = "dockerfile";

// The kind of each Prism token type or alias the grammars above give. A token takes the kind of its own type when this
// knows it, else of its first alias this knows, else its parent's: so a YAML key (alias atrule) is a property, a Bash
// function name (alias function) a function, and the text between a token's inner tokens keeps the token's kind.
// interpolation makes the code inside a template string code again.
const PRISM_KIND = new Map([
  ["annotation", SYNTAX_KIND.decorator],
  ["attr-name", SYNTAX_KIND.attribute],
  ["attr-value", SYNTAX_KIND.string],
  ["blockquote", SYNTAX_KIND.quote],
  ["bold", SYNTAX_KIND.bold],
  ["boolean", SYNTAX_KIND.constant],
  ["builtin", SYNTAX_KIND.builtin],
  ["cdata", SYNTAX_KIND.comment],
  ["char", SYNTAX_KIND.string],
  ["class-name", SYNTAX_KIND.type],
  ["code", SYNTAX_KIND.code],
  ["code-block", SYNTAX_KIND.code],
  ["comment", SYNTAX_KIND.comment],
  ["constant", SYNTAX_KIND.constant],
  ["decorator", SYNTAX_KIND.decorator],
  ["directive", SYNTAX_KIND.keyword],
  ["doctype", SYNTAX_KIND.comment],
  ["entity", SYNTAX_KIND.escape],
  ["function", SYNTAX_KIND.function],
  ["important", SYNTAX_KIND.keyword],
  ["interpolation", SYNTAX_KIND.plain],
  ["interpolation-punctuation", SYNTAX_KIND.interpolation],
  ["italic", SYNTAX_KIND.italic],
  ["key", SYNTAX_KIND.property],
  ["keyword", SYNTAX_KIND.keyword],
  ["macro", SYNTAX_KIND.function],
  ["namespace", SYNTAX_KIND.namespace],
  ["null", SYNTAX_KIND.constant],
  ["number", SYNTAX_KIND.number],
  ["operator", SYNTAX_KIND.operator],
  ["parameter", SYNTAX_KIND.parameter],
  ["prolog", SYNTAX_KIND.comment],
  ["property", SYNTAX_KIND.property],
  ["punctuation", SYNTAX_KIND.punctuation],
  ["regex", SYNTAX_KIND.regexp],
  ["rule", SYNTAX_KIND.keyword],
  ["selector", SYNTAX_KIND.selector],
  ["shebang", SYNTAX_KIND.comment],
  ["string", SYNTAX_KIND.string],
  ["symbol", SYNTAX_KIND.constant],
  ["table-header", SYNTAX_KIND.bold],
  ["tag", SYNTAX_KIND.tag],
  ["title", SYNTAX_KIND.heading],
  ["url", SYNTAX_KIND.link],
  ["variable", SYNTAX_KIND.variable],
]);

// The mod's Prism: it shares the vendored one's grammars and hooks, and has a register of its own that runs each
// grammar once, after the grammars that grammar registers itself. A grammar takes in the ones registered before it:
// markup goes first, so css and javascript add themselves to the code inside an HTML file, and yaml before markdown,
// whose front matter is YAML.
/** @type {PrismHost} */
const prism = Object.create(Prism);
const registered = new Set();
prism.register = (grammar) => {
  if (!registered.has(grammar)) {
    registered.add(grammar);
    grammar(prism);
  }
};
for (const grammar of [
  markup,
  css,
  javascript,
  typescript,
  yaml,
  markdown,
  bash,
  docker,
  go,
  json,
  python,
  rust,
])
  prism.register(grammar);

const TICK = "`";
const FENCE = TICK.repeat(3);
const IDENTIFIER_START = String.raw`(?<![$\w\xA0-\uFFFF])`;

/** @typedef {{ token: string, from: string, to: string }} PatternFix */

/**
 * The fixes of the pattern Prism inlines for the code of an HTML tag (style, script): it stops at the tag's next
 * opening, and so does a CDATA section in it.
 * @param {string} tag
 * @returns {PatternFix[]}
 */
const inlinedFixes = (tag) => [
  { from: `(<${tag}[^>]*>)`, to: `(<${tag}[^<>]*>)`, token: tag },
  {
    from: String.raw`<!\[CDATA\[(?:[^\]]|\](?!\]>))*\]\]>`,
    to: String.raw`<!\[CDATA\[(?:[^\]<]|\](?!\]>)|<(?!!\[CDATA\[))*\]\]>`,
    token: tag,
  },
  {
    from: String.raw`(?!<!\[CDATA\[)[\s\S])*?`,
    to: String.raw`(?!<!\[CDATA\[|<${tag}[\s>])[\s\S])*?`,
    token: tag,
  },
];

const CDATA_FIX = Object.freeze({
  from: String.raw`<!\[CDATA\[[\s\S]*?\]\]>`,
  to: String.raw`<!\[CDATA\[(?:(?!<!\[CDATA\[)[\s\S])*?\]\]>`,
});

// Prism patterns that read on far past where they could match, from every place they could start, so their time grows
// with the square of the text or worse: an opening never closed (a heredoc, a CDATA section, a code fence, a template's
// ${, a link's parenthesis), a run of name characters or of blank lines tried from each of them, or two greedy patterns
// (a string, a template) taking each other's text. Each is rewritten to stop at the next opening, at the end of its
// line (Bash's double-quoted string and command substitution, but for an escaped line break; Markdown's indent before
// a heading or a list item), at a name's first character or at a character the other pattern owns, and colours
// ordinary code as before, one nested template or Bash expansion included; a CSS comment never closed runs to the end
// of the side, as in JavaScript. A fix names a token and a piece of its pattern's source, and applies wherever a
// grammar, or a copy of it inside another, has one; one that applies nowhere throws, so a Prism update that changes a
// pattern shows here.
/** @type {readonly PatternFix[]} */
const PATTERN_FIX = Object.freeze([
  {
    from: String.raw`\s[\s\S]*?(?:\r?\n|\r)\2`,
    to: String.raw`\s(?:[^<]|<(?!<))*?(?:\r?\n|\r)\2`,
    token: "string",
  },
  {
    from: String.raw`\s[\s\S]*?(?:\r?\n|\r)\3`,
    to: String.raw`\s(?:[^<]|<(?!<))*?(?:\r?\n|\r)\3`,
    token: "string",
  },
  {
    from: String.raw`\$\([^)]+\)|\$(?!\()|${TICK}[^${TICK}]+${TICK}|[^"\\${TICK}$])*"`,
    to: String.raw`\$\((?:[^()\r\n]|\$\([^()\r\n]*\))+\)|\$(?!\()|${TICK}[^${TICK}"\r\n]+${TICK}|[^"\\${TICK}$\r\n])*"`,
    token: "string",
  },
  {
    from: String.raw`\$?\(\([\s\S]+?\)\)`,
    to: String.raw`\$?\(\((?:(?!\(\()[^\r\n])+?\)\)`,
    token: "variable",
  },
  {
    from: String.raw`\$\((?:\([^)]+\)|[^()])+\)|${TICK}[^${TICK}]+${TICK}`,
    to: String.raw`\$\((?:\([^()\r\n]+\)|[^()\r\n])+\)|${TICK}[^${TICK}"\r\n]+${TICK}`,
    token: "variable",
  },
  {
    from: String.raw`\$\{[^}]+\}`,
    to: String.raw`\$\{(?:[^{}\r\n]|\$\{[^{}\r\n]*\})+\}`,
    token: "variable",
  },
  {
    from: String.raw`\b[\w-]+(?=\s*\(`,
    to: String.raw`(?<![\w-])[\w-]+(?=\s*\(`,
    token: "function-name",
  },
  {
    from: String.raw`(["'])(?:\\(?:\r\n|[\s\S])|(?!\1)[^\\\r\n])*\1`,
    to: String.raw`(["'])(?:\\(?:\r\n|[\s\S])|(?!\1)[^\\\r\n${TICK}]|${TICK}[^${TICK}"'\\\r\n]*${TICK})*\1`,
    token: "string",
  },
  ...["template-string", "interpolation"].map((token) => ({
    from: String.raw`\$\{(?:[^{}]|\{(?:[^{}]|\{[^}]*\})*\})+\}`,
    to: String.raw`\$\{(?:(?!\$\{)[^{}${TICK}]|${TICK}(?:[^${TICK}\\$]|\\[\s\S]|\$(?!\{)|\$\{[^{}${TICK}]*\})*${TICK}|\{(?:(?!\$\{)[^{}]|\{(?:(?!\$\{)[^}])*\})*\})+\}`,
    token,
  })),
  ...["function-variable", "function", "generic-function"].map((token) => ({
    from: String.raw`#?(?!\s)[_$a-zA-Z\xA0-\uFFFF]`,
    to: String.raw`${IDENTIFIER_START}#?(?!\s)[_$a-zA-Z\xA0-\uFFFF]`,
    token,
  })),
  {
    from: String.raw`((?:\b|\s|^)(?!`,
    to: String.raw`((?:\b|\s|^)${IDENTIFIER_START}(?!`,
    token: "parameter",
  },
  {
    from: String.raw`\s*[^\s>\/=]+(?:`,
    to: String.raw`\s*[^\s>\/=<]+(?:`,
    token: "tag",
  },
  {
    from: String.raw`|[^\s'">=]+(?=[\s>])`,
    to: String.raw`|[^\s'">=<]+(?=[\s>])`,
    token: "tag",
  },
  {
    from: String.raw`<\?[\s\S]+?\?>`,
    to: String.raw`<\?(?:(?!<\?)[\s\S])+?\?>`,
    token: "prolog",
  },
  {
    from: String.raw`<!DOCTYPE(?:[^>"'[\]]|`,
    to: String.raw`<!DOCTYPE(?:[^<>"'[\]]|`,
    token: "doctype",
  },
  { token: "cdata", ...CDATA_FIX },
  { token: "included-cdata", ...CDATA_FIX },
  ...inlinedFixes("script"),
  ...inlinedFixes("style"),
  { from: String.raw`(?!\])`, to: String.raw`(?![[\]])`, token: "url" },
  {
    from: String.raw`(?:\([^\s)]+(?:`,
    to: String.raw`(?:\([^\s()]+(?:`,
    token: "url",
  },
  {
    from: String.raw`!?\[[^\]]+\]:`,
    to: String.raw`!?\[[^\][]+\]:`,
    token: "url-reference",
  },
  ...["url-reference", "string"].map((token) => ({
    from: String.raw`|\((?:\\.|[^)\\])*\))`,
    to: String.raw`|\((?:\\.|[^()\\])*\))`,
    token,
  })),
  ...["title", "hr", "list"].map((token) => ({
    from: String.raw`(^\s*)`,
    to: "(^[ \t]*)",
    token,
  })),
  {
    from: String.raw`\S.*(?:\n|\r\n?)(?:==+|--+)`,
    to: String.raw`^[ \t]*\S.*(?:\n|\r\n?)(?:==+|--+)`,
    token: "title",
  },
  {
    from: "==+$|--+$",
    to: "(?<![=-])(?:==+|--+)$",
    token: "punctuation",
  },
  {
    from: String.raw`^${FENCE}[\s\S]*?^${FENCE}$`,
    to: String.raw`^${FENCE}(?:(?!^${FENCE})[\s\S])*?^${FENCE}$`,
    token: "code",
  },
  {
    from: String.raw`(^|[{}\s])[^{}\s](?:[^{};"'\s]|\s+(?![\s{])|`,
    to: String.raw`((?:^|[{}]|(?<!,[ \t]*)(?:\r?\n|\r))[ \t]*)[^{}\s](?:[^{};"'\s]|[ \t]+(?![\s{])|(?<=,)[ \t]*(?:\r?\n|\r)[ \t]*(?![\s{])|`,
    token: "selector",
  },
  {
    from: String.raw`@[\w-](?:[^;{\s"']|`,
    to: String.raw`@[\w-](?:[^;{\s"'@]|`,
    token: "atrule",
  },
  {
    from: String.raw`\/\*[\s\S]*?\*\/`,
    to: String.raw`\/\*[\s\S]*?(?:\*\/|$)`,
    token: "comment",
  },
  {
    from: String.raw`((?:^|[:\-,[{\r\n?])[ \t]*`,
    to: String.raw`((?:^|[,[{\r\n]|[:?\-][ \t])[ \t]*`,
    token: "key",
  },
  {
    from: String.raw`(?:[ \t]*(?:(?![#:])`,
    to: String.raw`(?:[ \t]*(?:(?![#:]|[?\-][ \t])`,
    token: "key",
  },
  {
    from: String.raw`b?r(#*)"(?:[^"]|"(?!\1))*"\1`,
    to: String.raw`b?r(#*)"(?:[^"r]|r(?!#*")|"(?!\1))*"\1`,
    token: "string",
  },
]);

/** @typedef {RegExp | PrismPattern | (RegExp | PrismPattern)[] | Grammar} GrammarValue */
/** @typedef {{ token: string, regex: RegExp, greedy: boolean, replace: (regex: RegExp) => void }} PatternSlot */

/**
 * Whether a grammar's value is a grammar (its rest) rather than its patterns.
 * @param {GrammarValue} value
 * @returns {value is Grammar}
 */
const isGrammar = (value) =>
  !(value instanceof RegExp) && !Array.isArray(value) && !("pattern" in value);

/**
 * Every pattern of a grammar and of the grammars inside it, each with the token it colours and a way to put another
 * pattern in its place.
 * @param {Grammar | undefined} grammar
 * @param {Set<Grammar>} seen
 * @returns {PatternSlot[]}
 */
const slotsOf = (grammar, seen) => {
  if (!grammar || seen.has(grammar)) return [];
  seen.add(grammar);
  return Object.entries(grammar).flatMap(([token, value]) =>
    isGrammar(value)
      ? slotsOf(value, seen)
      : [value].flat().flatMap((entry, index) =>
          entry instanceof RegExp
            ? [
                {
                  greedy: false,
                  regex: entry,
                  replace: (/** @type {RegExp} */ regex) => {
                    if (Array.isArray(value)) value.splice(index, 1, regex);
                    else grammar[token] = regex;
                  },
                  token,
                },
              ]
            : [
                {
                  greedy: Boolean(entry.greedy),
                  regex: entry.pattern,
                  replace: (/** @type {RegExp} */ regex) => {
                    entry.pattern = regex;
                  },
                  token,
                },
                ...slotsOf(entry.inside, seen),
              ],
        ),
  );
};

/** @type {Map<Language, { grammar: Grammar, limit: SyntaxLimit }>} */
const READERS = new Map(
  Object.values(LANGUAGE)
    .filter((language) => language !== LANGUAGE.plain)
    .map((language) => [
      language,
      { grammar: prism.languages[language], limit: SYNTAX_LIMIT[language] },
    ]),
);

// herdr stops a call that runs past about 500 ms, and nothing in JavaScript catches that: in a task only the task dies,
// never settling, and in init or render the mod fails. So every pattern looks at the clock before it runs and, past the
// hunk's deadline, throws, which tokenizeHunk catches. Prism makes a greedy pattern global the first time it uses it,
// with a new pattern that would not look, so they are made global here.
let deadline = Number.POSITIVE_INFINITY;
const nativeExec = RegExp.prototype.exec;

/**
 * @param {RegExp} regex
 * @returns {RegExp}
 */
const watched = (regex) => {
  regex.exec = (text) => {
    if (Date.now() >= deadline) throw new Error("over the time budget");
    return nativeExec.call(regex, text);
  };
  return regex;
};

const applied = new Set();
const seen = new Set();
for (const slot of [...READERS.values()].flatMap(({ grammar }) =>
  slotsOf(grammar, seen),
)) {
  const fixes = PATTERN_FIX.filter(
    (fix) => fix.token === slot.token && slot.regex.source.includes(fix.from),
  );
  for (const fix of fixes) applied.add(fix);
  const source = fixes.reduce(
    (text, fix) => text.replaceAll(fix.from, fix.to),
    slot.regex.source,
  );
  const flags =
    slot.greedy && !slot.regex.global
      ? `${slot.regex.flags}g`
      : slot.regex.flags;
  slot.replace(watched(new RegExp(source, flags)));
}
const unapplied = PATTERN_FIX.filter((fix) => !applied.has(fix));
if (unapplied.length)
  throw new Error(
    `syntax: no pattern holds ${unapplied.map((fix) => `${fix.token} ${fix.from}`).join(", ")}`,
  );

/**
 * The language a file's code is in, by its extension or, for a Dockerfile, its name; plain when none.
 * @param {string} path
 * @returns {Language}
 */
export const languageOf = (path) => {
  const name = (path.split("/").at(-1) ?? "").toLowerCase();
  const dot = name.lastIndexOf(".");
  const extension = dot > 0 ? name.slice(dot + 1) : "";
  const docker =
    name === DOCKERFILE ||
    name.startsWith(`${DOCKERFILE}.`) ||
    extension === DOCKERFILE;
  return docker
    ? LANGUAGE.docker
    : (EXTENSION_LANGUAGE.get(extension) ?? LANGUAGE.plain);
};

/**
 * A line's text as one plain run; a line with no text has no run.
 * @param {string} text
 * @returns {Run[]}
 */
const plainRuns = (text) => (text ? [{ kind: SYNTAX_KIND.plain, text }] : []);

/**
 * @param {PrismToken} token
 * @param {SyntaxKind} parent
 * @returns {SyntaxKind}
 */
const kindOf = (token, parent) =>
  PRISM_KIND.get(token.type) ??
  [token.alias ?? []]
    .flat()
    .map((alias) => PRISM_KIND.get(alias))
    .find((kind) => kind !== undefined) ??
  parent;

/**
 * Puts a piece of text of one kind at the end of the lines, starting a line at each newline in it; a run follows one of
 * the same kind into one.
 * @param {string} text
 * @param {SyntaxKind} kind
 * @param {Run[][]} lines
 */
const place = (text, kind, lines) => {
  text.split("\n").forEach((piece, index) => {
    if (index) lines.push([]);
    const line = lines.at(-1);
    const last = line.at(-1);
    if (piece && last?.kind === kind) last.text += piece;
    else if (piece) line.push({ kind, text: piece });
  });
};

/**
 * Prism's nested tokens, flattened into the lines they cover.
 * @param {PrismStream} stream
 * @param {SyntaxKind} kind
 * @param {Run[][]} lines
 */
const spread = (stream, kind, lines) => {
  for (const item of typeof stream === "string" ? [stream] : stream) {
    if (typeof item === "string") place(item, kind, lines);
    else spread(item.content, kindOf(item, kind), lines);
  }
};

/**
 * @param {DiffLine} line
 * @param {Run[]} runs
 * @returns {[DiffLine, Run[]]}
 */
const runsOf = (line, runs) => [line, runs];

/**
 * The runs of one side's lines, read as one text so a construct over several lines (a block comment, a template string)
 * is read whole. A line longer than the language's limit reaches Prism empty and stays plain, and so does a side
 * longer than it.
 * @param {{ grammar: Grammar, limit: SyntaxLimit }} reader
 * @param {DiffLine[]} lines
 * @returns {[DiffLine, Run[]][]}
 */
const sideRuns = ({ grammar, limit }, lines) => {
  const long = (/** @type {DiffLine} */ line) =>
    line.text.length > limit.lineChars;
  const text = lines.map((line) => (long(line) ? "" : line.text)).join("\n");
  if (text.length > limit.sideChars)
    return lines.map((line) => runsOf(line, plainRuns(line.text)));
  /** @type {Run[][]} */
  const runs = [[]];
  spread(prism.tokenize(text, grammar), SYNTAX_KIND.plain, runs);
  return lines.map((line, index) =>
    runsOf(line, long(line) ? plainRuns(line.text) : runs.at(index)),
  );
};

/**
 * The runs of each of a hunk's lines, in order: removed lines read with the old side (context and removed lines),
 * added and context lines with the new side (context and added lines). A language with no grammar gives each line its
 * text as one plain run, and so does a hunk Prism fails on or takes longer than budgetMs over, which is reported.
 * Joined, a line's runs are its text; a line with no text has none.
 * @param {Language} language
 * @param {DiffLine[]} lines
 * @param {ReportError} report
 * @param {number} [budgetMs]
 * @returns {Run[][]}
 */
export const tokenizeHunk = (
  language,
  lines,
  report,
  budgetMs = SYNTAX_BUDGET_MS,
) => {
  const plain = () => lines.map((line) => plainRuns(line.text));
  const reader = READERS.get(language);
  if (!reader) return plain();
  deadline = Date.now() + budgetMs;
  try {
    const removed = lines.some((line) => line.kind === LINE_KIND.del);
    const runs = new Map([
      ...(removed
        ? sideRuns(
            reader,
            lines.filter((line) => line.kind !== LINE_KIND.add),
          )
        : []),
      ...sideRuns(
        reader,
        lines.filter((line) => line.kind !== LINE_KIND.del),
      ),
    ]);
    return lines.map((line) => runs.get(line));
  } catch (error) {
    report(`syntax: ${language} could not colour a hunk`, error);
    return plain();
  } finally {
    deadline = Number.POSITIVE_INFINITY;
  }
};
