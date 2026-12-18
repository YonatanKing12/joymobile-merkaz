/* "השלימו את הערכה" — snippets/product-addons.liquid (the shell) + sections/product-addons.liquid (tiles).
 * "הערכה ל־…" — the same element in kit mode (data-pa-mode="kit", snippets/addon-kit): see class Kit below.
 *
 * The product's own buttons are the add-ons' buttons. Ticked tiles ride along with the device: the
 * product form (assets/product.js) asks this element for selectedItems() and sends the device and
 * every ticked accessory in one /cart/add call, then calls clear(). While something is ticked the
 * section root carries [data-pa-count] and --pa-count, which the buy buttons read for their "+N"
 * badge — on the section root because the buttons themselves are re-rendered on every variant change.
 * Only when the device is sold out does this element add on its own (its standalone button).
 *
 * Reviewed products render available native product references on the server and mark their panels
 * loaded. Legacy panels carry a search query. The panel's tiles are the same section rendered against
 * /search for that query, so the matching happens in Shopify's search index over the whole
 * catalogue instead of in Liquid over a collection the page cannot filter.
 *
 * Nothing is fetched until the module nears the viewport; then every group loads, one after another.
 * What fits differs per device and changes as stock comes and goes, so the card shapes itself to the
 * answer. It is printed hidden and shows with the first tile, at a moment when that moves nothing on
 * screen (reveal); a pill shows only once its group has a tile, and the first such group opens. A
 * group that comes back empty, or whose request still fails after its retry, never shows, and a device
 * with nothing in any group shows no card at all: the owner's rule is that a customer never sees an
 * empty or "nothing fits" card. A page nobody scrolls costs nothing.
 *
 * Every price on a tile is server-rendered. The running total has to add numbers, so it cannot be,
 * and it is printed with the shop's own money_format string handed over in data-pa-money — which is
 * what the theme's "no money in JS" rule is actually protecting: a format that cannot drift from the
 * shop's. The authoritative total is still the cart drawer's, which the note under the sum says.
 */
import { define, emit, formatMoney, lockScroll, on, sectionIdOf, searchSection } from '@theme/global';
import { addItems } from '@theme/cart';
import { recEvent, recProperties, recScan } from '@theme/rec-tracking';

const SECTION = 'product-addons';

