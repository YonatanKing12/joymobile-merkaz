// "חבילות אביזרים" in the browser: assets/joy-packs.js with the real assets/product.js, on markup rendered from
// snippets/joy-packs. The cart payload, opening after the phone's add and from the banner, the promo rows, adding a pack
// (alone), the way out and "קנייה עכשיו". jsdom (CI installs it: npm install --no-save jsdom@24).
const test = require("node:test");
const assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");
const { read } = require("./upsell-kit-harness.cjs");
const { phone, renderPacks, idOf, render } = require("./joy-packs-harness.cjs");

const ALL_NEEDS = ["case", "screen", "lens", "charger"];
const ids = (...barcodes) => barcodes.map(idOf);

const asModule = (source) => "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const flush = () => new Promise((r) => setTimeout(r, 0));

async function mount({ html = renderPacks(), cart = { items: [], total_price: 0 }, cartFails = false, addFails = null, form = true, checkoutOnly = false, cartType = "drawer", cartConsent = false, state = { hasPack: false, missing: ALL_NEEDS }, stateFails = false, buyNowSheet = null, popup = "", popupFails = false } = {}) {
  // The national buy buttons: "קנייה עכשיו" (data-mode checkout) and "הוספה לעגלה".
  const buyNow = '<button type="submit" data-mode="checkout" class="button product-form__button product-form__button--checkout">קנייה עכשיו</button>';
  const buttons = checkoutOnly ? buyNow : buyNow + '<button type="submit" class="button product-form__button product-form__button--cart">הוספה לעגלה</button>';
  const buy = form
    ? `<product-form data-mode="cart"><form id="ProductForm-main"><input type="hidden" name="id" value="51"><div class="product-form__actions">${buttons}</div><p data-form-error hidden></p></form></product-form>`
    : "";
  const dom = new JSDOM(`<!doctype html><html dir="rtl"><body><div class="shopify-section" id="shopify-section-main">${buy}${html}</div></body></html>`, {
    url: "https://joy.test/products/apple-iphone-17", pretendToBeVisual: true,
  });
  const { window } = dom;
  const log = { locks: [], adds: [], events: [], assigns: [], replaces: [], updates: [], skips: [], prepared: [], fetches: 0, states: [], popups: [] };
  window.HTMLDialogElement.prototype.showModal = function showModal() { this.setAttribute("open", ""); };
  window.HTMLDialogElement.prototype.close = function close() {
    if (!this.hasAttribute("open")) return;
    this.removeAttribute("open");
    this.dispatchEvent(new window.Event("close"));
  };
  window.theme = { cartType, cartConsent };
  window.__log = log;
  window.__cart = { cart, cartFails, addFails, state, addDelay: null };
  Object.assign(globalThis, {
    window, document: window.document, HTMLElement: window.HTMLElement, customElements: window.customElements,
    CustomEvent: window.CustomEvent, FormData: window.FormData, sessionStorage: window.sessionStorage, CSS: { supports: () => true },
    IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} },
    location: { origin: "https://joy.test", pathname: "/products/apple-iphone-17", hash: "", assign: (url) => log.assigns.push(url), replace: (url) => { log.replaces.push(url); log.assigns.push(url); } },
    DOMParser: window.DOMParser,
    // sections/joy-packs-state on the phone's URL, as Shopify answers ?sections=… (a JSON map of the sections).
    fetch: async (url) => {
      // sections/joy-packs-popup, for the cart's row (openPacks).
      if (String(url).includes("sections=joy-packs-popup")) {
        log.popups.push(String(url));
        if (popupFails) return { ok: false, json: async () => ({}) };
        return { ok: true, json: async () => ({ "joy-packs-popup": popup }) };
      }
      log.states.push(String(url));
      if (stateFails) return { ok: false, json: async () => ({}) };
      const html = `<script type="application/json" data-joy-packs-state>${JSON.stringify(window.__cart.state)}</script>`;
      return { ok: true, json: async () => ({ "joy-packs-state": html }) };
    },
    addEventListener: window.addEventListener.bind(window), // assets/product.js listens for pageshow
  });
  window.IntersectionObserver = globalThis.IntersectionObserver;
  const theme = asModule(`
    export const routes = { root: '/', cart: '/cart' };
    export const define = (n, c) => customElements.get(n) || customElements.define(n, c);
    export const emit = (name, detail) => { window.__log.events.push({ name, detail }); document.dispatchEvent(new CustomEvent(name, { detail })); };
    export const on = (name, fn) => { document.addEventListener(name, fn); return () => document.removeEventListener(name, fn); };
    export const announce = (m) => window.__log.events.push({ name: 'announce', detail: m });
    export const showError = (box, m) => { if (box) { box.textContent = m; box.hidden = !m; } };
    export const lockScroll = (on) => window.__log.locks.push(on);
    export const formatMoney = (cents) => (cents / 100).toLocaleString('en-US') + ' ₪';
    export const fetchJSON = async () => { window.__log.fetches++; if (window.__cart.cartFails) throw new Error('offline'); return window.__cart.cart; };
    export const fetchSectionHTML = async () => '';
    export const searchSection = async () => document.createElement('div');
    export const parseHTML = () => document.createElement('div');
    export const swapRegions = () => {};
    export const sectionIdOf = () => 'main';
    export class QuantityInput extends HTMLElement {}
  `);
  // assets/cart.js addItems, as the dialog uses it: plan(cart) says to add nothing (logged in skips) or names the lines
  // to take out once the items are in (here run against the stand-in cart, logged as one /cart/update.js). addDelay
  // holds the add's answer.
  const cartModule = asModule(`export const addItems = async (items, opts) => {
    window.__log.adds.push({ items, opts });
    if (window.__cart.addDelay) await window.__cart.addDelay;
    if (window.__cart.addFails) throw new Error(window.__cart.addFails);
    let replaced = false;
    if (opts?.plan) {
      const plan = opts.plan(window.__cart.cart);
      if (plan.skip) {
        window.__log.skips.push(items.length);
        return { items: [], skipped: true, replaced: false };
      }
      const keys = plan.remove;
      if (keys.length) {
        window.__log.updates.push(keys);
        window.__cart.cart.items = window.__cart.cart.items.filter((i) => !keys.includes(i.key));
        replaced = true;
      }
    }
    if (opts?.open !== false) window.__log.events.push({ name: 'cart:open (by add)' });
    document.dispatchEvent(new CustomEvent('cart:updated', { detail: { source: 'add' } }));
    return { items, replaced };
  };
  export const prepareAdd = (items) => window.__log.prepared.push(items.length);`);
  const rec = asModule(read("assets/rec-tracking.js") + `\n//${Math.random()}`);
  const urlOf = (file) => asModule(read(file)
    .replace("'@theme/global'", JSON.stringify(theme))
    .replace("'@theme/cart'", JSON.stringify(cartModule))
    .replace("'@theme/rec-tracking'", JSON.stringify(rec)) + `\n//${Math.random()}`);
  const load = (file) => import(urlOf(file));
  if (buyNowSheet) {
    // The kit's buy now sheet ("רגע לפני התשלום", assets/product-addons.js beforeCheckout), as product.js sees it.
    const addonsEl = window.document.createElement("product-addons");
    addonsEl.selectedItems = () => [];
    addonsEl.beforeCheckout = async () => { log.events.push({ name: "buynow sheet" }); return buyNowSheet; };
    window.document.querySelector(".shopify-section").append(addonsEl);
  }
  // The cart's row imports assets/joy-packs.js by its address (data-script): the same module instance as the page's.
  const packsUrl = urlOf("assets/joy-packs.js");
  const mod = await import(packsUrl);
  if (form) await load("assets/product.js");
  const host = window.document.querySelector("joy-packs");
  const dialog = host?.querySelector("dialog");
  const $ = (sel) => dialog.querySelector(sel);
  return {
    window, host, mod, log, dialog, $, load, packsUrl,
    banner: host?.querySelector("[data-jp-open]"),
    addToCart: window.document.querySelector(".product-form__button--cart"),
    buyNow: window.document.querySelector(".product-form__button--checkout"),
    card: (key) => dialog.querySelector(`[data-jp-pack="${key}"]`),
  };
}

