// A local run of the "חבילות אביזרים" flow (the flow audit of 19.12.2026 and its fixes): snippets/joy-packs and
// sections/joy-packs-popup rendered with liquidjs over the theme's own files, served with the real assets/joy-packs.js,
// product.js, cart.js, cart-upsell.js, global.js (and Eilat's hardware guard) and the CSS, against a small stand-in
// cart that keeps line properties (/cart.js, /cart/add.js with an adjustable delay or failure, /cart/update.js,
// ?sections=joy-packs-state, joy-packs-popup, the cart sections, eilat-hardware-state). Screenshotted with Playwright
// at 390 (phone) and 1280 (computer):
//   adding     the dialog right after "הוספה לעגלה", while the add is on its way ("מוסיף…"), and the time it took
//   pack-drawer  a pack from that dialog: the drawer, and the time from the press (the add answers in 700ms here)
//   added      the dialog once the add is in ("✓ … נוסף לעגלה"); on a computer the packs side by side
//   failed     a failed add (Eilat's hardware limit): the reason, no packs, "סגירה"
//   banner     from the banner: the way out reads "סגירה"
//   replaced   Joy in the cart, then Pure from the banner: one pack in the cart, "החבילה הוחלפה ל-Pure Pack"; then Pure
//              again: nothing added, "החבילה כבר בעגלה" (report only)
//   cartpage   the cart page's "לבחירת חבילה", then a pack: the page re-rendered, no drawer on top
//   dismissed  "המשך בלי חבילה" after the add: the drawer without the packs row
//   back       Back with the dialog open: the dialog closes, still on the phone's page, the drawer shows the phone
//   buynow     (national) "קנייה עכשיו": the dialog with "המשך לתשלום" as its main way out
// The drawer and the cart page are plain stand-ins (a list of the lines), not the theme's cart sections.
//
//   node .github/scripts/joy-packs-flow-preview.cjs <out dir> [prefix]
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const { engine, stubs, read } = require("./upsell-kit-harness.cjs");
const { phone, fixture, renderPacks, render } = require("./joy-packs-harness.cjs");

const out = path.resolve(process.argv[2] || "joy-packs-flow");
const prefix = process.argv[3] || "";
const root = path.resolve(__dirname, "../..");
fs.mkdirSync(out, { recursive: true });

const EILAT = fs.existsSync(path.join(root, "assets/eilat-hardware-guard.js"));