class ProductAddons extends HTMLElement {
  connectedCallback() {
    if (this.dataset.paMode === 'kit') {
      this.kit = new Kit(this);
      return;
    }
    /* The pills are found by [role=tablist], the attribute the markup must carry anyway. */
    this.tablist = this.querySelector('[role="tablist"]');
    this.panels = [...this.querySelectorAll('[data-pa-panel]')];
    this.bar = this.querySelector('[data-pa-bar]');
    this.submit = this.querySelector('[data-pa-submit]');
    this.label = this.querySelector('[data-pa-submit-label]');
    this.hint = this.querySelector('[data-pa-hint]');
    this.live = this.querySelector('[data-pa-live]');
    this.errorBox = this.querySelector('[data-pa-error]');
    if (!this.panels.length || !this.bar) return;

    this.str = this.bar.dataset;
    this.sectionId = sectionIdOf(this);
    this.root = this.closest('.shopify-section') || document.body;
    this.mainVariant = String(this.dataset.paMainVariant || '');
    this.base = Number(this.dataset.paBase) || 0;
    this.available = this.dataset.paAvailable !== 'false';
    this.moneyFormat = this.dataset.paMoney || '{{amount_no_decimals_with_comma_separator}} ₪';
    this.totalBox = this.querySelector('[data-pa-total]');
    this.subBox = this.querySelector('[data-pa-sub]');
    this.sumLabel = this.querySelector('[data-pa-sum-label]');
    this.chosenBox = this.querySelector('[data-pa-chosen]');

    /* ?addons=carousel or ?addons=grid on a product page URL shows that layout without saving it in
       the theme editor, so the two can be compared on the live store. */
    const asked = new URLSearchParams(location.search).get('addons');
    if (asked === 'carousel' || asked === 'grid') {
      this.classList.remove('pa--grid', 'pa--carousel');
      this.classList.add(`pa--${asked}`);
    }
    this.addEventListener('change', this);
    this.tablist?.addEventListener('click', this);
    this.tablist?.addEventListener('keydown', this);
    this.onSubmit = () => this.add();
    this.submit?.addEventListener('click', this.onSubmit);

    /* The device's price and availability follow the variant picker; the quantity follows the
       stepper. Both live outside this element, in regions the section re-renders. */
    this.offVariant = on('variant:changed', ({ detail: { variant, sectionId } }) => {
      if (sectionId !== this.sectionId || !variant) return;
      this.mainVariant = String(variant.id);
      this.base = Number(variant.price) || 0;
      this.available = variant.available !== false;
      this.refresh();
    });
    this.onQuantity = (e) => {
      if (e.target.matches?.('input[name="quantity"]')) this.refresh();
    };
    this.root.addEventListener('change', this.onQuantity);

    /* The page's own price (the large one by the buy buttons) shows the final price: device plus the
       ticked accessories, with a "כולל N אביזרים" line under it. Variant changes replace the price
       region after variant:changed has fired, so a childList observer on its live wrapper paints the
       new copy too. Only childList, so painting the amount does not re-trigger it. */
    this.priceLive = this.root.querySelector('.product__price-live');
    if (this.priceLive) {
      this.priceObserver = new MutationObserver(() => this.paintPrice());
      this.priceObserver.observe(this.priceLive, { childList: true });
    }

    /* The groups load when the module is near the viewport, not on page load. A hidden card (it is
       printed hidden until it has a tile) never intersects, so the nearest laid-out ancestor is
       watched instead: the buy column it sits in. */
    this.observer = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      this.observer.disconnect();
      this.loadAll();
    }, { rootMargin: '300px' });
    let watched = this;
    while (watched.parentElement && !watched.getClientRects().length) watched = watched.parentElement;
    this.observer.observe(watched);

    /* Carousel layout: the swipe hint shows only while the row is wider than the card, so four cards
       that all fit on a wide screen don't ask for a swipe. A hidden panel's row measures 0 and the
       observer fires again when its pill shows it or the window resizes. */
    this.rowObserver = new ResizeObserver((entries) => {
      entries.forEach((entry) => this.fitSwipe(entry.target.closest('[data-pa-panel]')));
    });
    this.panels.forEach((panel) => {
      const list = panel.querySelector('[data-pa-list]');
      if (list) this.rowObserver.observe(list);
    });
    this.prune();
    this.refresh();
  }

  /* The card can move when the window crosses 992px (sections/main-product), which disconnects and
     reconnects it. A load aborted on the way must not stay 'pending', or load() would skip that panel
     for the rest of the visit. */
  disconnectedCallback() {
    if (this.kit) {
      this.kit.destroy();
      this.kit = null;
      this.publish(0);
      return;
    }
    this.observer?.disconnect();
    this.rowObserver?.disconnect();
    this.stopWaiting();
    this.controllers?.forEach((c) => c.abort());
    this.controllers = [];
    this.panels?.forEach((panel) => {
      if (panel.dataset.paLoaded === 'pending') panel.dataset.paLoaded = '';
    });
    this.offVariant?.();
    this.root?.removeEventListener('change', this.onQuantity);
    this.priceObserver?.disconnect();
    this.submit?.removeEventListener('click', this.onSubmit);
    this.publish(0);
  }

  /* What the product form adds alongside the device. Each line carries where it came from in hidden
     properties (assets/rec-tracking.js): this module, the device's handle and the tile's place in its group. */
  selectedItems() {
    if (this.kit) return this.kit.selectedItems();
    if (this.hidden) return [];
    return this.checked.map((c) => ({
      id: Number(c.closest('[data-pa-item]').dataset.paVariant),
      quantity: 1,
      properties: recProperties(c),
    }));
  }

  /* After a successful add: untick everything, so a second press adds the device alone. */
  clear() {
    if (this.kit) return this.kit.clear();
    this.checked.forEach((c) => { c.checked = false; });
    this.refresh();
    this.say(this.pick('paStrAdded'));
  }

  /* An add that failed part-way: the cart drawer already shows what really went in. */
  fail(message) {
    if (this.kit) return this.kit.showError(message);
    this.showError(message || this.str.paStrError);
  }

  /* The national "קנייה עכשיו" asks before it leaves for checkout (assets/product.js): resolves to the items
     and the device's extra properties to send, or null when the shopper closed the sheet (stay on the page). */
  beforeCheckout() {
    return this.kit ? this.kit.beforeCheckout() : Promise.resolve({ extras: [], deviceProps: {} });
  }

  get quantity() {
    const input = this.root.querySelector('input[name="quantity"]');
    return Math.max(1, Number(input?.value) || 1);
  }

  /* The badge on the buy buttons reads these from the section root, which survives the
     re-render of the button regions. */
  publish(n) {
    if (!this.root) return;
    this.root.toggleAttribute('data-pa-count', n > 0);
    if (n > 0) this.root.style.setProperty('--pa-count', String(n));
    else this.root.style.removeProperty('--pa-count');
  }

  say(text) {
    if (!this.live || !text) return;
    this.live.textContent = '';
    clearTimeout(this.sayTimer);
    this.sayTimer = setTimeout(() => { this.live.textContent = text; }, 120);
  }

  /* The sold-out wording when there is one ("…Solo" on the bar), else the usual string. */
  pick(key) {
    return (!this.available && this.str[`${key}Solo`]) || this.str[key] || '';
  }

  get allTabs() { return this.tablist ? [...this.tablist.querySelectorAll('[role="tab"]')] : []; }
  /* The pills a shopper can reach: a group with nothing for this device is gone from the row. */
  get tabs() { return this.allTabs.filter((tab) => !tab.hidden); }
  get checked() { return [...this.querySelectorAll('[data-pa-check]')].filter((c) => c.checked); }

  handleEvent(e) {
    if (e.type === 'change' && e.target.matches('[data-pa-check]')) {
      /* When it was ticked, so the chosen strip lists them in the order they were picked. */
      e.target.dataset.paAt = e.target.checked ? String(Date.now()) : '';
      return this.refresh();
    }
    if (e.type === 'click') {
      const tab = e.target.closest('[role="tab"]');
      if (tab) {
        this.activate(tab, false);
        this.retryFailed();
      }
      return;
    }
    /* RTL: ArrowLeft moves forward along the row, ArrowRight back. */
    const tabs = this.tabs;
    const i = tabs.indexOf(e.target.closest('[role="tab"]'));
    if (i < 0) return;
    let next = null;
    if (e.key === 'ArrowLeft') next = tabs[(i + 1) % tabs.length];
    else if (e.key === 'ArrowRight') next = tabs[(i - 1 + tabs.length) % tabs.length];
    else if (e.key === 'Home') next = tabs[0];
    else if (e.key === 'End') next = tabs[tabs.length - 1];
    if (!next) return;
    e.preventDefault();
    this.activate(next, true);
    this.retryFailed();
  }

  activate(tab, focus) {
    this.allTabs.forEach((other) => {
      const on = other === tab;
      other.setAttribute('aria-selected', on ? 'true' : 'false');
      other.tabIndex = on ? 0 : -1;
      const panel = document.getElementById(other.getAttribute('aria-controls'));
      if (panel) panel.hidden = !on;
    });
    if (focus) tab.focus();
    const panel = document.getElementById(tab.getAttribute('aria-controls'));
    if (panel) this.load(panel);
  }

  /* Carousel layout: "4 אפשרויות · החליקו לעוד" under a row of cards that does not fit its width. */
  fitSwipe(panel) {
    const swipe = panel?.querySelector('[data-pa-swipe]');
    const list = panel?.querySelector('[data-pa-list]');
    if (!swipe || !list) return;
    const count = Number(panel.dataset.paCount) || 0;
    swipe.textContent = (this.str.paStrSwipe || '').replace('{count}', count);
    swipe.hidden = count < 2 || list.scrollWidth <= list.clientWidth + 1;
  }

  /* One retry on an empty answer. The search endpoint returns an empty result set under a burst of
     requests — measured: the same four queries came back 0, then 4 on every one of four later
     rounds. Without the retry a single blip would hide a group that has four for the rest of the
     visit, because the panel would already be marked loaded.
     The panel ends 'true' (answered; data-pa-count says how many tiles) or 'failed' (the request
     failed twice). Neither an empty nor a failed group is ever shown (prune). */
  async load(panel, attempt = 0) {
    if (!panel || panel.dataset.paLoaded === 'true') return;
    if (attempt === 0 && panel.dataset.paLoaded === 'pending') return;
    panel.dataset.paLoaded = 'pending';
    const list = panel.querySelector('[data-pa-list]');
    const ctrl = new AbortController();
    (this.controllers ||= []).push(ctrl);

    try {
      const doc = await searchSection(panel.dataset.paQuery, SECTION, { signal: ctrl.signal });
      const items = [...doc.querySelectorAll('[data-pa-item]')]
        /* Never offer the phone that is already on the page. */
        .filter((li) => li.dataset.paVariant !== this.mainVariant && li.dataset.paHandle !== this.dataset.paHandle);
      if (!items.length && attempt < 1) {
        await new Promise((r) => setTimeout(r, 700));
        return this.load(panel, attempt + 1);
      }
      list.innerHTML = '';
      items.forEach((li) => list.appendChild(li));
      panel.dataset.paLoaded = 'true';
      panel.dataset.paCount = String(items.length);
      this.fitSwipe(panel);
    } catch (error) {
      if (error.name === 'AbortError') {
        if (panel.dataset.paLoaded === 'pending') panel.dataset.paLoaded = '';
        return;
      }
      if (attempt < 1) {
        await new Promise((r) => setTimeout(r, 700));
        return this.load(panel, attempt + 1);
      }
      /* Out of view, pill and panel (prune). A press on another pill asks again, unseen (retryFailed). */
      panel.dataset.paLoaded = 'failed';
      panel.dataset.paCount = '0';
      panel.dataset.paTries = String((Number(panel.dataset.paTries) || 0) + 1);
      list.innerHTML = '';
    }
    this.prune();
    this.refresh();
    recScan(this);
  }

  /* Every group, one request at a time: the search endpoint answers a burst with empty sets (see
     load), and a group that wrongly came back empty would now lose its pill, not just show a note. */
  async loadAll() {
    for (const panel of this.panels) {
      if (!this.isConnected) return;
      await this.load(panel);
      /* A pill press (or prune opening the next group) may have started this one already. */
      while (panel.dataset.paLoaded === 'pending' && this.isConnected) {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
  }

  /* Shape the card to what this device actually has: only a group that has answered with at least
     one tile has a pill and a panel. One still loading, empty, or failed is out of view, so the row
     never shows a pill that leads nowhere. If the open group is not shown, the first shown one opens.
     The card itself shows only while some group has a tile, and with it the block's wrapper in
     sections/main-product (reveal: only when that moves nothing on screen); otherwise both are hidden
     (display: none, so no box and no gap) and nothing is ticked, so the buy buttons add the device
     alone. data-pa-state says which: loading, waiting (has tiles, waits for its place to leave the
     screen), ready or empty (every group answered empty or failed), for anyone debugging the page. */
  prune() {
    const panelOf = (tab) => document.getElementById(tab.getAttribute('aria-controls'));
    const filled = (panel) => panel?.dataset.paLoaded === 'true' && Number(panel.dataset.paCount) > 0
      && !!panel.querySelector('[data-pa-item]');
    this.allTabs.forEach((tab) => {
      const panel = panelOf(tab);
      const show = filled(panel);
      tab.hidden = !show;
      if (show) return;
      if (panel) panel.hidden = true;
      if (tab.getAttribute('aria-selected') === 'true') {
        tab.setAttribute('aria-selected', 'false');
        tab.tabIndex = -1;
      }
    });
    const visible = this.tabs;
    if (visible.length && !visible.some((tab) => tab.getAttribute('aria-selected') === 'true')) {
      this.activate(visible[0], false);
    }
    const show = visible.length > 0;
    const settled = this.panels.every((panel) => ['true', 'failed'].includes(panel.dataset.paLoaded));
    if (show) {
      this.reveal();
    } else {
      this.stopWaiting();
      this.setShown(false);
      this.checked.forEach((c) => { c.checked = false; });
      this.dataset.paState = settled ? 'empty' : 'loading';
    }
  }

  /* The card and the block wrapper(s) of sections/main-product, in or out of view together. */
  setShown(on) {
    this.hidden = !on;
    this.root?.querySelectorAll?.('.product-block--addons').forEach((block) => { block.hidden = !on; });
  }

  /* Showing the card never moves what the shopper is looking at: no jump under a finger on its way to
     the buy button, and no layout shift (Core Web Vitals, CLS). Reviewed devices are printed visible
     in place (sections/main-product) and are already shown here. A card whose tiles came from search
     sits where its appearance moves nothing on screen (the end of the buy column on phones, under
     "מידע נוסף" from 992px; sections/main-product), and is shown in a test within one task, before
     anything is painted: what is on screen is measured, the card shown, and measured again.
     - Nothing on screen moved (its place is below the screen, or at the foot of a column whose growth
       moves nothing in view): it stays.
     - Its place is above the screen: everything on screen moved down by its height, and the page
       scrolls by that much, so the screen shows the same thing (Chrome's own scroll anchoring may have
       done it already; then nothing moved).
     - Otherwise it is hidden again, and tried again whenever scrolling stops or the window changes
       size. data-pa-state is 'waiting' meanwhile. It is never ticked while hidden, so nothing extra is
       added (selectedItems). */
  reveal() {
    if (!this.hidden) {
      this.dataset.paState = 'ready';
      return;
    }
    const probes = this.onScreen();
    this.setShown(true);
    const moved = () => probes.map(({ el, top }) => el.getBoundingClientRect().top - top).filter((d) => Math.abs(d) >= 1);
    let shift = moved();
    let scrolled = 0;
    if (shift.length && this.getBoundingClientRect().bottom <= 0 && shift.every((d) => Math.abs(d - shift[0]) < 1)) {
      scrolled = shift[0];
      window.scrollBy({ top: scrolled, behavior: 'instant' });
      shift = moved();
    }
    if (!shift.length) {
      this.stopWaiting();
      this.dataset.paState = 'ready';
      return;
    }
    if (scrolled) window.scrollBy({ top: -scrolled, behavior: 'instant' });
    this.setShown(false);
    this.dataset.paState = 'waiting';
    this.waitForRoom();
  }

  /* Elements on screen and where they are: everything under a grid of points across the viewport
     (elementsFromPoint, so content under a fixed banner or bubble counts too), except the card's own
     ancestors (<main>, the section, the column): they grow around the card, and when the page scrolls
     to make room above, their top moves while everything of them on screen stays put. */
  onScreen() {
    const seen = new Set();
    const out = [];
    const w = window.innerWidth;
    const h = window.innerHeight;
    for (const fx of [0.05, 0.5, 0.95]) {
      for (let fy = 0.01; fy < 1; fy += 0.098) {
        for (const el of document.elementsFromPoint(w * fx, h * fy)) {
          if (seen.has(el)) continue;
          seen.add(el);
          if (!el.contains(this)) out.push({ el, top: el.getBoundingClientRect().top });
        }
      }
    }
    return out;
  }

  waitForRoom() {
    if (this.onRoom) return;
    this.onRoom = () => {
      clearTimeout(this.roomTimer);
      this.roomTimer = setTimeout(() => {
        if (this.isConnected && this.dataset.paState === 'waiting') this.reveal();
      }, 150);
    };
    window.addEventListener('scroll', this.onRoom, { passive: true });
    window.addEventListener('resize', this.onRoom);
  }

  stopWaiting() {
    clearTimeout(this.roomTimer);
    if (!this.onRoom) return;
    window.removeEventListener('scroll', this.onRoom);
    window.removeEventListener('resize', this.onRoom);
    this.onRoom = null;
  }

  /* A group whose request failed twice is out of view. A press on a shown pill asks those groups once
     more, one at a time and unseen: one that now has tiles gains its pill, one that does not stays
     out of view. Three tries per group a visit at most. */
  async retryFailed() {
    if (this.retrying) return;
    const failed = this.panels.filter((p) => p.dataset.paLoaded === 'failed' && (Number(p.dataset.paTries) || 0) < 3);
    if (!failed.length) return;
    this.retrying = true;
    try {
      for (const panel of failed) {
        if (!this.isConnected) return;
        panel.dataset.paLoaded = '';
        await this.load(panel);
      }
    } finally {
      this.retrying = false;
    }
  }

  money(cents) {
    return formatMoney(cents, this.moneyFormat);
  }

  /* The main price: the final total while accessories are ticked and the device is for sale, else the
     server-rendered price as it was (its markup is kept on the element and put back). Compare-at,
     saving and VAT lines describe the device alone, so they step aside while the total shows. */
  paintPrice() {
    const block = this.priceLive?.closest('.product__price');
    const amount = this.priceLive?.querySelector('.price__amount');
    if (!block || !amount) return;
    const on = this.available && this.priceCount > 0;
    if (amount.dataset.paHtml === undefined) amount.dataset.paHtml = amount.innerHTML;
    if (on) amount.textContent = this.money(this.priceTotal);
    else if (amount.innerHTML !== amount.dataset.paHtml) amount.innerHTML = amount.dataset.paHtml;
    block.classList.toggle('product__price--addons', on);
    let note = block.querySelector('.product__price-addons');
    if (!note) {
      note = document.createElement('p');
      note.className = 'product__price-addons';
      block.append(note);
    }
    note.hidden = !on;
    if (on) {
      const tpl = this.priceCount === 1 ? this.str.paStrPriceOne : this.str.paStrPriceMany;
      note.textContent = (tpl || '').replace('{count}', this.priceCount);
    }
  }

  refresh() {
    const n = this.checked.length;
    const standalone = !this.available;
    this.toggleAttribute('data-pa-standalone', standalone);
    if (this.submit) this.submit.disabled = n === 0;

    const extras = this.checked.reduce((sum, c) => sum + (Number(c.closest('[data-pa-item]').dataset.paPrice) || 0), 0);
    /* Sold out: the device is not part of the purchase, so the total is the accessories alone. */
    const base = standalone ? 0 : this.base * this.quantity;
    if (this.totalBox) this.totalBox.textContent = this.money(base + extras);
    this.priceTotal = base + extras;
    this.priceCount = n;
    this.paintPrice();
    /* The pay-in-full / deposit choice by the buy buttons (assets/product.js) adds the same accessories
       to both of its amounts: they go into the cart at their price either way. */
    this.extras = standalone ? 0 : extras;
    this.extraCount = standalone ? 0 : n;
    emit('addons:changed', { sectionId: this.sectionId });

    /* Each pill carries how many of its own tiles are ticked, so a choice made in one group is still
       visible from the others. */
    this.tabs.forEach((tab) => {
      const panel = document.getElementById(tab.getAttribute('aria-controls'));
      const box = tab.querySelector('[data-pa-tab-count]');
      if (!panel || !box) return;
      const picked = panel.querySelectorAll('[data-pa-check]:checked').length;
      box.textContent = picked ? String(picked) : '';
      box.hidden = picked === 0;
    });

    /* Sold out, the device is not part of the purchase: the copy drops "יחד עם המכשיר". */
    if (this.subBox) this.subBox.textContent = this.pick('paStrSub');
    if (this.sumLabel) {
      /* The carousel's total says what it adds up ("מכשיר + 2 אביזרים"); the grid keeps one label. */
      const carousel = this.classList.contains('pa--carousel') && !standalone;
      this.sumLabel.textContent = !carousel ? this.pick('paStrTotal')
        : n === 0 ? this.str.paStrCaptionNone
        : n === 1 ? this.str.paStrCaptionOne
        : this.str.paStrCaptionMany.replace('{count}', n);
    }
    this.paintChosen();
    const hint = n === 0 ? this.pick('paStrHintIdle')
      : n === 1 ? this.pick('paStrHintOne')
      : this.pick('paStrHintMany').replace('{count}', n);
    if (this.hint) this.hint.textContent = hint;
    if (this.label) {
      this.label.textContent = n === 0 ? this.str.paStrIdle
        : n === 1 ? this.str.paStrOne
        : this.str.paStrMany.replace('{count}', n);
    }
    this.publish(standalone ? 0 : n);
    if (n !== this.lastCount) {
      if (this.lastCount !== undefined && n > 0 && !standalone) this.say(hint);
      this.lastCount = n;
    }
    this.hideError();
  }

  /* The carousel's strip: one thumbnail button per ticked accessory, in the order they were ticked;
     pressing one unticks it. Rebuilt from the checkboxes on every refresh, so it cannot drift from
     them. The grid layout hides the strip, so it costs nothing there beyond this loop. */
  paintChosen() {
    const box = this.chosenBox;
    if (!box) return;
    const picked = this.checked
      .map((c) => ({ check: c, at: Number(c.dataset.paAt) || 0, item: c.closest('[data-pa-item]') }))
      .sort((a, b) => a.at - b.at);
    box.querySelectorAll('.pa__thumb').forEach((el) => el.remove());
    box.classList.toggle('pa__chosen--empty', picked.length === 0);
    const removeTpl = box.dataset.paStrRemove || '';
    picked.forEach(({ check, item }) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'pa__thumb';
      button.setAttribute('aria-label', removeTpl.replace('{title}', item.dataset.paTitle || ''));
      const source = item.querySelector('.pa-card__img');
      const img = document.createElement('img');
      img.className = 'pa__thumb-img';
      img.alt = '';
      img.src = source?.currentSrc || source?.src || '';
      if (source?.classList.contains('pa-card__img--fallback')) img.classList.add('pa__thumb-img--fallback');
      const x = document.createElement('span');
      x.className = 'pa__thumb-x';
      x.setAttribute('aria-hidden', 'true');
      button.append(img, x);
      button.addEventListener('click', () => {
        check.checked = false;
        check.dataset.paAt = '';
        this.refresh();
      });
      box.append(button);
    });
  }

  showError(message) {
    if (!this.errorBox) return;
    this.errorBox.textContent = message;
    this.errorBox.hidden = false;
  }

  hideError() {
    if (!this.errorBox) return;
    this.errorBox.hidden = true;
    this.errorBox.textContent = '';
  }

  /* The standalone button: only shown while the device is sold out. */
  async add() {
    const items = this.selectedItems();
    if (!items.length || !this.submit) return;

    this.submit.disabled = true;
    this.submit.setAttribute('aria-busy', 'true');
    if (this.label) this.label.textContent = this.str.paStrBusy;
    this.hideError();

    try {
      await addItems(items, { opener: this.submit });
      this.clear();
    } catch (error) {
      this.showError(error?.message || this.str.paStrError);
    } finally {
      this.submit.removeAttribute('aria-busy');
      this.refresh();
    }
  }
}