test("the cart lines of a pack: one per variant, its keys and the recommendation properties", async () => {
  const { mod } = await mount();
  const items = mod.buildPackItems({ key: "pure", name: "Pure Pack", of: 9, variants: [5, "gid://shopify/ProductVariant/6", 5, "x"], extra: { _rec_source: "joy_packs" } });
  assert.deepEqual(items, [
    { id: 5, quantity: 2, properties: { _rec_source: "joy_packs", _joy_pack: "pure", _joy_pack_name: "Pure Pack", _joy_pack_of: "9", _joy_pack_size: "2" } },
    { id: 6, quantity: 1, properties: { _rec_source: "joy_packs", _joy_pack: "pure", _joy_pack_name: "Pure Pack", _joy_pack_of: "9", _joy_pack_size: "2" } },
  ]);
  assert.equal(mod.packMode({ hasButton: true, inCart: false }), "with_device");
  assert.equal(mod.packMode({ hasButton: true, inCart: true }), "in_cart");
  assert.equal(mod.packMode({ hasButton: false, inCart: false }), "solo");
  assert.equal(mod.cartHasProduct({ items: [{ product_id: 9 }] }, "9"), true);
  assert.equal(mod.cartHasProduct(null, "9"), false);
  assert.equal(mod.shouldShow({ hasPack: false, missing: ["lens"] }), true);
  assert.equal(mod.shouldShow({ hasPack: false, missing: [] }), false);
  assert.equal(mod.shouldShow({ hasPack: true, missing: ALL_NEEDS }), false);
  assert.equal(mod.shouldShow(null), true);
});

test("after the phone's add: the dialog follows with the confirmation, nothing chosen", async () => {
  const { window, log, dialog, $, addToCart, card } = await mount();
  addToCart.click();
  await flush();
  await flush();
  assert.equal(log.adds.length, 1);
  assert.deepEqual(log.adds[0].items.map((i) => i.id), [51]);
  assert.equal(log.states.length, 1);
  assert.equal(log.states[0], "https://joy.test/products/apple-iphone-17?sections=joy-packs-state");
  assert.equal(log.adds[0].opts.open, false); // the drawer waits for the dialog
  assert.equal(dialog.hasAttribute("open"), true);
  assert.equal($("[data-jp-confirm]").hidden, false);
  assert.match($("[data-jp-confirm]").textContent, /iPhone 17 נוסף לעגלה/);
  assert.equal(window.document.activeElement, $(".jp-dialog__title"));
  // Nothing is chosen or opened for the shopper: every row is the same promo, with its own "הוספה לסל".
  assert.equal(dialog.querySelectorAll("[data-jp-add]").length, 3);
  assert.equal(dialog.querySelector("[data-jp-toggle], .is-open"), null);
  // The promo pictures are asked for when the dialog opens.
  assert.equal(dialog.querySelectorAll('img[loading="lazy"]').length, 0);
  assert.equal($("[data-jp-note]").textContent, ""); // the confirmation says it all
  assert.deepEqual(log.locks, [true]);
});

