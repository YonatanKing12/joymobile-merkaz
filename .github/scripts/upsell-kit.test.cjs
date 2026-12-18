// The accessory kit (snippets/addon-kit-groups, addon-kit, product-addons) and the cart's missing needs
// (snippets/cart-upsell), rendered with liquidjs (CI installs it: npm install --no-save liquidjs@10) over the
// theme's own snippets. Shopify's filters and objects are stubbed only as far as these snippets use them.
const test = require("node:test");
const assert = require("node:assert/strict");
const { engine, stubs, strip, read, render, accessory, catalogue, iphone17, TODAY_GROUPS } = require("./upsell-kit-harness.cjs");
const groupsOf = (product) => render("snippets/addon-kit-groups.liquid", { product }).trim().replace(/^###/, "").split("###").map((line) => line.split("|"));

test("an old list (no kit keys): charger first on an iPhone, then screen and case; AirPods are never a kit row", () => {
  const c = catalogue();
  const groups = groupsOf(iphone17({ groups: TODAY_GROUPS, products: Object.values(c) }));
  assert.deepEqual(groups.map((g) => `${g[0]}:${g[1]}`), ["auto:charger", "auto:screen", "auto:case", "auto:cable", "eco:audio"]);
  assert.equal(groups[0][5], "בקופסה של האייפון אין מטען");
});

test("kit keys: kit groups in list order with their reason, the rest after, an ecosystem label marks the row under the product", () => {
  const c = catalogue();
  const groups = groupsOf(iphone17({
    products: Object.values(c),
    groups: [
      { label: "מגני מסך", word: "מגן מסך", tag: "joy-fit-v1-iphone-17-screen", kit: true, reason: "הכי משתלם להדביק מהיום הראשון" },
      { label: "מטענים", word: "מטען", tag: "joy-fit-v1-usb-c-charger", kit: true },
      { label: "כיסויים", word: "כיסוי", tag: "joy-fit-v1-iphone-17-case", kit: true },
      { label: "מגני עדשה", word: "מגן עדשה", tag: "joy-fit-v1-iphone-17-lens" },
      { label: "עוד לאייפון", word: "MagSafe", tag: "joy-fit-v1-iphone-magsafe", ecosystem: "Apple" },
    ],
  }));
  assert.deepEqual(groups.map((g) => `${g[0]}:${g[1]}`), ["kit:screen", "kit:charger", "kit:case", "more:lens", "eco:other"]);
  assert.equal(groups[0][5], "הכי משתלם להדביק מהיום הראשון");
  assert.equal(groups[1][5], "בקופסה של האייפון אין מטען");
});

test("the product page kit: three rows, the first item of each group recommended, nothing ticked, no Samsung on an iPhone", () => {
  const c = catalogue();
  const product = iphone17({ groups: TODAY_GROUPS, products: Object.values(c) });
  const html = render("snippets/product-addons.liquid", { product, variant: product.selected_or_first_available_variant, section_id: "s1" });
  assert.match(html, /data-pa-mode="kit"/);
  assert.match(html, /הערכה ל-iPhone 17/);
  const rows = html.match(/data-pa-row data-pa-need="(\w+)"/g).map((r) => r.match(/"(\w+)"/)[1]);
  assert.deepEqual(rows, ["charger", "screen", "case"]);
  assert.doesNotMatch(html, /Samsung/);
  assert.doesNotMatch(html, /checked/);
  // The recommended charger is the Apple one (the Samsung one before it in the list is skipped), one alternative behind "החלפה (1)".
  const firstOpt = html.match(/data-pa-opt="1"[\s\S]*?data-pa-title="([^"]+)"/)[1];
  assert.equal(firstOpt, "מטען קיר Apple 20W USB-C");
  assert.match(html, /החלפה \(1\)/);
  // The case shows its colours; the whole kit is 99 + 70 + 119.
  assert.match(html, /data-pa-swatch/);
  assert.match(html, /data-pa-kit-total>\+288 ₪/);
  assert.match(html, /dir="ltr" data-pa-opt-price>\+99 ₪/);
});

test("the block can still ask for the tabs; a search device keeps them, four at most, earning order", () => {
  const c = catalogue();
  const product = iphone17({ groups: TODAY_GROUPS, products: Object.values(c) });
  const html = render("snippets/product-addons.liquid", { product, variant: product.selected_or_first_available_variant, section_id: "s1", layout: "grid" });
  assert.doesNotMatch(html, /data-pa-mode="kit"/);
  const tabs = [...html.matchAll(/class="pa__tab-label">([^<]+)</g)].map((m) => m[1]);
  assert.deepEqual(tabs, ["מטענים", "מגני מסך", "כיסויים", "כבלים"]);
});