/* ---------- "הערכה ל־<model>" (snippets/addon-kit) ----------
 * One row per need (charger, screen protector, case), each with its recommended item and, behind "החלפה (N)",
 * the group's next items. The row's checkbox is the whole choice: ticked rows ride along with the device's
 * buttons (selectedItems), nothing is ticked for the shopper, and "כל הערכה" ticks every row when pressed.
 * The device's headline price is never touched: the bar under the rows says "+X ₪ (N אביזרים)", and the buy
 * buttons keep their "+N" badge (publish on the section root). Every price on a row is server-rendered; the
 * two sums (ticked, and the whole kit) are printed with the shop's money_format like the tabs' total.
 * Swatches pick a case's colour: the row's item takes that variant (its id, price and photo) and the row is
 * ticked, since picking a colour is the shopper choosing it.
 * The sheet ("רגע לפני התשלום", national only) is built here from the rows as they are at that moment. */
const SHEET_KEY = 'joy:rec-exp:buynow-sheet';
const SHEET_SHOWN = 'joy:rec-exp:buynow-sheet-shown';
const SHEET_EXPOSED = 'joy:rec-exp:buynow-sheet-exposed';
/* Once a browser session, in sessionStorage; this page view's own memory stands in when storage is blocked. */
const pageOnce = new Set();
function once(key) {
  if (pageOnce.has(key)) return false;
  pageOnce.add(key);
  try {
    if (sessionStorage.getItem(key) === '1') return false;
    sessionStorage.setItem(key, '1');
  } catch {
    /* storage blocked: the in-memory flag above still holds for this page view */
  }
  return true;
}

