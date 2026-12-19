// On phones the packs replace the per item kit (the owner, 18.12.2026): sections/main-product prints the kit only when
// snippets/joy-packs prints nothing, and snippets/cart-upsell offers the packs instead of single items. Rendered with
// liquidjs over the theme's own files (CI installs it), the phone carrying both the packs and the reviewed kit.
const test = require("node:test");
const assert = require("node:assert/strict");
const { Tag } = require("liquidjs");
const { engine, catalogue, iphone17, TODAY_GROUPS } = require("./upsell-kit-harness.cjs");
const { render, phone, fixture, productIdOf } = require("./joy-packs-harness.cjs");

// {% style %}, {% form %} and {% javascript %} print what they hold (the form tag's own <form> is not needed here).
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

// The iPhone 17 with its packs (fixtures/joy-packs-models.json) and today's reviewed kit (upsell-kit-harness).
function pilot({ edit } = {}) {
  const c = catalogue();
  const product = phone({ model: "iPhone 17", edit });
  const kit = iphone17({ groups: TODAY_GROUPS, products: Object.values(c) });
  Object.assign(product.metafields.custom, kit.metafields.custom);
  product.title = kit.title;
  return { product, c };
}
const soldOut = (data, refs) => refs.forEach((r) => { r.available = false; });

const section = {
  id: "main",
  settings: {},
  blocks: [
    { id: "picker", type: "variant_picker", settings: {} },
    { id: "price", type: "price", settings: {} },
    { id: "buy", type: "buy_buttons", settings: {} },
    { id: "addons", type: "addons", settings: {} },
  ],
};

const renderPage = ({ product, settings = {} }) =>
  render("sections/main-product.liquid", {
    product,
    section,
    cart: { items: [] },
    images: {},
    routes: { cart_url: "/cart", root_url: "/" },
    request: { locale: { iso_code: "he" } },
    settings: { packs_enabled: true, ...settings },
  });

test("product page: packs on and a pack available, the packs only, no kit", () => {
  const { product } = pilot();
  const html = renderPage({ product });
  assert.match(html, /<joy-packs/);
  assert.doesNotMatch(html, /<product-addons/);
  assert.doesNotMatch(html, /data-pa-mode="kit"/);
});

test("product page: packs off, the kit as today and no packs", () => {
  const { product } = pilot();
  const html = renderPage({ product, settings: { packs_enabled: false } });
  assert.doesNotMatch(html, /<joy-packs/);
  assert.match(html, /data-pa-mode="kit"/);
});

test("product page: packs on but no pack available (an item of each sold out), the kit as today", () => {
  const { product } = pilot({ edit: soldOut });
  const html = renderPage({ product });
  assert.doesNotMatch(html, /<joy-packs/);
  assert.match(html, /data-pa-mode="kit"/);
});

// The cart: the phone first, then the given accessory lines.
const cartWith = (product, lines = []) => ({
  items: [{ product, product_id: product.id, variant: product.selected_or_first_available_variant, requires_shipping: true, properties: {} }].concat(
    lines.map((l) => ({ product: l.product || l, product_id: (l.product || l).id, variant: (l.product || l).selected_or_first_available_variant, requires_shipping: true, properties: l.properties || {} })),
  ),
});
const renderCart = ({ cart, settings = {}, context = "drawer" }) =>
  render("snippets/cart-upsell.liquid", { cart, context, routes: { cart_url: "/cart" }, settings: { packs_enabled: true, ...settings } });