test("a device whose kit has no available item falls back to the tabs", () => {
  const c = catalogue();
  const product = iphone17({ groups: TODAY_GROUPS.slice(0, 1), products: [c.case2].map((p) => ({ ...p, available: false })) });
  const html = render("snippets/product-addons.liquid", { product, variant: product.selected_or_first_available_variant, section_id: "s1" });
  assert.doesNotMatch(html, /data-pa-mode="kit"/);
});

function cartWith(product, lines) {
  const items = [{ product, variant: product.selected_or_first_available_variant, requires_shipping: true, properties: {} }]
    .concat(lines.map((p) => ({ product: p, variant: p.selected_or_first_available_variant, requires_shipping: true, properties: {} })));
  return { items };
}

test("the cart offers only the needs no line covers, one item each, three at most", () => {
  const c = catalogue();
  const product = iphone17({ groups: [...TODAY_GROUPS, { label: "מגני עדשה", word: "מגן עדשה", tag: "joy-fit-v1-iphone-17-lens" }], products: Object.values(c) });
  const html = render("snippets/cart-upsell.liquid", { cart: cartWith(product, [c.case2]), context: "drawer" });
  assert.match(html, /iPhone 17 נוסף לעגלה/);
  const needs = [...html.matchAll(/data-cu-need="(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(needs, ["charger", "screen", "lens"]); // lens (23 ₪ a unit at 74%) before the cable
  assert.doesNotMatch(html, /OtterBox|PureGear Hard Shell/); // a case is in the cart: no more cases
  assert.match(html, /data-rec-slot="drawer"/);
  assert.match(html, /dir="ltr">\+99 ₪/);
});

test("a case added by title alone (no tag) still counts as the case", () => {
  const c = catalogue();
  const product = iphone17({ groups: TODAY_GROUPS, products: Object.values(c) });
  const otherCase = accessory("כיסוי שקוף ל-iPhone 17", []);
  const html = render("snippets/cart-upsell.liquid", { cart: cartWith(product, [otherCase]), context: "page" });
  const needs = [...html.matchAll(/data-cu-need="(\w+)"/g)].map((m) => m[1]);
  assert.equal(needs.includes("case"), false);
  assert.match(html, /data-rec-slot="cart"/);
});

test("national: 'same parcel' only when the estimate is on, profiles are marked and everything is regular", () => {
  const c = catalogue();
  const product = iphone17({ groups: TODAY_GROUPS, products: Object.values(c) });
  const cart = cartWith(product, []);
  const off = render("snippets/cart-upsell.liquid", { cart });
  assert.doesNotMatch(off, /באותה חבילה/);
  const on = render("snippets/cart-upsell.liquid", { cart, settings: { cart_shipping_estimate: true }, shop: { metafields: { shipping: { marks: "1" } } } });
  assert.match(on, /באותה חבילה, בלי תוספת משלוח/);
});

test("every case: the cart shows nothing once all needs are covered", () => {
  const c = catalogue();
  const product = iphone17({ groups: TODAY_GROUPS.slice(0, 3), products: Object.values(c) });
  const html = render("snippets/cart-upsell.liquid", { cart: cartWith(product, [c.case1, c.screen1, c.charger1]) });
  assert.doesNotMatch(html, /<cart-upsell/);
});

test("the row under a device page: accessories that fit it, ecosystem first, the kit's own recommendations left out", () => {
  const c = catalogue();
  const product = iphone17({
    products: Object.values(c),
    groups: [
      { label: "מטענים", word: "מטען", tag: "joy-fit-v1-usb-c-charger", kit: true },
      { label: "מגני מסך", word: "מגן מסך", tag: "joy-fit-v1-iphone-17-screen", kit: true },
      { label: "כיסויים", word: "כיסוי", tag: "joy-fit-v1-iphone-17-case", kit: true },
      { label: "מגני עדשה", word: "מגן עדשה", tag: "joy-fit-v1-iphone-17-lens" },
      { label: "אוזניות", word: "AirPods", tag: "joy-fit-v1-airpods", ecosystem: true },
    ],
  });
  stubs["card-product"] = "<card>{{ product.handle }}</card>";
  stubs["section-style"] = "";
  const source = strip(read("sections/related-products.liquid")).replace(/\{%\s*schema\s*%\}[\s\S]*$/, "")
    .replace(/\{%-?\s*style\s*-?%\}[\s\S]*?\{%-?\s*endstyle\s*-?%\}/, "");
  const html = engine.renderSync(engine.parse(source), {
    product, settings: {}, request: {}, collections: { all: { products_count: 100 } },
    section: { id: "rel", settings: { device_accessories: true, products_limit: 8, source: "collection", exclude_handles: "", heading: "" } },
  });
  delete stubs["card-product"];
  delete stubs["section-style"];
  assert.match(html, /עוד ל-iPhone 17/);
  const cards = [...html.matchAll(/<card>([^<]+)<\/card>/g)].map((m) => m[1]);
  assert.equal(cards[0], c.airpods.handle);
  assert.equal(cards[1], c.lens1.handle);
  assert.ok(cards.includes(c.charger2.handle) && cards.includes(c.case2.handle));
  assert.ok(!cards.includes(c.charger1.handle) && !cards.includes(c.case1.handle) && !cards.includes(c.screen1.handle));
  assert.ok(!cards.includes(c.samsungCharger.handle));
  assert.match(html, /data-rec-slot="related"/);
});

test("Eilat: every variant the kit can add has its hardware span (else the guard refuses the whole add, the phone too)", () => {
  const c = catalogue();
  // A case of nine colours whose first seven are sold out: the variant on offer is the eighth, and its swatches reach past six.
  const colours = ["שחור", "לבן", "כחול", "ירוק", "אדום", "צהוב", "סגול", "ורוד", "אפור"];
  const many = accessory("כיסוי צבעוני ל-iPhone 17", ["joy-fit-v1-iphone-17-case"], { price: 11900, vendor: "PureGear", colors: colours, soldOut: [0, 1, 2, 3, 4, 5, 6] });
  const product = iphone17({ groups: TODAY_GROUPS, products: [c.charger1, c.screen1, many] });
  const html = render("snippets/product-addons.liquid", {
    product, variant: product.selected_or_first_available_variant, section_id: "s1",
    settings: { crm_store: "eilat", eilat_hardware_limit_enabled: true },
  });
  const spans = new Set([...html.matchAll(/data-eilat-hardware-variant="(\d+)"/g)].map((m) => m[1]));
  const addable = new Set([
    ...[...html.matchAll(/data-pa-variant="(\d+)"/g)].map((m) => m[1]),
    ...[...html.matchAll(/data-pa-swatch[\s\S]*?data-variant="(\d+)"/g)].map((m) => m[1]),
  ]);
  assert.ok(addable.has(String(many.variants[7].id)), "the eighth colour is on offer");
  for (const id of addable) assert.ok(spans.has(id), `variant ${id} has no hardware span`);
});

test("a ~ or @ in a group's text does not break the kit rows", () => {
  const c = catalogue();
  const product = iphone17({
    products: Object.values(c),
    groups: [
      { label: "מטענים~", word: "מטען@@@", tag: "joy-fit-v1-usb-c-charger", kit: true, reason: "אין~מטען@@@בקופסה" },
      { label: "מגני מסך", word: "מגן מסך", tag: "joy-fit-v1-iphone-17-screen", kit: true },
    ],
  });
  const groups = render("snippets/addon-kit-groups.liquid", { product }).trim().replace(/^###/, "").split("###").map((l) => l.split("|"));
  assert.deepEqual(groups.map((g) => g[0]), ["kit", "kit"]);
  assert.equal(groups[0][1], "charger");
  assert.equal(groups[0][2], "מטענים~");
  assert.equal(groups[0][5], "אין~מטעןבקופסה");
  assert.equal(groups[1][4], "joy-fit-v1-iphone-17-screen");
});

test("a case with camera protection or wireless charging in its title still covers the case", () => {
  const need = (text) => render("snippets/addon-need.liquid", { text }).trim();
  assert.equal(need("כיסוי שקוף ל-iPhone 17 עם הגנה למצלמה"), "case");
  assert.equal(need("כיסוי MagSafe תומך טעינה אלחוטית"), "case");
  assert.equal(need("מגן מסך לאייפון 18 פרו זכוכית Essentials Full Cover Glass"), "screen");
  assert.equal(need("מגן מצלמה לאייפון 17 פרו"), "lens");
  assert.equal(need("כבל טעינה USB-C"), "cable");
});