/* The visitor's arm of the buy now test: kept in localStorage so a returning visitor stays in it. */
function sheetArm(split) {
  const share = Math.min(100, Math.max(0, Number(split) || 0));
  try {
    const saved = JSON.parse(localStorage.getItem(SHEET_KEY) || 'null');
    if (saved && (saved.arm === 'sheet' || saved.arm === 'control') && saved.split === share) return saved.arm;
  } catch {
    /* storage blocked: a fresh draw each time */
  }
  const arm = Math.random() * 100 < share ? 'sheet' : 'control';
  try {
    localStorage.setItem(SHEET_KEY, JSON.stringify({ arm, split: share }));
  } catch {
    /* ignore */
  }
  return arm;
}

class Kit {
  constructor(host) {
    this.host = host;
    this.str = host.dataset;
    this.rows = [...host.querySelectorAll('[data-pa-row]')];
    this.allButton = host.querySelector('[data-pa-kit-all]');
    this.totalBox = host.querySelector('[data-pa-kit-total]');
    this.extraBox = host.querySelector('[data-pa-kit-extra]');
    this.deviceBox = host.querySelector('.pa-kit__sum-device [dir="ltr"]');
    this.subBox = host.querySelector('[data-pa-sub]');
    this.subText = this.subBox?.textContent || '';
    this.bar = host.querySelector('[data-pa-bar]');
    this.submit = host.querySelector('[data-pa-submit]');
    this.label = host.querySelector('[data-pa-submit-label]');
    this.live = host.querySelector('[data-pa-live]');
    this.errorBox = host.querySelector('[data-pa-error]');
    this.sheet = host.querySelector('[data-pa-sheet]');
    this.sectionId = sectionIdOf(host);
    this.root = host.closest('.shopify-section') || document.body;
    host.root = this.root; // ProductAddons.publish() puts the "+N" badge on the section root
    this.base = Number(host.dataset.paBase) || 0;
    this.available = host.dataset.paAvailable !== 'false';
    this.moneyFormat = host.dataset.paMoney || '{{amount_no_decimals_with_comma_separator}} ₪';

    this.rows.forEach((row) => this.buildAlts(row));
    host.addEventListener('change', this);
    host.addEventListener('click', this);
    host.addEventListener('keydown', this);
    this.onSubmit = () => this.addAlone();
    this.submit?.addEventListener('click', this.onSubmit);
    this.offVariant = on('variant:changed', ({ detail: { variant, sectionId } }) => {
      if (sectionId !== this.sectionId || !variant) return;
      this.base = Number(variant.price) || 0;
      this.available = variant.available !== false;
      this.refresh();
    });
    this.onQuantity = (e) => {
      if (e.target.matches?.('input[name="quantity"]')) this.refresh();
    };
    this.root.addEventListener('change', this.onQuantity);
    this.refresh();
    recScan(host);
  }

