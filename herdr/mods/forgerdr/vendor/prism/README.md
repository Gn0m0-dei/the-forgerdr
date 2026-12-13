# Prism, vendored

The forgerdr mod colours the code of its diffs with [Prism](https://prismjs.com) 1.30.0, in the ES module form
[refractor](https://github.com/wooorm/refractor) 5.0.0 ships it in: refractor's `lib/prism-core.js` (Prism's core,
slimmed by refractor to have no globals, no DOM and no workers) and its `lang/*.js` (Prism 1.30.0's grammars, each an
`export default function` that registers itself on the Prism it is given). A herdr mod cannot import from
`node_modules`, so the files live here.

Every file is vendored unchanged, byte for byte, from the npm tarballs `refractor-5.0.0.tgz` (`lib/`, `lang/`,
`license`) and `prismjs-1.30.0.tgz` (`LICENSE`). Only the grammars the mod uses are here: bash, docker, go, python,
rust, typescript and javascript, json, yaml, css, markup (html, xml, svg) and markdown, with clike, which some of them
build on. The mod's own `tokenizer.js` is the only module that imports them; it registers the grammars and turns
Prism's tokens into the runs the diffs draw, and the mod imports it only when it first colours a hunk.

To update: take the new tarballs, copy the same files over these, and replace the list below with their new hashes
(`shasum -a 256 lib/*.js lang/*.js` in this folder). `test/herdr-syntax.test.mjs` checks the files against it.

## Licences

- `LICENSE-prismjs`: Prism, MIT, copyright Lea Verou.
- `LICENSE-refractor`: refractor, MIT, copyright Titus Wormer and Lea Verou.

## Files (sha256)

```
ea296db435bb6a802c142ce31cb2b53bed7d1e730ff1781f09095c6ebccafeb6  lib/prism-core.js
d641cc18981d6086555946d80a60d6ce948cae256d23f25edc5a9eefa26ec68d  lang/bash.js
154df2706da30f346f4e3a4d654e4df96bcb69d471820e883b9b47511abfd6ad  lang/clike.js
adaf4c31b3f1c250f1adfdf32dfbf3998973e370857ac456cef96a3400d3bc51  lang/css.js
03738d38d6b2bef617cdfdcc0249ef47799a252bbf99e860ee1c361e83ef2d72  lang/docker.js
7ac8009b70dc8593d0a4206a667681efce8fe64acfb2d6a69072a1c6f728e02d  lang/go.js
73e013346381bee7a9a1437ed27a4af66bfb6f2fc023a13241cf29fc21d8d43f  lang/javascript.js
1cb274b0d400067fad4c1329b098af93ac822311eb710652ebff2ac9b3e33ba8  lang/json.js
6798b31a35816c7ccb50c776d6b7a028f199bb3fa3c7cf2ea8670b5d0428dbe4  lang/markdown.js
ddc8dedbcaad22faf6c5f864ce3451bdbb995f4640183c10afdcb729e971ad71  lang/markup.js
2e098c35b2f1b4d17254cc56325f3e9c59da7beedfc5aca68b138c3181600a19  lang/python.js
99d1cffb4e17519a37cf9d98d4e2dec64c83d664b27d762d7240cfaeca32c192  lang/rust.js
17da2b52fdbfd984e9d7951b5ccc6332d35ee8bd46093e925cd0f4428a39fd63  lang/typescript.js
fd140bc92a6a8ac484940640ff70f7de69a01c16339c0521ece7937c8796776f  lang/yaml.js
```