delete stubs.icon;
stubs.image = '<img class="{{ class }}" src="{{ image.src }}" alt="" loading="lazy">';
engine.registerFilter("image_url", (image) => image?.src || "");
engine.registerFilter("stylesheet_tag", (url) => `<link rel="stylesheet" href="${url}">`);
engine.registerFilter("money_without_trailing_zeros", (cents) => {
  const value = (Number(cents) / 100).toFixed(2).replace(/\.00$/, "");
  const [whole, part] = value.split(".");
  return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}${part ? `.${part}` : ""} ₪`;
});

const f = fixture();
const settingsData = JSON.parse(read("config/settings_data.json").replace(/^\/\*[\s\S]*?\*\/\s*/, "")).current;
const settings = { ...settingsData, packs_enabled: true };
const cssVars = engine.parseAndRenderSync(read("snippets/css-variables.liquid").replace(/\{%-?\s*doc\s*-?%\}[\s\S]*?\{%-?\s*enddoc\s*-?%\}/, "").replace(/\{%-?\s*style\s*-?%\}/, "<style>").replace(/\{%-?\s*endstyle\s*-?%\}/, "</style>"), { settings }, { globals: { settings } });
const product = phone({ model: "iPhone 17" });
const PHONE = 51;
const prices = Object.fromEntries([[PHONE, 278900], ...f.variants.map((v) => [v.id, v.price])]);
const titles = Object.fromEntries([[PHONE, product.title], ...f.variants.map((v) => [v.id, v.product_title])]);
const roles = {};
for (const pack of product.metafields.custom.joy_packs.value.packs) for (const item of pack.items) roles[item.variant] = item.role;

// The stand-in cart: lines keyed by variant and properties, as Shopify merges them.
let cart = [];
// Latencies as measured on the live sites (flow audit): /cart/add.js about 700ms, a section render about 160ms.
const ADD_MS = 700, SECTION_MS = 160;
let config = { addDelay: ADD_MS, addFail: "" };
const later = (fn, ms = SECTION_MS) => setTimeout(fn, ms);
const lineKey = (id, props) => `${id}:${require("node:crypto").createHash("md5").update(JSON.stringify(props || {})).digest("hex").slice(0, 12)}`;
const cartJson = () => ({ items: cart, item_count: cart.reduce((n, i) => n + i.quantity, 0), total_price: cart.reduce((n, i) => n + i.price * i.quantity, 0) });
function addLines(items) {
  const added = [];
  for (const raw of items) {
    const id = Number(raw.id), properties = raw.properties || {}, key = lineKey(id, properties);
    const existing = cart.find((l) => l.key === key);
    if (existing) existing.quantity += raw.quantity || 1;
    else cart.push({ key, id, variant_id: id, product_id: id === PHONE ? product.id : 7000 + (id % 1000), quantity: raw.quantity || 1, properties, price: prices[id] || 0, title: titles[id] || String(id) });
    added.push(cart.find((l) => l.key === key));
  }
  return added;
}
const stateFor = () => {
  const hasPack = cart.some((l) => String(l.properties?._joy_pack_of) === String(product.id));
  const covered = new Set(cart.map((l) => roles[l.id]).filter(Boolean));
  const needs = ["case", "screen", "lens", "charger"];
  return { product: product.id, hasPack, needs, missing: needs.filter((r) => !covered.has(r)) };
};

const money = (cents) => `${Math.round(cents / 100).toLocaleString("en-US")} ₪`;
// The drawer and the cart page: the lines, a pack as one row, and the packs row (snippets/joy-packs, place 'cart') while
// the phone is in the cart without a pack.
function cartBody(slot) {
  const packs = new Map();
  const rows = [];
  for (const l of cart) {
    const pack = l.properties?._joy_pack;
    if (pack) {
      const k = `${pack}|${l.properties._joy_pack_of}`;
      if (!packs.has(k)) { packs.set(k, { name: l.properties._joy_pack_name, count: 0, total: 0, qty: l.quantity }); rows.push({ pack: k }); }
      const p = packs.get(k);
      p.count += 1;
      p.total += l.price * l.quantity;
    } else rows.push({ line: l });
  }
  const items = rows.map((r) => r.line
    ? `<li class="fx-line"><span>${r.line.title}</span><b>${money(r.line.price * r.line.quantity)}</b></li>`
    : `<li class="fx-line fx-line--pack"><span>${packs.get(r.pack).name}${packs.get(r.pack).qty > 1 ? ` × ${packs.get(r.pack).qty}` : ""} · ${packs.get(r.pack).count} פריטים</span><b>${money(packs.get(r.pack).total)}</b></li>`).join("");
  const phoneIn = cart.some((l) => l.id === PHONE);
  const offer = phoneIn && !stateFor().hasPack
    ? `<div class="cu cu--${slot === "cart" ? "page" : "drawer"} cu--packs"><p class="cu__added">✓ iPhone 17 נוסף לעגלה</p>${render("snippets/joy-packs.liquid", { product, place: "cart", slot, cart: { items: [] }, settings })}</div>`
    : "";
  return `<ul class="fx-lines">${items || '<li class="fx-empty">העגלה ריקה</li>'}</ul>${offer}<p class="fx-total">סה״כ ${money(cartJson().total_price)}</p>`;
}
const drawerHtml = () => `<cart-drawer class="fx-drawer" data-section-id="cart-drawer"><div class="fx-drawer__panel" role="dialog" aria-label="עגלה" tabindex="-1"><h2>העגלה שלכם <button type="button" data-close>×</button></h2>${cartBody("drawer")}</div></cart-drawer>`;
const mainCartHtml = () => `<div id="shopify-section-main-cart" class="shopify-section"><cart-items class="fx-page"><h1 data-cart-focus tabindex="-1">העגלה</h1>${cartBody("cart")}</cart-items></div>`;
const sectionsFor = (ids = []) => Object.fromEntries(ids.map((id) => [id,
  id === "cart-drawer" ? drawerHtml() : id === "main-cart" ? mainCartHtml() : id === "cart-count" ? `<cart-count data-count="${cartJson().item_count}">${cartJson().item_count}</cart-count>` : ""]));

const head = (title) => `<!doctype html>
<html lang="he" dir="rtl"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>
${cssVars}
<link rel="stylesheet" href="/assets/fonts.css"><link rel="stylesheet" href="/assets/base.css"><link rel="stylesheet" href="/assets/component-cart-upsell.css"><link rel="stylesheet" href="/assets/component-joy-packs.css">
<style>
  body { margin: 0; }
  .pv { display: grid; gap: 2rem; max-width: 1170px; margin: 0 auto; padding: 1.5rem 15px 4rem; }
  .pv__gallery { display: grid; place-items: center; aspect-ratio: 1; border-radius: 16px; background: var(--color-surface-soft); color: var(--color-muted); font-size: 1.25rem; }
  .pv__info { display: grid; align-content: start; gap: .75rem; }
  .pv__title { margin: 0; font-size: 1.5rem; }
  .pv__price { font-size: 1.75rem; font-weight: 800; }
  .pv__buttons { display: grid; grid-template-columns: 1fr 1fr; gap: .5rem; }
  @media (min-width: 768px) { .pv { grid-template-columns: 5fr 7fr; } }
  @media (max-width: 767px) { .pv__gallery { aspect-ratio: 4 / 3; } }
  .fx-drawer { position: fixed; inset: 0; z-index: 50; display: none; background: rgb(6 4 51 / 45%); }
  .fx-drawer[open] { display: block; }
  .fx-drawer__panel { position: absolute; inset-block: 0; inset-inline-end: 0; width: min(26rem, 92vw); padding: 1rem; overflow: auto; background: #fff; }
  .fx-drawer h2 { display: flex; justify-content: space-between; margin: 0 0 .75rem; font-size: 1.25rem; }
  .fx-drawer h2 button { border: 0; background: none; font-size: 1.5rem; }
  .fx-lines { margin: 0 0 1rem; padding: 0; list-style: none; display: grid; gap: .5rem; }
  .fx-line { display: flex; justify-content: space-between; gap: 1rem; padding: .625rem .75rem; border: 1px solid #e3e6ef; border-radius: 12px; }
  .fx-line--pack { background: #eef2ff; font-weight: 700; }
  .fx-total { font-weight: 800; }
  .fx-page { display: block; max-width: 760px; margin: 1.5rem auto; padding: 0 15px; }
  .fx-note { position: fixed; inset-block-end: 0; inset-inline: 0; z-index: 60; margin: 0; padding: .5rem 1rem; background: #060433; color: #fff; font-size: .875rem; }
</style>
<script>window.theme = { routes: { root: '/', cart: '/cart', cart_add: '/cart/add', cart_update: '/cart/update', cart_change: '/cart/change' }, cartType: 'drawer'${EILAT ? ", eilatHardware: { enabled: true, limit: 'באתר אילת ניתן להזמין פריט חומרה אחד בלבד בכל הזמנה.', unknown: 'לא ניתן לאמת' }" : ""} };</script>
<script type="importmap">${JSON.stringify({ imports: {
  "@theme/global": "/assets/global.js", "@theme/cart": "/assets/cart.js", "@theme/rec-tracking": "/assets/rec-tracking.js",
  "@theme/eilat-hardware-guard": "/assets/eilat-hardware-guard.js", "@theme/eilat-hardware-policy": "/assets/eilat-hardware-policy.js",
} })}</script>
<script type="module" src="/assets/cart.js"></script>
<script type="module" src="/assets/cart-upsell.js"></script>
</head>`;

const addWord = EILAT ? "הוסף לעגלה" : "הוספה לעגלה";
const otherButton = EILAT
  ? '<button type="submit" data-mode="cart-page" class="button button--accent product-form__button product-form__button--checkout">שריון באילת</button>'
  : '<button type="submit" data-mode="checkout" class="button button--accent product-form__button product-form__button--checkout">קנייה עכשיו</button>';
function productPage() {
  return `${head("iPhone 17")}
<body>
<script type="module" src="/assets/product.js"></script>
<div class="shopify-section" id="shopify-section-main">
  <div class="pv">
    <div class="pv__gallery">${product.title}</div>
    <div class="pv__info">
      <h1 class="pv__title">${product.title}</h1>
      <div class="pv__price">2,789 ₪</div>
      <product-form data-mode="cart"><form class="pv__buttons"><input type="hidden" name="id" value="${PHONE}">
        <span hidden data-eilat-hardware-variant="${PHONE}" data-eilat-hardware-url="/products/${product.handle}?variant=${PHONE}"></span>
        ${otherButton}
        <button type="submit" class="button product-form__button product-form__button--cart">${addWord}</button>
        <p data-form-error class="form-message form-message--error" hidden></p>
      </form></product-form>
      <div class="product-block product-block--packs">${renderPacks({ product, settings, cart: { items: cart } })}</div>
    </div>
  </div>
</div>
${drawerHtml()}
</body></html>`;
}
const cartPage = () => `${head("העגלה")}<body>${mainCartHtml()}${drawerHtml()}</body></html>`;

const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".webp": "image/webp", ".woff2": "font/woff2", ".json": "application/json" };
const json = (res, body, status = 200) => { res.statusCode = status; res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(body)); };
const requests = [];
const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  const sections = u.searchParams.get("sections");
  if (!u.pathname.startsWith("/assets/")) requests.push(`${req.method} ${u.pathname}${sections ? `?sections=${sections}` : ""}`);
  if (sections === "joy-packs-state") return later(() => json(res, { "joy-packs-state": `<script type="application/json" data-joy-packs-state>${JSON.stringify(stateFor())}</script>` }));
  if (sections === "joy-packs-popup") return later(() => json(res, { "joy-packs-popup": render("sections/joy-packs-popup.liquid", { product, cart: { items: [] }, images: {}, routes: { cart_url: "/cart" }, settings }) }));
  if (sections === "eilat-hardware-state") {
    const variant = Number(u.searchParams.get("variant"));
    const body = { enabled: true, itemCount: cartJson().item_count, items: cart.map((l) => ({ id: l.id, key: l.key, quantity: l.quantity, url: "", restricted: l.id === PHONE })), variant: variant ? { id: variant, restricted: variant === PHONE } : null };
    return later(() => json(res, { "eilat-hardware-state": `<script type="application/json" data-eilat-hardware-state>${JSON.stringify(body)}</script>` }));
  }
  if (sections) return json(res, sectionsFor(sections.split(",")));
  if (u.pathname === "/cart.js") return later(() => json(res, cartJson()), 100);
  if (req.method === "POST") {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = JSON.parse(raw || "{}");
      if (u.pathname === "/cart/add.js") {
        return setTimeout(() => {
          if (config.addFail) return json(res, { status: 422, description: config.addFail }, 422);
          const added = addLines(body.items || []);
          json(res, { items: added, sections: sectionsFor(body.sections) });
        }, config.addDelay);
      }
      if (u.pathname === "/cart/update.js") {
        for (const [key, qty] of Object.entries(body.updates || {})) {
          const line = cart.find((l) => l.key === key);
          if (line) line.quantity = Number(qty);
        }
        cart = cart.filter((l) => l.quantity > 0);
        return later(() => json(res, { ...cartJson(), sections: sectionsFor(body.sections) }), 400);
      }
      json(res, {}, 404);
    });
    return;
  }
  if (u.pathname.startsWith("/products/")) return res.setHeader("Content-Type", types[".html"]), res.end(productPage());
  if (u.pathname === "/cart") return res.setHeader("Content-Type", types[".html"]), res.end(cartPage());
  const file = path.join(root, u.pathname);
  if (!u.pathname.startsWith("/assets/") || !fs.existsSync(file)) return (res.statusCode = 404), res.end();
  res.setHeader("Content-Type", types[path.extname(file)] || "application/octet-stream");
  fs.createReadStream(file).pipe(res);
});

(async () => {
  await new Promise((r) => server.listen(Number(process.env.PORT) || 0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const { chromium } = require("playwright");
  const browser = await chromium.launch();
  const report = {};
  const settleImages = (pg) => pg.evaluate(() => Promise.all([...document.images].map((img) => {
    img.loading = "eager";
    return img.complete && img.naturalWidth ? null : new Promise((r) => { img.onload = img.onerror = r; setTimeout(r, 6000); });
  })));
  const productUrl = `${base}/products/${product.handle}`;
  for (const [vp, width, height] of [["phone-390", 390, 844], ["desktop-1280", 1280, 850]]) {
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: width < 500, hasTouch: width < 500 });
    const shot = async (pg, name) => {
      const file = path.join(out, `${prefix}${vp}-${name}.png`);
      await pg.mouse.move(2, 2);
      await pg.screenshot({ path: file });
      return file;
    };
    const fresh = async (url = productUrl, setup = {}) => {
      cart = setup.cart ? setup.cart() : [];
      config = { addDelay: ADD_MS, addFail: "", ...setup.config };
      const pg = await ctx.newPage();
      if (process.env.DEBUG) pg.on("console", (m) => console.error("console:", m.text())), pg.on("pageerror", (e) => console.error("pageerror:", e.message));
      await pg.goto(url, { waitUntil: "networkidle" });
      await pg.evaluate(() => sessionStorage.clear());
      await pg.evaluate(() => document.fonts.ready);
      await settleImages(pg);
      return pg;
    };
    const r = (report[vp] = {});
    // From a click to the drawer opening, measured in the page.
    const timeToDrawer = (pg, selector) => pg.evaluate((sel) => new Promise((resolve) => {
      const drawer = document.querySelector("cart-drawer");
      const t = performance.now();
      new MutationObserver((_, obs) => { if (drawer.hasAttribute("open")) { obs.disconnect(); resolve(Math.round(performance.now() - t)); } }).observe(drawer, { attributes: true });
      document.querySelector(sel).click();
    }), selector);

    // adding / added: the time from the press to the open dialog.
    let pg = await fresh(productUrl, { config: { addDelay: 1500 } });
    const t0 = await pg.evaluate(() => {
      window.__opened = null;
      const dialog = document.querySelector("joy-packs dialog");
      new MutationObserver(() => { if (dialog.open && window.__opened === null) window.__opened = performance.now(); }).observe(dialog, { attributes: true });
      const t = performance.now();
      document.querySelector(".product-form__button--cart").click();
      return t;
    });
    await pg.waitForTimeout(120);
    r.openMs = Math.round((await pg.evaluate(() => window.__opened)) - t0);
    r.phaseAt120ms = await pg.evaluate(() => document.querySelector("joy-packs dialog").dataset.phase);
    await settleImages(pg);
    await shot(pg, "adding");
    await pg.waitForFunction(() => document.querySelector("joy-packs dialog").dataset.phase === "added", null, { timeout: 5000 });
    await pg.waitForTimeout(350);
    r.addedPhase = await pg.evaluate(() => document.querySelector("joy-packs dialog").dataset.phase);
    r.dialogWidth = await pg.evaluate(() => Math.round(document.querySelector("joy-packs dialog").getBoundingClientRect().width));
    r.cardsInView = await pg.evaluate(() => [...document.querySelectorAll("joy-packs dialog [data-jp-pack]")].map((c) => {
      const b = c.getBoundingClientRect();
      return b.bottom <= window.innerHeight && b.top >= 0;
    }));
    await shot(pg, "added");
    // A pack after the add: time to the drawer.
    config.addDelay = ADD_MS;
    r.packToDrawerMs = await timeToDrawer(pg, 'joy-packs dialog [data-jp-pack="pure"] [data-jp-add]');
    await pg.waitForTimeout(300);
    await shot(pg, "pack-drawer");
    await pg.close();

    // failed
    pg = await fresh(productUrl, { config: { addFail: EILAT ? "באתר אילת ניתן להזמין פריט חומרה אחד בלבד בכל הזמנה." : "לא נשאר מספיק מלאי של המוצר." } });
    await pg.click(".product-form__button--cart");
    await pg.waitForFunction(() => document.querySelector("joy-packs dialog").dataset.phase === "failed", null, { timeout: 5000 });
    await pg.waitForTimeout(300);
    r.failedExit = await pg.textContent("joy-packs [data-jp-exit]");
    await shot(pg, "failed");
    await pg.close();

    // banner: the way out reads "סגירה"
    pg = await fresh();
    await pg.click("[data-jp-open]");
    await pg.waitForSelector("joy-packs dialog[open]");
    await settleImages(pg);
    await pg.waitForTimeout(350);
    r.bannerExit = await pg.textContent("joy-packs [data-jp-exit]");
    await shot(pg, "banner");

    // replaced: Joy is in the cart; Pure from the banner replaces it
    await pg.click("joy-packs [data-jp-exit]");
    await pg.waitForTimeout(150);
    const joyCard = 'joy-packs dialog [data-jp-pack="joy"] [data-jp-add]';
    await pg.click("[data-jp-open]");
    await pg.click(joyCard);
    await pg.waitForSelector("cart-drawer[open]");
    await pg.click("cart-drawer [data-close]");
    await pg.click("[data-jp-open]");
    await pg.waitForSelector("joy-packs dialog[open]");
    r.replaceMs = await timeToDrawer(pg, 'joy-packs dialog [data-jp-pack="pure"] [data-jp-add]');
    r.replacedPacks = [...new Set(cart.map((l) => l.properties?._joy_pack).filter(Boolean))];
    await pg.waitForTimeout(250);
    r.replacedAnnounce = await pg.evaluate(() => [...document.querySelectorAll("#a11y-live, [data-a11y-live]")].map((el) => el.textContent).join(" | "));
    await pg.waitForTimeout(300);
    await shot(pg, "replaced");
    // The same pack again: nothing added, "החבילה כבר בעגלה", the drawer as usual.
    await pg.click("cart-drawer [data-close]");
    await pg.click("[data-jp-open]");
    await pg.waitForSelector("joy-packs dialog[open]");
    const linesBefore = cart.length;
    await pg.click('joy-packs dialog [data-jp-pack="pure"] [data-jp-add]');
    await pg.waitForSelector("cart-drawer[open]");
    await pg.waitForTimeout(250);
    r.samePackAgain = { linesBefore, linesAfter: cart.length, announced: await pg.evaluate(() => [...document.querySelectorAll("#a11y-live, [data-a11y-live]")].map((el) => el.textContent).join(" | ")) };
    await pg.close();

    // national: "קנייה עכשיו" brings the dialog with "המשך לתשלום" as its main way out
    if (!EILAT) {
      pg = await fresh();
      await pg.click(".product-form__button--checkout");
      await pg.waitForFunction(() => document.querySelector("joy-packs dialog").dataset.phase === "added");
      await settleImages(pg);
      await pg.waitForTimeout(350);
      r.buyNowExit = await pg.textContent("joy-packs [data-jp-exit]");
      await shot(pg, "buynow");
      await pg.close();
    }

    // dismissed: "המשך בלי חבילה" after the add, the drawer without the packs row
    pg = await fresh();
    await pg.click(".product-form__button--cart");
    await pg.waitForFunction(() => document.querySelector("joy-packs dialog").dataset.phase === "added");
    await pg.click("joy-packs [data-jp-exit]");
    await pg.waitForSelector("cart-drawer[open]");
    await pg.waitForTimeout(300);
    r.dismissedRowHidden = await pg.evaluate(() => { const row = document.querySelector("cart-drawer .cu--packs"); return !row || row.hidden; });
    await shot(pg, "dismissed");
    await pg.close();

    // back: Back with the dialog open closes it, still on the phone's page
    pg = await fresh();
    await pg.click(".product-form__button--cart");
    await pg.waitForFunction(() => document.querySelector("joy-packs dialog").dataset.phase === "added");
    await pg.goBack();
    await pg.waitForTimeout(400);
    r.afterBack = await pg.evaluate(() => ({ url: location.pathname, dialogOpen: document.querySelector("joy-packs dialog").open, drawerOpen: document.querySelector("cart-drawer").hasAttribute("open") }));
    await shot(pg, "back");
    await pg.close();

    // cartpage: the phone in the cart, "לבחירת חבילה" on the cart page, then a pack: the page re-renders, no drawer
    pg = await fresh(`${base}/cart`, { cart: () => [{ key: "phone", id: PHONE, variant_id: PHONE, product_id: product.id, quantity: 1, properties: {}, price: prices[PHONE], title: product.title }] });
    await pg.click("cart-items [data-jp-offer-open]");
    await pg.waitForSelector("joy-packs[data-floating] dialog[open]");
    await settleImages(pg);
    await pg.waitForTimeout(350);
    await shot(pg, "cartpage-dialog");
    await pg.click('joy-packs[data-floating] [data-jp-pack="pure"] [data-jp-add]');
    await pg.waitForFunction(() => !document.querySelector("joy-packs[data-floating] dialog").open);
    await pg.waitForTimeout(400);
    r.cartPageAfterPack = await pg.evaluate(() => ({ drawerOpen: document.querySelector("cart-drawer").hasAttribute("open"), pageLines: document.querySelectorAll("cart-items .fx-line").length, packRow: !!document.querySelector("cart-items .fx-line--pack"), url: location.pathname }));
    await shot(pg, "cartpage-after-pack");
    await pg.close();
    await ctx.close();
  }
  await browser.close();
  server.close();
  console.log(JSON.stringify(report, null, 2));
})().catch((err) => {
  if (process.env.DEBUG) console.error(requests.join("\n"));
  console.error(err);
  server.close();
  process.exit(1);
});
