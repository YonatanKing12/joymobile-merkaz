// A local preview of the cart drawer: sections/cart-drawer rendered with liquidjs over the theme's own snippets (three
// lines, the theme's settings and colours from config/settings_data.json, every {% stylesheet %} of the theme bundled
// as Shopify does), served with the real assets/global.js, cart.js and CSS, and screenshotted with Playwright on a phone
// (390 × 844) and a computer (1280 × 800): the drawer with three lines, and after "ריקון העגלה" (a stand-in
// /cart/clear.js answers with the empty drawer and the header count rendered the same way). Each shot has a .json next
// to it with the drawer's measures (the height of each part, how far the body scrolls), for before / after comparisons.
//
//   node .github/scripts/cart-clear-preview.cjs <out dir>
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const { Tag } = require("liquidjs");
const { engine, stubs, read } = require("./upsell-kit-harness.cjs");
require("./joy-packs-harness.cjs"); // {% stylesheet %} and {% schema %}

const out = path.resolve(process.argv[2] || "cart-clear-preview");
const root = path.resolve(__dirname, "../..");
fs.mkdirSync(out, { recursive: true });

delete stubs.icon; // the theme's real icons
stubs.image = '{% if image.src %}<img class="{{ class }}" src="{{ image.src }}" alt="" loading="lazy">{% endif %}'; // the items' real photos (CART=pack)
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
  variant: { id, title: "Default Title", metafields: { shipping: {}, joy_eilat: { restricted_hardware: { value: id === 1 } } }, inventory_quantity: 10, inventory_management: "shopify", taxable: false },
});
const full = [line(1, "Apple iPhone 17 256GB ירוק", 278900), line(2, "כיסוי PureGear עם MagSafe", 11900), line(3, "מטען מהיר Apple 40W", 15000)];
// CART=pack: the phone and a whole Pure Pack (fixtures/joy-packs-models.json, iPhone 17, at this store's prices and
// photos), each pack line carrying its properties and its share of the pack discount, as Shopify returns them.
const fixture = JSON.parse(read(".github/scripts/fixtures/joy-packs-models.json"));
function packLines() {
  const model = fixture.models["iPhone 17"];
  const pack = model.joy_packs.packs.find((p) => p.key === "pure");
  const byId = new Map(fixture.variants.map((v) => [v.id, v]));
  const items = pack.items.map((i) => byId.get(i.variant));
  const sum = items.reduce((t, v) => t + v.price, 0);
  const off = sum - Math.round(pack.price * 100);
  let given = 0;
  return items.map((v, n) => {
    const share = n === items.length - 1 ? off - given : Math.round((off * v.price) / sum);
    given += share;
    const l = line(v.id, v.variant_title ? `${v.product_title} / ${v.variant_title}` : v.product_title, v.price);
    l.image = v.image ? { src: v.image } : null;
    l.product.title = v.product_title;
    l.final_line_price = v.price - share;
    l.final_price = v.price - share;
    l.properties = { _joy_pack: "pure", _joy_pack_name: "Pure Pack", _joy_pack_of: String(model.product.id), _rec_source: "joy_packs" };
    l.line_level_discount_allocations = [{ amount: share, discount_application: { title: "Pure Pack (iPhone)" } }];
    return l;
  });
}
const withPack = () => [line(1, "Apple iPhone 17 256GB ירוק", 278900), ...packLines()];
const five = [...full, line(4, "זכוכית מלאה PureGear ל-iPhone 17", 10000), line(5, "מגן מצלמה Essentials ל-iPhone 17", 2999)];
const cartOf = (items) => ({ items, item_count: items.reduce((n, i) => n + i.quantity, 0), total_price: items.reduce((s, i) => s + i.final_line_price, 0), items_subtotal_price: items.reduce((s, i) => s + i.final_line_price, 0), cart_level_discount_applications: [], note: "", attributes: {} });
// cart, settings, shop and routes are globals in Shopify: every snippet sees them (render() alone would not pass cart).
const strip = (src) => src.replace(/\{%-?\s*doc\s*-?%\}[\s\S]*?\{%-?\s*enddoc\s*-?%\}/, "");
const drawerOf = (items) => {
  const globals = {
    cart: cartOf(items), settings, routes: { cart_url: "/cart", all_products_collection_url: "/collections/all" },
    shop: { metafields: { shipping: {} }, money_format: "{{amount_no_decimals}} ₪" },
  };
  return engine.renderSync(engine.parse(strip(read("sections/cart-drawer.liquid"))), { ...globals, section: { id: "cart-drawer", settings: { show_upsell: false, show_view_cart: false }, blocks: [] } }, { globals });
};
const countOf = (n) => `<cart-count data-count="${n}">${n ? `<span class="pv-count">${n}</span>` : ""}</cart-count>`;
let cartItems = full;

