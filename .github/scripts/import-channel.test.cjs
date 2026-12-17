// snippets/import-channel: the channel key and the warranty words after the months, per selected variant.
// Rendered with liquidjs (CI installs it: npm install --no-save liquidjs@10), Shopify's own filters as used there.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { Liquid } = require("liquidjs");

const source = fs
  .readFileSync(path.join(__dirname, "../../snippets/import-channel.liquid"), "utf8")
  .replace(/\{%\s*doc\s*%\}[\s\S]*?\{%\s*enddoc\s*%\}/, "");
const engine = new Liquid();
const strings = { "products.product.warranty_official": "יבואן רשמי", "products.product.import_parallel": "יבוא מקביל" };
engine.registerFilter("t", (key) => strings[key] ?? key);
const template = engine.parse(source);

const mf = (o = {}) => ({ custom: Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [k, { value: v }])) });
/** product: tags, its own channel text / official flag; variant: its own channel tag, channel text, official flag. */
function product({ tags = [], channel, official, variant = {} } = {}) {
  return {
    tags,
    metafields: mf({ warranty_channel: channel, warranty_official: official }),
    selected_or_first_available_variant: { metafields: mf({ channel_tag: variant.tag, warranty_channel: variant.channel, warranty_official: variant.official }) },
  };
}
const label = (p) => engine.renderSync(template, { product: p }).trim();
const key = (p) => engine.renderSync(template, { product: p, format: "key" }).trim();

test("merged product: the parallel variant never takes the official giver of the product", () => {
  // Galaxy Tab S10 FE (17.12.2026): the product's giver "סאני", the CellNow variant tagged "מקביל".
  const p = product({ tags: ["רשמי"], channel: "סאני", variant: { tag: "מקביל" } });
  assert.equal(key(p), "parallel");
  assert.equal(label(p), "יבוא מקביל");
});

test("merged product: the parallel variant shows its own giver", () => {
  const p = product({ tags: ["רשמי"], channel: "סאני", variant: { tag: "מקביל", channel: "סל נאו" } });
  assert.equal(label(p), "יבוא מקביל · סל נאו");
});

test("merged product: the official variant shows the channel and the product's giver", () => {
  const p = product({ tags: ["רשמי"], channel: "סאני", variant: { tag: "רשמי" } });
  assert.equal(key(p), "official");
  assert.equal(label(p), "יבואן רשמי · סאני");
});

test("merged product: an official variant does not take a product giver that is the parallel one", () => {
  assert.equal(label(product({ tags: ["מקביל"], channel: "DCS", variant: { tag: "רשמי" } })), "יבואן רשמי");
  assert.equal(label(product({ channel: "ניו טק · יבוא מקביל", variant: { tag: "רשמי" } })), "יבואן רשמי");
});

test("merged product: a parallel variant takes the giver of a parallel product", () => {
  assert.equal(label(product({ tags: ["מקביל"], channel: "DCS", variant: { tag: "מקביל" } })), "יבוא מקביל · DCS");
});

test("official: the channel, then the giver without the channel words", () => {
  assert.equal(label(product({ channel: "המילטון", official: true })), "יבואן רשמי · המילטון");
  assert.equal(label(product({ channel: "סאני · יבואן רשמי" })), "יבואן רשמי · סאני");
  assert.equal(label(product({ channel: "ש.מ.ל - יבואן רשמי" })), "יבואן רשמי · ש.מ.ל");
  assert.equal(label(product({ channel: "יבואן רשמי" })), "יבואן רשמי");
  assert.equal(label(product({ official: true })), "יבואן רשמי");
});

test("parallel: the channel, then the giver; a giver that names the official channel is left out", () => {
  assert.equal(label(product({ tags: ["מקביל"], channel: "DCS" })), "יבוא מקביל · DCS");
  assert.equal(label(product({ tags: ["מקביל"], channel: "מקביל" })), "יבוא מקביל");
  assert.equal(label(product({ tags: ["מקביל"], channel: "יבואן רשמי" })), "יבוא מקביל");
  assert.equal(label(product({ channel: "ניו טק · יבוא מקביל" })), "יבוא מקביל · ניו טק");
  assert.equal(label(product({ channel: "יבוא מקביל" })), "יבוא מקביל");
});

test("other, used and refurbished keep their words", () => {
  const other = product({ channel: "סאני" });
  assert.equal(key(other), "other");
  assert.equal(label(other), "סאני");
  assert.equal(key(product({ tags: ["יד שנייה"], channel: "DCS" })), "used");
  assert.equal(label(product({ tags: ["יד שנייה"], channel: "DCS" })), "DCS");
  assert.equal(label(product({ tags: ["מחודש"], channel: "יבוא מקביל" })), "");
  assert.equal(label(product({})), "");
  assert.equal(key(product({})), "");
});

test("a variant's own giver wins over the product's", () => {
  assert.equal(label(product({ channel: "סאני", official: true, variant: { channel: "המילטון" } })), "יבואן רשמי · המילטון");
});
