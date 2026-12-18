/* "חבילות אביזרים" — snippets/joy-packs.liquid (README "חבילות אביזרים").
 *
 * One native modal <dialog> (focus stays inside, Escape and the backdrop close it, the page behind is locked with the
 * theme's lockScroll), opened two ways:
 *   after_add  every time the phone is added to the cart by this page's own buttons (assets/product.js asks
 *              mayOfferAfterAdd() before the add, so the drawer or the cart page waits, then shouldShowAfterAdd() and
 *              openAfterAdd()), unless the shopper already took it: a pack of this phone in the cart, or every need
 *              the packs cover already covered by the cart (sections/joy-packs-state, the cart's own rule). Opening
 *              it from the banner, or leaving it, never stops it. "✓ iPhone 17 נוסף לעגלה" on top. Leaving it
 *              ("המשך בלי חבילה", ×, Escape, the backdrop) does what the add would have done: the cart drawer, or
 *              the cart page when the theme is set to it. After "קנייה עכשיו" it takes the place of the kit's buy now
 *              sheet ("רגע לפני התשלום", which is not on a page that shows the packs): the phone goes in as buy now
 *              adds it, the dialog follows under the same rules, its way out is "המשך לתשלום" (the main button), and
 *              ×, Escape, the backdrop and the way out all go to checkout; after a pack, the success view's main
 *              action is "לתשלום". A pack already in the cart, or every need covered: straight to checkout.
 *   cart       from the cart's row that replaces the kit's single items (snippets/cart-upsell, <joy-packs-offer> in
 *              assets/cart-upsell.js, openPacks() below). The phone is in the cart, so the pack goes alone. The lines
 *              carry _rec_slot drawer_packs or cart_packs. Off the phone's page, the dialog comes from
 *              sections/joy-packs-popup and lives at the end of <body>, where the cart's re-renders cannot reach it.
 *              A link to the phone's page with #joy-packs (the row without its script) opens it from the banner.
 *   banner     from the banner under the buy buttons. If the phone is on sale and not in the cart (checked against
 *              /cart.js on every open), a pack rides along with the phone's own add to cart (takeArmed()), so the
 *              phone and the pack go in one /cart/add.js call, through the same path as every other add (deposit
 *              choice). Otherwise the pack goes alone.
 * Nothing is chosen in advance: every pack has its own add button with its price. On a phone the packs are rows; a row
 * opens (its items) with a tap, the highlighted one starts open. After an add the dialog shows "✓ Pure Pack נוסף
 * לעגלה", the cart's total, "לעגלה" and "המשך קנייה".
 *
 * Every line of a pack carries _joy_pack (the key), _joy_pack_name and _joy_pack_of (the phone's product id), for the
 * cart's chip and for the discount that gives the pack price, and the recommendation properties (_rec_source
 * joy_packs, _rec_slot pdp_packs, assets/rec-tracking.js). Prices are server-rendered; the only sum printed here is the
 * cart's own total, in the shop's money format. */
import { define, emit, fetchJSON, formatMoney, lockScroll, routes, announce } from '@theme/global';
import { addItems } from '@theme/cart';
import { recProperties, recScan } from '@theme/rec-tracking';

/* The cart lines for a pack: one per variant, quantity 1 (a variant listed twice becomes quantity 2). */
export function buildPackItems({ key, name, of, variants, extra = {} }) {
  const lines = new Map();
  for (const raw of variants || []) {
    const id = Number(String(raw).split('/').pop());
    if (!Number.isSafeInteger(id) || id <= 0) continue;
    const line = lines.get(id);
    if (line) line.quantity += 1;
    else lines.set(id, { id, quantity: 1, properties: { ...extra, _joy_pack: String(key), _joy_pack_name: String(name), _joy_pack_of: String(of) } });
  }
  return [...lines.values()];
}

/* From the banner: whether the phone rides along (only when its own buy button is there and it is not in the cart). */
export function packMode({ hasButton, inCart }) {
  if (inCart) return 'in_cart';
  return hasButton ? 'with_device' : 'solo';
}

export const cartHasProduct = (cart, productId) =>
  Array.isArray(cart?.items) && cart.items.some((item) => String(item.product_id) === String(productId));

export const fill = (template, vars) => String(template || '').replace(/@(\w+)@/g, (_, k) => vars[k] ?? '');

/* sections/joy-packs-state says whether the shopper already took it: a pack of this phone, or nothing missing. */
export const shouldShow = (state) => !state || (!state.hasPack && !(Array.isArray(state.missing) && state.missing.length === 0));

