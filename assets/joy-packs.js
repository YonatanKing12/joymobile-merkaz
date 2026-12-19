/* "חבילות אביזרים" — snippets/joy-packs.liquid (README "חבילות אביזרים").
 *
 * One native modal <dialog> (focus stays inside, Escape and the backdrop close it, the page behind is locked with the
 * theme's lockScroll; the browser's Back closes it too, a history entry pushed while it is open), opened three ways:
 *   after_add  every time the phone is added to the cart by this page's own buttons. It opens at the press, with
 *              "מוסיף את iPhone 17 לעגלה…" on top, while assets/product.js adds the phone (startAfterAdd), and the
 *              cart's state (sections/joy-packs-state) is read alongside the add, or known already: printed with the
 *              page and read again after any change to the cart. When the add is in, "✓ iPhone 17 נוסף לעגלה"
 *              (finishAfterAdd), unless the shopper already took it: a pack of this phone in the cart, or every need
 *              the packs cover already covered. Then the dialog closes and the add goes on as without it. Known before
 *              the press: it does not open at all. A failed add: the reason on top, no packs, "סגירה". Leaving it
 *              ("המשך בלי חבילה", ×, Escape, the backdrop, Back) does what the add would have done: the cart drawer,
 *              or the cart page when the theme is set to it; once the add is in, if it was still on its way. Opening
 *              it from the banner, or leaving it, never stops it from following an add. After "קנייה עכשיו" it takes
 *              the place of the kit's buy now sheet ("רגע לפני התשלום", which is not on a page that shows the packs):
 *              its way out is "המשך לתשלום" (the main button), and every way out goes to checkout, and so does a
 *              pack. A pack already in the cart, or every need covered: straight to checkout.
 *   cart       from the cart's row that replaces the kit's single items (snippets/cart-upsell, <joy-packs-offer> in
 *              assets/cart-upsell.js, openPacks() below). The phone is in the cart, so the pack goes alone. The lines
 *              carry _rec_slot drawer_packs or cart_packs. Off the phone's page, the dialog comes from
 *              sections/joy-packs-popup and lives at the end of <body>, where the cart's re-renders cannot reach it.
 *              A link to the phone's page with #joy-packs (the row without its script) opens it from the banner.
 *   banner     from the banner under the buy buttons. The pack goes alone (owner, 18.12); its way out is "סגירה".
 * Nothing is chosen in advance: every pack is a promo row (its picture, its four lines, its price) with its own add
 * button in the store's words. After a pack goes in, the dialog closes and the shopper sees the cart (success()
 * below): the drawer, or the cart page re-rendered in place when that is where the shopper is.
 *
 * One pack per phone, once: the discount takes a fixed amount off once per order, so adding another pack of the same
 * phone replaces the one in the cart (its lines out in the same task as the add, assets/cart.js addItems `plan`;
 * "החבילה הוחלפה ל־…"), and the same pack again adds nothing ("החבילה כבר בעגלה"). A pack's lines are quantity 1.
 *
 * Left without a pack after the add (or "המשך בלי חבילה" from the cart's row): the phone is remembered for the visit
 * (sessionStorage), and the cart stops offering its packs (assets/cart-upsell.js). The banner stays.
 *
 * Every line of a pack carries _joy_pack (the key), _joy_pack_name and _joy_pack_of (the phone's product id), for the
 * cart's chip and for the discount that gives the pack price, and the recommendation properties (_rec_source
 * joy_packs, _rec_slot pdp_packs, assets/rec-tracking.js). Prices are server-rendered. */
import { define, emit, fetchJSON, lockScroll, routes, announce } from '@theme/global';
import { addItems, prepareAdd } from '@theme/cart';
import { recProperties, recScan } from '@theme/rec-tracking';

/* The cart lines for a pack: one per variant, quantity 1 (a variant listed twice becomes quantity 2). _joy_pack_size is
   how many lines the pack makes, so the cart can tell a whole pack (snippets/cart-pack-groups) from what is left of
   one after a line was removed. */