test("it follows every add, also after the banner or a no thanks, until the shopper took it", async () => {
  const m = await mount();
  // From the banner and closed: the add still brings it.
  m.banner.click();
  await flush();
  m.$("[data-jp-close]").click();
  m.addToCart.click();
  await flush();
  await flush();
  assert.equal(m.dialog.hasAttribute("open"), true);
  assert.equal(m.$("[data-jp-confirm]").hidden, false);
  // "המשך בלי חבילה", then the same phone again: again.
  m.$("[data-jp-exit]").click();
  m.addToCart.click();
  await flush();
  await flush();
  assert.equal(m.dialog.hasAttribute("open"), true);
  // The cart now covers every need (the shopper bought accessories): the add goes on as always, to the drawer.
  m.$("[data-jp-exit]").click();
  const opens = m.log.events.filter((e) => e.name === "cart:open").length;
  m.window.__cart.state = { hasPack: false, missing: [] };
  m.addToCart.click();
  await flush();
  await flush();
  assert.equal(m.dialog.hasAttribute("open"), false);
  assert.equal(m.log.events.filter((e) => e.name === "cart:open").length, opens + 1);
  // The shopper took an accessory out (a change to the cart): only some needs covered, it shows again.
  m.window.__cart.state = { hasPack: false, missing: ["lens"] };
  m.window.document.dispatchEvent(new m.window.CustomEvent("cart:updated", { detail: { source: "change" } }));
  m.addToCart.click();
  await flush();
  await flush();
  assert.equal(m.dialog.hasAttribute("open"), true);
});

test("skipped when a pack of this phone is in the cart: known on the page, or told by the cart", async () => {
  const product = phone();
  const withPack = await mount({ html: renderPacks({ product, cart: { items: [{ product_id: 5, properties: { _joy_pack_of: String(product.id) } }] } }) });
  withPack.addToCart.click();
  await flush();
  assert.equal(withPack.dialog.hasAttribute("open"), false);
  assert.equal(withPack.log.adds[0].opts.open, true); // a plain add: the drawer opens as always
  assert.equal(withPack.log.states.length, 0);

  const told = await mount({ state: { hasPack: true, missing: ALL_NEEDS } });
  told.addToCart.click();
  await flush();
  await flush();
  assert.equal(told.dialog.hasAttribute("open"), false);
  assert.ok(told.host.hasAttribute("data-has-pack"));
  assert.equal(told.log.events.filter((e) => e.name === "cart:open").length, 1);
});

test("skipped with every need covered, the theme set to the cart page: on to it; an unreadable cart still offers", async () => {
  const page = await mount({ state: { hasPack: false, missing: [] }, cartType: "page" });
  page.addToCart.click();
  await flush();
  await flush();
  assert.equal(page.dialog.hasAttribute("open"), false);
  assert.deepEqual(page.log.assigns, ["/cart"]);

  const unknown = await mount({ stateFails: true });
  unknown.addToCart.click();
  await flush();
  await flush();
  assert.equal(unknown.dialog.hasAttribute("open"), true);
});

test("leaving after the add does what the add would have done: the drawer, or the cart page", async () => {
  const drawer = await mount();
  drawer.addToCart.click();
  await flush();
  await flush();
  drawer.$("[data-jp-exit]").click();
  assert.equal(drawer.dialog.hasAttribute("open"), false);
  assert.deepEqual(drawer.log.events.filter((e) => e.name === "cart:open").length, 1);
  assert.deepEqual(drawer.log.locks, [true, false]);

  // The theme set to the cart page after an add.
  const themePage = await mount({ cartType: "page" });
  themePage.addToCart.click();
  await flush();
  await flush();
  themePage.dialog.dispatchEvent(new themePage.window.MouseEvent("click", { bubbles: true })); // the backdrop
  assert.deepEqual(themePage.log.assigns, ["/cart"]);
});

test("adding a pack after the phone: the pack alone in one add, then the cart drawer", async () => {
  const { log, dialog, $, addToCart, card, host } = await mount({ cart: { items: [], total_price: 300800 } });
  addToCart.click();
  await flush();
  await flush();
  card("pure").querySelector("[data-jp-add]").click();
  await flush();
  await flush();
  assert.equal(log.adds.length, 2);
  const pack = log.adds[1];
  assert.deepEqual(pack.items.map((i) => i.id), ids("709347679305", "733045361378", "733045359566", "195950674200"));
  assert.equal(pack.opts.open, false);
  assert.deepEqual(pack.items[0].properties, {
    _rec_source: "joy_packs", _rec_anchor: "apple-iphone-17", _rec_pos: "2", _rec_slot: "pdp_packs",
    _joy_pack: "pure", _joy_pack_name: "Pure Pack", _joy_pack_of: String(phone().id), _joy_pack_size: "4",
  });
  // No success screen (owner, 18.12): the dialog closes and the cart drawer opens with the pack and its discount.
  assert.equal(dialog.hasAttribute("open"), false);
  assert.equal(log.events.filter((e) => e.name === "cart:open").length, 1);
  assert.ok(host.hasAttribute("data-has-pack"));
  assert.ok(log.events.some((e) => e.name === "announce" && e.detail === "Pure Pack נוסף לעגלה"));
});

