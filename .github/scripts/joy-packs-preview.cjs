// A local preview of "חבילות אביזרים" in the national theme: snippets/joy-packs rendered with liquidjs (the theme's own
// snippets, the owner's packs at national prices from fixtures/joy-packs-models.json with the items' real photos, the theme's colours from
// config/settings_data.json), served with the real assets/joy-packs.js, product.js, global.js, cart.js and the CSS, and
// screenshotted with Playwright on a computer (1280) and a phone (390), for iPhone 17, iPhone 17 Pro and Galaxy S26
// Ultra. A small cart stands in for Shopify's (/cart/add.js, /cart.js, ?sections=joy-packs-state), so the shots go
// through the real flow: "הוספה לעגלה" adds the phone, the dialog follows with "✓ … נוסף לעגלה", a pack's button adds it.
//
//   node .github/scripts/joy-packs-preview.cjs <out dir> [images dir]
//
// The banners and the stages behind the photos are the theme's own assets. The images dir is only for the owner's other
// computer banner (banner-desktop-alt.webp), shot once for comparison through the theme setting that overrides the
// banner. The item photos load from Shopify's CDN.
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const { engine, stubs, read } = require("./upsell-kit-harness.cjs");
const { phone, fixture, renderPacks } = require("./joy-packs-harness.cjs");

const out = path.resolve(process.argv[2] || "joy-packs-preview");
const imagesDir = process.argv[3] && path.resolve(process.argv[3]);
const root = path.resolve(__dirname, "../..");
fs.mkdirSync(path.join(out, "img"), { recursive: true });

