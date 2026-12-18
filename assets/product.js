import { routes, fetchSectionHTML, parseHTML, swapRegions, emit, on, showError, sectionIdOf, define, lockScroll, QuantityInput, formatMoney } from '@theme/global';
import { addItems } from '@theme/cart';
import { recProperties } from '@theme/rec-tracking';

export { QuantityInput };

const busy = (btn, state) => btn && (state ? btn.setAttribute('aria-busy', 'true') : btn.removeAttribute('aria-busy'));
// "Buy now" stays busy while leaving; reset it when restored from the back/forward cache.
addEventListener('pageshow', (e) => e.persisted && document.querySelectorAll('product-form [aria-busy]').forEach((b) => busy(b, false)));

// A submit button's own data-mode wins, so one form can hold both CTAs. While the 90-day VAT consent is required
// (window.theme.cartConsent), "checkout" acts like "cart": the consent checkbox lives in the drawer / cart page.
// The accessories ticked in "השלימו את הערכה" (<product-addons>, same section) ride along: one /cart/add call holds
// the device and every ticked accessory, from the in-page buttons and the sticky bar alike (both submit this form).
class ProductForm extends HTMLElement {
  connectedCallback() {
    this.addEventListener('submit', this);
    // The phone buy bar steps aside while these buttons are on screen. CSS does it with a scroll-driven
    // animation; where that is missing (Safari before 26, Firefox) the section gets [data-actions-visible].
    // This element is re-rendered with its buttons on every variant change, so each copy watches its own.
    const actions = this.querySelector('.product-form__actions'), main = this.closest('.main-product');
    if (actions && main && !CSS.supports('animation-timeline: view()')) {
      this.io = new IntersectionObserver(([entry]) => main.toggleAttribute('data-actions-visible', entry.isIntersecting), {
        rootMargin: '0px 0px -72px 0px',
      });
      this.io.observe(actions);
    }
  }

  disconnectedCallback() { this.io?.disconnect(); }

  get addons() { return (this.closest('.shopify-section') || document).querySelector('product-addons'); }
  // "חבילות אביזרים" (assets/joy-packs.js): a pack armed by its dialog rides along with this submit, once; with none,
  // the dialog may follow the phone's add (unless the cart already holds a pack or every need), and the drawer waits
  // for its answer. After "קנייה עכשיו" it takes the place of the kit's buy now sheet (a page that shows the packs has
  // no kit): it opens with "המשך לתשלום", and every way out of it goes to checkout. Not shown: straight to checkout.
  get packs() { return (this.closest('.shopify-section') || document).querySelector('joy-packs'); }