export function buildPackItems({ key, name, of, variants, extra = {} }) {
  const lines = new Map();
  for (const raw of variants || []) {
    const id = Number(String(raw).split('/').pop());
    if (!Number.isSafeInteger(id) || id <= 0) continue;
    const line = lines.get(id);
    if (line) line.quantity += 1;
    else lines.set(id, { id, quantity: 1, properties: { ...extra, _joy_pack: String(key), _joy_pack_name: String(name), _joy_pack_of: String(of) } });
  }
  const size = String(lines.size);
  for (const line of lines.values()) line.properties._joy_pack_size = size;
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

/* One pack per phone, once: the lines of the cart that belong to another pack of the same phone (a different _joy_pack
   with the same _joy_pack_of). */
export function otherPackLines(cart, { key, of }) {
  if (!Array.isArray(cart?.items)) return [];
  return cart.items
    .filter((item) => {
      const props = item.properties || {};
      return props._joy_pack && String(props._joy_pack_of) === String(of) && String(props._joy_pack) !== String(key);
    })
    .map((item) => item.key)
    .filter(Boolean);
}

/* What adding pack `key` of phone `of` does to the cart (assets/cart.js addItems `plan`): nothing when that pack is in
   the cart already (its discount is once per order, so a second copy would be full price), else the other pack of the
   phone comes out. */
export function packPlan(cart, { key, of }) {
  const items = Array.isArray(cart?.items) ? cart.items : [];
  const skip = items.some((item) => String(item.properties?._joy_pack_of) === String(of) && String(item.properties?._joy_pack) === String(key));
  return { skip, remove: skip ? [] : otherPackLines(cart, { key, of }) };
}

/* "המשך בלי חבילה": the phones whose packs the shopper turned down in this visit (sessionStorage, the page's own memory
   when storage is blocked). assets/cart-upsell.js reads the same key and hides the cart's packs row for them. */
export const DISMISSED_KEY = 'joy:packs-dismissed';
const dismissedHere = new Set();
export function dismissedPacks() {
  let list = [];
  try {
    list = JSON.parse(sessionStorage.getItem(DISMISSED_KEY) || '[]');
  } catch {
    list = [];
  }
  return new Set([...(Array.isArray(list) ? list : []).map(String), ...dismissedHere]);
}
export function dismissPacks(productId) {
  const id = String(productId);
  dismissedHere.add(id);
  const all = dismissedPacks();
  try {
    sessionStorage.setItem(DISMISSED_KEY, JSON.stringify([...all]));
  } catch {
    /* storage blocked: this page remembers */
  }
  document.dispatchEvent(new CustomEvent('joy-packs:dismissed', { detail: { productId: id } }));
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
    // Reads an add needs ahead of it (assets/cart.js prepareAdd; in Eilat its hardware flags; nothing here), as soon as
    // the shopper reaches for a pack's button (hover, focus, touch). Kept the same as the Eilat theme.
    for (const type of ['pointerover', 'pointerdown', 'focusin']) this.dialog.addEventListener(type, this);
    // What the page was printed with: a pack of this phone in the cart, or every need it covers already there.
    this.known = { hasPack: this.hasAttribute('data-has-pack'), covered: this.hasAttribute('data-covered') };
    this.holds = 0;
    this.onCart = () => this.forget();
    this.onShow = (e) => e.persisted && this.forget();
    this.onPop = () => this.popped();
    document.addEventListener('cart:updated', this.onCart);
    window.addEventListener('pageshow', this.onShow);
    // The cart's row without its script links here with #joy-packs: the dialog opens as from the banner.
    if (location.hash === '#joy-packs' && this.openers.length && !this.hasAttribute('data-floating')) {
      requestAnimationFrame(() => this.open({ context: 'banner', opener: this.openers[0] }));
    }
    this.warm();
  }

  /* The promo pictures are lazy (the dialog is closed on load): fetch them once the page is idle, so the dialog opens
     with its pictures in place, after the add to cart as much as from the banner. */
  warm() {
    const go = () => this.dialog?.querySelectorAll('img[loading="lazy"]').forEach((img) => img.setAttribute('loading', 'eager'));
    const idle = () => (window.requestIdleCallback ? window.requestIdleCallback(go, { timeout: 4000 }) : setTimeout(go, 1500));
    if (document.readyState === 'complete') idle();
    else window.addEventListener('load', idle, { once: true });
  }

  disconnectedCallback() {
    if (this.locked) lockScroll(false);
    this.locked = false;
    document.removeEventListener('cart:updated', this.onCart);
    window.removeEventListener('pageshow', this.onShow);
    window.removeEventListener('popstate', this.onPop);
    clearTimeout(this.refreshTimer);
  }

  handleEvent(e) {
    if (e.type === 'close') return this.onClose();
    if (e.type === 'pointerover' || e.type === 'pointerdown' || e.type === 'focusin') return this.prepare(e.target.closest?.('[data-jp-add]'));
    if (this.openers.includes(e.currentTarget)) return this.open({ context: 'banner', opener: e.currentTarget });
    const t = e.target;
    // A click on the backdrop lands on the <dialog> itself (the frame fills the rest of it).
    if (t === this.dialog || t.closest('[data-jp-close]') || t.closest('[data-jp-exit]')) return this.dialog.close();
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

  /* --- What the cart already holds for this phone --------------------------------------------------------------- */

  /* For assets/product.js, around an add of the phone: an add of the phone alone changes neither answer. */
  hold() { this.holds += 1; }
  release() { this.holds = Math.max(0, this.holds - 1); }

  /* Any other change to the cart: the answer printed with the page (or read before) may be out of date. It is read
     again a moment later, so the next add knows it at the press. */
  forget() {
    if (this.holds) return;
    this.remember(null);
    this.stateRead = null;
    clearTimeout(this.refreshTimer);
    // The dialog over the cart (sections/joy-packs-popup) never follows an add: nothing to read ahead.
    if (this.hasAttribute('data-floating')) return;
    this.refreshTimer = setTimeout(() => this.readKnown().catch(() => {}), 400);
  }

  /* The cart's state for this phone, one read at a time. `fresh`: read now (or the read on its way), not the answer
     printed with the page or read before: the cart may have changed in another tab since. */
  readKnown({ fresh = false } = {}) {
    if (this.known && !fresh) return Promise.resolve(this.known);
    if (!this.stateRead) {
      const read = readState(this.dataset.stateUrl || location.pathname).then((state) => {
        const known = { hasPack: !!state?.hasPack, covered: Array.isArray(state?.missing) && state.missing.length === 0 };
        if (this.stateRead === read) {
          this.remember(known);
          this.stateRead = null;
        }
        return known;
      });
      read.catch(() => {
        if (this.stateRead === read) this.stateRead = null;
      });
      this.stateRead = read;
    }
    return this.stateRead;
  }

  remember(known) {
    this.known = known;
    this.toggleAttribute('data-has-pack', !!known?.hasPack);
    this.toggleAttribute('data-covered', !!known?.covered);
  }

  knownSkip() { return !!this.known && (this.known.hasPack || this.known.covered); }

  /* For assets/product.js, before it adds the phone: may the dialog follow the add? Not when it is known the shopper
     already took it; then the add goes as without it. */
  mayOfferAfterAdd() {
    return !!this.dialog && !this.dialog.open && !this.knownSkip();
  }

  /* --- After the phone's add -------------------------------------------------------------------------------------- */

  /* For assets/product.js, at the press, before the add: the dialog opens at once with "מוסיף…", and whether it stays
     is read alongside the add. `then`: where the add goes without it: 'drawer', 'page' (the cart page) or 'checkout'. */
  startAfterAdd({ toCartPage = false, opener, checkout = false } = {}) {
    this.then = checkout ? 'checkout' : toCartPage || window.theme?.cartType === 'page' ? 'page' : 'drawer';
    // Read alongside the add (it costs no wait). Unreadable: it shows (it only offers; nothing is added without a press).
    this.decision = this.readKnown({ fresh: true }).then((known) => !(known.hasPack || known.covered), () => true);
    let settle;
    this.adding = new Promise((resolve) => (settle = resolve));
    this.settleAdding = settle;
    this.leaveWhenAdded = false;
    this.open({ context: 'after_add', opener, mode: 'in_cart', phase: 'adding' });
  }

  /* For assets/product.js, once the add answered. Resolves to what happened: 'shown' (the packs, "✓ … נוסף לעגלה"),
     'drawer' (it closed: the drawer opened as without it), 'navigate' (on to the cart page or checkout) or 'failed'. */
  async finishAfterAdd({ error } = {}) {
    const settle = this.settleAdding;
    this.settleAdding = null;
    if (error) {
      this.failed = true;
      settle?.();
      this.adding = null;
      if (this.dialog.open) this.showFailure(error);
      return 'failed';
    }
    const show = await this.decision;
    this.failed = false;
    settle?.();
    this.adding = null;
    // Left while the add was on its way: what the add would have done, now that it is in.
    if (this.leaveWhenAdded) return this.leave();
    if (!this.dialog.open) return 'closed';
    if (!show) {
      this.handoff = true;
      this.dialog.close();
      return this.leave();
    }
    this.setPhase('added');
    return 'shown';
  }

  /* What the add would have done without the dialog. */
  leave() {
    if (this.then === 'checkout') return this.go(`${routes.root}checkout`), 'navigate';
    if (this.then === 'page') return this.go(routes.cart), 'navigate';
    this.dropHistory();
    emit('cart:open', { opener: this.opener });
    return 'drawer';
  }

  /* A navigation from the dialog: over its own history entry, so Back from the next page comes to this page once. */
  go(url) {
    const replace = this.pushed;
    this.dropHistory(true);
    replace && location.replace ? location.replace(url) : location.assign(url);
  }

  setPhase(phase) {
    const confirm = this.dialog.querySelector('[data-jp-confirm]');
    const text = confirm?.querySelector('[data-jp-confirm-text]');
    this.dialog.dataset.phase = phase;
    if (confirm) {
      confirm.hidden = !phase;
      confirm.classList.toggle('is-adding', phase === 'adding');
      confirm.classList.toggle('is-failed', phase === 'failed');
    }
    if (text && phase === 'adding') text.textContent = this.dataset.adding || text.textContent;
    if (text && phase === 'added') text.textContent = this.dataset.deviceAdded || text.textContent;
    const cards = this.dialog.querySelector('.jp-dialog__cards');
    if (cards) cards.hidden = phase === 'failed';
  }

  showFailure(message) {
    const text = this.dialog.querySelector('[data-jp-confirm-text]');
    this.context = 'failed'; // closing it goes nowhere
    this.setPhase('failed');
    if (text) text.textContent = message || this.dataset.error || '';
    this.setExit(this.dataset.closeLabel);
    announce(message || this.dataset.error || '');
  }

  /* --- The dialog --------------------------------------------------------------------------------------------- */

  open({ context = 'banner', opener, mode, slot, phase } = {}) {
    if (this.dialog.open) return;
    this.context = context;
    this.opener = opener || this.openers[0];
    // _rec_slot of the lines: pdp_packs on the phone's page, drawer_packs / cart_packs from the cart's row.
    if (this.recBody) this.recBody.dataset.recSlot = context === 'cart' && slot ? `${slot}_packs` : this.recSlot;
    this.done = false;
    this.handoff = false;
    this.failed = false;
    this.error('');
    this.setPhase(context === 'after_add' ? phase || 'added' : '');
    // From the banner nothing was added, so the way out is "סגירה"; after an add (and from the cart) "המשך בלי חבילה",
    // and after "קנייה עכשיו" "המשך לתשלום", the main button.
    const toCheckout = context === 'after_add' && this.then === 'checkout';
    this.setExit(context === 'banner' ? this.dataset.closeLabel : toCheckout ? this.dataset.exitCheckout || this.dataset.exitLabel : this.dataset.exitLabel, toCheckout);
    this.dialog.querySelectorAll('img[loading="lazy"]').forEach((img) => img.setAttribute('loading', 'eager'));
    this.setMode(mode || this.dataset.mode);
    this.dialog.showModal();
    lockScroll(true);
    this.locked = true;
    this.pushHistory();
    this.openers.forEach((el) => el.setAttribute('aria-expanded', 'true'));
    // The title, not a pack: nothing is chosen for the shopper.
    const title = this.dialog.querySelector('.jp-dialog__title');
    title?.setAttribute('tabindex', '-1');
    title?.focus({ preventScroll: true });
    recScan(this.dialog);
    if (context === 'banner') this.refreshMode();
  }

  prepare(button) {
    const card = button?.closest('[data-jp-pack]');
    if (!card || card.dataset.jpPrepared) return;
    card.dataset.jpPrepared = '1';
    try {
      prepareAdd?.(this.itemsOf(card));
    } catch {
      /* only a head start */
    }
  }

  setExit(label, primary = false) {
    const exit = this.dialog.querySelector('[data-jp-exit]');
    if (!exit) return;
    if (label) exit.textContent = label;
    exit.classList.toggle('jp-dialog__exit--primary', primary);
  }

  /* Back closes the dialog: an entry of its own while it is open (same address), dropped again when it closes. */
  pushHistory() {
    if (this.pushed) return;
    try {
      window.history.pushState({ ...(window.history.state || {}), joyPacks: true }, '');
      this.pushed = true;
      window.addEventListener('popstate', this.onPop);
    } catch {
      this.pushed = false;
    }
  }

  dropHistory(navigating = false) {
    if (!this.pushed) return;
    this.pushed = false;
    window.removeEventListener('popstate', this.onPop);
    // Going to another page: its entry takes this one's place (location.replace). Staying: step back over it.
    if (!navigating) window.history.back();
  }

  popped() {
    if (!this.pushed) return;
    this.pushed = false;
    window.removeEventListener('popstate', this.onPop);
    if (this.dialog.open) this.dialog.close();
  }

  onClose() {
    if (this.locked) lockScroll(false);
    this.locked = false;
    this.openers.forEach((el) => el.setAttribute('aria-expanded', 'false'));
    if (this.handoff) return;
    const navigates = this.context === 'after_add' && !this.done && !this.adding && (this.then === 'page' || this.then === 'checkout');
    if (!navigates) this.dropHistory();
    // Left without a pack, after the phone's add or from the cart's row: not offered in the cart again this visit.
    if (!this.done && (this.context === 'after_add' || this.context === 'cart')) dismissPacks(this.dataset.productId);
    // Left without a pack after the phone was added: what the add would have done (once the add is in).
    if (this.context === 'after_add' && !this.done) {
      if (this.adding) {
        this.leaveWhenAdded = true;
        return;
      }
      return this.leave();
    }
    if (this.opener?.isConnected) this.opener.focus({ preventScroll: true });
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

  error(message) {
    const box = this.dialog.querySelector('[data-jp-error]');
    if (!box) return;
    box.textContent = message;
    box.hidden = !message;
  }

  /* A pack goes into the cart on its own, never with the phone (owner, 18.12): the phone is bought separately. Another
     pack of this phone already in the cart comes out in the same task (one pack per phone); the same pack already
     there adds nothing ("החבילה כבר בעגלה"), and the cart opens as after an add. A press while the phone's
     add is on its way waits for it, and is dropped when that add failed or the dialog closed. */
  async add(card, button) {
    if (!card || button.hasAttribute('aria-busy') || this.busyAdding) return;
    const items = this.itemsOf(card);
    if (!items.length) return;
    this.error('');
    button.setAttribute('aria-busy', 'true');
    this.busyAdding = true;
    try {
      if (this.adding) await this.adding;
      if (this.failed || !this.dialog.open) return;
      const key = card.dataset.jpPack, of = this.dataset.productId;
      this.hold();
      let res;
      try {
        res = await addItems(items, { open: false, opener: button, plan: (cart) => packPlan(cart, { key, of }) });
      } finally {
        this.release();
      }
      this.success(card, button, res?.skipped ? 'already' : res?.replaced ? 'replaced' : 'added');
    } catch (err) {
      this.error(err?.message || this.dataset.error);
    } finally {
      this.busyAdding = false;
      button.removeAttribute('aria-busy');
    }
  }

  /* A pack went in (owner, 18.12: no success screen). The dialog closes and the shopper sees the cart itself: the drawer
     with the pack's lines and the discount, the cart page when the add would have gone there, or, on the cart page, the
     page itself (assets/cart.js re-rendered it with the add: no drawer on top). */
  success(card, button, outcome = 'added') {
    this.done = true;
    this.remember({ hasPack: true, covered: false });
    button?.removeAttribute('aria-busy');
    const said = { added: this.dataset.added, replaced: this.dataset.replaced, already: this.dataset.already }[outcome];
    announce(fill(said || this.dataset.added, { pack: card.dataset.jpName }));
    const next = this.context === 'after_add' && this.then ? this.then : window.theme?.cartType === 'page' ? 'page' : 'drawer';
    this.handoff = true;
    this.dialog.close();
    if (next === 'checkout') return this.go(`${routes.root}checkout`);
    if (next === 'page' && !onCartPage()) return this.go(routes.cart);
    this.dropHistory();
    if (onCartPage()) return document.querySelector('cart-items:not(cart-drawer cart-items) [data-cart-focus]')?.focus({ preventScroll: true });
    emit('cart:open', { opener: this.opener });
  }
}

/* The cart page (its own <cart-items>, outside the drawer). */
const onCartPage = () => !!document.querySelector('cart-items:not(cart-drawer cart-items)');

if (typeof customElements !== 'undefined') define('joy-packs', JoyPacks);
