// "חבילות אביזרים" in the cart as one block (snippets/cart-pack-groups, snippets/cart-pack, sections/cart-drawer and
// main-cart, <cart-items> in assets/cart.js): which packs group, what the block says, and its × and stepper sending
// every line of the pack in one /cart/update.js. liquidjs and jsdom (CI installs both).
const test = require("node:test");
const assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");
const { Tag } = require("liquidjs");
const { engine, read } = require("./upsell-kit-harness.cjs");
require("./joy-packs-harness.cjs"); // {% stylesheet %} and {% schema %} print nothing
// {% style %}, {% form %} and {% javascript %} print what they hold (sections).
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

// Plural keys (cart.drawer.count) and Shopify's globals (cart, settings) for whole sections.
const locale = JSON.parse(read("locales/he.default.json").replace(/^\/\*[\s\S]*?\*\/\s*/, ""));
engine.registerFilter("t", (key, ...args) => {
  const vars = Object.fromEntries(args.filter(Array.isArray));
  let value = key.split(".").reduce((n, p) => n?.[p], locale);
  if (value && typeof value === "object") value = vars.count == 1 ? value.one : value.other;
  if (typeof value !== "string") throw new Error(`missing translation ${key}`);
  return value.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => vars[k] ?? "");
});
engine.registerFilter("image_url", (image) => image?.src || "");
const strip = (src) => src.replace(/\{%-?\s*doc\s*-?%\}[\s\S]*?\{%-?\s*enddoc\s*-?%\}/, "");
const renderWith = (file, cart, scope = {}) => {
  const globals = { cart, settings: { cart_note_enabled: true }, routes: { cart_url: "/cart", all_products_collection_url: "/collections/all" }, shop: { metafields: { shipping: {} } } };
  return engine.renderSync(engine.parse(strip(read(file))), { ...globals, ...scope }, { globals });
};

const PHONE = 9100000001;
const line = (id, title, price, { final = price, quantity = 1, pack = null, of = PHONE, size } = {}) => ({
  key: `${id}:k${id}`, id, variant_id: id, quantity, title, product_title: title, url: `/products/p${id}`, image: { src: `https://cdn/${id}.jpg` },
  vendor: "Apple", properties: pack ? { _joy_pack: pack, _joy_pack_name: "Pure Pack", _joy_pack_of: String(of), ...(size ? { _joy_pack_size: String(size) } : {}) } : {},
  line_level_discount_allocations: pack ? [{ amount: price - final, discount_application: { title: "Pure Pack (iPhone)" } }] : [],
  options_with_values: [], final_line_price: final * quantity, original_line_price: price * quantity, final_price: final, original_price: price,
  product: { id, title, has_only_default_variant: true, type: "א.אביזרים", tags: [], metafields: { custom: {} } },
  variant: { id, title: "Default Title", metafields: { shipping: {} }, inventory_quantity: 10, inventory_management: "shopify", taxable: false },
});
const pure = (opts = {}) => [
  line(11, "כיסוי לאייפון 17 תומך MagSafe PureGear", 11900, { final: 6500, pack: "pure", ...opts }),
  line(12, "מגן מסך זכוכית מלא PureGear", 10000, { final: 5500, pack: "pure", ...opts }),
  line(13, "מגן עדשות מצלמה Essentials", 2999, { final: 1600, pack: "pure", ...opts }),
  line(14, "מטען קיר Apple 40W", 15000, { final: 8200, pack: "pure", ...opts }),
];
const cartOf = (items) => ({ items, item_count: items.reduce((n, i) => n + i.quantity, 0), total_price: items.reduce((s, i) => s + i.final_line_price, 0), cart_level_discount_applications: [], note: "", attributes: {} });
const groups = (items) => renderWith("snippets/cart-pack-groups.liquid", cartOf(items)).trim();