  destroy() {
    this.host.removeEventListener('change', this);
    this.host.removeEventListener('click', this);
    this.host.removeEventListener('keydown', this);
    this.offVariant?.();
    this.root?.removeEventListener('change', this.onQuantity);
    this.submit?.removeEventListener('click', this.onSubmit);
    if (this.sheet?.open) this.sheet.close();
  }

  money(cents) { return formatMoney(cents, this.moneyFormat); }
  opt(row) { return row.querySelector('[data-pa-opt]:not([hidden])') || row.querySelector('[data-pa-opt]'); }
  check(row) { return row.querySelector('[data-pa-check]'); }
  get ticked() { return this.rows.filter((row) => this.check(row)?.checked); }
  priceOf(row) { return Number(this.opt(row)?.dataset.paPrice) || 0; }

  get quantity() {
    const input = this.root.querySelector('input[name="quantity"]');
    return Math.max(1, Number(input?.value) || 1);
  }

  props(row, slot, extra = {}) {
    const opt = this.opt(row);
    return recProperties(opt || row, {
      _rec_pos: this.rows.indexOf(row) + 1,
      _rec_need: row.dataset.paNeed,
      _rec_opt: opt?.dataset.paOpt,
      _rec_slot: slot,
      ...extra,
    });
  }

  selectedItems() {
    return this.ticked.map((row) => ({
      id: Number(this.opt(row).dataset.paVariant),
      quantity: 1,
      properties: this.props(row, this.check(row).dataset.paVia === 'all' ? 'pdp_kit_all' : 'pdp_kit'),
    }));
  }