test("from the banner before the phone is in the cart: the pack goes in alone, then the cart drawer", async () => {
  const { log, dialog, $, banner, card, window } = await mount();
  banner.click();
  await flush();
  assert.equal(dialog.hasAttribute("open"), true);
  assert.equal($("[data-jp-confirm]").hidden, true);
  assert.match($("[data-jp-note]").textContent, /לבד, את iPhone 17 מוסיפים בנפרד/);
  card("joy").querySelector("[data-jp-add]").click();
  await flush();
  await flush();
  assert.equal(log.adds.length, 1);
  // The pack alone, never the phone (owner, 18.12).
  assert.deepEqual(log.adds[0].items.map((i) => i.id), ids("7290120600782", "733045359078", "733045359566", "34780000000"));
  assert.equal(log.adds[0].opts.open, false);
  assert.equal(dialog.hasAttribute("open"), false);
  assert.equal(log.events.filter((e) => e.name === "cart:open").length, 1);
});

test("from the banner, a checkout or cart page only form: the pack still goes in alone", async () => {
  const { log, dialog, banner, card } = await mount({ checkoutOnly: true });
  banner.click();
  await flush();
  card("premium").querySelector("[data-jp-add]").click();
  await flush();
  await flush();
  assert.equal(log.adds[0].items.length, 4);
  assert.equal(dialog.hasAttribute("open"), false);
});

test("from the banner with the phone in the cart, sold out, or an unreadable cart: the pack alone", async () => {
  const product = phone();
  const inCart = await mount({ cart: { items: [{ product_id: product.id }], total_price: 0 } });
  inCart.banner.click();
  await flush();
  assert.equal(inCart.host.dataset.mode, "in_cart");
  inCart.card("pure").querySelector("[data-jp-add]").click();
  await flush();
  assert.deepEqual(inCart.log.adds[0].items.map((i) => i.id), ids("709347679305", "733045361378", "733045359566", "195950674200"));

  const noForm = await mount({ form: false });
  noForm.banner.click();
  await flush();
  assert.equal(noForm.host.dataset.mode, "solo");

  const offline = await mount({ cartFails: true });
  offline.banner.click();
  await flush();
  assert.equal(offline.host.dataset.mode, "in_cart"); // never risk a second phone
});

test("a failed add stays in the dialog with the message, whichever way it went", async () => {
  const solo = await mount({ form: false, addFails: "אפשר להזמין עד 2 יחידות מהפריט הזה" });
  solo.banner.click();
  await flush();
  const button = solo.card("pure").querySelector("[data-jp-add]");
  button.click();
  await flush();
  assert.equal(solo.dialog.hasAttribute("open"), true);
  assert.match(solo.$("[data-jp-error]").textContent, /עד 2 יחידות/);
  assert.equal(button.hasAttribute("aria-busy"), false);

  const riding = await mount({ addFails: "לא נשאר מלאי" });
  riding.banner.click();
  await flush();
  const rideButton = riding.card("joy").querySelector("[data-jp-add]");
  rideButton.click();
  await flush();
  await flush();
  assert.equal(riding.dialog.hasAttribute("open"), true);
  assert.match(riding.$("[data-jp-error]").textContent, /לא נשאר מלאי/);
  assert.equal(rideButton.hasAttribute("aria-busy"), false);
});

test("the promo pictures load once the page is idle, so the dialog opens with them in place", async () => {
  const { window, dialog } = await mount();
  const arts = () => [...dialog.querySelectorAll("img.jp-card__art, img.jp-card__logo")];
  assert.ok(arts().length >= 3);
  // jsdom's document is complete at once: the idle callback (or its timeout) runs soon after.
  await new Promise((r) => (window.requestIdleCallback ? window.requestIdleCallback(r) : setTimeout(r, 1600)));
  await new Promise((r) => setTimeout(r, 1600));
  assert.ok(arts().every((img) => img.getAttribute("loading") === "eager"));
});

// "קנייה עכשיו" on a phone that shows the packs: the dialog takes the place of the kit's buy now sheet.
const pressBuyNow = async (env) => {
  env.buyNow.click();
  for (let i = 0; i < 4; i++) await flush();
};

test("buy now with the packs: the phone added as buy now adds it, then the dialog with ״המשך לתשלום״ as its main way out", async () => {
  const env = await mount();
  await pressBuyNow(env);
  const { log, dialog, $ } = env;
  assert.deepEqual(log.adds[0].items.map((i) => i.id), [51]);
  assert.equal(log.adds[0].opts.open, false);
  assert.equal(log.states.length, 1);
  assert.equal(dialog.hasAttribute("open"), true);
  assert.equal($("[data-jp-confirm]").hidden, false);
  assert.match($("[data-jp-confirm]").textContent, /נוסף/);
  const exit = $("[data-jp-exit]");
  assert.equal(exit.textContent, "המשך לתשלום");
  assert.ok(exit.classList.contains("jp-dialog__exit--primary"));
  assert.deepEqual(log.assigns, []);
  assert.equal(log.events.filter((e) => e.name === "cart:open").length, 0);
  exit.click();
  assert.deepEqual(log.assigns, ["/checkout"]);
  assert.equal(log.events.filter((e) => e.name === "cart:open").length, 0);
});

test("buy now with the packs: ×, Escape and the backdrop go straight to checkout too", async () => {
  for (const leave of ["close", "escape", "backdrop"]) {
    const env = await mount();
    await pressBuyNow(env);
    if (leave === "close") env.$("[data-jp-close]").click();
    else if (leave === "backdrop") env.dialog.click();
    else env.dialog.close(); // Escape closes a modal <dialog>
    assert.deepEqual(env.log.assigns, ["/checkout"], leave);
  }
});

