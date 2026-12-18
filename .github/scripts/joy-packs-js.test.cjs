// "חבילות אביזרים" in the browser: assets/joy-packs.js with the real assets/product.js, on markup rendered from
// snippets/joy-packs. The cart payload, opening after the phone's add (once per phone and session) and from the banner,
// the rows on a phone, both ways of adding, the success view and the way out. jsdom (CI installs it: npm install
// --no-save jsdom@24).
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
  const log = { locks: [], adds: [], events: [], assigns: [], fetches: 0, states: [], popups: [] };
  window.HTMLDialogElement.prototype.showModal = function showModal() { this.setAttribute("open", ""); };
  window.HTMLDialogElement.prototype.close = function close() {
    if (!this.hasAttribute("open")) return;
    this.removeAttribute("open");
    this.dispatchEvent(new window.Event("close"));
  };
  window.theme = { cartType, cartConsent };
  window.__log = log;
  window.__cart = { cart, cartFails, addFails, state };
  Object.assign(globalThis, {
    window, document: window.document, HTMLElement: window.HTMLElement, customElements: window.customElements,
    CustomEvent: window.CustomEvent, FormData: window.FormData, sessionStorage: window.sessionStorage, CSS: { supports: () => true },
    IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} },
    location: { origin: "https://joy.test", pathname: "/products/apple-iphone-17", assign: (url) => log.assigns.push(url) },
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
  const cartModule = asModule(`export const addItems = async (items, opts) => {
    window.__log.adds.push({ items, opts });
    if (window.__cart.addFails) throw new Error(window.__cart.addFails);
    if (opts?.open !== false) window.__log.events.push({ name: 'cart:open (by add)' });
    return { items };
  };`);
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
    { id: 5, quantity: 2, properties: { _rec_source: "joy_packs", _joy_pack: "pure", _joy_pack_name: "Pure Pack", _joy_pack_of: "9" } },
    { id: 6, quantity: 1, properties: { _rec_source: "joy_packs", _joy_pack: "pure", _joy_pack_name: "Pure Pack", _joy_pack_of: "9" } },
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

test("after the phone's add: the dialog follows with the confirmation, nothing chosen, Pure's row open", async () => {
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
  assert.ok(card("pure").classList.contains("is-open"));
  assert.equal(card("pure").querySelector("[data-jp-toggle]").getAttribute("aria-expanded"), "true");
  assert.equal(card("joy").querySelector("[data-jp-toggle]").getAttribute("aria-expanded"), "false");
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
  // Only some needs covered: it shows.
  m.window.__cart.state = { hasPack: false, missing: ["lens"] };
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

test("adding a pack after the phone: the pack alone in one add, then the success view with the cart's total", async () => {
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
    _joy_pack: "pure", _joy_pack_name: "Pure Pack", _joy_pack_of: String(phone().id),
  });
  assert.equal(dialog.dataset.view, "success");
  assert.equal($("[data-jp-success]").hidden, false);
  assert.equal($(".jp-dialog__body").hidden, true);
  assert.equal($("[data-jp-success-title]").textContent, "Pure Pack נוסף לעגלה");
  assert.equal($("[data-jp-total]").hidden, false);
  assert.equal($("[data-jp-total-amount]").textContent, "3,008 ₪");
  assert.ok(host.hasAttribute("data-has-pack"));
  assert.ok(log.events.some((e) => e.name === "announce" && e.detail === "Pure Pack נוסף לעגלה"));
  // "המשך קנייה" closes; no drawer after a pack (the shopper chose to stay), no second dialog.
  $("[data-jp-continue]").click();
  assert.equal(dialog.hasAttribute("open"), false);
  assert.equal(log.events.filter((e) => e.name === "cart:open").length, 0);
});

test("from the banner before the phone is in the cart: the pack rides with the phone's own add, then success", async () => {
  const { log, dialog, $, banner, card, window } = await mount();
  banner.click();
  await flush();
  assert.equal(dialog.hasAttribute("open"), true);
  assert.equal($("[data-jp-confirm]").hidden, true);
  assert.match($("[data-jp-note]").textContent, /יחד עם iPhone 17/);
  card("joy").querySelector("[data-jp-add]").click();
  await flush();
  await flush();
  assert.equal(log.adds.length, 1);
  assert.deepEqual(log.adds[0].items.map((i) => i.id), [51, ...ids("7290120600782", "733045359078", "733045359566", "34780000000")]);
  assert.equal(log.adds[0].opts.open, false);
  assert.equal(dialog.dataset.view, "success");
  assert.equal($("[data-jp-success-title]").textContent, "Joy Pack נוסף לעגלה");
  // Closing from the banner just closes, back to the banner.
  $("[data-jp-continue]").click();
  assert.equal(log.events.filter((e) => e.name === "cart:open").length, 0);
});