test("which packs group: a whole pack (its four lines, or _joy_pack_size), at one quantity; anything else does not", () => {
  const phone = line(1, "Apple iPhone 17", 278900);
  assert.equal(groups([phone, ...pure()]), `,pure|${PHONE},`);
  assert.equal(groups([phone, ...pure({ quantity: 2 })]), `,pure|${PHONE},`);
  assert.equal(groups([phone, ...pure().slice(0, 3)]), ","); // a line removed
  const mixed = pure();
  mixed[1].quantity = 2;
  assert.equal(groups([phone, ...mixed]), ","); // one quantity changed
  assert.equal(groups([phone]), ",");
  // A pack of another size says so; the same pack of two phones is two packs.
  assert.equal(groups(pure({ size: 2 }).slice(0, 2)), `,pure|${PHONE},`);
  assert.equal(groups(pure({ size: 4 }).slice(0, 2)), ",");
  assert.equal(groups([...pure(), ...pure({ of: 777 }).map((l) => ({ ...l, key: `${l.key}b` }))]), `,pure|${PHONE},pure|777,`);
});

const block = (items, context = "drawer") => renderWith("snippets/cart-pack.liquid", cartOf(items), { key: `pure|${PHONE}`, context });

test("the block: name, price (the lines' final sum) over the items' sum struck, × for the whole pack, the items behind ״4 פריטים״", () => {
  const html = block(pure());
  assert.match(html, /<li class="cart-pack cart-pack--drawer" id="CartDrawer-Pack-pure-9100000001" data-pack-keys="11:k11 12:k12 13:k13 14:k14" aria-labelledby="CartDrawer-Pack-pure-9100000001-name">/);
  assert.match(html, /id="CartDrawer-Pack-pure-9100000001-name">Pure Pack<\/p>/);
  assert.match(html, /<s class="cart-pack__compare">[\s\S]*?399 ₪<\/s>/); // 119 + 100 + 29.99 + 150
  assert.match(html, /cart-pack__amount">[\s\S]*?218 ₪<\/span>/); // 65 + 55 + 16 + 82
  assert.match(html, /<button type="button" class="cart-pack__remove" id="CartDrawer-Pack-pure-9100000001-remove" aria-label="הסרת Pure Pack מהעגלה" data-pack-remove>/);
  assert.match(html, /<details class="cart-pack__details">\s*<summary class="cart-pack__toggle"[^>]*>\s*<span class="visually-hidden">הצגת <\/span>4 פריטים/);
  assert.match(html, /<ul class="cart-pack__items" role="list" aria-label="הפריטים ב Pure Pack">/);
  assert.equal((html.match(/<li class="cart-pack__item">/g) || []).length, 4);
  // Each item at its own regular price, whole shekels (owner, 19.12: no agorot): 150, and the lens's 29.99 → 30.
  assert.match(html, /title="מטען קיר Apple 40W">מטען קיר Apple 40W&lrm;<\/a>\s*<span class="cart-pack__item-price">150 ₪<\/span>/);
  assert.match(html, /title="מגן עדשות מצלמה Essentials">מגן עדשות מצלמה Essentials&lrm;<\/a>\s*<span class="cart-pack__item-price">30 ₪<\/span>/);
  assert.doesNotMatch(html, /\d\.\d\d ₪/);
  assert.equal((html.match(/class="cart-pack__thumb"/g) || []).length, 4);
  // Said once: no chip and no per line discount rows inside, and no stepper (a pack is in the cart once).
  assert.doesNotMatch(html, /pack-chip|חלק מ|cart-line__discounts|Pure Pack \(iPhone\)|pack-quantity|cart-pack__times/);
  assert.match(block(pure(), "page"), /cart-pack--page" id="CartPage-Pack-/);
});

test("no stepper and no ״× N״, even for a pack left in the cart twice from before; the struck sum in whole shekels", () => {
  const html = block(pure({ quantity: 2 }));
  assert.doesNotMatch(html, /pack-quantity|cart-pack__times|× 2/);
  assert.match(html, /data-pack-remove/);
  // Eilat's item sums: 119 + 100 + 29.99 + 149.99 = 398.98, struck as 399 (as the dialog's "בנפרד 399 ₪").
  const eilat = pure();
  eilat[3] = line(14, "מטען קיר Apple 40W", 14999, { final: 8200, pack: "pure" });
  assert.match(block(eilat), /<s class="cart-pack__compare">[\s\S]*?399 ₪<\/s>/);
  // A pack price that is whole prints whole (a fixed amount off): 219, not 219.00.
  const whole = pure();
  whole[0] = line(11, "כיסוי", 11900, { final: 6600, pack: "pure" });
  assert.match(block(whole), /cart-pack__amount">[\s\S]*?219 ₪<\/span>/);
});

test("the drawer: one block where the pack's first line was, its lines skipped; a broken pack shows its lines", () => {
  const phone = line(1, "Apple iPhone 17", 278900);
  const section = { id: "cart-drawer", settings: {}, blocks: [] };
  const whole = renderWith("sections/cart-drawer.liquid", cartOf([phone, ...pure()]), { section });
  assert.equal((whole.match(/<li\s+class="cart-line /g) || []).length, 1);
  assert.equal((whole.match(/<li class="cart-pack /g) || []).length, 1);
  assert.ok(whole.indexOf("cart-pack ") > whole.indexOf("Apple iPhone 17"));
  const broken = renderWith("sections/cart-drawer.liquid", cartOf([phone, ...pure().slice(0, 3)]), { section });
  assert.equal((broken.match(/<li\s+class="cart-line /g) || []).length, 4);
  assert.doesNotMatch(broken, /cart-pack /);
  assert.match(broken, /pack-chip/);
});

test("the cart page keeps the grouped lines in the form's updates[] (a hidden quantity each, in place)", () => {
  const source = read("sections/main-cart.liquid");
  assert.match(source, /render 'cart-pack', key: pack_key, context: 'page'/);
  assert.match(source, /<li hidden><input type="hidden" name="updates\[\]" value="\{\{ item\.quantity \}\}" form="\{\{ cart_form_id \}\}"><\/li>/);
});

// The block's buttons in the browser: the real assets/cart.js.
const asModule = (source) => "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const flush = (ms = 0) => new Promise((r) => setTimeout(r, ms));

async function mount({ quantity = 1, fails = null } = {}) {
  const html = block(pure({ quantity }));
  const dom = new JSDOM(`<!doctype html><html dir="rtl"><body><cart-count data-count="5">5</cart-count>
    <cart-drawer id="CartDrawer" class="drawer cart-drawer" data-section-id="cart-drawer"><div class="drawer__panel" role="dialog" tabindex="-1">
    <p data-a11y-live></p><cart-items class="drawer__body"><ul class="cart-drawer__lines">${html}</ul></cart-items></div></cart-drawer></body></html>`, { url: "https://joy.test/" });
  const { window } = dom;
  const log = { posts: [], announced: [] };
  window.__log = log;
  window.__fail = fails;
  Object.assign(globalThis, {
    window, document: window.document, HTMLElement: window.HTMLElement, customElements: window.customElements,
    CustomEvent: window.CustomEvent, CSS: { escape: (s) => s }, DOMParser: window.DOMParser,
    location: { origin: "https://joy.test", pathname: "/", assign: () => {} },
  });
  const theme = asModule(`
    export const routes = { root: '/', cart: '/cart', cart_add: '/cart/add', cart_change: '/cart/change', cart_update: '/cart/update', cart_clear: '/cart/clear' };
    export const define = (n, c) => customElements.get(n) || customElements.define(n, c);
    export const emit = () => {};
    export const on = () => () => {};
    export const announce = (m) => window.__log.announced.push(m);
    export const t = (k) => k;
    export const fetchJSON = async () => ({ items: [] });
    export const fetchSections = async () => ({});
    export const postJSON = async (url, body) => {
      window.__log.posts.push({ url, body });
      if (window.__fail) throw new Error(window.__fail);
      return { items: [], sections: {} };
    };
    export const parseHTML = (m) => new DOMParser().parseFromString(m, 'text/html');
    export const replaceContent = () => false;
    export const sectionIdOf = (el) => el?.dataset?.sectionId;
    export class DialogElement extends HTMLElement { connectedCallback() {} disconnectedCallback() {} get isOpen() { return true; } }
    //${Math.random()}
  `);
  const guard = asModule(`export const guardHardwareCart = async () => {}; export const prefetchHardware = () => {};//${Math.random()}`);
  const rec = asModule(`export const recAdded = () => {};//${Math.random()}`);
  await import(asModule(read("assets/cart.js")
    .replace("'@theme/global'", JSON.stringify(theme))
    .replace("'@theme/eilat-hardware-guard'", JSON.stringify(guard))
    .replace("'@theme/rec-tracking'", JSON.stringify(rec)) + `\n//${Math.random()}`));
  return { window, log, $: (s) => window.document.querySelector(s) };
}

test("× removes the whole pack: every line at 0 in one /cart/update.js, with the cart sections", async () => {
  const { log, $ } = await mount();
  $("[data-pack-remove]").click();
  await flush();
  await flush();
  assert.equal(log.posts.length, 1);
  assert.equal(log.posts[0].url, "/cart/update.js");
  assert.deepEqual(log.posts[0].body.updates, { "11:k11": 0, "12:k12": 0, "13:k13": 0, "14:k14": 0 });
  assert.deepEqual(log.posts[0].body.sections.sort(), ["cart-count", "cart-drawer"]);
});

test("× on a pack: a failure says why under the block, and the pack stays", async () => {
  const failing = await mount({ fails: "לא ניתן לעדכן את העגלה" });
  const box = failing.$("[data-pack-error]");
  failing.$("[data-pack-remove]").click();
  await flush(150);
  assert.equal(box.hidden, false);
  assert.equal(box.textContent, "לא ניתן לעדכן את העגלה");
  assert.ok(failing.$("[data-pack-keys]"));
});

// One pack per phone, once (assets/joy-packs.js, flow audit B1): addItems `plan` reads the cart at the start; `skip`
// adds nothing; else it adds first, then takes the named lines out in one /cart/update.js that carries the sections,
// and renders once.
async function cartModule({ cart, failUpdate = false }) {
  const { window, log } = await mount();
  log.renders = [];
  log.order = [];
  const theme = asModule(`
    export const routes = { root: '/', cart: '/cart', cart_add: '/cart/add', cart_change: '/cart/change', cart_update: '/cart/update', cart_clear: '/cart/clear' };
    export const define = (n, c) => customElements.get(n) || customElements.define(n, c);
    export const emit = (name, detail) => window.__log.order.push('emit:' + name + ':' + (detail?.cart ? 'cart' : 'items'));
    export const on = () => () => {};
    export const announce = () => {};
    export const t = (k) => k;
    export const fetchJSON = async (url) => { window.__log.order.push('read:' + url); return ${JSON.stringify(cart)}; };
    export const fetchSections = async () => ({ 'cart-count': '<cart-count data-count="9"></cart-count>' });
    export const postJSON = async (url, body) => {
      window.__log.order.push('post:' + url);
      window.__log.posts.push({ url, body });
      if (${failUpdate} && url === '/cart/update.js') throw new Error('nope');
      return { items: [], sections: { 'cart-count': '<cart-count data-count="' + (url === '/cart/add.js' ? 'add' : 'update') + '"></cart-count>' } };
    };
    export const parseHTML = (m) => new DOMParser().parseFromString(m, 'text/html');
    export const replaceContent = () => false;
    export const sectionIdOf = (el) => el?.dataset?.sectionId;
    export class DialogElement extends HTMLElement { connectedCallback() {} disconnectedCallback() {} get isOpen() { return true; } }
    //${Math.random()}
  `);
  const guard = asModule(`export const guardHardwareCart = async () => { window.__log.order.push('guard'); }; export const prefetchHardware = (items) => window.__log.order.push('prefetch:' + items.length);//${Math.random()}`);
  const rec = asModule(`export const recAdded = () => {};//${Math.random()}`);
  const mod = await import(asModule(read("assets/cart.js")
    .replace("'@theme/global'", JSON.stringify(theme))
    .replace("'@theme/eilat-hardware-guard'", JSON.stringify(guard))
    .replace("'@theme/rec-tracking'", JSON.stringify(rec)) + `\n//${Math.random()}`));
  const count = window.document.createElement("cart-count");
  window.document.body.append(count);
  return { window, log, mod, count };
}

test("addItems plan: the cart read first, the add, then one update with the sections; one render", async () => {
  const cart = { items: [{ key: "a:1", properties: { _joy_pack: "joy", _joy_pack_of: "9" } }, { key: "b:2", properties: {} }] };
  const { log, mod, count } = await cartModule({ cart });
  const res = await mod.addItems([{ id: 5, quantity: 1 }], { open: false, plan: (c) => ({ skip: false, remove: c.items.filter((i) => i.properties._joy_pack === "joy").map((i) => i.key) }) });
  assert.equal(res.replaced, true);
  assert.equal(res.skipped, false);
  assert.deepEqual(log.order.filter((s) => !s.startsWith("emit")).slice(0, 3), ["read:/cart.js", "post:/cart/add.js", "post:/cart/update.js"]);
  const update = log.posts.find((p) => p.url === "/cart/update.js");
  assert.deepEqual(update.body.updates, { "a:1": 0 });
  assert.ok(update.body.sections.includes("cart-count"));
  assert.equal(count.dataset.count, "update", "the end state is what shows");
  assert.ok(log.order.includes("emit:cart:updated:cart"));
});

test("addItems plan: skip adds nothing; nothing to remove is a plain add; a failed update keeps the new lines", async () => {
  const skip = await cartModule({ cart: { items: [{ key: "a:1", properties: { _joy_pack: "joy", _joy_pack_of: "9" } }] } });
  const skipped = await skip.mod.addItems([{ id: 5 }], { open: true, plan: () => ({ skip: true, remove: [] }) });
  assert.equal(skipped.skipped, true);
  assert.deepEqual(skip.log.posts, []);
  assert.equal(skip.log.order.some((s) => s.startsWith("emit")), false, "no render, no cart:updated, no drawer from the add");

  const plain = await cartModule({ cart: { items: [] } });
  const res = await plain.mod.addItems([{ id: 5 }], { open: false, plan: () => ({ skip: false, remove: [] }) });
  assert.equal(res.replaced, false);
  assert.deepEqual(plain.log.posts.map((p) => p.url), ["/cart/add.js"]);
  assert.equal(plain.count.dataset.count, "add");

  const failing = await cartModule({ cart: { items: [{ key: "a:1", properties: {} }] }, failUpdate: true });
  const after = await failing.mod.addItems([{ id: 5 }], { open: false, plan: () => ({ skip: false, remove: ["a:1"] }) });
  assert.equal(after.replaced, false);
  assert.equal(failing.count.dataset.count, "9", "repainted from the server");

  // Without a plan the cart is not read at all.
  const none = await cartModule({ cart: { items: [] } });
  await none.mod.addItems([{ id: 5 }], { open: false });
  assert.equal(none.log.order.some((s) => s.startsWith("read:")), false);
  // Nothing to read ahead in this store (Eilat reads its hardware flags here).
  assert.equal(none.mod.prepareAdd([{ id: 1 }, { id: 2 }]), undefined);
});