test("buy now with the packs: a pack goes in alone, then straight to checkout", async () => {
  const env = await mount({ cart: { items: [], total_price: 49800 } });
  await pressBuyNow(env);
  env.card("pure").querySelector("[data-jp-add]").click();
  await flush();
  await flush();
  const { log, dialog, $ } = env;
  assert.equal(log.adds.length, 2);
  assert.ok(log.adds[1].items.every((i) => i.properties._joy_pack === "pure"));
  assert.equal(log.adds[1].opts.open, false);
  // Straight on to checkout after the pack.
  assert.equal(dialog.hasAttribute("open"), false);
  assert.deepEqual(log.assigns, ["/checkout"]);
});

test("buy now with the packs, the same skip rules: a pack in the cart or every need covered goes straight to checkout", async () => {
  const told = await mount({ state: { hasPack: true, missing: ALL_NEEDS } });
  await pressBuyNow(told);
  assert.equal(told.dialog.hasAttribute("open"), false);
  assert.deepEqual(told.log.assigns, ["/checkout"]);

  const covered = await mount({ state: { hasPack: false, missing: [] } });
  await pressBuyNow(covered);
  assert.equal(covered.dialog.hasAttribute("open"), false);
  assert.deepEqual(covered.log.assigns, ["/checkout"]);

  // Known on the page (a pack of this phone in the cart when it was rendered): no dialog, not even asked.
  const product = phone();
  const known = await mount({ html: renderPacks({ product, cart: { items: [{ product_id: 5, properties: { _joy_pack: "joy", _joy_pack_of: String(product.id) } }] } }) });
  await pressBuyNow(known);
  assert.equal(known.dialog.hasAttribute("open"), false);
  assert.equal(known.log.states.length, 0);
  assert.deepEqual(known.log.assigns, ["/checkout"]);
});

test("after a buy now, the banner and the add to cart get their own way out back", async () => {
  const env = await mount();
  await pressBuyNow(env);
  // Leaving goes to checkout; the page here stays (the navigation is recorded), so open it again from the banner:
  // nothing was added there, so its way out is "סגירה" (B11), not the checkout button.
  env.$("[data-jp-exit]").click();
  env.banner.click();
  await flush();
  assert.equal(env.$("[data-jp-exit]").textContent, "סגירה");
  assert.equal(env.$("[data-jp-exit]").classList.contains("jp-dialog__exit--primary"), false);
  env.dialog.close();
  assert.deepEqual(env.log.assigns, ["/checkout"]);
  // And after an add to cart: "המשך בלי חבילה", quiet.
  env.addToCart.click();
  await flush();
  await flush();
  assert.equal(env.$("[data-jp-exit]").textContent, "המשך בלי חבילה");
  assert.equal(env.$("[data-jp-exit]").classList.contains("jp-dialog__exit--primary"), false);
});

test("a phone without packs keeps the kit's buy now sheet and its test arm, then checkout", async () => {
  const html = renderPacks({ settings: { packs_enabled: false } });
  assert.equal(html.trim(), "");
  const sheet = await mount({ html, buyNowSheet: { extras: [{ id: 777, quantity: 1, properties: {} }], deviceProps: { _rec_exp: "buynow_sheet:sheet" } } });
  await pressBuyNow(sheet);
  assert.ok(sheet.log.events.some((e) => e.name === "buynow sheet"));
  assert.deepEqual(sheet.log.adds[0].items.map((i) => i.id), [51, 777]);
  assert.equal(sheet.log.adds[0].items[0].properties._rec_exp, "buynow_sheet:sheet");
  assert.equal(sheet.log.states.length, 0);
  assert.deepEqual(sheet.log.assigns, ["/checkout"]);

  const control = await mount({ html, buyNowSheet: { extras: [], deviceProps: { _rec_exp: "buynow_sheet:control" } } });
  await pressBuyNow(control);
  assert.equal(control.log.adds[0].items[0].properties._rec_exp, "buynow_sheet:control");
  assert.deepEqual(control.log.assigns, ["/checkout"]);
});

test("while the VAT consent makes buy now act as add to cart, it is an add to cart: the dialog follows", async () => {
  const consent = await mount({ cartConsent: true });
  consent.buyNow.click();
  await flush();
  await flush();
  assert.equal(consent.dialog.hasAttribute("open"), true);
  assert.deepEqual(consent.log.assigns, []);
});

// The cart's row (snippets/cart-upsell with the packs on): <joy-packs-offer>, assets/cart-upsell.js.
const pilotPhone = () => phone({ model: "iPhone 17" });
const offerHtml = (product, context = "drawer") => {
  const slot = context === "page" ? "cart" : "drawer";
  return render("snippets/joy-packs.liquid", { product, place: "cart", slot, cart: { items: [] }, settings: { packs_enabled: true } });
};
const popupHtml = (product) =>
  render("sections/joy-packs-popup.liquid", { product, cart: { items: [] }, images: {}, routes: { cart_url: "/cart" }, settings: { packs_enabled: true } });

