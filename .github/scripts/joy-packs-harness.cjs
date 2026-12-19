// Shared by joy-packs.test.cjs, joy-packs-js.test.cjs and joy-packs-preview.cjs: the owner's packs for the eight pilot
// phones at national prices (fixtures/joy-packs-models.json, from bundles-proposal-2026-12-18.csv; every item as the
// national storefront has it) as the Liquid objects Shopify would hand snippets/joy-packs:
// custom.joy_packs (json) and custom.joy_pack_variants (list.variant_reference).
const fs = require("node:fs");
const path = require("node:path");
const { Tag } = require("liquidjs");
const { engine, render } = require("./upsell-kit-harness.cjs");

// {% stylesheet %} (snippets/quantity-input, under snippets/cart-line) and {% schema %} (sections) print nothing.
for (const name of ["stylesheet", "schema"]) {
  engine.registerTag(name, class extends Tag {
    constructor(token, remain, liquid) {
      super(token, remain, liquid);
      while (remain.length && remain.shift().name !== `end${name}`);
    }
    render() {}
  });
}

// image_url gives the picture's own address, so the tests can tell which banner or stage was printed.
engine.registerFilter("image_url", (image) => image?.src || "https://cdn/img.jpg");

const fixture = () => JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/joy-packs-models.json"), "utf8"));
const MODELS = Object.keys(fixture().models);
const idOf = (barcode) => fixture().variants.find((v) => v.barcode === barcode)?.id;

// The fixture lists variants only: each item stands for a product of its own, with an id made from the variant's.
const productIdOf = (v) => Number(`9${String(v.id).slice(-9)}`);

// A variant reference as Liquid sees it: its own price, availability and photo, its product's title and status.
function variantRef(v, { available = v.available, published = true, image = v.image } = {}) {
  const photo = image ? { src: image, width: 800, height: 800 } : null;
  const single = !v.variant_title;
  return {
    id: v.id,
    title: single ? "Default Title" : v.variant_title,
    price: v.price,
    available,
    url: `/products/item-${v.id}?variant=${v.id}`,
    featured_media: photo ? { preview_image: photo } : null,
    featured_image: photo,
    metafields: { shipping: {} },
    product: {
      id: productIdOf(v),
      title: v.product_title,
      vendor: v.vendor || "",
      available,
      published_at: published ? "2026-01-01" : null,
      has_only_default_variant: single,
      featured_media: photo ? { preview_image: photo } : null,
    },
  };
}

// The phone. `edit(data, refs)` changes the JSON or the references before they go in; `variantOptions` per variant id;
// `images(v)` replaces a variant's photo (the tests run without photos unless they ask).
function phone({ model = "iPhone 17", edit, variantOptions = {}, images } = {}) {
  const f = fixture();
  const m = f.models[model];
  const data = m.joy_packs;
  const used = new Set(data.packs.flatMap((p) => p.items.map((i) => i.variant)));
  const refs = f.variants.filter((v) => used.has(v.id)).map((v) => variantRef(v, { ...(images ? { image: images(v) } : {}), ...(variantOptions[v.id] || {}) }));
  edit?.(data, refs, f);
  const variant = { id: 51, price: 278900, available: true, url: `/products/${m.product.handle}?variant=51`, metafields: { shipping: {} } };
  return {
    id: m.product.id,
    handle: m.product.handle,
    url: `/products/${m.product.handle}`,
    title: m.product.title,
    vendor: m.product.vendor,
    type: "מכשירים",
    tags: [],
    variants: [variant],
    selected_or_first_available_variant: variant,
    metafields: {
      custom: {
        joy_packs: { type: "json", value: data },
        joy_pack_variants: { type: "list.variant_reference", value: refs },
      },
    },
  };
}

const renderPacks = ({ product = phone(), settings = {}, cart = { items: [] }, images = {} } = {}) =>
  render("snippets/joy-packs.liquid", {
    product,
    variant: product.selected_or_first_available_variant,
    uid: "main",
    cart,
    images,
    routes: { cart_url: "/cart" },
    settings: { packs_enabled: true, ...settings },
  });

module.exports = { render, fixture, MODELS, idOf, productIdOf, variantRef, phone, renderPacks };
