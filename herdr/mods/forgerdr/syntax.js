// What the diffs' syntax colours are made of: the languages the code of a diff is read in, told by its file's name, how
// much of a hunk each is read in at once, and the kinds of run a line is read into, which the Changes panel and the Git
// panel draw in the IDE theme's colours.
// Light, so the mod loads it with the rest: tokenizer.js, which reads the code with Prism, loads only when a hunk is
// coloured (highlight.js). Pure: Node tests it (test/herdr-syntax.test.mjs).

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

/** @typedef {{ lineChars: number, sideChars: number }} SyntaxLimit */

// What Prism reads of a hunk in one go, by language: a longer line stays plain, and a side longer than sideChars (a
// side being the hunk's context lines with its removed lines, or with its added ones) is cut into windows that each
// fit (highlight.js hunkWindows). Measured in herdr-app 0.1.21, ordinary code with both sides at the limit takes up to
// about 70 ms (Bash, whose grammar lists some 200 commands, is the slowest for its size), so it fits the time budget
// (tokenizer.js SYNTAX_BUDGET_MS); denser text is cut by it.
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