/* The state section for this phone, rendered against the cart as it is now. The browser's own Accept header: asked
   for JSON, Shopify answers some pages with their own JSON instead of the sections. */
export async function readState(url) {
  const target = new URL(url, location.origin);
  target.searchParams.set('sections', 'joy-packs-state');
  const res = await fetch(target, { credentials: 'same-origin', cache: 'no-store' });
  if (!res.ok) throw new Error('state');
  const sections = await res.json();
  const doc = new DOMParser().parseFromString(sections['joy-packs-state'] || '', 'text/html');
  return JSON.parse(doc.querySelector('[data-joy-packs-state]')?.textContent || 'null');
}

/* The packs dialog of a phone, over whatever page the cart is on: the phone's own <joy-packs> if this is its page, else
   sections/joy-packs-popup rendered on the phone's URL, kept at the end of <body> for the rest of the visit. */
const POPUP = 'joy-packs-popup';
const stylesheetLoaded = (link) => new Promise((resolve) => {
  link.addEventListener('load', resolve, { once: true });
  link.addEventListener('error', resolve, { once: true });
  setTimeout(resolve, 3000);
});

export async function openPacks({ url, productId, slot, opener }) {
  const id = String(productId);
  let el = [...document.querySelectorAll('joy-packs')].find((x) => x.dataset.productId === id && x.dialog);
  if (!el) {
    const target = new URL(url, location.origin);
    target.searchParams.set('sections', POPUP);
    const res = await fetch(target, { credentials: 'same-origin' });
    if (!res.ok) throw new Error('packs');
    const sections = await res.json();
    const doc = new DOMParser().parseFromString(sections[POPUP] || '', 'text/html');
    const found = doc.querySelector('joy-packs');
    if (!found) throw new Error('packs');
    const waits = [];
    for (const link of doc.querySelectorAll('link[rel="stylesheet"]')) {
      const href = link.getAttribute('href');
      if ([...document.querySelectorAll('link[rel="stylesheet"]')].some((l) => l.getAttribute('href') === href)) continue;
      const copy = document.createElement('link');
      copy.rel = 'stylesheet';
      copy.href = href;
      waits.push(stylesheetLoaded(copy));
      document.head.append(copy);
    }
    await Promise.all(waits);
    el = document.importNode(found, true);
    el.setAttribute('data-floating', '');
    document.body.append(el);
  }
  el.open({ context: 'cart', opener, slot, mode: 'in_cart' });
  return el;
}

class JoyPacks extends HTMLElement {
  connectedCallback() {
    this.dialog = this.querySelector('[data-jp-dialog]');
    if (!this.dialog) return;
    this.recBody = this.dialog.querySelector('[data-rec-slot]');
    this.recSlot = this.recBody?.dataset.recSlot || 'pdp_packs';
    this.openers = [...this.querySelectorAll('[data-jp-open]')];
    this.openers.forEach((el) => el.addEventListener('click', this));
    this.dialog.addEventListener('click', this);
    this.dialog.addEventListener('close', this);
    // The cart's row without its script links here with #joy-packs: the dialog opens as from the banner.
    if (location.hash === '#joy-packs' && this.openers.length && !this.hasAttribute('data-floating')) {
      requestAnimationFrame(() => this.open({ context: 'banner', opener: this.openers[0] }));
    }
  }

  disconnectedCallback() {
    if (this.locked) lockScroll(false);
    this.locked = false;
  }

  handleEvent(e) {
    if (e.type === 'close') return this.onClose();
    if (this.openers.includes(e.currentTarget)) return this.open({ context: 'banner', opener: e.currentTarget });
    const t = e.target;
    // A click on the backdrop lands on the <dialog> itself (the frame fills the rest of it).
    if (t === this.dialog || t.closest('[data-jp-close]') || t.closest('[data-jp-continue]')) return this.dialog.close();
    if (t.closest('[data-jp-exit]')) return this.dialog.close();
    const toggle = t.closest('[data-jp-toggle]');
    if (toggle) return this.expand(toggle.closest('[data-jp-pack]'), toggle.getAttribute('aria-expanded') !== 'true');
    const add = t.closest('[data-jp-add]');
    if (add) this.add(add.closest('[data-jp-pack]'), add);
  }

  get section() { return this.closest('.shopify-section') || document; }
  get cards() { return [...this.dialog.querySelectorAll('[data-jp-pack]')]; }

