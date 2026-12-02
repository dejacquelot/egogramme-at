const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

const root = path.join(__dirname, "..", "src");
const allowed = new Set(["markdown-text.tsx", "report-cleanup.ts", "pae.ts", "ego-states.ts"]);
for (const ext of [".ts", ".tsx"]) {
  require.extensions[ext] = (module, filename) => {
    assert.ok(allowed.has(path.basename(filename)), `Unexpected module: ${filename}`);
    const source = fs.readFileSync(filename, "utf8").replace(/from "@\/lib\//g, 'from "../lib/');
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    });
    module._compile(outputText, filename);
  };
}
const { normalizeReportHeadings } = require(path.join(root, "lib", "report-cleanup.ts"));
const { MarkdownText } = require(path.join(root, "components", "markdown-text.tsx"));

test("escaped coaching headings display as headings without markdown markers", () => {
  for (const prefix of ["\\## ", "\\#\\# ", "  ## ", "## "]) {
    const text = `${prefix}Pistes de développement et coaching\nUne action concrète.`;
    const html = renderToStaticMarkup(React.createElement(MarkdownText, { text }));
    assert.match(html, /<h3>Pistes de développement et coaching<\/h3>/);
    assert.doesNotMatch(html, /\\?##/);
    assert.equal(normalizeReportHeadings(text), "## Pistes de développement et coaching\nUne action concrète.");
  }
});

test("unrelated escaped text is preserved", () => {
  const text = "\\## Autre titre\nUne référence \\## inchangée.";
  assert.equal(normalizeReportHeadings(text), text);
});