test("from the banner, a buy now only form: the pack rides along with the phone and the page stays for the success view", async () => {
  const { log, dialog, banner, card } = await mount({ checkoutOnly: true });
  banner.click();
  await flush();
  card("premium").querySelector("[data-jp-add]").click();
  await flush();
  await flush();
  assert.equal(log.adds[0].items.length, 5);
  assert.deepEqual(log.assigns, []);
  assert.equal(dialog.dataset.view, "success");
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
  assert.equal(solo.dialog.dataset.view, "packs");
  assert.match(solo.$("[data-jp-error]").textContent, /עד 2 יחידות/);
  assert.equal(button.hasAttribute("aria-busy"), false);

  const riding = await mount({ addFails: "לא נשאר מלאי" });
  riding.banner.click();
  await flush();
  const rideButton = riding.card("joy").querySelector("[data-jp-add]");
  rideButton.click();
  await flush();
  await flush();
  assert.equal(riding.dialog.dataset.view, "packs");
  assert.match(riding.$("[data-jp-error]").textContent, /לא נשאר מלאי/);
  assert.equal(rideButton.hasAttribute("aria-busy"), false);
});

test("on a phone a tap opens one row and closes the others", async () => {
  const { banner, card } = await mount();
  banner.click();
  card("joy").querySelector("[data-jp-toggle]").click();
  assert.ok(card("joy").classList.contains("is-open"));
  assert.equal(card("pure").classList.contains("is-open"), false);
  card("joy").querySelector("[data-jp-toggle]").click();
  assert.equal(card("joy").classList.contains("is-open"), false);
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

test("buy now with the packs: a pack goes in alone, then the success view's main action is ״לתשלום״, and closing it pays too", async () => {
  const env = await mount({ cart: { items: [], total_price: 49800 } });
  await pressBuyNow(env);
  env.card("pure").querySelector("[data-jp-add]").click();
  await flush();
  await flush();
  const { log, dialog, $ } = env;
  assert.equal(log.adds.length, 2);
  assert.ok(log.adds[1].items.every((i) => i.properties._joy_pack === "pure"));
  assert.equal(log.adds[1].opts.open, false);
  assert.equal(dialog.dataset.view, "success");
  const pay = $("[data-jp-to-cart]");
  assert.equal(pay.textContent, "לתשלום");
  assert.equal(pay.getAttribute("href"), "/checkout");
  assert.ok(pay.classList.contains("button--accent"));
  assert.equal($("[data-jp-continue]").hidden, true);
  assert.deepEqual(log.assigns, []);
  dialog.close();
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

  // Known on the page (a pack of this phone in the cart when it was rendered): not even asked.
  const known = await mount();
  known.host.setAttribute("data-has-pack", "");
  await pressBuyNow(known);
  assert.equal(known.log.states.length, 0);
  assert.deepEqual(known.log.assigns, ["/checkout"]);
});

test("after a buy now, the banner and the add to cart get their own way out back", async () => {
  const env = await mount();
  await pressBuyNow(env);
  // Leaving goes to checkout; the page here stays (location.assign is recorded), so open it again from the banner.
  env.$("[data-jp-exit]").click();
  env.banner.click();
  await flush();
  assert.equal(env.$("[data-jp-exit]").textContent, "המשך בלי חבילה");
  assert.equal(env.$("[data-jp-exit]").classList.contains("jp-dialog__exit--primary"), false);
  assert.equal(env.$("[data-jp-to-cart]").textContent, "לעגלה");
  assert.equal(env.$("[data-jp-to-cart]").getAttribute("href"), "/cart");
  assert.equal(env.$("[data-jp-continue]").hidden, false);
  env.dialog.close();
  assert.deepEqual(env.log.assigns, ["/checkout"]);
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
  assert.equal(dialog.dataset.view, "success");
  // The same dialog the next time: no second request.
  dialog.close();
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