  clear() {
    this.rows.forEach((row) => {
      const box = this.check(row);
      if (box) {
        box.checked = false;
        box.dataset.paVia = '';
      }
    });
    this.refresh();
    this.say(this.available ? this.bar?.dataset.paStrAdded : this.bar?.dataset.paStrAddedSolo);
  }

  say(text) {
    if (!this.live || !text) return;
    this.live.textContent = '';
    clearTimeout(this.sayTimer);
    this.sayTimer = setTimeout(() => { this.live.textContent = text; }, 120);
  }

  showError(message) {
    if (!this.errorBox) return;
    this.errorBox.textContent = message || this.bar?.dataset.paStrError || '';
    this.errorBox.hidden = false;
  }

  hideError() {
    if (!this.errorBox) return;
    this.errorBox.hidden = true;
    this.errorBox.textContent = '';
  }

  /* "{amount}" in a template becomes the sum, left to right ("+99 ₪"), whatever the line around it. */
  fill(el, template, cents, count) {
    el.replaceChildren();
    const [before, after = ''] = (template || '{amount}').replace('{count}', count).split('{amount}');
    const amount = document.createElement('span');
    amount.dir = 'ltr';
    amount.textContent = `+${this.money(cents)}`;
    el.append(before, amount, after);
  }

  /* The alternatives under "החלפה (N)": one button per item of the row, built from the items themselves. */
  buildAlts(row) {
    const list = row.querySelector('[data-pa-alt-list]');
    if (!list) return;
    list.replaceChildren(...[...row.querySelectorAll('[data-pa-opt]')].map((opt) => {
      const li = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'pa-kit__alt';
      button.dataset.paPick = opt.dataset.paOpt;
      const media = opt.querySelector('.pa-kit__media')?.cloneNode(true);
      const title = document.createElement('span');
      title.className = 'pa-kit__alt-title';
      title.textContent = opt.dataset.paTitle || '';
      const price = document.createElement('span');
      price.className = 'pa-kit__alt-price';
      price.dir = 'ltr';
      price.textContent = opt.querySelector('[data-pa-opt-price]')?.textContent || '';
      button.setAttribute('aria-label', (this.str.paStrAltChoose || '{title}').replace('{title}', `${opt.dataset.paTitle || ''} ${price.textContent}`));
      if (media) button.append(media);
      button.append(title, price);
      li.append(button);
      return li;
    }));
    this.paintAlts(row);
  }

