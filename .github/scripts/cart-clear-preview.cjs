// A local preview of "ריקון העגלה" (snippets/cart-clear) in the cart drawer: sections/cart-drawer rendered with liquidjs
// over the theme's own snippets (three lines, the theme's colours from config/settings_data.json), served with the real
// assets/global.js, cart.js and CSS, and screenshotted with Playwright on a phone (390) and a computer (1280): the drawer
// with the button, with the confirm open, and after "כן, לרוקן" (a stand-in /cart/clear.js answers with the empty
// drawer and the header count rendered the same way).
//
//   node .github/scripts/cart-clear-preview.cjs <out dir>
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const { Tag } = require("liquidjs");
const { engine, stubs, read, render } = require("./upsell-kit-harness.cjs");
require("./joy-packs-harness.cjs"); // {% stylesheet %} and {% schema %}

const out = path.resolve(process.argv[2] || "cart-clear-preview");
const root = path.resolve(__dirname, "../..");
fs.mkdirSync(out, { recursive: true });

delete stubs.icon; // the theme's real icons
engine.registerFilter("stylesheet_tag", (url) => `<link rel="stylesheet" href="${url}">`);
engine.registerFilter("money", (cents) => `${(Number(cents) / 100).toLocaleString("en-US")} ₪`);
const locale = JSON.parse(read("locales/he.default.json").replace(/^\/\*[\s\S]*?\*\/\s*/, ""));
engine.registerFilter("t", (key, ...args) => {
  const vars = Object.fromEntries(args.filter(Array.isArray));
  let value = key.split(".").reduce((n, p) => n?.[p], locale);
  if (value && typeof value === "object") value = vars.count == 1 ? value.one : value.other;
  if (typeof value !== "string") return key;
  return value.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => vars[k] ?? "");
});
// {% style %}, {% form %} and {% javascript %} print what they hold.
for (const name of ["style", "form", "javascript"]) {
  engine.registerTag(name, class extends Tag {
    constructor(token, remain, liquid) {
      super(token, remain, liquid);
      this.tpls = [];
      const stream = liquid.parser.parseStream(remain)
        .on(`tag:end${name}`, () => stream.stop())
        .on("template", (tpl) => this.tpls.push(tpl))
        .on("end", () => { throw new Error(`${name} not closed`); });
      stream.start();
    }
    *render(ctx, emitter) {
      yield this.liquid.renderer.renderTemplates(this.tpls, ctx, emitter);
    }
  });
}

const settingsData = JSON.parse(read("config/settings_data.json").replace(/^\/\*[\s\S]*?\*\/\s*/, "")).current;
const settings = { ...settingsData };
const cssVars = engine.parseAndRenderSync(read("snippets/css-variables.liquid").replace(/\{%-?\s*doc\s*-?%\}[\s\S]*?\{%-?\s*enddoc\s*-?%\}/, "").replace(/\{%-?\s*style\s*-?%\}/, "<style>").replace(/\{%-?\s*endstyle\s*-?%\}/, "</style>"), { settings }, { globals: { settings } });

const line = (id, title, price) => ({
  key: `${id}:k`, id, variant_id: id, quantity: 1, title, product_title: title, url: "/products/x", image: null, vendor: "Apple", properties: {},
  line_level_discount_allocations: [], options_with_values: [], final_line_price: price, original_line_price: price, final_price: price, original_price: price,
  product: { id, title, has_only_default_variant: true, type: "א.אביזרים", tags: [], metafields: { custom: {} } },
  variant: { id, title: "Default Title", metafields: { shipping: {} }, inventory_quantity: 10, inventory_management: "shopify", taxable: false },
});
const full = [line(1, "Apple iPhone 17 256GB ירוק", 278900), line(2, "כיסוי PureGear עם MagSafe", 11900), line(3, "מטען מהיר Apple 40W", 15000)];
const cartOf = (items) => ({ items, item_count: items.length, total_price: items.reduce((s, i) => s + i.final_line_price, 0), items_subtotal_price: items.reduce((s, i) => s + i.final_line_price, 0), cart_level_discount_applications: [], note: "", attributes: {} });
const drawerOf = (items) => render("sections/cart-drawer.liquid", {
  cart: cartOf(items), section: { id: "cart-drawer", settings: { show_upsell: false }, blocks: [] },
  routes: { cart_url: "/cart", all_products_collection_url: "/collections/all" }, settings,
});
const countOf = (n) => `<cart-count data-count="${n}">${n ? `<span class="pv-count">${n}</span>` : ""}</cart-count>`;
let cartItems = full;

