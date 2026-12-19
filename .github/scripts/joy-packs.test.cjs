// "חבילות אביזרים" (snippets/joy-packs, the cart chip in snippets/cart-line), rendered with liquidjs over the theme's
// own snippets (CI installs it: npm install --no-save liquidjs@10). The data is the owner's iPhone 17 proposal.
const test = require("node:test");
const assert = require("node:assert/strict");
const { render, fixture, MODELS, idOf, productIdOf, phone, renderPacks } = require("./joy-packs-harness.cjs");

// The iPhone 17 items (barcodes → the national variant ids of the fixture).
const LENS = idOf("733045359566"); // in all three iPhone 17 packs
const CHARGER_40W = idOf("195950674200"); // Pure and Premium
const JOY_CASE = idOf("7290120600782");
const OTTERBOX = idOf("840434730087"); // Premium only

const cards = (html) => [...html.matchAll(/data-jp-pack="(\w+)"/g)].map((m) => m[1]);
const card = (html, key) => html.split(/<li\s+class="jp-card/).find((part) => part.includes(`data-jp-pack="${key}"`)) || "";
const lines = (html, key) => [...card(html, key).matchAll(/<li class="jp-line" data-jp-variant="\d+" title="[^"]*">([^<]*)&lrm;<\/li>/g)].map((m) => m[1]);
const addLabel = (html, key) => card(html, key).match(/<button type="button" class="jp-card__add" aria-label="([^"]*)" data-jp-add>([^<]*)<\/button>/)?.slice(1) || [];
const price = (html, key) => (card(html, key).match(/<p class="jp-card__price">([\s\S]*?)<\/p>/)?.[1] || "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
const apart = (html, key) => card(html, key).match(/<p class="jp-card__apart">([^<]*)<\/p>/)?.[1];
const art = (html, key) => card(html, key).match(/<img\s+class="jp-card__art"\s+src="([^"]+)"\s+srcset="([^"]+)"/)?.slice(1);
const logo = (html, key) => card(html, key).match(/<img class="jp-card__logo" src="([^"]+)" alt="" aria-hidden="true"/)?.[1];

test("three packs: the priciest first, Pure in the middle and highlighted; nothing chosen in advance", () => {
  const html = renderPacks();
  assert.deepEqual(cards(html), ["premium", "pure", "joy"]);
  assert.doesNotMatch(html, /checked|type="radio"/);
  assert.equal((html.match(/jp-card__badge/g) || []).length, 1);
  assert.match(card(html, "pure"), /jp-card--best/);
  assert.match(card(html, "pure"), /<span class="jp-card__badge">הכי משתלם<\/span>/);
  // Every pack has its own filled add button, in the store's own words ("הוספה לעגלה", as the page's button, B11); its
  // name and price are in the button's label.
  assert.deepEqual(addLabel(html, "pure"), ["הוספה לעגלה: Pure Pack ב 258 ₪", "הוספה לעגלה"]);
  assert.deepEqual(addLabel(html, "joy"), ["הוספה לעגלה: Joy Pack ב 223 ₪", "הוספה לעגלה"]);
  assert.deepEqual(addLabel(html, "premium"), ["הוספה לעגלה: Premium Pack ב 317 ₪", "הוספה לעגלה"]);
  assert.doesNotMatch(html, /הוספה לסל/);
  // Each row is a list item named by its pack (the name is drawn in the picture, and here for screen readers).
  assert.match(card(html, "pure"), /aria-labelledby="JoyPack-main-pure-name"/);
  assert.match(card(html, "pure"), /<h3 class="jp-card__name visually-hidden" id="JoyPack-main-pure-name">Pure Pack<\/h3>/);
  // The way out: a quiet text button.
  assert.match(html, /<button type="button" class="jp-dialog__exit" data-jp-exit>המשך בלי חבילה<\/button>/);
});

test("prices: whole shekels to the nearest, ״בלבד״ and ״בנפרד״, no struck out price", () => {
  const html = renderPacks();
  assert.doesNotMatch(html, /<s[ >]|line-through/);
  assert.equal(price(html, "pure"), "258 ₪ בלבד");
  assert.match(card(html, "pure"), /<span class="jp-card__amount" dir="ltr">258 ₪<\/span> <span class="jp-card__only">בלבד<\/span>/);
  assert.equal(apart(html, "pure"), "בנפרד 470 ₪");
  assert.equal(apart(html, "joy"), "בנפרד 306 ₪");
  assert.equal(apart(html, "premium"), "בנפרד 494 ₪");
  assert.equal(price(html, "joy"), "223 ₪ בלבד");
  assert.equal(price(html, "premium"), "317 ₪ בלבד");
  // The saving is said once, in the line under the heading; the rows show the two prices only.
  assert.doesNotMatch(html.replace(/jp-dialog__hook[^>]*>[^<]*</, ""), /חוסכים/);
  // Down below half a shekel: with the lens at 29.20 Joy separately rounds down.
  const cheapLens = renderPacks({ product: phone({ edit: (data, refs) => (refs.find((r) => r.id === LENS).price = 2920) }) });
  assert.equal(apart(cheapLens, "joy"), "בנפרד 300 ₪");
});

test("the header: ״חבילות אביזרים ל iPhone 17״, the hook from the JSON (or the box line by default), the best saving", () => {
  const html = renderPacks();
  assert.match(html, /<h2 class="jp-dialog__title"[^>]*>חבילות אביזרים ל iPhone 17<\/h2>/);
  assert.doesNotMatch(html, /מותאם בדיוק/);
  assert.match(html, /jp-dialog__hook[^>]*>בקופסה אין מטען, כיסוי או מגן מסך · חוסכים עד 212 ₪</);
  const own = renderPacks({ product: phone({ edit: (data) => (data.hook = "בקופסה אין מטען") }) });
  assert.match(own, /jp-dialog__hook[^>]*>בקופסה אין מטען · חוסכים עד 212 ₪</);
  const none = renderPacks({ product: phone({ edit: (data) => (data.hook = "") }) });
  assert.match(none, /jp-dialog__hook[^>]*>4 אביזרים שמתאימים בדיוק, במחיר חבילה · חוסכים עד 212 ₪</);
  const byDefault = renderPacks({ product: phone({ edit: (data) => delete data.hook }) });
  assert.match(byDefault, /jp-dialog__hook[^>]*>בקופסה אין מטען, כיסוי או מגן מסך · חוסכים עד 212 ₪</);
  // The confirmation is printed hidden; the script shows it after the phone's add.
  assert.match(html, /<p class="jp-dialog__added" role="status" data-jp-confirm hidden>[\s\S]*iPhone 17 נוסף לעגלה/);
  // The words the script switches to: "מוסיף…" while the phone's add is on its way, a replaced pack, and the way out.
  assert.match(html, /data-adding="מוסיף את iPhone 17 לעגלה…"/);
  assert.match(html, /data-device-added="iPhone 17 נוסף לעגלה"/);
  assert.match(html, /data-replaced="החבילה הוחלפה ל-@pack@"/);
  assert.match(html, /data-exit-label="המשך בלי חבילה"/);
  assert.match(html, /data-close-label="סגירה"/);
  // The pictures are illustrations: said once, at the bottom.
  assert.match(html, /<p class="jp-dialog__footnote">התמונות להמחשה<\/p>/);
});

test("the four lines: the JSON's label, with the store's full name in its title; no ״שדרוג״", () => {
  const html = renderPacks();
  assert.deepEqual(lines(html, "joy"), ["כיסוי שקוף GripCase", "זכוכית מגן PureGear", "מגן מצלמה Essentials", "מטען Apple 20W"]);
  assert.deepEqual(lines(html, "pure"), ["כיסוי PureGear עם MagSafe", "זכוכית מלאה PureGear", "מגן מצלמה Essentials", "מטען מהיר Apple 40W"]);
  assert.deepEqual(lines(html, "premium"), ["כיסוי OtterBox שקוף עמיד לנפילות", "זכוכית מלאה PureGear", "מגן מצלמה Essentials", "מטען מהיר Apple 40W"]);
  assert.doesNotMatch(html, /שדרוג|jp-check__up/);
  assert.match(card(html, "pure"), /title="כיסוי לאייפון 17 תומך MagSafe עם במפרים PureGear Hard Shell"/);
  assert.match(card(html, "pure"), /<ul class="jp-card__lines" role="list" aria-label="הפריטים ב Pure Pack">/);
  // Only the four lines carry the variants (the payload reads them).
  assert.equal((card(html, "pure").match(/data-jp-variant=/g) || []).length, 4);
  const noLabels = renderPacks({ product: phone({ edit: (data) => data.packs.forEach((p) => p.items.forEach((i) => delete i.label)) }) });
  assert.deepEqual(lines(noLabels, "pure"), ["כיסוי PureGear", "מגן מסך PureGear", "מגן מצלמה Essentials", "מטען Apple"]);
});

test("no clutter: no toggles, item photos, collage, details, chips or outline buttons; the same row at every width", () => {
  const html = renderPacks({ product: phone({ images: (v) => `https://cdn.shopify.com/${v.barcode}.jpg` }) });
  assert.doesNotMatch(html, /jp-card__toggle|data-jp-toggle|jp-card__more|jp-shots|jp-shot|jp-full|<details|מה בדיוק בחבילה|jp-dialog__fits|button--outline|jp-card__save|is-open/);
  // The item photos are only checked (no photo, no pack), never printed.
  assert.doesNotMatch(html, /cdn\.shopify\.com\/\d+\.jpg/);
  // No success screen markup: after a pack the cart itself shows (assets/joy-packs.js).
  assert.doesNotMatch(html, /jp-success|data-jp-success|data-view=/);
});

test("the highlighted pack goes in the middle whatever its place in the list", () => {
  const first = renderPacks({ product: phone({ edit: (data) => data.packs.unshift(data.packs.splice(1, 1)[0]) }) });
  assert.deepEqual(cards(first), ["premium", "pure", "joy"]);
  const noBest = renderPacks({ product: phone({ edit: (data) => delete data.packs[1].highlight }) });
  assert.deepEqual(cards(noBest), ["premium", "pure", "joy"]);
  assert.doesNotMatch(noBest, /jp-card__badge/);
});

test("a pack with an item sold out, unpublished or not in the references is not shown", () => {
  const soldOut = renderPacks({ product: phone({ variantOptions: { [CHARGER_40W]: { available: false } } }) });
  assert.deepEqual(cards(soldOut), ["joy"]);
  assert.doesNotMatch(soldOut, /jp-card__badge/);
  const unpublished = renderPacks({ product: phone({ variantOptions: { [JOY_CASE]: { published: false } } }) });
  assert.deepEqual(cards(unpublished), ["premium", "pure"]); // two packs: by price, the priciest first
  const missing = renderPacks({ product: phone({ edit: (data, refs) => refs.splice(refs.findIndex((r) => r.id === OTTERBOX), 1) }) });
  assert.deepEqual(cards(missing), ["pure", "joy"]);
});

test("no pack available, the setting off, a JSON not of version 1 or no references: nothing at all", () => {
  assert.equal(renderPacks({ product: phone({ variantOptions: { [LENS]: { available: false } } }) }).trim(), ""); // the lens is in all three
  assert.equal(renderPacks({ settings: { packs_enabled: false } }).trim(), "");
  assert.equal(renderPacks({ product: phone({ edit: (data) => (data.version = 2) }) }).trim(), "");
  assert.equal(renderPacks({ product: phone({ edit: (data, refs) => refs.splice(0) }) }).trim(), "");
});

test("a pack that saves less than a shekel is not shown; ids may be gids", () => {
  // Joy separately is 306: at 306 or more it saves nothing.
  for (const price of [306, 350]) {
    assert.deepEqual(cards(renderPacks({ product: phone({ edit: (data) => (data.packs[0].price = price) }) })), ["premium", "pure"]);
  }
  const oneShekel = renderPacks({ product: phone({ edit: (data) => (data.packs[0].price = 305) }) });
  assert.deepEqual(cards(oneShekel), ["premium", "pure", "joy"]);
  const gid = renderPacks({ product: phone({ edit: (data) => data.packs.forEach((p) => p.items.forEach((i) => (i.variant = `gid://shopify/ProductVariant/${i.variant}`))) }) });
  assert.deepEqual(cards(gid), ["premium", "pure", "joy"]);
});

test("the promo picture follows the phone's maker and the pack: iPhone's or Galaxy's, 887w and 1774w; another maker gets the tinted row", () => {
  const html = renderPacks();
  for (const key of ["joy", "pure", "premium"]) {
    assert.deepEqual(art(html, key), [
      `/assets/joy-packs-promo-iphone-${key}-887.webp`,
      `/assets/joy-packs-promo-iphone-${key}-887.webp 887w, /assets/joy-packs-promo-iphone-${key}-1774.webp 1774w`,
    ]);
    assert.match(card(html, key), new RegExp(`^ jp-card--${key}`));
  }
  assert.match(card(html, "pure"), /width="1774"\s+height="887"\s+alt=""\s+loading="lazy"/);
  const galaxy = renderPacks({ product: phone({ model: "Galaxy S26" }) });
  assert.equal(art(galaxy, "pure")[0], "/assets/joy-packs-promo-galaxy-pure-887.webp");
  assert.doesNotMatch(galaxy, /promo-iphone/);
  // "Galaxy" in the title is enough when the vendor is off.
  const offVendor = phone({ model: "Galaxy S26" });
  offVendor.vendor = "JOY Mobile";
  assert.equal(art(renderPacks({ product: offVendor }), "joy")[0], "/assets/joy-packs-promo-galaxy-joy-887.webp");
  // Another maker: no picture, the row on its tone, the name as text.
  const other = phone();
  other.vendor = "Xiaomi";
  other.title = "Xiaomi 17 Pro 512GB";
  const xiaomi = renderPacks({ product: other });
  assert.doesNotMatch(xiaomi, /jp-card__art|joy-packs-promo|jp-card__logo/);
  assert.match(card(xiaomi, "pure"), /jp-card--pure jp-card--best jp-card--plain/);
  assert.match(card(xiaomi, "pure"), /<h3 class="jp-card__name" id="JoyPack-main-pure-name">Pure Pack<\/h3>/);
  // A key that is none of joy / pure / premium: the highlighted pack is Pure's picture, the priciest Premium's, the rest Joy's.
  const renamed = renderPacks({ product: phone({ edit: (data) => data.packs.forEach((p, i) => (p.key = `pack-${i}`)) }) });
  assert.deepEqual(["pack-0", "pack-1", "pack-2"].map((k) => art(renamed, k)[0].match(/iphone-(\w+)-887/)[1]), ["joy", "pure", "premium"]);
  // A drawn picture the JSON may name is never used: the theme's pictures only.
  const told = renderPacks({ product: phone({ edit: (data) => (data.packs[1].image = "pure-pack.webp") }), images: { "pure-pack.webp": { src: "https://cdn/pure-pack.webp" } } });
  assert.doesNotMatch(told, /pure-pack\.webp/);
});

test("JOY's mark is drawn in the owner's pictures: no overlay logo (18.12)", () => {
  const html = renderPacks();
  assert.equal((html.match(/class="jp-card__logo"/g) || []).length, 0);
});

// What a label may say about its item, checked against the item's own title: a wattage, MagSafe, magnets, a cable, a
// colour, "full", a series or a brand it names must be in the title (or the brand in the vendor).
function labelLies(label, title, vendor = "") {
  const lies = [];
  for (const [, n] of label.matchAll(/(\d+)\s?W/g)) {
    if (!new RegExp(`(^|\\D)${n}(\\s?W|\\s?וואט|-\\d+\\s?W)`).test(title)) lies.push(`${n}W`);
  }
  const words = { MagSafe: /magsafe/i, "מגנט": /מגנט/, "כבל": /כבל/, "שקוף": /שקוף/, "שחור": /שחור/, "מלא": /מלא/, SafeSnap: /safesnap/i };
  for (const [word, re] of Object.entries(words)) if (label.includes(word) && !re.test(title)) lies.push(word);
  for (const brand of ["GripCase", "PureGear", "Essentials", "Apple", "OtterBox", "JoyShell", "Samsung"]) {
    if (label.includes(brand) && !title.includes(brand) && vendor !== brand) lies.push(brand);
  }
  return lies;
}

test("every label of every pilot phone is true of its exact variant", () => {
  const f = fixture();
  const byId = new Map(f.variants.map((v) => [v.id, v]));
  const checked = [];
  for (const model of MODELS) {
    for (const pack of f.models[model].joy_packs.packs) {
      for (const item of pack.items) {
        const v = byId.get(item.variant);
        const title = v.variant_title ? `${v.product_title} / ${v.variant_title}` : v.product_title;
        assert.deepEqual(labelLies(item.label, title, v.vendor), [], `${model} ${pack.name}: "${item.label}" on "${title}"`);
        checked.push(item.label);
      }
    }
  }
  assert.equal(checked.length, 8 * 3 * 4);
  // The check itself catches what the owner saw: a 40W claim on a 20W charger, MagSafe on a case with magnets.
  assert.deepEqual(labelLies("מטען מהיר 40W", "ראש מטען בית בהספק 20 וואט Essentials"), ["40W"]);
  assert.deepEqual(labelLies("כיסוי PureGear עם MagSafe", "כיסוי לגלקסי S26 עם מגנטים ובמפרים PureGear Hard Shell"), ["MagSafe"]);
  assert.deepEqual(labelLies("מטען מהיר Apple 40W", "מטען קיר Apple Dynamic Power Adapter 40-60W USB-C"), []);
  assert.deepEqual(labelLies("מטען 20W", "ראש מטען בית בהספק 20 וואט Essentials"), []);
});

test("per phone: the lines are true of that phone's items (Galaxy: ״עם מגנטים״, ״35W עם כבל״)", () => {
  const lineSets = (model) => {
    const html = renderPacks({ product: phone({ model }) });
    return Object.fromEntries(["premium", "pure", "joy"].map((k) => [k, lines(html, k)]));
  };
  const s26 = lineSets("Galaxy S26");
  assert.deepEqual(s26.pure, ["כיסוי PureGear עם מגנטים", "זכוכית מלאה PureGear", "מגן מצלמה Essentials", "מטען מהיר 35W עם כבל"]);
  assert.deepEqual(s26.joy, ["כיסוי PureGear עם מגנטים", "זכוכית מגן Essentials", "מגן מצלמה Essentials", "מטען Essentials 20W"]);
  assert.deepEqual(s26.premium[0], "כיסוי OtterBox שחור עמיד לנפילות");
  const pro = lineSets("iPhone 17 Pro");
  assert.deepEqual(pro.premium, ["כיסוי OtterBox שקוף עמיד לנפילות", "זכוכית מלאה PureGear", "מגן מצלמה Essentials SafeSnap", "מטען מהיר Apple 40W"]);
  // The national store has the Galaxy S26 Ultra OtterBox (Eilat has none today): all three packs.
  assert.deepEqual(cards(renderPacks({ product: phone({ model: "Galaxy S26 Ultra" }) })), ["premium", "pure", "joy"]);
});

test("the banner: one button with a label and alt text; the wide picture on phones too", () => {
  const banner = { src: "https://cdn/banner-desktop.webp", width: 2172, height: 724 };
  const html = renderPacks({ settings: { packs_banner_desktop: banner } });
  assert.match(html, /<button\s+type="button"\s+class="jp-banner"\s+aria-label="חבילות אביזרים במחיר מיוחד, פתיחת החבילות"/);
  assert.match(html, /aria-haspopup="dialog"\s+aria-controls="JoyPack-main-dialog"/);
  assert.match(html, /alt="חבילות אביזרים: כיסוי, מגן מסך, מגן מצלמה ומטען"/);
  assert.match(html, /width="2172"\s+height="724"/);
  assert.doesNotMatch(html, /<source/);
  // A small rounded strip on phones too (owner, 18.12): the square phone picture is never used.
  const both = renderPacks({ settings: { packs_banner_desktop: banner, packs_banner_mobile: { src: "https://cdn/m.webp", width: 1254, height: 1254 } } });
  assert.doesNotMatch(both, /<source/);
  assert.doesNotMatch(both, /cdn\/m\.webp/);
});

test("mode from the banner, and a pack of this phone already in the cart", () => {
  assert.match(renderPacks(), /data-mode="with_device"/);
  const product = phone();
  assert.match(renderPacks({ product, cart: { items: [{ product_id: product.id, properties: {} }] } }), /data-mode="in_cart"/);
  assert.doesNotMatch(renderPacks(), /data-has-pack/);
  const withPack = renderPacks({ product, cart: { items: [{ product_id: 5, properties: { _joy_pack: "joy", _joy_pack_of: String(product.id) } }] } });
  assert.match(withPack, /data-has-pack/);
  const otherPhone = renderPacks({ product, cart: { items: [{ product_id: 5, properties: { _joy_pack: "joy", _joy_pack_of: "123" } }] } });
  assert.doesNotMatch(otherPhone, /data-has-pack/);
  product.selected_or_first_available_variant = { ...product.selected_or_first_available_variant, available: false };
  assert.match(renderPacks({ product }), /data-mode="solo"/);
});

test("after a pack the dialog announces it (no success screen)", () => {
  const html = renderPacks();
  assert.match(html, /data-added="@pack@ נוסף לעגלה"/);
});

test("an Eilat style hardware check would see every variant (the shared snippet; off in the national store)", () => {
  const html = renderPacks({ settings: { crm_store: "eilat", eilat_hardware_limit_enabled: true } });
  const spans = new Set([...html.matchAll(/data-eilat-hardware-variant="(\d+)"/g)].map((m) => m[1]));
  assert.equal(spans.size, 8); // 8 different variants across the three packs
  assert.doesNotMatch(renderPacks(), /data-eilat-hardware-variant/);
});

test("customer text has no dashes", () => {
  const html = renderPacks({ settings: { packs_banner_desktop: { src: "x", width: 2172, height: 724 } } });
  // The full product names (in title="…") are the store's own titles.
  const ours = html.replace(/ title="[^"]*"/g, "").replace(/<[^>]+>/g, " ");
  assert.doesNotMatch(ours, /[-–—־]/);
});

test("the cart: a line of a pack says which pack; other lines say nothing", () => {
  const line = (properties) => ({
    key: "k1", id: 46000000005, variant_id: 46000000005, quantity: 1, title: "כיסוי PureGear", product_title: "כיסוי PureGear",
    url: "/products/x", image: null, vendor: "PureGear", properties, line_level_discount_allocations: [], options_with_values: [],
    final_line_price: 11900, original_line_price: 11900, final_price: 11900, original_price: 11900,
    product: { id: 5, has_only_default_variant: true, type: "א.אביזרים", tags: [], metafields: { custom: {} } },
    variant: { id: 46000000005, title: "Default Title", metafields: { shipping: {} }, inventory_quantity: 10, inventory_management: "shopify" },
  });
  for (const context of ["drawer", "page"]) {
    const html = render("snippets/cart-line.liquid", { item: line({ _joy_pack: "pure", _joy_pack_name: "Pure Pack", _joy_pack_of: "9" }), index: 1, context });
    assert.match(html, /<span class="pack-chip">חלק מ Pure Pack<\/span>/);
    assert.doesNotMatch(html, /_joy_pack/); // private properties are never printed
  }
  assert.doesNotMatch(render("snippets/cart-line.liquid", { item: line({}), index: 1, context: "drawer" }), /pack-chip/);
});

// sections/joy-packs-state: what assets/joy-packs.js reads right after the phone's add.
const state = (product, items) => {
  const html = render("sections/joy-packs-state.liquid", { product, cart: { items } });
  return JSON.parse(html.match(/<script type="application\/json" data-joy-packs-state>([\s\S]*?)<\/script>/)[1]);
};
const accessoryLine = (title, { tags = [], properties = {} } = {}) => ({ product: { title, type: "א.מכשירים", tags }, properties });
const phoneLine = (product) => ({ product: { title: product.title, type: "מכשירים", tags: [] }, properties: {} });

test("state: the phone alone in the cart misses every need the packs cover", () => {
  const product = phone();
  assert.deepEqual(state(product, [phoneLine(product)]), { product: product.id, hasPack: false, needs: ["case", "screen", "lens", "charger"], missing: ["case", "screen", "lens", "charger"] });
});

test("state: a pack of this phone in the cart (any line with its _joy_pack_of), and not another phone's", () => {
  const product = phone();
  assert.equal(state(product, [phoneLine(product), accessoryLine("מטען", { properties: { _joy_pack: "joy", _joy_pack_of: String(product.id) } })]).hasPack, true);
  assert.equal(state(product, [phoneLine(product), accessoryLine("מטען", { properties: { _joy_pack: "joy", _joy_pack_of: "123" } })]).hasPack, false);
});

test("state: needs covered by the cart's lines (by title, as the cart's own rule), all or some", () => {
  const product = phone();
  const all = [
    phoneLine(product),
    accessoryLine("כיסוי שקוף GripCase ל-iPhone 17"),
    accessoryLine("מגן מסך זכוכית PureGear ל-iPhone 17"),
    accessoryLine("מגן עדשות מצלמה זכוכית ל-iPhone 17 Essentials"),
    accessoryLine("מטען קיר Apple 20W USB-C"),
  ];
  assert.deepEqual(state(product, all).missing, []);
  assert.deepEqual(state(product, [all[0], all[1], all[4]]).missing, ["screen", "lens"]);
  // A device's own line names no need.
  assert.deepEqual(state(product, [phoneLine({ title: "כיסוי לא אמיתי" })]).missing.length, 4);
});

test("state: a need covered by this phone's group tag on a line whose title does not name it", () => {
  const product = phone();
  product.metafields.custom.joy_addon_groups = { value: { version: 1, groups: [{ label: "מגני מסך", word: "מגן מסך", tag: "joy-fit-v1-iphone-17-screen" }] } };
  const line = accessoryLine("Essentials Ultra Glass Pro", { tags: ["joy-fit-v1-iphone-17-screen"] });
  assert.deepEqual(state(product, [phoneLine(product), line]).missing, ["case", "lens", "charger"]);
  const untagged = accessoryLine("Essentials Ultra Glass Pro");
  assert.deepEqual(state(product, [phoneLine(product), untagged]).missing, ["case", "screen", "lens", "charger"]);
});

// B2 (flow audit, 19.12): the Joy pack's four items bought one by one, under titles the cart's own rules do not read
// ("GripCase", "מגן עדשות מצלמה זכוכית…"), cover every need: each is one of this phone's pack items in its role.
const itemLine = (barcode, { title = "פריט", type = "א.מכשירים", byProduct = false } = {}) => {
  const v = fixture().variants.find((x) => x.barcode === barcode);
  return { variant_id: byProduct ? 1 : v.id, product_id: productIdOf(v), product: { title, type, tags: [] }, properties: {} };
};
const JOY_ITEMS = ["7290120600782", "733045359078", "733045359566", "34780000000"]; // case, screen, lens, charger

test("state: this phone's pack items bought one by one cover their roles, by variant or by product id", () => {
  const product = phone();
  const lines = JOY_ITEMS.map((b) => itemLine(b, { title: "GripCase Clear", type: "אחר" }));
  assert.deepEqual(state(product, [phoneLine(product), ...lines]).missing, []);
  // Another colour of the same item (the same product, another variant) counts too.
  assert.deepEqual(state(product, [phoneLine(product), itemLine("7290120600782", { byProduct: true })]).missing, ["screen", "lens", "charger"]);
  // Only the case and the lens protector: the rest is missing.
  assert.deepEqual(state(product, [phoneLine(product), lines[0], lines[2]]).missing, ["screen", "charger"]);
  // An item of the packs counts only in its own role: the lens protector covers the lens, not the screen.
  assert.deepEqual(state(product, [phoneLine(product), lines[2]]).missing, ["case", "screen", "charger"]);
});

test("the page knows it too: data-covered when every need is in the cart, and the cart offers no packs row", () => {
  const product = phone();
  const lines = JOY_ITEMS.map((b) => itemLine(b));
  const covered = renderPacks({ product, cart: { items: [phoneLine(product), ...lines] } });
  assert.match(covered, /<joy-packs[^>]*\bdata-covered\b/);
  const partly = renderPacks({ product, cart: { items: [phoneLine(product), lines[0]] } });
  assert.doesNotMatch(partly, /<joy-packs[^>]*\bdata-covered\b/);
});

test("the theme's old stages and item tiles are gone, settings included", () => {
  const html = renderPacks({ settings: { packs_plate_best: { src: "https://cdn/bg-pure.webp", width: 1600, height: 1000 } } });
  assert.doesNotMatch(html, /joy-packs-bg-|bg-pure\.webp|jp-shots__plate/);
});

test("the banner follows the phone's maker: Apple's on an iPhone, Samsung's on a Galaxy, the text banner otherwise", () => {
  const srcs = (html) => [...html.matchAll(/joy-packs-banner-[a-z-]+-\d+\.webp|https:\/\/cdn\/[a-z-]+\.webp/g)].map((m) => m[0]);
  // The theme's own wide pictures by default, per brand, 1086w and 2172w, on a computer and on a phone.
  const iphone = renderPacks();
  assert.deepEqual([...new Set(srcs(iphone))], ["joy-packs-banner-apple-desktop-1086.webp", "joy-packs-banner-apple-desktop-2172.webp"]);
  assert.match(iphone, /width="2172"\s+height="724"/);
  assert.match(iphone, /loading="eager"\s+fetchpriority="low"/);
  const galaxy = renderPacks({ product: phone({ model: "Galaxy S26 Ultra" }) });
  assert.ok(srcs(galaxy).every((src) => src.includes("samsung")));
  assert.equal(srcs(galaxy).length, 3);
  // The theme settings replace a brand's pictures, never the other brand's.
  const pic = (name, w = 2172, h = 724) => ({ src: `https://cdn/${name}.webp`, width: w, height: h });
  const settings = { packs_banner_desktop: pic("apple-own"), packs_banner_samsung_desktop: pic("samsung-own"), packs_banner_samsung_mobile: pic("samsung-own-m", 1254, 1254) };
  assert.deepEqual([...new Set(srcs(renderPacks({ settings })))], ["https://cdn/apple-own.webp"]); // no phone picture set: the computer one on phones too
  assert.deepEqual([...new Set(srcs(renderPacks({ settings, product: phone({ model: "Galaxy S26" }) })))], ["https://cdn/samsung-own.webp"]);
  // "Galaxy" in the title is enough when the vendor is off.
  const offVendor = phone({ model: "Galaxy S26" });
  offVendor.vendor = "JOY Mobile";
  assert.ok(srcs(renderPacks({ product: offVendor })).every((src) => src.includes("samsung")));
  // Another maker: the text banner.
  const other = phone();
  other.vendor = "Xiaomi";
  other.title = "Xiaomi 17 Pro 512GB";
  const xiaomi = renderPacks({ settings, product: other });
  assert.match(xiaomi, /class="jp-entry"/);
  assert.doesNotMatch(xiaomi, /jp-banner/);
});

test("no photo, no pack: a pack whose item has no photo is not shown (owner, 18.12)", () => {
  const all = renderPacks();
  assert.match(all, /data-pack="joy"|data-jp-pack="joy"|jp-card--joy|"joy"/);
  const noCasePhoto = phone({ images: (v) => (/GripCase/.test(v.product_title) ? null : v.image) });
  const html = renderPacks({ product: noCasePhoto });
  const before = (all.match(/class="jp-card[ "]/g) || []).length;
  const after = (html.match(/class="jp-card[ "]/g) || []).length;
  assert.ok(after < before, `expected fewer cards without the case photo (${before} → ${after})`);
});