  paintAlts(row) {
    const current = this.opt(row)?.dataset.paOpt;
    row.querySelectorAll('[data-pa-pick]').forEach((button) => {
      button.closest('li').hidden = button.dataset.paPick === current;
    });
  }

  toggleAlts(row, open) {
    const button = row.querySelector('[data-pa-swap]');
    const panel = row.querySelector('[data-pa-alts]');
    if (!button || !panel) return;
    const next = open ?? panel.hidden;
    panel.hidden = !next;
    button.setAttribute('aria-expanded', String(next));
    if (next) {
      panel.querySelector('li:not([hidden]) button')?.focus();
      recEvent('alt', { source: 'product_addons', slot: 'pdp_kit', anchor: this.host.dataset.recAnchor, items: [this.opt(row)?.dataset.paHandle].filter(Boolean) });
    }
  }

  pick(row, index) {
    row.querySelectorAll('[data-pa-opt]').forEach((opt) => { opt.hidden = opt.dataset.paOpt !== index; });
    row.querySelectorAll('[data-pa-swatches]').forEach((group) => { group.hidden = group.dataset.paSwatches !== index; });
    this.paintAlts(row);
    const box = this.check(row);
    box.checked = true;
    box.dataset.paVia = '';
    this.toggleAlts(row, false);
    box.focus();
    this.refresh();
    this.say((this.str.paStrSwapped || '').replace('{title}', this.opt(row)?.dataset.paTitle || ''));
  }

  swatch(button) {
    const row = button.closest('[data-pa-row]');
    const group = button.closest('[data-pa-swatches]');
    const opt = row?.querySelector(`[data-pa-opt="${group?.dataset.paSwatches}"]`);
    if (!opt) return;
    group.querySelectorAll('[data-pa-swatch]').forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
    opt.dataset.paVariant = button.dataset.variant;
    opt.dataset.paPrice = button.dataset.price;
    const price = opt.querySelector('[data-pa-opt-price]');
    if (price && button.dataset.priceText) price.textContent = button.dataset.priceText;
    const img = opt.querySelector('img');
    if (img && button.dataset.img) {
      img.removeAttribute('srcset');
      img.src = button.dataset.img;
    }
    const box = this.check(row);
    box.checked = true;
    box.dataset.paVia = '';
    this.buildAlts(row);
    this.refresh();
    this.say((this.str.paStrTicked || '').replace('{title}', `${opt.dataset.paTitle || ''} ${button.title || ''}`.trim()));
  }

  toggleAll() {
    const all = this.ticked.length === this.rows.length;
    this.rows.forEach((row) => {
      const box = this.check(row);
      box.checked = !all;
      box.dataset.paVia = all ? '' : 'all';
    });
    this.refresh();
    this.say(all ? this.str.paStrUnticked?.replace('{title}', '') : this.str.paStrAllTicked);
  }

  handleEvent(e) {
    if (e.type === 'change') {
      const box = e.target.closest('[data-pa-check]');
      if (!box) return;
      box.dataset.paVia = '';
      this.refresh();
      const title = this.opt(box.closest('[data-pa-row]'))?.dataset.paTitle || '';
      this.say(((box.checked ? this.str.paStrTicked : this.str.paStrUnticked) || '').replace('{title}', title));
      return;
    }
    if (e.type === 'keydown') {
      if (e.key !== 'Escape') return;
      const panel = e.target.closest('[data-pa-alts]');
      if (!panel || panel.hidden) return;
      const row = panel.closest('[data-pa-row]');
      this.toggleAlts(row, false);
      row.querySelector('[data-pa-swap]')?.focus();
      return;
    }
    const target = e.target;
    if (target.closest('[data-pa-sheet]')) return;
    if (target.closest('[data-pa-kit-all]')) return this.toggleAll();
    const swap = target.closest('[data-pa-swap]');
    if (swap) return this.toggleAlts(swap.closest('[data-pa-row]'));
    const alt = target.closest('[data-pa-pick]');
    if (alt) return this.pick(alt.closest('[data-pa-row]'), alt.dataset.paPick);
    const sw = target.closest('[data-pa-swatch]');
    if (sw) this.swatch(sw);
  }

  refresh() {
    const ticked = this.ticked;
    const n = ticked.length;
    const extras = ticked.reduce((sum, row) => sum + this.priceOf(row), 0);
    const kitTotal = this.rows.reduce((sum, row) => sum + this.priceOf(row), 0);
    const standalone = !this.available;
    this.host.toggleAttribute('data-pa-standalone', standalone);

    if (this.deviceBox) this.deviceBox.textContent = this.money(this.base * this.quantity);
    if (this.extraBox) {
      this.extraBox.hidden = n === 0;
      if (n) this.fill(this.extraBox, n === 1 ? this.str.paStrExtraOne : this.str.paStrExtraMany, extras, n);
    }
    if (this.totalBox) this.totalBox.textContent = `+${this.money(kitTotal)}`;
    if (this.allButton) this.allButton.setAttribute('aria-pressed', String(n === this.rows.length));
    this.rows.forEach((row) => row.classList.toggle('is-ticked', this.check(row)?.checked === true));
    if (this.subBox) this.subBox.textContent = standalone ? (this.str.paStrSubSolo || this.subText) : this.subText;

    if (this.submit) this.submit.disabled = n === 0;
    if (this.label && this.bar) {
      const s = this.bar.dataset;
      this.label.textContent = n === 0 ? s.paStrIdle : n === 1 ? s.paStrOne : (s.paStrMany || '').replace('{count}', n);
    }
    /* The pay-in-full / deposit amounts by the buttons (assets/product.js) and the "+N" badge. */
    this.host.extras = standalone ? 0 : extras;
    this.host.extraCount = standalone ? 0 : n;
    this.host.publish(standalone ? 0 : n);
    emit('addons:changed', { sectionId: this.sectionId });
    this.hideError();
  }