const page = () => `<!doctype html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>ריקון העגלה: תצוגה מקומית</title>
${cssVars}
<link rel="stylesheet" href="/assets/fonts.css"><link rel="stylesheet" href="/assets/base.css">
<style>body { margin: 0; } .pv-head { display: flex; justify-content: space-between; padding: 1rem; background: var(--color-header-bg); color: #fff; } .pv-count { padding: 0 .5rem; border-radius: 99px; background: var(--color-brand); }</style>
<script>window.theme = { routes: { cart: '/cart', cart_add: '/cart/add', cart_change: '/cart/change', cart_update: '/cart/update', cart_clear: '/cart/clear' }, cartType: 'drawer' };</script>
<script type="importmap">${JSON.stringify({ imports: {
  "@theme/global": "/assets/global.js", "@theme/cart": "/assets/cart.js", "@theme/rec-tracking": "/assets/rec-tracking.js",
  "@theme/eilat-hardware-guard": "/assets/eilat-hardware-guard.js", "@theme/eilat-hardware-policy": "/assets/eilat-hardware-policy.js",
} })}</script>
<script type="module" src="/assets/global.js"></script>
<script type="module" src="/assets/cart.js"></script>
</head>
<body>
<header class="pv-head"><span>JOY Mobile</span><span>עגלה ${countOf(cartItems.length)}</span></header>
<div class="shopify-section" id="shopify-section-cart-drawer">${drawerOf(cartItems)}</div>
</body></html>`;

const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".webp": "image/webp", ".woff2": "font/woff2", ".png": "image/png" };
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split("?")[0]);
  if (url === "/" || url === "/index.html") {
    res.setHeader("Content-Type", types[".html"]);
    return res.end(page());
  }
  if (url === "/cart/clear.js" && req.method === "POST") {
    cartItems = [];
    res.setHeader("Content-Type", "application/json");
    return res.end(JSON.stringify({ ...cartOf([]), sections: { "cart-drawer": drawerOf([]), "cart-count": countOf(0) } }));
  }
  if (url === "/cart.js") return res.end(JSON.stringify(cartOf(cartItems)));
  const file = path.join(root, url);
  if (!url.startsWith("/assets/") || !fs.existsSync(file)) return (res.statusCode = 404), res.end();
  res.setHeader("Content-Type", types[path.extname(file)] || "application/octet-stream");
  fs.createReadStream(file).pipe(res);
});

(async () => {
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const { chromium } = require("playwright");
  const browser = await chromium.launch();
  const shots = [];
  const shoot = async (name, { width, height, confirm = false, clear = false }) => {
    cartItems = full;
    const pg = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: width < 500, hasTouch: width < 500 });
    await pg.goto(base + "/", { waitUntil: "networkidle" });
    await pg.evaluate(() => document.fonts.ready);
    await pg.evaluate(() => document.dispatchEvent(new CustomEvent("cart:open")));
    await pg.waitForTimeout(500);
    if (confirm || clear) await pg.click("[data-cart-clear-open]");
    if (clear) {
      await pg.click("[data-cart-clear-yes]");
      await pg.waitForSelector("cart-drawer.is-empty");
    }
    await pg.waitForTimeout(300);
    const file = path.join(out, name);
    await pg.screenshot({ path: file });
    shots.push(file);
    await pg.close();
  };
  await shoot("drawer-phone-390.png", { width: 390, height: 844 });
  await shoot("drawer-phone-390-confirm.png", { width: 390, height: 844, confirm: true });
  await shoot("drawer-phone-390-cleared.png", { width: 390, height: 844, clear: true });
  await shoot("drawer-desktop-1280.png", { width: 1280, height: 800 });
  await shoot("drawer-desktop-1280-confirm.png", { width: 1280, height: 800, confirm: true });
  await browser.close();
  server.close();
  console.log(shots.join("\n"));
})().catch((err) => {
  console.error(err);
  server.close();
  process.exit(1);
});