async function mountCart({ onPhonePage = false, popupFails = false } = {}) {
  const product = pilotPhone();
  const env = await mount({ html: onPhonePage ? renderPacks({ product }) : "", form: onPhonePage, popup: popupHtml(product), popupFails });
  await env.load("assets/cart-upsell.js");
  const drawer = env.window.document.createElement("div");
  drawer.id = "cart-drawer";
  drawer.innerHTML = offerHtml(product);
  env.window.document.body.append(drawer);
  const offer = drawer.querySelector("joy-packs-offer");
  offer.dataset.script = env.packsUrl;
  const link = offer.querySelector("[data-jp-offer-open]");
  const press = async () => {
    link.dispatchEvent(new env.window.MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
    for (let i = 0; i < 6; i++) await flush();
  };
  return { ...env, product, offer, link, press };
}

test("the cart's row off the phone's page: the dialog from the popup section, at the end of <body>, the pack alone with the cart's slot", async () => {
  const { window, log, link, press, product } = await mountCart();
  await press();
  assert.equal(log.popups.length, 1);
  assert.match(log.popups[0], /\/products\/apple-iphone-17\?sections=joy-packs-popup/);
  const floating = window.document.querySelector("joy-packs[data-floating]");
  assert.ok(floating, "the dialog is put at the end of <body>");
  assert.equal(floating.parentElement, window.document.body);
  const dialog = floating.querySelector("dialog");
  assert.ok(dialog.hasAttribute("open"));
  assert.equal(dialog.querySelector("[data-jp-confirm]").hidden, true);
  assert.match(dialog.querySelector("[data-jp-note]").textContent, /כבר בעגלה/);
  assert.equal(link.hasAttribute("aria-busy"), false);
  dialog.querySelector('[data-jp-pack="pure"] [data-jp-add]').click();
  await flush();
  await flush();
  assert.equal(log.adds.length, 1);
  const { items, opts } = log.adds[0];
  assert.equal(opts.open, false);
  for (const item of items) {
    assert.equal(item.properties._rec_source, "joy_packs");
    assert.equal(item.properties._rec_slot, "drawer_packs");
    assert.equal(item.properties._rec_anchor, product.handle);
    assert.equal(item.properties._joy_pack_of, String(product.id));
  }
  assert.equal(dialog.hasAttribute("open"), false); // closed, the drawer shows the pack
  // The same dialog the next time: no second request.
  await press();
  assert.equal(log.popups.length, 1);
  assert.equal(window.document.querySelectorAll("joy-packs").length, 1);
  assert.ok(dialog.hasAttribute("open"));
  assert.deepEqual(log.assigns, []);
});

test("the cart's row on the phone's own page opens the page's dialog; the banner afterwards adds with pdp_packs again", async () => {
  const { window, log, host, dialog, press, banner } = await mountCart({ onPhonePage: true });
  await press();
  assert.equal(log.popups.length, 0);
  assert.ok(dialog.hasAttribute("open"));
  assert.equal(window.document.querySelectorAll("joy-packs").length, 1);
  assert.equal(host.querySelector("[data-rec-slot]").dataset.recSlot, "drawer_packs");
  dialog.close();
  banner.click();
  await flush();
  assert.equal(host.querySelector("[data-rec-slot]").dataset.recSlot, "pdp_packs");
});

test("the cart's row goes to the phone's page (#joy-packs) when the dialog cannot be fetched", async () => {
  const { log, press, product } = await mountCart({ popupFails: true });
  await press();
  assert.deepEqual(log.assigns, [`https://joy.test${product.url}#joy-packs`]);
});

// --- Flow fixes (flow audit, 19.12.2026) ----------------------------------------------------------------------------

const deferred = () => {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
};
const settle = async (n = 6) => { for (let i = 0; i < n; i++) await flush(); };

test("speed: the dialog opens at the press with ״מוסיף…״, the state is read alongside the add, then ״✓ … נוסף לעגלה״", async () => {
  const m = await mount();
  const add = deferred();
  m.window.__cart.addDelay = add.promise;
  m.addToCart.click();
  // Before the add answered: open, adding, and the cart's state already asked for.
  assert.equal(m.dialog.hasAttribute("open"), true);
  assert.equal(m.dialog.dataset.phase, "adding");
  assert.match(m.$("[data-jp-confirm]").textContent, /מוסיף את iPhone 17 לעגלה…/);
  assert.ok(m.$("[data-jp-confirm]").classList.contains("is-adding"));
  await flush();
  assert.equal(m.log.states.length, 1, "read with the add, not after it");
  assert.equal(m.log.adds.length, 1);
  add.resolve();
  await settle();
  assert.equal(m.dialog.dataset.phase, "added");
  assert.match(m.$("[data-jp-confirm]").textContent, /iPhone 17 נוסף לעגלה/);
  assert.equal(m.$("[data-jp-confirm]").classList.contains("is-adding"), false);
  assert.equal(m.log.events.filter((e) => e.name === "cart:open").length, 0, "the drawer waits for the dialog");
});

test("speed: the shopper already took it (told by the cart after the dialog opened): it closes and the add goes on as without it", async () => {
  const drawer = await mount({ state: { hasPack: true, missing: ALL_NEEDS } });
  drawer.addToCart.click();
  assert.equal(drawer.dialog.hasAttribute("open"), true);
  await settle();
  assert.equal(drawer.dialog.hasAttribute("open"), false);
  assert.equal(drawer.log.events.filter((e) => e.name === "cart:open").length, 1);
  assert.deepEqual(drawer.log.assigns, []);
  // Not offered in the cart for that: nothing was turned down.
  assert.equal(drawer.mod.dismissedPacks().has(String(phone().id)), false);

  // "קנייה עכשיו": on to checkout, over the dialog's own history entry.
  const page = await mount({ state: { hasPack: false, missing: [] } });
  page.buyNow.click();
  assert.equal(page.dialog.hasAttribute("open"), true);
  await settle();
  assert.equal(page.dialog.hasAttribute("open"), false);
  assert.deepEqual(page.log.assigns, ["/checkout"]);
  assert.deepEqual(page.log.replaces, ["/checkout"]);
});

test("speed: known before the press (printed with the page): no dialog at all, a plain add", async () => {
  const product = phone();
  const lines = ["7290120600782", "733045359078", "733045359566", "34780000000"].map((b) => {
    const v = require("./joy-packs-harness.cjs").fixture().variants.find((x) => x.barcode === b);
    return { variant_id: v.id, product_id: require("./joy-packs-harness.cjs").productIdOf(v), product: { title: "x", type: "אחר", tags: [] }, properties: {} };
  });
  const m = await mount({ html: renderPacks({ product, cart: { items: lines } }) });
  assert.ok(m.host.hasAttribute("data-covered"));
  m.addToCart.click();
  await settle();
  assert.equal(m.dialog.hasAttribute("open"), false);
  assert.equal(m.log.adds[0].opts.open, true);
  assert.equal(m.log.states.length, 0);
  // A change to the cart: no longer known, read again a moment later.
  m.window.document.dispatchEvent(new m.window.CustomEvent("cart:updated", { detail: { source: "change" } }));
  assert.equal(m.host.hasAttribute("data-covered"), false);
  await new Promise((r) => setTimeout(r, 450));
  assert.equal(m.log.states.length, 1);
});

test("speed: a failed add shows its reason in the dialog, no packs and no fake success; closing it goes nowhere", async () => {
  const m = await mount({ addFails: "לא נשאר מספיק מלאי" });
  m.addToCart.click();
  assert.equal(m.dialog.hasAttribute("open"), true);
  await settle();
  assert.equal(m.dialog.hasAttribute("open"), true);
  assert.equal(m.dialog.dataset.phase, "failed");
  assert.match(m.$("[data-jp-confirm]").textContent, /לא נשאר מספיק מלאי/);
  assert.doesNotMatch(m.$("[data-jp-confirm]").textContent, /נוסף לעגלה/);
  assert.equal(m.$(".jp-dialog__cards").hidden, true);
  assert.equal(m.$("[data-jp-exit]").textContent, "סגירה");
  assert.match(m.window.document.querySelector("[data-form-error]").textContent, /לא נשאר מספיק מלאי/);
  m.$("[data-jp-exit]").click();
  assert.equal(m.dialog.hasAttribute("open"), false);
  assert.equal(m.log.events.filter((e) => e.name === "cart:open").length, 0);
  assert.deepEqual(m.log.assigns, []);
  assert.equal(m.mod.dismissedPacks().has(String(phone().id)), false);
  // The next add starts clean.
  m.window.__cart.addFails = null;
  m.addToCart.click();
  await settle();
  assert.equal(m.dialog.dataset.phase, "added");
  assert.equal(m.$(".jp-dialog__cards").hidden, false);
  assert.equal(m.$("[data-jp-exit]").textContent, "המשך בלי חבילה");
});

test("speed: left while the add is on its way: the drawer (or checkout) once the add is in, never before", async () => {
  const m = await mount();
  const add = deferred();
  m.window.__cart.addDelay = add.promise;
  m.buyNow.click();
  assert.equal(m.$("[data-jp-exit]").textContent, "המשך לתשלום");
  m.$("[data-jp-close]").click();
  assert.equal(m.dialog.hasAttribute("open"), false);
  assert.deepEqual(m.log.assigns, [], "no navigation while the add is on its way");
  add.resolve();
  await settle();
  assert.deepEqual(m.log.assigns, ["/checkout"]);
});

test("speed: a pack pressed while the phone's add is on its way waits for it, then goes in", async () => {
  const m = await mount();
  const add = deferred();
  m.window.__cart.addDelay = add.promise;
  m.addToCart.click();
  m.card("pure").querySelector("[data-jp-add]").click();
  await flush();
  assert.equal(m.log.adds.length, 1, "the pack waits for the phone");
  m.window.__cart.addDelay = null;
  add.resolve();
  await settle();
  assert.equal(m.log.adds.length, 2);
  assert.equal(m.dialog.hasAttribute("open"), false);
});

test("B1: another pack of the same phone in the cart is replaced, in the same add; the same pack again adds nothing", async () => {
  const product = phone();
  const of = String(product.id);
  const joyLines = ["7290120600782", "733045359078", "733045359566", "34780000000"].map((b, i) => ({
    key: `joy-${i}`, product_id: 1000 + i, properties: { _joy_pack: "joy", _joy_pack_name: "Joy Pack", _joy_pack_of: of },
  }));
  const otherPhone = { key: "other-0", product_id: 7, properties: { _joy_pack: "joy", _joy_pack_of: "999" } };
  const m = await mount({ cart: { items: [...joyLines, otherPhone], total_price: 0 } });
  m.banner.click();
  await flush();
  m.card("pure").querySelector("[data-jp-add]").click();
  await settle();
  assert.equal(m.log.adds.length, 1, "one add");
  assert.deepEqual(m.log.updates, [["joy-0", "joy-1", "joy-2", "joy-3"]], "the old pack's lines out in one update; another phone's pack stays");
  assert.ok(m.log.events.some((e) => e.name === "announce" && e.detail === "החבילה הוחלפה ל-Pure Pack"));
  assert.equal(m.dialog.hasAttribute("open"), false);

  // The same pack again: its discount is once per order, so nothing goes in; a note, and the cart opens as usual.
  const again = await mount({ cart: { items: [...joyLines], total_price: 0 } });
  again.banner.click();
  await flush();
  again.card("joy").querySelector("[data-jp-add]").click();
  await settle();
  assert.deepEqual(again.log.skips, [4]);
  assert.deepEqual(again.log.updates, []);
  assert.equal(again.window.__cart.cart.items.length, 4);
  assert.ok(again.log.events.some((e) => e.name === "announce" && e.detail === "החבילה כבר בעגלה"));
  assert.equal(again.log.events.filter((e) => e.name === "cart:open").length, 1);
  assert.equal(again.dialog.hasAttribute("open"), false);

  assert.deepEqual(m.mod.packPlan({ items: joyLines }, { key: "pure", of }), { skip: false, remove: ["joy-0", "joy-1", "joy-2", "joy-3"] });
  assert.deepEqual(m.mod.packPlan({ items: joyLines }, { key: "joy", of }), { skip: true, remove: [] });
  assert.deepEqual(m.mod.packPlan({ items: joyLines }, { key: "joy", of: "999" }), { skip: false, remove: [] });
  assert.deepEqual(m.mod.packPlan(null, { key: "joy", of }), { skip: false, remove: [] });
  assert.deepEqual(m.mod.otherPackLines({ items: [{ key: "a", properties: {} }] }, { key: "joy", of }), []);
});

test("B1: every way a pack is added goes through the same replace (after the add, and the cart's row)", async () => {
  const after = await mount();
  after.addToCart.click();
  await settle();
  after.card("joy").querySelector("[data-jp-add]").click();
  await settle();
  assert.equal(typeof after.log.adds[1].opts.plan, "function");

  const row = await mountCart();
  await row.press();
  row.window.document.querySelector('joy-packs[data-floating] [data-jp-pack="pure"] [data-jp-add]').click();
  await settle();
  assert.equal(typeof row.log.adds[0].opts.plan, "function");
});

test("B4: a pack picked on the cart page re-renders the page in place, with no drawer on top", async () => {
  const env = await mountCart();
  const pageCart = env.window.document.createElement("cart-items");
  pageCart.innerHTML = '<h1 data-cart-focus tabindex="-1">העגלה</h1>';
  env.window.document.body.append(pageCart);
  await env.press();
  env.window.document.querySelector('joy-packs[data-floating] [data-jp-pack="pure"] [data-jp-add]').click();
  await settle();
  assert.equal(env.log.adds.length, 1);
  assert.equal(env.log.events.filter((e) => e.name === "cart:open").length, 0);
  assert.deepEqual(env.log.assigns, []);
  assert.equal(env.window.document.activeElement, pageCart.querySelector("[data-cart-focus]"));
});

test("dismissal: ״המשך בלי חבילה״ after the add hides the cart's packs row for that phone this visit; the banner stays", async () => {
  const env = await mountCart({ onPhonePage: true });
  env.window.sessionStorage.clear();
  env.addToCart.click();
  await settle();
  env.$("[data-jp-exit]").click();
  assert.deepEqual(JSON.parse(env.window.sessionStorage.getItem("joy:packs-dismissed")), [String(env.product.id)]);
  // The row already on screen goes at once, and a row the cart renders later never shows.
  const wrap = (el) => el.closest(".cu--packs") || el;
  assert.equal(wrap(env.offer).hidden, true);
  const again = env.window.document.createElement("div");
  again.innerHTML = `<div class="cu cu--packs">${offerHtml(env.product)}</div>`;
  env.window.document.body.append(again);
  assert.equal(again.querySelector(".cu--packs").hidden, true);
  // Another phone's row is not touched.
  assert.equal(env.mod.dismissedPacks().has("123"), false);
  // The banner on the phone's page still opens the packs.
  env.banner.click();
  await flush();
  assert.equal(env.dialog.hasAttribute("open"), true);
});

test("dismissal: closing the banner's dialog is not a no thanks", async () => {
  const m = await mount();
  m.window.sessionStorage.clear();
  m.banner.click();
  await flush();
  m.$("[data-jp-exit]").click();
  assert.equal(m.window.sessionStorage.getItem("joy:packs-dismissed"), null);
});

test("B11: from the banner the way out reads ״סגירה״; after an add ״המשך בלי חבילה״", async () => {
  const m = await mount();
  m.banner.click();
  await flush();
  assert.equal(m.$("[data-jp-exit]").textContent, "סגירה");
  m.$("[data-jp-exit]").click();
  m.addToCart.click();
  await settle();
  assert.equal(m.$("[data-jp-exit]").textContent, "המשך בלי חבילה");
});

test("Back closes the dialog (its own history entry), and a normal close steps back over that entry", async () => {
  const m = await mount();
  let backs = 0;
  m.window.history.back = () => { backs++; };
  m.banner.click();
  await flush();
  assert.equal(m.window.history.state?.joyPacks, true);
  m.window.dispatchEvent(new m.window.PopStateEvent("popstate", { state: null }));
  assert.equal(m.dialog.hasAttribute("open"), false);
  assert.equal(backs, 0, "Back already took the entry");

  m.banner.click();
  await flush();
  m.$("[data-jp-close]").click();
  assert.equal(backs, 1);

  // After the add, Back is a way out like ×: the drawer.
  m.addToCart.click();
  await settle();
  m.window.dispatchEvent(new m.window.PopStateEvent("popstate", { state: null }));
  assert.equal(m.dialog.hasAttribute("open"), false);
  assert.equal(m.log.events.filter((e) => e.name === "cart:open").length, 1);
});

test("a pack's items are handed to the cart's add checks as the shopper reaches for its button (Eilat's hardware flags)", async () => {
  const m = await mount();
  m.banner.click();
  await flush();
  assert.deepEqual(m.log.prepared, [], "nothing asked for on open");
  const button = m.card("pure").querySelector("[data-jp-add]");
  button.dispatchEvent(new m.window.Event("pointerover", { bubbles: true }));
  button.dispatchEvent(new m.window.Event("pointerdown", { bubbles: true }));
  assert.deepEqual(m.log.prepared, [4], "once a card");
  m.card("joy").querySelector("[data-jp-add]").dispatchEvent(new m.window.FocusEvent("focusin", { bubbles: true }));
  assert.deepEqual(m.log.prepared, [4, 4]);
});