  /* The phone's own "add to cart" button in this section's product form (not the sticky bar's copy), if on sale. */
  submitButton() {
    const form = this.section.querySelector('product-form form');
    if (!form) return null;
    return form.querySelector('.product-form__button--cart:not([disabled])') || form.querySelector('button[type="submit"]:not([disabled])');
  }

  /* For assets/product.js, before it adds the phone: may the dialog follow the add? (Then the drawer waits.) */
  mayOfferAfterAdd() {
    return !!this.dialog && !this.dialog.open && !this.hasAttribute('data-has-pack');
  }

  /* For assets/product.js, after the add: did the shopper already take it? When the cart cannot be read, it shows
     (it only offers; nothing is added without a press). */
  async shouldShowAfterAdd() {
    let state = null;
    try {
      state = await readState(this.dataset.stateUrl || location.pathname);
    } catch {
      return true;
    }
    if (state?.hasPack) this.setAttribute('data-has-pack', '');
    return shouldShow(state);
  }

  /* For assets/product.js, after the phone is in the cart. `toCartPage`: the add would have gone to the cart page. */
  openAfterAdd({ toCartPage = false, opener, checkout = false } = {}) {
    if (checkout) this.then = 'checkout';
    else this.then = toCartPage || window.theme?.cartType === 'page' ? 'page' : 'drawer';
    this.open({ context: 'after_add', opener, mode: 'in_cart' });
  }

  open({ context = 'banner', opener, mode, slot } = {}) {
    if (this.dialog.open) return;
    this.context = context;
    this.opener = opener || this.openers[0];
    // _rec_slot of the lines: pdp_packs on the phone's page, drawer_packs / cart_packs from the cart's row.
    if (this.recBody) this.recBody.dataset.recSlot = context === 'cart' && slot ? `${slot}_packs` : this.recSlot;
    this.done = false;
    this.handoff = false;
    this.error('');
    this.view('packs');
    this.dialog.querySelector('[data-jp-confirm]').hidden = context !== 'after_add';
    const best = this.cards.find((c) => c.hasAttribute('data-jp-best')) || this.cards[0];
    this.cards.forEach((card) => this.expand(card, card === best));
    this.setMode(mode || this.dataset.mode);
    this.setExit(context === 'after_add' && this.then === 'checkout');
    this.dialog.showModal();
    lockScroll(true);
    this.locked = true;
    this.openers.forEach((el) => el.setAttribute('aria-expanded', 'true'));
    // The title, not a pack: nothing is chosen for the shopper.
    const title = this.dialog.querySelector('.jp-dialog__title');
    title?.setAttribute('tabindex', '-1');
    title?.focus({ preventScroll: true });
    recScan(this.dialog);
    if (context === 'banner') this.refreshMode();
  }

  /* After "קנייה עכשיו": the way out and the success view's main action go to checkout; any other way, as printed. */
  setExit(toCheckout) {
    const exit = this.dialog.querySelector('[data-jp-exit]');
    const cart = this.dialog.querySelector('[data-jp-to-cart]');
    const more = this.dialog.querySelector('[data-jp-continue]');
    if (exit) {
      exit.dataset.label ??= exit.textContent;
      exit.textContent = toCheckout ? this.dataset.exitCheckout || exit.dataset.label : exit.dataset.label;
      exit.classList.toggle('jp-dialog__exit--primary', toCheckout);
    }
    if (cart) {
      cart.dataset.label ??= cart.textContent;
      cart.dataset.href ??= cart.getAttribute('href');
      cart.textContent = toCheckout ? this.dataset.toCheckout || cart.dataset.label : cart.dataset.label;
      cart.setAttribute('href', toCheckout ? `${routes.root}checkout` : cart.dataset.href);
      cart.parentElement?.classList.toggle('jp-success__actions--single', toCheckout);
    }
    if (more) more.hidden = toCheckout;
  }

  onClose() {
    if (this.locked) lockScroll(false);
    this.locked = false;
    this.openers.forEach((el) => el.setAttribute('aria-expanded', 'false'));
    if (this.handoff) return;
    // After "קנייה עכשיו" every way out of the dialog, with or without a pack, goes on to checkout.
    if (this.context === 'after_add' && this.then === 'checkout') return location.assign(`${routes.root}checkout`);
    // Left without a pack after the phone was added: what the add would have done.
    if (this.context === 'after_add' && !this.done) {
      if (this.then === 'page') return location.assign(routes.cart);
      return emit('cart:open', { opener: this.opener });
    }
    if (this.opener?.isConnected) this.opener.focus({ preventScroll: true });
  }

