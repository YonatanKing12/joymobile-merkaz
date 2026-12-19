// Shared by upsell-kit.test.cjs and upsell-kit-js.test.cjs: liquidjs over the theme's snippets, and a small catalogue.
const fs = require("node:fs");
const path = require("node:path");
const { Liquid, Tag } = require("liquidjs");

const root = path.resolve(__dirname, "../..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const strip = (source) => source.replace(/\{%-?\s*doc\s*-?%\}[\s\S]*?\{%-?\s*enddoc\s*-?%\}/, "");
const locale = JSON.parse(read("locales/he.default.json").replace(/^\/\*[\s\S]*?\*\/\s*/, ""));
const lookup = (key) => key.split(".").reduce((node, part) => node?.[part], locale);

// Snippets that only draw (image, icon, swatch colour) are stubbed; the logic snippets are the theme's own.
const stubs = {
  image: "<img class=\"{{ class }}\" alt=\"\">",
  icon: "<svg data-icon=\"{{ name }}\" width=\"16\" height=\"16\"></svg>",
  "color-swatch": "--swatch-color: #000;",
};
const engine = new Liquid({
  root: path.join(root, "snippets"),
  extname: ".liquid",
  fs: {
    readFileSync: (file) => {
      const name = path.basename(file, ".liquid");
      return name in stubs ? stubs[name] : strip(fs.readFileSync(file, "utf8"));
    },
    readFile: async (file) => engine.options.fs.readFileSync(file),
    existsSync: (file) => path.basename(file, ".liquid") in stubs || fs.existsSync(file),
    exists: async (file) => engine.options.fs.existsSync(file),
    resolve: (dir, file, ext) => path.join(dir, file + ext),
    contains: () => true,
    dirname: path.dirname,
    sep: path.sep,
  },
});
engine.registerFilter("t", (key, ...args) => {
  // liquidjs hands keyword arguments over as [name, value] pairs.
  const vars = Object.fromEntries(args.filter(Array.isArray));
  const value = lookup(key);
  if (typeof value !== "string") throw new Error(`missing translation ${key}`);
  return value.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => vars[k] ?? "");
});
engine.registerFilter("money_without_trailing_zeros", (cents) => `${Math.round(Number(cents) / 100).toLocaleString("en-US")} ₪`);
engine.registerFilter("image_url", () => "https://cdn/img.jpg");
engine.registerFilter("asset_url", (name) => `/assets/${name}`);
engine.registerFilter("stylesheet_tag", (url) => `<link href="${url}">`);
engine.registerTag("doc", class extends Tag {
  constructor(token, remain, liquid) {
    super(token, remain, liquid);
    while (remain.length) {
      const t = remain.shift();
      if (t.name === "enddoc") break;
    }
  }
  render() {}
});

let ids = 1000;
function accessory(title, tags, { price = 9900, vendor = "Apple", available = true, photo = true, colors, soldOut = [] } = {}) {
  const id = ids++;
  const handle = title.toLowerCase().replace(/[^a-z0-9א-ת]+/g, "-") + `-${id}`;
  const variants = (colors || ["Default Title"]).map((c, i) => ({
    id: id * 100 + i, price, title: c, available: !soldOut.includes(i), metafields: { shipping: {} }, featured_media: null,
    url: `/products/${handle}?variant=${id * 100 + i}`,
  }));
  const options_with_values = colors
    ? [{ name: "צבע", values: colors.map((c, i) => Object.assign(new String(c), { available: variants[i].available, variant: variants[i] })) }]
    : [];
  return {
    id, handle, title, vendor, type: "א.אביזרים", tags, available, published_at: available ? "2026-01-01" : "2026-01-01",
    featured_media: photo ? { preview_image: { src: "x" } } : null,
    selected_or_first_available_variant: variants.find((v) => v.available) || variants[0], variants, options_with_values, url: `/products/${handle}`,
  };
}

function iphone17({ groups, products }) {
  return {
    id: 1, handle: "apple-iphone-17", title: "Apple iPhone 17 256GB ירוק", vendor: "Apple", type: "מכשירים", tags: [],
    metafields: {
      custom: {
        joy_addon_groups: { value: { version: 1, groups } },
        joy_addon_products: { type: "list.product_reference", value: products },
      },
    },
    variants: [{ id: 11, price: 278900, available: true, metafields: { shipping: {} } }],
    selected_or_first_available_variant: { id: 11, price: 278900, available: true, metafields: { shipping: {} } },
  };
}

const TODAY_GROUPS = [
  { label: "כיסויים", word: "כיסוי", tag: "joy-fit-v1-iphone-17-case" },
  { label: "מגני מסך", word: "מגן מסך", tag: "joy-fit-v1-iphone-17-screen" },
  { label: "מטענים", word: "מטען", tag: "joy-fit-v1-usb-c-charger" },
  { label: "כבלים", word: "כבל", tag: "joy-fit-v1-usb-c-cable" },
  { label: "אוזניות", word: "AirPods", tag: "joy-fit-v1-airpods" },
];

const catalogue = () => {
  ids = 1000;
  return {
    case1: accessory("כיסוי PureGear Hard Shell ל-iPhone 17", ["joy-fit-v1-iphone-17-case"], { price: 11900, vendor: "PureGear", colors: ["שחור", "כחול"] }),
    case2: accessory("כיסוי OtterBox ל-iPhone 17", ["joy-fit-v1-iphone-17-case"], { price: 16400, vendor: "OtterBox" }),
    screen1: accessory("מגן זכוכית PureGear ל-iPhone 17", ["joy-fit-v1-iphone-17-screen"], { price: 7000, vendor: "PureGear" }),
    samsungCharger: accessory("מטען קיר Samsung 45W", ["joy-fit-v1-usb-c-charger"], { price: 12900, vendor: "Samsung" }),
    charger1: accessory("מטען קיר Apple 20W USB-C", ["joy-fit-v1-usb-c-charger"], { price: 9900 }),
    charger2: accessory("מטען Essentials 20W", ["joy-fit-v1-usb-c-charger"], { price: 6900, vendor: "Essentials" }),
    cable1: accessory("כבל USB-C Apple", ["joy-fit-v1-usb-c-cable"], { price: 8900 }),
    lens1: accessory("מגן עדשה ESN ל-iPhone 17", ["joy-fit-v1-iphone-17-lens"], { price: 4900, vendor: "ESN" }),
    airpods: accessory("Apple AirPods 4", ["joy-fit-v1-airpods"], { price: 59900 }),
  };
};

// settings, shop and cart are globals in Shopify: every rendered snippet sees them, so they go in as liquidjs globals too.
const render = (file, ctx) => {
  const scope = { settings: {}, shop: { metafields: { shipping: {} }, money_format: "{{amount_no_decimals}} ₪" }, ...ctx };
  const globals = { settings: scope.settings, shop: scope.shop, ...(scope.cart ? { cart: scope.cart } : {}) };
  return engine.renderSync(engine.parse(strip(read(file))), scope, { globals });
};

module.exports = { engine, stubs, strip, read, render, accessory, catalogue, iphone17, TODAY_GROUPS };
