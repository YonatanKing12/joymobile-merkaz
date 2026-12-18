// The kit in the browser (assets/product-addons.js, class Kit) on markup rendered from the theme's snippets:
// what rides along with the device and with which hidden properties, "כל הערכה", "החלפה", the swatches, and
// the national buy now test. jsdom (CI installs it: npm install --no-save jsdom@24).
const test = require("node:test");
const assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");
const { render, read, catalogue, iphone17, TODAY_GROUPS } = require("./upsell-kit-harness.cjs");

const asModule = (source) => "data:text/javascript;base64," + Buffer.from(source).toString("base64");

async function mount({ settings = {} } = {}) {
  const c = catalogue();
  const product = iphone17({ groups: TODAY_GROUPS, products: Object.values(c) });
  const html = render("snippets/product-addons.liquid", { product, variant: product.selected_or_first_available_variant, section_id: "main", settings });
  const dom = new JSDOM(`<!doctype html><html dir="rtl"><body><div class="shopify-section" id="shopify-section-main">${html}</div></body></html>`, { url: "https://joy.test/products/apple-iphone-17", pretendToBeVisual: true });
  const { window } = dom;
  const events = [];
  const globals = {
    window, document: window.document, HTMLElement: window.HTMLElement, customElements: window.customElements,
    CustomEvent: window.CustomEvent, Node: window.Node, localStorage: window.localStorage, sessionStorage: window.sessionStorage,
    location: window.location, MutationObserver: window.MutationObserver,
    IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
  };
  window.IntersectionObserver = globals.IntersectionObserver;
  window.Shopify = { analytics: { publish: (name, payload) => events.push({ name, payload }) } };
  window.HTMLDialogElement.prototype.showModal ||= function showModal() { this.setAttribute("open", ""); };
  window.HTMLDialogElement.prototype.close ||= function close() { this.removeAttribute("open"); };
  Object.assign(globalThis, globals);
  Object.defineProperty(globalThis, "navigator", { value: window.navigator, configurable: true });
  const theme = asModule(`
    export const define = (n, c) => customElements.get(n) || customElements.define(n, c);
    export const emit = (name, detail) => document.dispatchEvent(new CustomEvent(name, { detail }));
    export const on = (name, fn) => { document.addEventListener(name, fn); return () => document.removeEventListener(name, fn); };
    export const formatMoney = (cents) => Math.round(cents / 100).toLocaleString('en-US') + ' ₪';
    export const lockScroll = () => {};
    export const sectionIdOf = (el) => (el.closest('.shopify-section')?.id || '').replace('shopify-section-', '');
    export const searchSection = async () => document.createElement('div');
  `);
  const cart = asModule("export const addItems = async () => ({});");
  const rec = asModule(read("assets/rec-tracking.js") + `\n//${Math.random()}`);
  const source = read("assets/product-addons.js")
    .replace("'@theme/global'", JSON.stringify(theme))
    .replace("'@theme/cart'", JSON.stringify(cart))
    .replace("'@theme/rec-tracking'", JSON.stringify(rec));
  await import(asModule(source + `\n//${Math.random()}`));
  const host = window.document.querySelector("product-addons");
  return { window, host, c, events, rows: [...host.querySelectorAll("[data-pa-row]")] };
}

const tick = (window, box, on = true) => {
  box.checked = on;
  box.dispatchEvent(new window.Event("change", { bubbles: true }));
};

test("a ticked row rides along with its slot, need, place and the recommended item; the headline price is never touched", async () => {
  const { window, host, rows, c } = await mount();
  assert.deepEqual(host.selectedItems(), []);
  tick(window, rows[1].querySelector("[data-pa-check]"));
  const [item] = host.selectedItems();
  assert.equal(item.id, c.screen1.variants[0].id);
  assert.deepEqual(item.properties, {
    _rec_source: "product_addons", _rec_anchor: "apple-iphone-17", _rec_pos: "2", _rec_slot: "pdp_kit", _rec_need: "screen", _rec_opt: "1",
  });
  assert.equal(host.extras, 7000);
  assert.equal(host.closest(".shopify-section").getAttribute("data-pa-count"), "");
  assert.match(host.querySelector("[data-pa-kit-extra]").textContent, /\+70 ₪/);
});

