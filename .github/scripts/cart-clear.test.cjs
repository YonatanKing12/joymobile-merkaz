// "ריקון העגלה" (snippets/cart-clear, <cart-clear> and clearCart() in assets/cart.js): the markup rendered with liquidjs
// over the theme's own snippet, then the real assets/cart.js in jsdom (CI installs both: npm install --no-save
// liquidjs@10 jsdom@24): the quiet button, the inline confirm, /cart/clear.js with the cart sections, the re-render of
// the drawer and the header count, and the focus on the empty cart.
const test = require("node:test");
const assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");
const { render, read } = require("./upsell-kit-harness.cjs");

const asModule = (source) => "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const flush = () => new Promise((r) => setTimeout(r, 0));
const snippet = (context = "drawer") => render("snippets/cart-clear.liquid", { context });

test("the markup: a real button with its label and icon, the confirm printed hidden, the copy from the locale", () => {
  const html = snippet();
  assert.match(html, /<button type="button" class="cart-clear__open" aria-label="ריקון העגלה: הסרת כל המוצרים" aria-expanded="false" aria-controls="CartClear-drawer" data-cart-clear-open>/);
  assert.match(html, /data-icon="trash"/);
  assert.match(html, /<span>ריקון העגלה<\/span>/);
  assert.match(html, /<div class="cart-clear__confirm" id="CartClear-drawer" role="group" aria-labelledby="CartClear-drawer-question" data-cart-clear-confirm hidden>/);
  assert.match(html, /id="CartClear-drawer-question">להסיר את כל המוצרים מהעגלה\?<\/p>/);
  assert.match(html, /data-cart-clear-yes>כן, לרוקן<\/button>/);
  assert.match(html, /data-cart-clear-no>ביטול<\/button>/);
  assert.match(html, /data-done="העגלה רוקנה"/);
  // Never a primary action: no filled or accent class on the opener.
  assert.doesNotMatch(html.match(/<button[^>]*data-cart-clear-open>/)[0], /button--|class="button/);
  assert.match(snippet("page"), /aria-controls="CartClear-page"/);
  // Customer text has no dashes.
  assert.doesNotMatch(html.replace(/<[^>]+>/g, " "), /[-–—־]/);
});

test("the drawer and the cart page print it only with two lines or more", () => {
  for (const file of ["sections/cart-drawer.liquid", "sections/main-cart.liquid"]) {
    const source = read(file);
    const at = source.indexOf("render 'cart-clear'");
    assert.ok(at > 0, file);
    const before = source.slice(0, at);
    assert.match(before.slice(before.lastIndexOf("{%- if")), /^\{%- if cart\.items\.size >= 2 -%\}/, file);
    assert.match(source, /component-cart-clear\.css/, file);
  }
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
      <div class="drawer__header"><h2 class="drawer__title">עגלת הקניות (3 מוצרים)</h2><button class="drawer__close" type="button" data-close>×</button></div>
      <p class="visually-hidden" data-a11y-live role="status" aria-live="polite"></p>
      <div class="cart-drawer__tools">${snippet()}</div>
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
  const guard = asModule("export const guardHardwareCart = async () => {};");
  const rec = asModule("export const recAdded = () => {};");
  await import(asModule(read("assets/cart.js")
    .replace("'@theme/global'", JSON.stringify(theme))
    .replace("'@theme/eilat-hardware-guard'", JSON.stringify(guard))
    .replace("'@theme/rec-tracking'", JSON.stringify(rec)) + `\n//${Math.random()}`));
  const $ = (sel) => window.document.querySelector(sel);
  return { window, log, $ };
}

test("one tap opens the inline confirm (focus on ״ביטול״); ״ביטול״ and Escape close it without touching the cart", async () => {
  const { window, log, $ } = await mount();
  const opener = $("[data-cart-clear-open]");
  opener.click();
  assert.equal($("[data-cart-clear-confirm]").hidden, false);
  assert.equal(opener.hidden, true);
  assert.equal(opener.getAttribute("aria-expanded"), "true");
  assert.equal(window.document.activeElement, $("[data-cart-clear-no]"));
  $("[data-cart-clear-no]").click();
  assert.equal($("[data-cart-clear-confirm]").hidden, true);
  assert.equal(opener.hidden, false);
  assert.equal(window.document.activeElement, opener);
  // Escape closes the confirm only, and is not left for the drawer (which would close).
  opener.click();
  const esc = new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  $("[data-cart-clear-no]").dispatchEvent(esc);
  assert.equal(esc.defaultPrevented, true);
  assert.equal($("[data-cart-clear-confirm]").hidden, true);
  assert.equal(window.document.activeElement, opener);
  assert.deepEqual(log.posts, []);
});

test("״כן, לרוקן״: /cart/clear.js with the cart sections, the drawer and the count re-render, focus on the empty cart", async () => {
  const { window, log, $ } = await mount();
  $("[data-cart-clear-open]").click();
  $("[data-cart-clear-yes]").click();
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

test("a failed clear keeps the confirm open with the message, and the button usable again", async () => {
  const { log, $ } = await mount({ clearFails: "אירעה שגיאה. נסו שוב." });
  $("[data-cart-clear-open]").click();
  const yes = $("[data-cart-clear-yes]");
  yes.click();
  await flush();
  await flush();
  assert.equal(log.posts.length, 1);
  assert.ok($("cart-clear"));
  assert.equal($("[data-cart-clear-confirm]").hidden, false);
  const box = $("[data-cart-clear-error]");
  assert.equal(box.hidden, false);
  assert.equal(box.textContent, "אירעה שגיאה. נסו שוב.");
  assert.equal(yes.hasAttribute("aria-busy"), false);
  assert.deepEqual(log.announced, []);
});