// Real pictures and icons in the preview (the tests stub them).
delete stubs.icon;
stubs.image = '<img class="{{ class }}" src="{{ image.src }}" alt="" loading="lazy">';
engine.registerFilter("image_url", (image) => image?.src || "");
engine.registerFilter("stylesheet_tag", (url) => `<link rel="stylesheet" href="${url}">`);
engine.registerFilter("money_without_trailing_zeros", (cents) => {
  const value = (Number(cents) / 100).toFixed(2).replace(/\.00$/, "");
  const [whole, part] = value.split(".");
  return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}${part ? `.${part}` : ""} ₪`;
});

const has = (name) => imagesDir && fs.existsSync(path.join(imagesDir, name));
// A WebP's width and height, from its header (VP8X, VP8L or VP8).
function webpSize(file) {
  const b = fs.readFileSync(file);
  const kind = b.toString("ascii", 12, 16);
  if (kind === "VP8X") return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
  if (kind === "VP8L") { const v = b.readUInt32LE(21); return { width: 1 + (v & 0x3fff), height: 1 + ((v >> 14) & 0x3fff) }; }
  return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
}
const picture = (name) => (has(name) ? { src: `img/${name}`, ...webpSize(path.join(imagesDir, name)) } : null);
const FILES = ["banner-desktop-alt.webp"];
for (const name of FILES) {
  if (has(name)) fs.copyFileSync(path.join(imagesDir, name), path.join(out, "img", name));
}

const f = fixture();
const MODELS = { "iphone-17": "iPhone 17", "iphone-17-pro": "iPhone 17 Pro", "galaxy-s26-ultra": "Galaxy S26 Ultra" };
const settingsData = JSON.parse(read("config/settings_data.json").replace(/^\/\*[\s\S]*?\*\/\s*/, "")).current;
const settings = {
  ...settingsData,
  packs_enabled: true,
  // The banners and the stages are the theme's own (assets/joy-packs-banner-*, assets/joy-packs-bg-*): no setting here.
};
const cssVars = engine.parseAndRenderSync(read("snippets/css-variables.liquid").replace(/\{%-?\s*doc\s*-?%\}[\s\S]*?\{%-?\s*enddoc\s*-?%\}/, "").replace(/\{%-?\s*style\s*-?%\}/, "<style>").replace(/\{%-?\s*endstyle\s*-?%\}/, "</style>"), { settings }, { globals: { settings } });

function page(name, packsHtml, product) {
  const html = `<!doctype html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>חבילות אביזרים: תצוגה מקומית</title>
${cssVars}
<link rel="stylesheet" href="/assets/fonts.css"><link rel="stylesheet" href="/assets/base.css">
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
</style>
<script>window.theme = { routes: { cart: '/cart', cart_add: '/cart/add' }, cartType: 'drawer' };</script>
<script type="importmap">${JSON.stringify({ imports: {
  "@theme/global": "/assets/global.js", "@theme/cart": "/assets/cart.js", "@theme/rec-tracking": "/assets/rec-tracking.js",
} })}</script>
<script type="module" src="/assets/product.js"></script>
</head>
<body>
<div class="shopify-section" id="shopify-section-main">
  <div class="pv">
    <div class="pv__gallery">${product.title}</div>
    <div class="pv__info">
      <h1 class="pv__title">${product.title}</h1>
      <product-form><form class="pv__buttons"><input type="hidden" name="id" value="51">
        <button type="submit" data-mode="checkout" class="button button--accent product-form__button product-form__button--checkout">קנייה עכשיו</button>
        <button type="submit" class="button product-form__button product-form__button--cart">הוספה לעגלה</button>
      </form></product-form>
      <div class="product-block product-block--packs">${packsHtml}</div>
    </div>
  </div>
</div>
</body></html>`;
  fs.writeFileSync(path.join(out, name), html);
}

for (const [slug, model] of Object.entries(MODELS)) {
  const product = phone({ model });
  page(`${slug}.html`, renderPacks({ product, settings }), product);
}
// The owner's other computer banner (smaller products), for comparison only.
if (has("banner-desktop-alt.webp")) {
  const product = phone();
  page("banner-alt.html", renderPacks({ product, settings: { ...settings, packs_banner_desktop: picture("banner-desktop-alt.webp") } }), product);
}

// The stand-in cart: the phone (variant 51) and the accessories at their fixture prices; emptied for every shot.
const prices = Object.fromEntries([[51, 278900], ...f.variants.map((v) => [v.id, v.price])]);
let cart = [];
const cartJson = () => ({ items: cart, total_price: cart.reduce((sum, i) => sum + i.price * (i.quantity || 1), 0) });
const stateFor = () => ({ hasPack: cart.some((i) => i.properties?._joy_pack), missing: ["case", "screen", "lens", "charger"] });

const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".webp": "image/webp", ".woff2": "font/woff2", ".json": "application/json" };
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split("?")[0]);
  if (url === "/cart.js") return res.end(JSON.stringify(cartJson()));
  // "קנייה עכשיו" goes to /checkout: a stand-in page that lists what reached the cart.
  if (url === "/checkout") {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    const rows = cart.map((i) => `<li>${i.id === 51 ? "הטלפון" : "פריט " + i.id} × ${i.quantity || 1}</li>`).join("");
    return res.end(`<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><link rel="stylesheet" href="/assets/base.css">${cssVars}</head><body style="font-family:var(--font-body-family);padding:2rem"><h1>צ׳קאאוט (תחנה מקומית)</h1><p>״קנייה עכשיו״ הגיע ישר לכאן, בלי חלון חבילות.</p><ul>${rows}</ul></body></html>`);
  }
  if (req.url.includes("sections=joy-packs-state")) {
    res.setHeader("Content-Type", "application/json");
    return res.end(JSON.stringify({ "joy-packs-state": `<script type="application/json" data-joy-packs-state>${JSON.stringify(stateFor())}</script>` }));
  }
  if (url === "/cart/add.js" && req.method === "POST") {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const { items = [] } = JSON.parse(body || "{}");
      const added = items.map((i) => ({ ...i, variant_id: i.id, product_id: i.id === 51 ? "phone" : 1000 + i.id, price: prices[i.id] || 0 }));
      cart.push(...added);
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ items: added, sections: {} }));
    });
    return;
  }
  const file = url.startsWith("/assets/") ? path.join(root, url) : path.join(out, url === "/" ? "index.html" : url);
  if (!fs.existsSync(file)) return (res.statusCode = 404), res.end();
  res.setHeader("Content-Type", types[path.extname(file)] || "application/octet-stream");
  fs.createReadStream(file).pipe(res);
});

(async () => {
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const { chromium } = require("playwright");
  const browser = await chromium.launch();
  const shots = [];
  const shoot = async (name, { width, height, url = "/iphone-17.html", open = false, afterAdd = false, addPack, toggle, scroll, buyNow = false }) => {
    cart = [];
    const pg = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: width < 500, hasTouch: width < 500 });
    await pg.goto(base + url, { waitUntil: "networkidle" });
    await pg.evaluate(() => Promise.all([...document.images].filter((img) => !img.closest("dialog")).map((img) => {
      img.loading = "eager";
      return img.complete ? null : new Promise((r) => { img.onload = img.onerror = r; setTimeout(r, 8000); });
    })));
    await pg.evaluate(() => document.fonts.ready);
    if (buyNow) {
      await Promise.all([pg.waitForURL("**/checkout"), pg.click(".product-form__button--checkout")]);
      await pg.waitForTimeout(300);
    }
    if (open || afterAdd) {
      await pg.click(afterAdd ? ".product-form__button--cart" : "[data-jp-open]");
      await pg.waitForSelector("dialog[open]");
      if (toggle) await pg.click(`[data-jp-pack="${toggle}"] [data-jp-toggle]`);
      if (addPack) {
        await pg.click(`[data-jp-pack="${addPack}"] [data-jp-add]`);
        await pg.waitForSelector('dialog[data-view="success"] [data-jp-total]:not([hidden])');
      }
      if (scroll) await pg.evaluate((y) => (document.querySelector(".jp-dialog__body").scrollTop = y), scroll);
      await pg.evaluate(() => Promise.all([...document.querySelectorAll("dialog img")].map((img) => {
        img.loading = "eager";
        return img.complete && img.naturalWidth ? null : new Promise((r) => { img.onload = img.onerror = r; setTimeout(r, 8000); });
      })));
      await pg.mouse.move(2, 2); // no hover state left on the card under the click
      await pg.waitForTimeout(450);
    }
    const file = path.join(out, name);
    await pg.screenshot({ path: file });
    shots.push(file);
    await pg.close();
  };
  await shoot("iphone-17-desktop-1280-popup.png", { width: 1280, height: 800, afterAdd: true });
  await shoot("galaxy-s26-ultra-phone-390-popup.png", { width: 390, height: 844, url: "/galaxy-s26-ultra.html", afterAdd: true });
  await shoot("iphone-17-desktop-1280-success.png", { width: 1280, height: 800, afterAdd: true, addPack: "pure" });
  await shoot("galaxy-s26-ultra-phone-390-page.png", { width: 390, height: 844, url: "/galaxy-s26-ultra.html" });
  await shoot("iphone-17-desktop-1280-page.png", { width: 1280, height: 800 });
  // "קנייה עכשיו": straight to checkout, no packs dialog.
  await shoot("buynow-1-desktop-1280-page.png", { width: 1280, height: 800 });
  await shoot("buynow-2-desktop-1280-checkout.png", { width: 1280, height: 800, buyNow: true });
  await shoot("buynow-2-phone-390-checkout.png", { width: 390, height: 844, buyNow: true });
  await browser.close();
  server.close();
  console.log(shots.join("\n"));
})().catch((err) => {
  console.error(err);
  server.close();
  process.exit(1);
});