  /* Device sold out: the kit's own button adds the ticked rows alone. */
  async addAlone() {
    const items = this.selectedItems();
    if (!items.length || !this.submit) return;
    this.submit.disabled = true;
    this.submit.setAttribute('aria-busy', 'true');
    if (this.label) this.label.textContent = this.bar?.dataset.paStrBusy || '';
    this.hideError();
    try {
      await addItems(items, { opener: this.submit });
      this.clear();
    } catch (error) {
      this.showError(error?.message);
    } finally {
      this.submit.removeAttribute('aria-busy');
      this.refresh();
    }
  }

  /* The national buy now test (theme settings › אביזרים משלימים › "רגע לפני התשלום"). Only when the shopper
     pressed "קנייה עכשיו" with nothing ticked, on a browser that can show the sheet: both arms are recorded
     (rec_exposure once a session and arm, and _rec_exp on the device's line), and the "sheet" arm sees the sheet
     once a session. Whatever the shopper does with the sheet (go, skip, close), the purchase goes on. */
  async beforeCheckout() {
    const none = { extras: [], deviceProps: {} };
    if (!this.sheet || !this.available || this.ticked.length || this.host.dataset.paSheetTest === undefined) return none;
    if (typeof this.sheet.showModal !== 'function') return none;
    const arm = sheetArm(this.host.dataset.paSheetTest);
    const exp = `buynow_sheet:${arm}`;
    const anchor = this.host.dataset.recAnchor;
    if (once(`${SHEET_EXPOSED}:${arm}`)) recEvent('exposure', { source: 'product_addons', slot: 'buynow_sheet', anchor, exp });
    if (arm !== 'sheet' || !once(SHEET_SHOWN)) return { extras: [], deviceProps: { _rec_exp: exp } };
    return this.openSheet(exp);
  }

  openSheet(exp) {
    const sheet = this.sheet;
    const list = sheet.querySelector('[data-pa-sheet-rows]');
    list.dataset.recExp = exp;
    list.replaceChildren(...this.rows.map((row, i) => {
      const opt = this.opt(row);
      const li = document.createElement('li');
      li.className = 'pa-sheet__row';
      li.dataset.recItem = opt.dataset.paHandle;
      li.dataset.paRowIndex = String(i);
      const media = opt.querySelector('.pa-kit__media')?.cloneNode(true);
      const text = document.createElement('span');
      text.className = 'pa-sheet__text';
      const need = document.createElement('span');
      need.className = 'pa-sheet__need';
      need.textContent = opt.querySelector('.pa-kit__need')?.textContent || '';
      const title = document.createElement('span');
      title.className = 'pa-sheet__title';
      title.textContent = opt.dataset.paTitle || '';
      text.append(need, title);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'pa-sheet__add';
      button.setAttribute('aria-pressed', 'false');
      button.dataset.paSheetAdd = '';
      button.setAttribute('aria-label', `${opt.dataset.paTitle || ''} ${opt.querySelector('[data-pa-opt-price]')?.textContent || ''}`);
      const price = document.createElement('span');
      price.dir = 'ltr';
      price.textContent = opt.querySelector('[data-pa-opt-price]')?.textContent || '';
      button.append(price);
      if (media) li.append(media);
      li.append(text, button);
      return li;
    }));

    return new Promise((resolve) => {
      const done = (result) => {
        sheet.removeEventListener('click', onClick);
        sheet.removeEventListener('cancel', onCancel);
        if (sheet.open) sheet.close();
        lockScroll(false);
        resolve(result);
      };
      const skip = () => {
        recEvent('skip', { source: 'product_addons', slot: 'buynow_sheet', anchor: this.host.dataset.recAnchor, exp });
        done({ extras: [], deviceProps: { _rec_exp: exp } });
      };
      /* Escape, the close button and the backdrop go on without accessories, like "המשך בלי אביזרים": the shopper
         pressed buy now, and the sheet must never swallow that press. */
      const onCancel = (e) => {
        e.preventDefault();
        skip();
      };
      const onClick = (e) => {
        const add = e.target.closest('[data-pa-sheet-add]');
        if (add) {
          add.setAttribute('aria-pressed', String(add.getAttribute('aria-pressed') !== 'true'));
          return;
        }
        if (e.target === sheet || e.target.closest('[data-pa-sheet-close]') || e.target.closest('[data-pa-sheet-skip]')) return skip();
        if (e.target.closest('[data-pa-sheet-go]')) {
          const extras = [...list.querySelectorAll('[data-pa-sheet-add][aria-pressed="true"]')].map((button) => {
            const li = button.closest('li');
            const row = this.rows[Number(li.dataset.paRowIndex)];
            const opt = this.opt(row);
            return {
              id: Number(opt.dataset.paVariant),
              quantity: 1,
              properties: recProperties(li, {
                _rec_pos: Number(li.dataset.paRowIndex) + 1,
                _rec_need: row.dataset.paNeed,
                _rec_opt: opt.dataset.paOpt,
                _rec_exp: exp,
              }),
            };
          });
          return done({ extras, deviceProps: { _rec_exp: exp } });
        }
      };
      sheet.addEventListener('click', onClick);
      sheet.addEventListener('cancel', onCancel);
      try {
        sheet.showModal();
      } catch {
        sheet.removeEventListener('click', onClick);
        sheet.removeEventListener('cancel', onCancel);
        resolve({ extras: [], deviceProps: { _rec_exp: exp } });
        return;
      }
      lockScroll(true);
      sheet.querySelector('[data-pa-sheet-go]')?.focus();
      recScan(sheet);
    });
  }
}

define('product-addons', ProductAddons);