  async handleEvent(e) {
    e.preventDefault();
    const form = e.target, btn = e.submitter || form.querySelector('[type="submit"]');
    if (btn?.hasAttribute('aria-busy')) return;
    const checkout = (btn?.dataset.mode || this.dataset.mode) === 'checkout' && !window.theme?.cartConsent;
    const data = new FormData(form), item = { id: +data.get('id'), quantity: +data.get('quantity') || 1, properties: {} };
    for (const [key, value] of data) if (key.startsWith('properties[') && value) item.properties[key.slice(11, -1)] = value;
    // A card in a recommendation row (sections/related-products) says so in hidden properties; {} anywhere else.
    Object.assign(item.properties, recProperties(this));
    const addons = this.addons;
    let extras = addons?.selectedItems?.() || [];
    // "קנייה עכשיו" with nothing ticked in the kit: the buy now test (assets/product-addons.js, beforeCheckout)
    // may show "רגע לפני התשלום" first. It resolves to the accessories chosen there and the test arm for the
    // device's line (_rec_exp); closing the sheet goes on without accessories. Anything that goes wrong in the test
    // falls back to the plain buy now: the press always reaches checkout.
    if (checkout && !extras.length && addons?.beforeCheckout) {
      try {
        const before = await addons.beforeCheckout();
        if (before) {
          Object.assign(item.properties, before.deviceProps || {});
          extras = before.extras || [];
        }
      } catch {
        extras = [];
      }
    }
    const deposit = this.querySelector('deposit-choice'), line = deposit?.chosen ? deposit.line(item) : item;
    const packs = this.packs, pack = packs?.takeArmed?.() || [];
    const offer = !pack.length && !checkout && !!packs?.mayOfferAfterAdd?.();
    const offerPay = !pack.length && checkout && !extras.length && !!packs?.mayOfferAfterAdd?.();
    const box = this.querySelector('[data-form-error]');
    showError(box, '');
    busy(btn, true);
    try {
      await addItems([line, ...extras, ...pack], { open: !checkout && !pack.length && !offer, opener: btn });
      if (extras.length) addons.clear?.();
      if (pack.length) packs.packAdded({ checkout });
      else if (offer) {
        if (await packs.shouldShowAfterAdd()) packs.openAfterAdd({ opener: btn });
        // Not shown: what the add does without it (assets/cart.js addItems, `open`).
        else if (window.theme?.cartType === 'page') return location.assign(routes.cart);
        else emit('cart:open', { opener: btn });
      } else if (offerPay) {
        if (await packs.shouldShowAfterAdd()) packs.openAfterAdd({ opener: btn, checkout: true });
        else return location.assign(`${routes.root}checkout`);
      } else if (checkout) return location.assign(`${routes.root}checkout`);
    } catch (err) {
      showError(box, err.message);
      if (pack.length) packs.packFailed(err.message);
      // A 422 can still have added part of the request (measured: Shopify adds what stock allows), and the
      // cart re-renders from the server either way. Show it instead of retrying, which could add twice.
      if (extras.length) {
        addons.fail(err.message);
        emit('cart:open', { opener: btn });
      }
    }
    busy(btn, false);
  }
}

// "תשלום מלא באתר" or "שריון במקדמה" (snippets/buy-buttons). With the deposit the device's line becomes the
// deposit product, same quantity, carrying the device in its properties. The buttons region is re-rendered on
// every variant change, so the choice lives here and each new copy picks it up (a variant under the threshold
// has no choice, and the device goes in at its price).
// Its two amounts are what the press costs now, like the big price above them: the device times the quantity
// (in full, or the deposit) plus the accessories ticked in <product-addons>, which go in at their price
// either way. The balance at the branch is the device's alone.
let payMode = 'full';

class DepositChoice extends HTMLElement {
  connectedCallback() {
    this.addEventListener('change', this);
    const radio = this.querySelector(`input[name="pay_mode"][value="${payMode}"]`);
    if (radio) radio.checked = true;
    this.scope = this.closest('.shopify-section') || document.body;
    this.offAddons = on('addons:changed', ({ detail }) => detail?.sectionId === sectionIdOf(this) && this.paint());
    this.scope.addEventListener('change', this);
    this.paint();
  }

  disconnectedCallback() {
    this.offAddons?.();
    this.scope?.removeEventListener('change', this);
  }

  handleEvent(e) {
    if (e.target.name === 'pay_mode') payMode = e.target.value;
    else if (e.target.matches?.('input[name="quantity"]')) this.paint();
  }

  paint() {
    const qty = Math.max(1, Number(this.closest('product-form')?.querySelector('input[name="quantity"]')?.value) || 1);
    const price = Number(this.dataset.price) || 0, deposit = Number(this.dataset.deposit) || 0;
    const addons = this.scope.querySelector('product-addons');
    const extras = addons?.extras || 0, count = addons?.extraCount || 0;
    const money = (cents) => formatMoney(cents, this.dataset.money || undefined);
    const set = (selector, text) => { const el = this.querySelector(selector); if (el) el.textContent = text; };
    set('[data-deposit-full]', money(price * qty + extras));
    set('[data-deposit-now]', money(deposit * qty + extras));
    set('[data-deposit-note]', (this.dataset.note || '').replace('@balance@', money((price - deposit) * qty)));
    const note = this.querySelector('[data-deposit-extras]');
    if (note) note.hidden = count === 0;
  }
  get chosen() { return this.querySelector('input[name="pay_mode"][value="deposit"]')?.checked === true; }