test("“כל הערכה” ticks every row (pdp_kit_all) and a second press unticks them", async () => {
  const { host, rows } = await mount();
  host.querySelector("[data-pa-kit-all]").click();
  const items = host.selectedItems();
  assert.equal(items.length, 3);
  assert.ok(items.every((i) => i.properties._rec_slot === "pdp_kit_all"));
  assert.equal(host.querySelector("[data-pa-kit-all]").getAttribute("aria-pressed"), "true");
  host.querySelector("[data-pa-kit-all]").click();
  assert.equal(host.selectedItems().length, 0);
  assert.equal(rows.length, 3);
});

test("“החלפה” offers the group's other items; picking one shows it, ticks the row and sends _rec_opt 2", async () => {
  const { host, rows, c } = await mount();
  const row = rows[0];
  row.querySelector("[data-pa-swap]").click();
  assert.equal(row.querySelector("[data-pa-alts]").hidden, false);
  const visible = [...row.querySelectorAll("[data-pa-pick]")].filter((b) => !b.closest("li").hidden);
  assert.equal(visible.length, 1);
  visible[0].click();
  const [item] = host.selectedItems();
  assert.equal(item.id, c.charger2.variants[0].id);
  assert.equal(item.properties._rec_opt, "2");
  assert.equal(row.querySelector("[data-pa-alts]").hidden, true);
  assert.match(host.querySelector("[data-pa-kit-total]").textContent, /\+258 ₪/); // 69 + 70 + 119
});

test("a swatch picks the case's colour and ticks the row", async () => {
  const { host, rows, c } = await mount();
  const blue = rows[2].querySelectorAll("[data-pa-swatch]")[1];
  blue.click();
  const [item] = host.selectedItems();
  assert.equal(item.id, c.case1.variants[1].id);
  assert.equal(blue.getAttribute("aria-pressed"), "true");
});

test("clear() after the add unticks everything", async () => {
  const { window, host, rows } = await mount();
  tick(window, rows[0].querySelector("[data-pa-check]"));
  host.clear();
  assert.equal(host.selectedItems().length, 0);
});

test("buy now test, control arm: no sheet, the device line carries _rec_exp and an exposure is published", async () => {
  const { window, host, events } = await mount({ settings: { buynow_sheet_enabled: true, buynow_sheet_split: 0 } });
  const result = await host.beforeCheckout();
  assert.deepEqual(result, { extras: [], deviceProps: { _rec_exp: "buynow_sheet:control" } });
  assert.equal(window.document.querySelector("[data-pa-sheet]").open, false);
  assert.ok(events.some((e) => e.name === "rec_exposure" && e.payload.exp === "buynow_sheet:control"));
});

test("buy now test, sheet arm: the sheet opens once; chosen rows go in with buynow_sheet; one exposure a session", async () => {
  const { window, host, c, events } = await mount({ settings: { buynow_sheet_enabled: true, buynow_sheet_split: 100 } });
  const pending = host.beforeCheckout();
  const sheet = window.document.querySelector("[data-pa-sheet]");
  assert.ok(sheet.hasAttribute("open"));
  const adds = sheet.querySelectorAll("[data-pa-sheet-add]");
  assert.equal(adds.length, 3);
  adds[0].click();
  sheet.querySelector("[data-pa-sheet-go]").click();
  const result = await pending;
  assert.equal(result.extras.length, 1);
  assert.equal(result.extras[0].id, c.charger1.variants[0].id);
  assert.equal(result.extras[0].properties._rec_slot, "buynow_sheet");
  assert.equal(result.extras[0].properties._rec_exp, "buynow_sheet:sheet");
  assert.deepEqual(result.deviceProps, { _rec_exp: "buynow_sheet:sheet" });
  // Shown once a session: the next press goes straight on, still in its arm, and is not a second exposure.
  assert.deepEqual(await host.beforeCheckout(), { extras: [], deviceProps: { _rec_exp: "buynow_sheet:sheet" } });
  assert.equal(events.filter((e) => e.name === "rec_exposure").length, 1);
});

