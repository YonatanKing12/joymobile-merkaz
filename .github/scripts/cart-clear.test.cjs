// "ריקון העגלה" (snippets/cart-clear, <cart-clear> and clearCart() in assets/cart.js): the markup rendered with liquidjs
// over the theme's own snippet, then the real assets/cart.js in jsdom (CI installs both: npm install --no-save
// liquidjs@10 jsdom@24): the quiet button, one tap (no confirm step, owner 19.12.2026), /cart/clear.js with the cart
// sections, the re-render of the drawer and the header count, and the focus on the empty cart.
const test = require("node:test");
const assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");
const { render, read } = require("./upsell-kit-harness.cjs");
require("./joy-packs-harness.cjs"); // {% stylesheet %} and {% schema %} print nothing

const asModule = (source) => "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const flush = () => new Promise((r) => setTimeout(r, 0));
const snippet = (context = "drawer") => render("snippets/cart-clear.liquid", { context });

test("the markup: one real button with its label and icon, no confirm step, the copy from the locale", () => {
  const html = snippet();
  assert.match(html, /<button type="button" class="cart-clear__button" aria-label="ריקון העגלה: הסרת כל המוצרים" data-cart-clear>/);
  assert.match(html, /data-icon="trash"/);
  assert.match(html, /<span>ריקון העגלה<\/span>/);
  assert.match(html, /data-done="העגלה רוקנה"/);
  assert.match(html, /<p class="cart-clear__error form-message form-message--error" role="alert" data-cart-clear-error hidden><\/p>/);
  assert.doesNotMatch(html, /להסיר את כל המוצרים|כן, לרוקן|data-cart-clear-confirm|aria-expanded/);
  // Never a primary action: no button classes on it.
  assert.doesNotMatch(html.match(/<button[^>]*data-cart-clear>/)[0], /button--|class="button/);
  assert.match(snippet("page"), /cart-clear--page/);
  // Customer text has no dashes.
  assert.doesNotMatch(html.replace(/<[^>]+>/g, " "), /[-–—־]/);
});

test("the drawer (in its title row, after the close button) and the cart page print it only with two lines or more", () => {
  for (const file of ["sections/cart-drawer.liquid", "sections/main-cart.liquid"]) {
    const source = read(file);
    const at = source.indexOf("render 'cart-clear'");
    assert.ok(at > 0, file);
    const before = source.slice(0, at);
    assert.match(before.slice(before.lastIndexOf("{%- if")), /^\{%- if cart\.items\.size >= 2 -%\}/, file);
    assert.match(source, /component-cart-clear\.css/, file);
  }
  // In the drawer's title row, after the close button: opening the drawer focuses close, never the clear button.
  const drawer = read("sections/cart-drawer.liquid");
  const header = drawer.slice(drawer.indexOf('<div class="drawer__header">'), drawer.indexOf("</div>", drawer.indexOf('<div class="drawer__header">')));
  assert.ok(header.indexOf("drawer__close") > 0 && header.indexOf("render 'cart-clear'") > header.indexOf("drawer__close"));
});

const EMPTY_DRAWER = `<cart-drawer id="CartDrawer" class="drawer cart-drawer is-empty" data-section-id="cart-drawer">
  <div class="drawer__panel" role="dialog" tabindex="-1">
    <div class="drawer__header"><h2 class="drawer__title">עגלת הקניות</h2><button class="drawer__close" type="button" data-close>×</button></div>
    <p class="visually-hidden" data-a11y-live role="status" aria-live="polite"></p>
    <div class="drawer__body cart-drawer__empty"><p>העגלה שלכם ריקה</p><button class="button cart-drawer__empty-button" type="button" data-close>המשך בקניות</button></div>
  </div>
</cart-drawer>`;

async function mount({ clearFails = null } = {}) {
  const drawer = `<cart-drawer id="CartDrawer" class="drawer cart-drawer" data-section-id="cart-drawer">
    <div class="drawer__panel" role="dialog" tabindex="-1">
      <div class="drawer__header"><h2 class="drawer__title">עגלת הקניות (3 מוצרים)</h2><button class="drawer__close" type="button" data-close>×</button>${snippet()}</div>
      <p class="visually-hidden" data-a11y-live role="status" aria-live="polite"></p>
      <cart-items class="drawer__body"><ul><li data-key="a:1">א</li><li data-key="b:2">ב</li></ul></cart-items>
    </div>
  </cart-drawer>`;
  const dom = new JSDOM(`<!doctype html><html dir="rtl"><body><header><cart-count data-count="3">3</cart-count></header>${drawer}</body></html>`, {
    url: "https://joy.test/products/apple-iphone-17", pretendToBeVisual: true,
  });
  const { window } = dom;
  const log = { posts: [], events: [], announced: [] };
  window.__log = log;
  window.__fail = clearFails;
  window.__sections = {
    "cart-count": '<cart-count data-count="0"></cart-count>',
    "cart-drawer": EMPTY_DRAWER,
  };
  Object.assign(globalThis, {
    window, document: window.document, HTMLElement: window.HTMLElement, customElements: window.customElements,
    CustomEvent: window.CustomEvent, CSS: { escape: (s) => s },
    location: { origin: "https://joy.test", pathname: "/products/apple-iphone-17", assign: () => {} },
  });
  const theme = asModule(`
    export const routes = { root: '/', cart: '/cart', cart_add: '/cart/add', cart_change: '/cart/change', cart_update: '/cart/update', cart_clear: '/cart/clear' };
    export const define = (n, c) => customElements.get(n) || customElements.define(n, c);
    export const emit = (name, detail) => { window.__log.events.push({ name, detail }); document.dispatchEvent(new CustomEvent(name, { detail })); };
    export const on = (name, fn) => { document.addEventListener(name, fn); return () => document.removeEventListener(name, fn); };
    export const announce = (m) => window.__log.announced.push(m);
    export const t = (k) => k;
    export const fetchJSON = async () => ({ items: [] });
    export const fetchSections = async () => ({});
    export const postJSON = async (url, body) => {
      window.__log.posts.push({ url, body });
      if (window.__fail) throw new Error(window.__fail);
      return { items: [], item_count: 0, sections: window.__sections };
    };
    export const parseHTML = (markup) => new DOMParser().parseFromString(markup, 'text/html');
    export const replaceContent = (target, source) => { target.replaceChildren(...[...source.childNodes].map((n) => document.importNode(n, true))); return false; };
    export const sectionIdOf = (el) => el?.dataset?.sectionId || el?.closest?.('[data-section-id]')?.dataset.sectionId;
    export class DialogElement extends HTMLElement {
      connectedCallback() {} disconnectedCallback() {}
      get isOpen() { return true; }
      open() {} close() {}
    }
    //${Math.random()}
  `);
  globalThis.DOMParser = window.DOMParser;
  const guard = asModule("export const guardHardwareCart = async () => {}; export const prefetchHardware = () => {};");
  const rec = asModule("export const recAdded = () => {};");
  await import(asModule(read("assets/cart.js")
    .replace("'@theme/global'", JSON.stringify(theme))
    .replace("'@theme/eilat-hardware-guard'", JSON.stringify(guard))
    .replace("'@theme/rec-tracking'", JSON.stringify(rec)) + `\n//${Math.random()}`));
  const $ = (sel) => window.document.querySelector(sel);
  return { window, log, $ };
}

test("one tap: /cart/clear.js with the cart sections, the drawer and the count re-render, focus on the empty cart", async () => {
  const { window, log, $ } = await mount();
  $("[data-cart-clear]").click();
  await flush();
  await flush();
  assert.equal(log.posts.length, 1);
  assert.equal(log.posts[0].url, "/cart/clear.js");
  assert.deepEqual(log.posts[0].body.sections.sort(), ["cart-count", "cart-drawer"]);
  assert.equal(log.posts[0].body.sections_url, "/products/apple-iphone-17");
  // The drawer shows the empty cart, the header count says 0.
  assert.ok($("cart-drawer").classList.contains("is-empty"));
  assert.equal($("cart-clear"), null);
  assert.ok($(".cart-drawer__empty"));
  assert.equal($("cart-count").dataset.count, "0");
  assert.ok(log.events.some((e) => e.name === "cart:updated" && e.detail.source === "clear"));
  assert.equal(window.document.activeElement, $(".cart-drawer__empty-button"));
  assert.deepEqual(log.announced, ["העגלה רוקנה"]);
});

test("a failed clear leaves the cart with the message under the button, and the button usable again", async () => {
  const { window, log, $ } = await mount({ clearFails: "אירעה שגיאה. נסו שוב." });
  const yes = $("[data-cart-clear]");
  yes.click();
  await flush();
  await flush();
  assert.equal(log.posts.length, 1);
  assert.ok($("cart-clear"));
  assert.ok($("cart-items li"));
  const box = $("[data-cart-clear-error]");
  assert.equal(box.hidden, false);
  assert.equal(box.textContent, "אירעה שגיאה. נסו שוב.");
  assert.equal(yes.hasAttribute("aria-busy"), false);
  assert.deepEqual(log.announced, []);
  // A second tap tries again.
  window.__fail = null;
  yes.click();
  await flush();
  await flush();
  assert.equal(log.posts.length, 2);
  assert.ok($("cart-drawer").classList.contains("is-empty"));
});

// The drawer, tight on phones (owner, 19.12.2026): the coupon on one row, no delivery or pickup box in the drawer.
test("the coupon field on one row: a visually hidden label and the label as placeholder, no label row", () => {
  for (const context of ["drawer", "page"]) {
    const html = render("snippets/cart-discount.liquid", {
      context, settings: { cart_discount_field_enabled: true },
      cart: { items: [], cart_level_discount_applications: [], discount_applications: [], discount_codes: [] },
    });
    const id = html.match(/<input[\s\S]*?id="([^"]+)"/)[1];
    assert.match(html, new RegExp(`<label class="visually-hidden" for="${id}">קוד קופון</label>`), context);
    assert.match(html, /placeholder="קוד קופון"/, context);
    assert.doesNotMatch(html, /field__label|cart-discount__label/, context);
    assert.match(html, /data-discount-apply>\s*הפעלה\s*<\/button>/, context);
  }
});

test("the drawer has no delivery or pickup box (the cart page keeps it)", () => {
  const drawer = read("sections/cart-drawer.liquid").replace(/\{%-?\s*comment\s*-?%\}[\s\S]*?\{%-?\s*endcomment\s*-?%\}/g, "");
  const lines = drawer.slice(drawer.indexOf("<cart-items"), drawer.indexOf("</cart-items>"));
  assert.doesNotMatch(lines, /pickup_message|pickup-compact|cart-drawer__notice/);
  assert.match(read("sections/main-cart.liquid"), /pickup-compact|cart_pickup_message/);
});