  /* A row on a phone: open one, close the others. On a computer every card is open. */
  expand(card, open) {
    if (!card) return;
    if (open) this.cards.forEach((c) => c !== card && this.expand(c, false));
    card.classList.toggle('is-open', open);
    card.querySelector('[data-jp-toggle]')?.setAttribute('aria-expanded', String(open));
  }

  view(name) {
    this.dialog.dataset.view = name;
    const success = name === 'success';
    this.dialog.querySelector('[data-jp-success]').hidden = !success;
    for (const sel of ['.jp-dialog__head', '.jp-dialog__body', '.jp-dialog__foot']) this.dialog.querySelector(sel).hidden = success;
  }

  setMode(mode) {
    this.dataset.mode = mode;
    const note = this.dialog.querySelector('[data-jp-note]');
    if (!note) return;
    const text = this.context === 'after_add' ? '' : { with_device: this.dataset.noteWithDevice, in_cart: this.dataset.noteInCart }[mode];
    note.textContent = text || '';
  }

  async refreshMode() {
    const hasButton = !!this.submitButton();
    let inCart;
    try {
      inCart = cartHasProduct(await fetchJSON(`${routes.cart}.js`), this.dataset.productId);
    } catch {
      // Unknown: never risk a second phone in the cart. The pack goes alone.
      inCart = true;
    }
    if (this.context === 'banner' && this.dialog.open) this.setMode(packMode({ hasButton, inCart }));
  }

  itemsOf(card) {
    return buildPackItems({
      key: card.dataset.jpPack,
      name: card.dataset.jpName,
      of: this.dataset.productId,
      variants: [...card.querySelectorAll('[data-jp-variant]')].map((el) => el.dataset.jpVariant),
      extra: recProperties(card),
    });
  }

  /* For assets/product.js: the pack armed by the dialog, once. */
  takeArmed() {
    const items = this.armed?.items || [];
    if (this.armed) this.pending = this.armed;
    this.armed = null;
    return items;
  }

  /* assets/product.js added the phone and the armed pack. */
  packAdded({ checkout = false } = {}) {
    const pending = this.pending;
    this.pending = null;
    if (pending) this.success(pending.card, pending.button, checkout ? 'checkout' : null);
  }

  packFailed(message) {
    const pending = this.pending;
    this.pending = null;
    pending?.button.removeAttribute('aria-busy');
    this.error(message || this.dataset.error);
  }

  error(message) {
    const box = this.dialog.querySelector('[data-jp-error]');
    if (!box) return;
    box.textContent = message;
    box.hidden = !message;
  }

  async add(card, button) {
    if (!card || button.hasAttribute('aria-busy') || this.pending) return;
    const items = this.itemsOf(card);
    if (!items.length) return;
    this.error('');
    button.setAttribute('aria-busy', 'true');
    // A pack goes into the cart on its own, never with the phone (owner, 18.12): the phone is bought separately.
    const submit = null;
    if (submit) {
      // The phone's own form sends the phone and this pack together and reports back (packAdded / packFailed).
      this.armed = { items, card, button };
      submit.form.requestSubmit(submit);
      if (this.armed) {
        // The form did not take it (it was busy with another add).
        this.armed = null;
        button.removeAttribute('aria-busy');
      }
      return;
    }
    try {
      await addItems(items, { open: false, opener: button });
      this.success(card, button);
    } catch (err) {
      this.error(err?.message || this.dataset.error);
      button.removeAttribute('aria-busy');
    }
  }

  /* A pack went in (owner, 18.12: no success screen). The dialog closes and the shopper sees the cart itself: the drawer
     with the pack's lines and the discount, the cart page when the add would have gone there, or checkout after
     "קנייה עכשיו". */
  async success(card, button, nextOverride = null) {
    this.done = true;
    this.setAttribute('data-has-pack', '');
    button?.removeAttribute('aria-busy');
    announce(fill(this.dataset.added, { pack: card.dataset.jpName }));
    const next = nextOverride || (this.context === 'after_add' && this.then ? this.then : window.theme?.cartType === 'page' ? 'page' : 'drawer');
    this.handoff = true;
    this.dialog.close();
    if (next === 'checkout') return location.assign(`${routes.root}checkout`);
    if (next === 'page') return location.assign(routes.cart);
    emit('cart:open', { opener: this.opener });
  }

}

if (typeof customElements !== 'undefined') define('joy-packs', JoyPacks);