  line(item) {
    let properties = {};
    try {
      properties = JSON.parse(this.querySelector('[data-deposit-properties]').textContent);
    } catch {
      properties = {};
    }
    return { id: +this.dataset.variant, quantity: item.quantity, properties: { ...item.properties, ...properties } };
  }
}

class VariantPicker extends HTMLElement {
  connectedCallback() {
    try {
      this.variants = JSON.parse(this.querySelector('script[type="application/json"]').textContent);
    } catch {
      this.variants = [];
    }
    this.addEventListener('change', this);
    this.mark(this.selection());
  }

  disconnectedCallback() { this.ctrl?.abort(); }
  get names() { return [...new Set([...this.querySelectorAll('input[type="radio"], select')].map((el) => el.name))]; }
  selection() { return this.names.map((name) => this.querySelector(`[name="${CSS.escape(name)}"]:is(select, :checked)`)?.value); }
  find(options) { return this.variants.find((v) => v.options.every((value, i) => value === options[i])); }

  handleEvent(e) {
    const names = this.names, i = names.indexOf(e.target.name);
    let options = this.selection(), variant = this.find(options);
    if (!variant && i > -1) {
      // Missing combination: keep the chosen value, move the others to a variant that has it.
      const pool = this.variants.filter((v) => v.options[i] === options[i]);
      variant = pool.find((v) => v.available) || pool[0];
      if (variant) {
        options = variant.options;
        this.querySelectorAll('input[type="radio"]').forEach((r) => (r.checked = r.value === options[names.indexOf(r.name)]));
        this.querySelectorAll('select').forEach((s) => (s.value = options[names.indexOf(s.name)]));
      }
    }
    this.mark(options);
    if (variant) this.select(variant);
  }

  // Mark values with no available variant, given the values chosen in the options before them (the
  // way Shopify's own option availability works): the first option is marked only when that value is
  // sold out in every combination, the second only within the chosen first value, and so on. A value is
  // never marked for not matching a later option, which would strike out most of a 3-option product.
  mark(options) {
    const names = this.names;
    this.querySelectorAll('input[type="radio"], option').forEach((el) => {
      const i = names.indexOf((el.closest('select') || el).name);
      if (i < 0) return;
      const ok = this.variants.some((v) => v.available && v.options[i] === el.value && options.slice(0, i).every((o, j) => v.options[j] === o));
      el.toggleAttribute('data-unavailable', !ok);
    });
  }

  async select(variant) {
    const sectionId = sectionIdOf(this), scope = this.closest('.shopify-section') || document.body;
    const url = `${this.dataset.url || location.pathname}?variant=${variant.id}`;
    scope.querySelectorAll('[data-swap] input[name="id"]').forEach((input) => (input.value = variant.id));
    if (this.dataset.updateUrl !== 'false') history.replaceState(history.state, '', url);
    emit('variant:changed', { variant, sectionId });
    this.ctrl?.abort();
    const ctrl = (this.ctrl = new AbortController());
    try {
      swapRegions(parseHTML(await fetchSectionHTML(url, sectionId, { signal: ctrl.signal })), scope);
    } catch (err) {
      if (err.name !== 'AbortError') location.assign(url); // never leave a stale price
    }
  }
}

class MediaGallery extends HTMLElement {
  connectedCallback() {
    this.addEventListener('click', this);
    this.addEventListener('carousel:change', this);
    this.addEventListener('close', this, true); // close doesn't bubble
    this.off = on('variant:changed', ({ detail: { variant, sectionId } }) => {
      if (sectionId === sectionIdOf(this)) this.show(variant.featured_media?.id);
    });
  }