test("cart: a pilot phone with no pack, the missing needs row offers the packs (one row, the cart's slot)", () => {
  const { product } = pilot();
  const drawer = renderCart({ cart: cartWith(product) });
  assert.match(drawer, /<joy-packs-offer/);
  assert.doesNotMatch(drawer, /<cart-upsell/);
  assert.doesNotMatch(drawer, /data-cu-need=/);
  assert.match(drawer, /data-rec-source="joy_packs"/);
  assert.match(drawer, /data-rec-slot="drawer"/);
  assert.match(drawer, new RegExp(`data-product-id="${product.id}"`));
  assert.match(drawer, new RegExp(`href="${product.url}#joy-packs"`));
  assert.match(drawer, /iPhone 17 נוסף לעגלה/);
  assert.match(drawer, /data-script="\/assets\/joy-packs\.js"/);
  // The offer only: no dialog, no banner in the cart (the dialog comes from sections/joy-packs-popup).
  assert.doesNotMatch(drawer, /<dialog|jp-banner/);
  const page = renderCart({ cart: cartWith(product), context: "page" });
  assert.match(page, /data-rec-slot="cart"/);
});

test("cart: a pack of this phone in the cart, nothing is suggested for it", () => {
  const { product, c } = pilot();
  const line = { product: c.case1, properties: { _joy_pack: "pure", _joy_pack_name: "Pure Pack", _joy_pack_of: String(product.id) } };
  const html = renderCart({ cart: cartWith(product, [line]) });
  assert.doesNotMatch(html, /<joy-packs-offer|<cart-upsell/);
  // A pack of another phone does not count.
  const other = { product: c.case1, properties: { _joy_pack: "pure", _joy_pack_name: "Pure Pack", _joy_pack_of: "999" } };
  assert.match(renderCart({ cart: cartWith(product, [other]) }), /<joy-packs-offer/);
});

test("cart: packs off, or no pack available, the single items as today", () => {
  const { product } = pilot();
  const off = renderCart({ cart: cartWith(product), settings: { packs_enabled: false } });
  assert.doesNotMatch(off, /<joy-packs-offer/);
  assert.match(off, /<cart-upsell/);
  assert.match(off, /data-rec-source="cart_upsell"/);
  assert.match(off, /data-cu-need=/);
  const none = renderCart({ cart: cartWith(pilot({ edit: soldOut }).product) });
  assert.doesNotMatch(none, /<joy-packs-offer/);
  assert.match(none, /data-cu-need=/);
});

test("cart: every need already covered, no row at all (no offer either)", () => {
  const { product, c } = pilot();
  const html = renderCart({ cart: cartWith(product, [c.case1, c.screen1, c.charger1, c.cable1]) });
  assert.doesNotMatch(html, /<joy-packs-offer|<cart-upsell/);
});

test("cart: the phone's pack items bought one by one (titles no rule reads) cover every need: no packs row (B2)", () => {
  const { product } = pilot();
  const item = (barcode) => {
    const v = fixture().variants.find((x) => x.barcode === barcode);
    const p = { id: productIdOf(v), title: "Clear", type: "אחר", tags: [], handle: `item-${v.id}`, selected_or_first_available_variant: { id: v.id, metafields: { shipping: {} } }, metafields: { custom: {} } };
    return { product: p, product_id: p.id, variant_id: v.id, variant: p.selected_or_first_available_variant, requires_shipping: true, properties: {} };
  };
  const base = cartWith(product);
  const all = { items: base.items.concat(["7290120600782", "733045359078", "733045359566", "34780000000"].map(item)) };
  assert.doesNotMatch(renderCart({ cart: all }), /<joy-packs-offer|<cart-upsell/);
  // Two of the four: the packs row as before.
  const some = { items: base.items.concat(["7290120600782", "733045359566"].map(item)) };
  assert.match(renderCart({ cart: some }), /<joy-packs-offer/);
});

test("the popup section prints the dialog without the banner", () => {
  const { product } = pilot();
  const html = render("sections/joy-packs-popup.liquid", { product, cart: { items: [] }, images: {}, routes: { cart_url: "/cart" }, settings: { packs_enabled: true } });
  assert.match(html, /<joy-packs/);
  assert.match(html, /<dialog class="jp-dialog"/);
  assert.doesNotMatch(html, /jp-banner|jp-entry/);
  assert.match(html, /data-rec-source="joy_packs" data-rec-slot="pdp_packs"/);
});