for (const how of ["skip", "close", "escape", "backdrop"]) {
  test(`buy now test, sheet arm: ${how} goes on to checkout without accessories`, async () => {
    const { window, host, events } = await mount({ settings: { buynow_sheet_enabled: true, buynow_sheet_split: 100 } });
    const pending = host.beforeCheckout();
    const sheet = window.document.querySelector("[data-pa-sheet]");
    if (how === "skip") sheet.querySelector("[data-pa-sheet-skip]").click();
    else if (how === "close") sheet.querySelector("[data-pa-sheet-close]").click();
    else if (how === "backdrop") sheet.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    else sheet.dispatchEvent(new window.Event("cancel", { cancelable: true }));
    assert.deepEqual(await pending, { extras: [], deviceProps: { _rec_exp: "buynow_sheet:sheet" } });
    assert.equal(sheet.hasAttribute("open"), false);
    assert.ok(events.some((e) => e.name === "rec_skip"));
  });
}

test("buy now test: blocked storage still shows the sheet once a page view and logs one exposure", async () => {
  const { window, host, events } = await mount({ settings: { buynow_sheet_enabled: true, buynow_sheet_split: 100 } });
  const blocked = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
  Object.defineProperty(globalThis, "sessionStorage", { value: blocked, configurable: true });
  Object.defineProperty(globalThis, "localStorage", { value: blocked, configurable: true });
  const first = host.beforeCheckout();
  window.document.querySelector("[data-pa-sheet-skip]").click();
  await first;
  assert.deepEqual(await host.beforeCheckout(), { extras: [], deviceProps: { _rec_exp: "buynow_sheet:sheet" } });
  assert.deepEqual(await host.beforeCheckout(), { extras: [], deviceProps: { _rec_exp: "buynow_sheet:sheet" } });
  assert.equal(events.filter((e) => e.name === "rec_exposure").length, 1);
});

test("buy now test: a browser without dialog.showModal gets the plain buy now", async () => {
  const { window, host, events } = await mount({ settings: { buynow_sheet_enabled: true, buynow_sheet_split: 100 } });
  window.document.querySelector("[data-pa-sheet]").showModal = undefined;
  assert.deepEqual(await host.beforeCheckout(), { extras: [], deviceProps: {} });
  assert.equal(events.filter((e) => e.name === "rec_exposure").length, 0);
});

test("a kit taken off the page stops listening", async () => {
  const { window, host, rows } = await mount();
  const all = host.querySelector("[data-pa-kit-all]");
  host.remove();
  all.click();
  rows[0].querySelector("[data-pa-check]").dispatchEvent(new window.Event("change", { bubbles: true }));
  assert.equal(all.getAttribute("aria-pressed"), "false");
  assert.equal(rows.filter((r) => r.querySelector("[data-pa-check]").checked).length, 0);
});

test("something ticked on the page: no test, no sheet", async () => {
  const { window, host, rows } = await mount({ settings: { buynow_sheet_enabled: true, buynow_sheet_split: 100 } });
  tick(window, rows[0].querySelector("[data-pa-check]"));
  assert.deepEqual(await host.beforeCheckout(), { extras: [], deviceProps: {} });
});

test("the test switched off in the theme settings: nothing changes for buy now", async () => {
  const { host } = await mount();
  assert.deepEqual(await host.beforeCheckout(), { extras: [], deviceProps: {} });
});