  disconnectedCallback() { this.off(); }
  get slider() { return this.querySelector('carousel-slider:not(dialog *, [data-thumbs] *)'); }
  get slides() { return [...(this.slider?.querySelectorAll('[data-media-id]') || [])]; }

  show(mediaId) {
    const i = this.slides.findIndex((slide) => slide.dataset.mediaId === String(mediaId));
    if (i > -1) this.slider.goTo(i, true);
  }

  handleEvent(e) {
    const dialog = this.querySelector('dialog'), el = e.target, thumb = el.closest('[data-thumb]');
    if (e.type === 'carousel:change') {
      if (el === this.slider) this.querySelectorAll('[data-thumb]').forEach((thumb, i) => thumb.setAttribute('aria-current', i === e.detail.index));
    } else if (e.type === 'close') {
      if (el !== dialog) return;
      lockScroll(false);
      this.opener?.focus();
    } else if (dialog?.open) {
      if (el === dialog || el.closest('[data-close]')) dialog.close();
    } else if (thumb) {
      this.slider?.goTo([...this.querySelectorAll('[data-thumb]')].indexOf(thumb));
    } else if (el.closest('[data-zoom]') && dialog) {
      // The lightbox is a <carousel-slider> too (arrows, RTL keys, swipe).
      this.opener = el.closest('[data-zoom]');
      dialog.showModal();
      lockScroll(true);
      const lightbox = dialog.querySelector('carousel-slider');
      lightbox?.goTo(this.slides.findIndex((slide) => slide.contains(this.opener)), true);
      lightbox?.track?.focus();
    }
  }
}

// Server-rendered for its variant: fetches only when the variant changes (a [data-swap] copy is re-rendered instead).
class PickupAvailability extends HTMLElement {
  connectedCallback() {
    this.variantId = this.dataset.variantId;
    this.off = on('variant:changed', (e) => {
      if (!this.closest('[data-swap]') && e.detail.sectionId === sectionIdOf(this)) this.load(e.detail.variant.id);
    });
  }

  disconnectedCallback() {
    this.off();
    this.ctrl?.abort();
  }

  async load(id) {
    if (!id || String(id) === this.variantId) return;
    this.variantId = String(id);
    this.ctrl?.abort();
    const ctrl = (this.ctrl = new AbortController());
    try {
      const doc = parseHTML(await fetchSectionHTML(`${routes.root}variants/${id}/`, 'pickup-availability', { signal: ctrl.signal }));
      const content = doc.querySelector('.shopify-section') || doc;
      this.hidden = !content.textContent.trim();
      this.replaceChildren(...content.childNodes);
    } catch (err) {
      if (err.name === 'AbortError') return;
      this.hidden = true;
      this.replaceChildren();
    }
  }
}

// "עדכנו אותי כשחוזר" (snippets/buy-buttons, theme settings › מוצרים שאזלו): the buttons in the page and in the phone
// bar ([data-back-in-stock-toggle], re-rendered on every variant change) open and close the form; the form posts the
// mobile, the variant and the consent to the Joy Mobile dashboard (data-endpoint: JSON in a text/plain body, a CORS
// "simple request", no cookies) and shows "קיבלנו" only on its receipt { accepted: true, requestId } for this request.
// A retry of the same details sends the same requestId (the dashboard keeps it once). Nothing is stored on the device.
const MOBILE = /^05\d{8}$/;
function normalizeMobile(value) {
  const raw = String(value || '').trim();
  if (!/^[+\d\s().-]+$/.test(raw)) return '';
  let digits = raw.replace(/[\s().-]/g, '');
  if (digits.startsWith('+972')) digits = `0${digits.slice(4)}`;
  else if (digits.startsWith('00972')) digits = `0${digits.slice(5)}`;
  else if (digits.startsWith('972')) digits = `0${digits.slice(3)}`;
  return MOBILE.test(digits) ? digits : '';
}