// Every {% stylesheet %} of the theme, bundled (Shopify serves them as one stylesheet on every page).
const bundled = ["snippets", "sections", "blocks"].flatMap((dir) => {
  const full = path.join(root, dir);
  return fs.existsSync(full) ? fs.readdirSync(full).filter((f) => f.endsWith(".liquid")).map((f) => read(`${dir}/${f}`)) : [];
}).flatMap((src) => [...src.matchAll(/\{%-?\s*stylesheet\s*-?%\}([\s\S]*?)\{%-?\s*endstylesheet\s*-?%\}/g)].map((m) => m[1])).join("\n");

const page = () => `<!doctype html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>ריקון העגלה: תצוגה מקומית</title>
${cssVars}
<link rel="stylesheet" href="/assets/fonts.css"><link rel="stylesheet" href="/assets/base.css">
<link rel="stylesheet" href="/assets/component-eilat-vat.css">
<style>${bundled}</style>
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
  const shoot = async (name, { width, height, clear = false, items = full, open = false }) => {
    cartItems = items;
    const pg = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: width < 500, hasTouch: width < 500 });
    await pg.goto(base + "/", { waitUntil: "networkidle" });
    await pg.evaluate(() => document.fonts.ready);
    await pg.evaluate(() => document.dispatchEvent(new CustomEvent("cart:open")));
    await pg.waitForTimeout(500);
    if (open && (await pg.$(".cart-pack__toggle"))) await pg.click(".cart-pack__toggle");
    await pg.evaluate(() => Promise.all([...document.images].map((img) => (img.complete ? null : new Promise((r) => { img.onload = img.onerror = r; setTimeout(r, 8000); })))));
    if (clear) {
      if (await pg.$("[data-cart-clear-open]")) await pg.click("[data-cart-clear-open]");
      if (await pg.$("[data-cart-clear-yes]")) await pg.click("[data-cart-clear-yes]");
      else await pg.click("[data-cart-clear]");
      await pg.waitForSelector("cart-drawer.is-empty");
    }
    await pg.waitForTimeout(300);
    const file = path.join(out, name);
    await pg.screenshot({ path: file });
    // How much of the drawer is in view: its parts' heights, the scrolling body's full height, the sticky footer.
    const m = await pg.evaluate(() => {
      const q = (s) => document.querySelector(s);
      const h = (el) => (el ? Math.round(el.getBoundingClientRect().height) : 0);
      const body = q("cart-drawer .drawer__body");
      const parts = {};
      for (const sel of [".drawer__header", ".cart-drawer__tools", ".cart-drawer__lines", ".cart-line", ".cart-drawer__pickup", ".cart-drawer__notice", ".cart-drawer__note", ".cart-discount", ".cart-drawer__footer", ".cart-drawer__checkout", ".cart-pack"]) parts[sel] = h(q("cart-drawer " + sel));
      const lines = [...document.querySelectorAll("cart-drawer .cart-line")];
      const visible = lines.filter((l) => l.getBoundingClientRect().bottom <= (q("cart-drawer .cart-drawer__footer")?.getBoundingClientRect().top ?? innerHeight)).length;
      // Everything above the sticky footer that scrolls: lines, notes, coupon (the "scroll" is how much is hidden).
      return { body_scroll: body?.scrollHeight || 0, body_view: h(body), hidden_by_scroll: Math.max(0, (body?.scrollHeight || 0) - h(body)), lines_fully_visible: visible, parts };
    });
    fs.writeFileSync(file.replace(/\.png$/, ".json"), JSON.stringify(m, null, 2));
    shots.push(file);
    await pg.close();
  };
  if (process.env.CART === "pack") {
    await shoot("pack-phone-390.png", { width: 390, height: 844, items: withPack() });
    await shoot("pack-phone-390-open.png", { width: 390, height: 844, items: withPack(), open: true });
    await shoot("pack-desktop-1280.png", { width: 1280, height: 800, items: withPack() });
    await browser.close();
    server.close();
    return console.log(shots.join("\n"));
  }
  await shoot("drawer-phone-390.png", { width: 390, height: 844 });
  await shoot("drawer-desktop-1280.png", { width: 1280, height: 800 });
  await shoot("drawer-phone-390-5-lines.png", { width: 390, height: 844, items: five });
  if (!process.env.NO_CLEAR) await shoot("drawer-phone-390-cleared.png", { width: 390, height: 844, clear: true });
  await browser.close();
  server.close();
  console.log(shots.join("\n"));
})().catch((err) => {
  console.error(err);
  server.close();
  process.exit(1);
});