function toggleBackInStock(button) {
  const panel = document.getElementById(button.getAttribute('aria-controls'));
  if (!panel) return;
  const open = panel.hidden;
  panel.hidden = !open;
  document.querySelectorAll(`[data-back-in-stock-toggle][aria-controls="${CSS.escape(panel.id)}"]`).forEach((b) => b.setAttribute('aria-expanded', String(open)));
  if (!open) return;
  // From the phone bar the form is further up the page: bring it into view, then the field.
  panel.scrollIntoView({ block: 'center', behavior: 'smooth' });
  panel.querySelector('input[name="phone"]')?.focus({ preventScroll: true });
}
document.addEventListener('click', (e) => {
  const button = e.target.closest?.('[data-back-in-stock-toggle]');
  if (button) toggleBackInStock(button);
});

class BackInStock extends HTMLElement {
  connectedCallback() {
    this.form = this.querySelector('form');
    this.form?.addEventListener('submit', this);
  }

  disconnectedCallback() { this.ctrl?.abort(); }

  fail(message, field) {
    const box = this.querySelector('.back-in-stock__error');
    showError(box, message);
    this.form.elements.phone?.setAttribute('aria-invalid', field === 'phone' ? 'true' : 'false');
    (field === 'consent' ? this.form.elements.consent : this.form.elements.phone)?.focus();
  }

  request(phone) {
    const key = `${phone}|${this.dataset.variant}`;
    if (key !== this.key) {
      this.key = key;
      this.requestId = crypto.randomUUID();
    }
    return {
      requestId: this.requestId,
      phone,
      variantId: this.dataset.variant,
      consent: true,
      consentVersion: this.dataset.consentVersion,
      consentRecordedAt: new Date().toISOString(),
      store: this.dataset.store || '',
      website: this.form.elements.website?.value || '',
    };
  }

  async handleEvent(e) {
    e.preventDefault();
    if (this.busy) return;
    const phone = normalizeMobile(this.form.elements.phone.value);
    if (!phone) return this.fail(this.dataset.errorPhone, 'phone');
    if (!this.form.elements.consent.checked) return this.fail(this.dataset.errorConsent, 'consent');
    showError(this.querySelector('.back-in-stock__error'), '');
    const button = this.form.querySelector('[type="submit"]'), label = button.querySelector('span'), text = label.textContent;
    this.busy = true;
    button.setAttribute('aria-busy', 'true');
    label.textContent = this.dataset.sending || text;
    const ctrl = (this.ctrl = new AbortController()), timer = setTimeout(() => ctrl.abort(), 20000);
    try {
      const body = this.request(phone);
      const res = await fetch(this.dataset.endpoint, {
        method: 'POST', mode: 'cors', credentials: 'omit', referrerPolicy: 'strict-origin', signal: ctrl.signal,
        headers: { 'Content-Type': 'text/plain;charset=UTF-8', Accept: 'application/json' },
        body: JSON.stringify(body),
      });
      const answer = res.headers.get('content-type')?.includes('application/json') ? await res.json() : null;
      if (res.status === 429) return this.fail(this.dataset.errorRate);
      if (res.status === 400 && answer?.fields?.includes('phone')) return this.fail(this.dataset.errorPhone, 'phone');
      if (!res.ok || answer?.accepted !== true || answer.requestId !== body.requestId) return this.fail(this.dataset.errorGeneric);
      this.form.hidden = true;
      const done = this.querySelector('.back-in-stock__done');
      done.hidden = false;
      done.focus();
    } catch {
      this.fail(this.dataset.errorGeneric);
    } finally {
      clearTimeout(timer);
      this.busy = false;
      button.removeAttribute('aria-busy');
      label.textContent = text;
    }
  }
}

define('product-form', ProductForm);
define('back-in-stock', BackInStock);
define('deposit-choice', DepositChoice);
define('variant-picker', VariantPicker);
define('media-gallery', MediaGallery);
define('pickup-availability', PickupAvailability);
