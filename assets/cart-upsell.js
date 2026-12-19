/* "השלימו את הערכה" inside the cart — snippets/cart-upsell + sections/cart-upsell.
 *
 * One row per need the cart still lacks, three at most, one item each. Reviewed devices arrive with those
 * rows already rendered by Liquid (snippets/cart-upsell picks the needs no line covers). Legacy shells carry
 * up to three search queries (one per uncovered need, data-cu-words names each need) and take the first
 * item of each. The tiles are the
 * results section rendered against /search, so the matching happens in Shopify's index over the
 * whole catalogue rather than in Liquid over a collection the page cannot filter.
 *
 * Three things shape the code. First, the drawer is on every page, so its copy asks nothing until the
 * drawer opens; the cart page's copy fills at once. Second, every cart change re-renders the drawer
 * and the cart page, so this element is built from scratch several times a visit: requests are
 * shared per query at module level (the promise, so two copies asking at once make one request), and
 * only the first build of a query costs one. Third, the block starts hidden and is revealed only once
 * it has a tile: an upsell that comes back empty should take no space at all, least of all in a drawer.
 */
import { define, announce, searchSection } from '@theme/global';
import { addItems } from '@theme/cart';
import { recProperties, recScan } from '@theme/rec-tracking';

const SECTION = 'cart-upsell';
/* query -> Promise<[{ handle, variant, html }]>. Survives the re-renders; a reload clears it. */
const cache = new Map();
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function request(query, signal, attempt = 0) {
  try {
    const doc = await searchSection(query, SECTION, { signal });
    const items = [...doc.querySelectorAll('[data-cu-item]')].map((li) => ({
      handle: li.dataset.cuHandle,
      variant: li.dataset.cuVariant,
      html: li.outerHTML,
    }));
    /* The search endpoint returns an empty set under a burst of requests — the same queries that
       answer four come back 0 and then four again. One retry, then the answer is taken as real and
       kept, so a visit does not re-ask on every cart change. */
    if (!items.length && attempt < 1) {
      await wait(700);
      return request(query, signal, attempt + 1);
    }
    return items;
  } catch (error) {
    if (error.name === 'AbortError' || attempt >= 1) throw error;
    await wait(700);
    return request(query, signal, attempt + 1);
  }
}

/* One request per query, whoever asks: a second caller while it runs waits on the same promise. A
   request that fails or is abandoned leaves the cache, so the next render asks again. */
async function search(query, signal) {
  let pending = cache.get(query);
  if (!pending) {
    pending = request(query, signal);
    cache.set(query, pending);
    pending.catch(() => cache.get(query) === pending && cache.delete(query));
  }
  try {
    return await pending;
  } catch (error) {
    if (signal.aborted) throw error;
    /* Another copy's request, abandoned when that copy left the page: ask with this one's own. */
    if (error.name === 'AbortError') return search(query, signal);
    return [];
  }
}

class CartUpsell extends HTMLElement {
  connectedCallback() {
    this.list = this.querySelector('[data-cu-list]');
    if (!this.list) return;
    this.queries = (this.dataset.cuQueries || '').split('|||').map((q) => q.trim());
    this.words = (this.dataset.cuWords || '').split('|||').map((w) => w.trim());
    this.skip = new Set((this.dataset.cuSkip || '').split(',').map((h) => h.trim()).filter(Boolean));
    this.limit = Number(this.dataset.cuLimit) || 3;
    this.controller = new AbortController();
    this.addEventListener('click', this);

    /* The drawer opens three ways (the header link, an add to cart, the theme editor), and only the
       add announces itself with cart:open — so watch the drawer's own open attribute. A drawer that
       is re-rendered while open builds this element anew, and that copy fills at once. */
    const drawer = this.closest('cart-drawer');
    if (!drawer || drawer.hasAttribute('open')) {
      this.fill();
      return;
    }
    this.watcher = new MutationObserver(() => {
      if (!drawer.hasAttribute('open')) return;
      this.watcher.disconnect();
      this.fill();
    });
    this.watcher.observe(drawer, { attributes: true, attributeFilter: ['open'] });
  }

  disconnectedCallback() {
    this.removeEventListener('click', this);
    this.watcher?.disconnect();
    this.controller?.abort();
  }

  async fill() {
    const picked = [];
    const seen = new Set();
    const { signal } = this.controller;
    const direct = this.dataset.cuManaged === 'true';
    if (direct) {
      for (const li of this.list.querySelectorAll('[data-cu-item]')) {
        const handle = li.dataset.cuHandle;
        if (picked.length >= this.limit) break;
        if (this.skip.has(handle) || seen.has(handle)) continue;
        seen.add(handle);
        picked.push({ handle, variant: li.dataset.cuVariant, html: li.outerHTML });
      }
    }
    /* One item per query (one query per need), in order. A query that would add nothing is still asked
       for once and kept, which is what makes the next render free. */
    try {
      for (const [i, query] of (direct ? [] : this.queries).entries()) {
        if (picked.length >= this.limit) break;
        if (!query) continue;
        for (const item of await search(query, signal)) {
          if (this.skip.has(item.handle) || seen.has(item.handle)) continue;
          seen.add(item.handle);
          picked.push({ ...item, word: this.words[i] || '' });
          break;
        }
      }
    } catch {
      return; // aborted: this copy has left the page
    }
    if (!this.isConnected || !picked.length) return;
    this.list.innerHTML = picked.map((item) => item.html).join('');
    picked.forEach((item, i) => {
      const label = item.word && this.list.children[i]?.querySelector('[data-cu-need-label]');
      if (label && !label.textContent.trim()) label.textContent = item.word;
    });
    this.hidden = false;
    recScan(this);
  }

  async handleEvent(e) {
    const button = e.target.closest('[data-cu-add]');
    if (!button) return;
    const card = button.closest('[data-cu-item]');
    const id = Number(card?.dataset.cuVariant);
    if (!id || button.disabled) return;

    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    try {
      /* open: false — the drawer this sits in is already open, and on the cart page there is nothing
         to open. The re-render that follows rebuilds this element with the new line skipped. */
      /* properties: where the add came from (assets/rec-tracking.js), hidden from the shopper. */
      await addItems([{ id, quantity: 1, properties: recProperties(button, { _rec_need: card.dataset.cuNeed }) }], { open: false });
      card.classList.add('is-added');
      announce(this.dataset.cuStrAdded || '');
    } catch (error) {
      button.disabled = false;
      announce(error?.message || this.dataset.cuStrError || '');
    } finally {
      button.removeAttribute('aria-busy');
    }
  }
}

define('cart-upsell', CartUpsell);

/* "חבילות אביזרים" in place of the single items (snippets/joy-packs, place 'cart'): one row that opens the phone's
   packs dialog over the cart (openPacks in assets/joy-packs.js, loaded on the first press: the drawer is on every
   page and most visits never need it). The row is a link to the phone's page with #joy-packs, which opens the
   dialog there: what a press does if the script cannot load or the dialog cannot be fetched, and what a modified
   click (a new tab) gets. A recommendation surface of its own: viewed once per slot, like the rows it replaces. */
/* "המשך בלי חבילה" (assets/joy-packs.js, DISMISSED_KEY): the phones whose packs the shopper turned down in this visit.
   Their row is not offered again until the visit ends; the banner on the phone's page still opens the packs. */
const PACKS_DISMISSED = 'joy:packs-dismissed';
function packsDismissed(id) {
  try {
    const list = JSON.parse(sessionStorage.getItem(PACKS_DISMISSED) || '[]');
    return Array.isArray(list) && list.map(String).includes(String(id));
  } catch {
    return false;
  }
}

class JoyPacksOffer extends HTMLElement {
  connectedCallback() {
    this.onDismissed = (e) => String(e.detail?.productId) === String(this.dataset.productId) && this.withdraw();
    document.addEventListener('joy-packs:dismissed', this.onDismissed);
    if (packsDismissed(this.dataset.productId)) return this.withdraw();
    this.addEventListener('click', this);
    recScan(this);
  }

  disconnectedCallback() {
    document.removeEventListener('joy-packs:dismissed', this.onDismissed);
  }

  /* The whole block goes (snippets/cart-upsell's wrapper with its "✓ … נוסף לעגלה" line), not just the button. */
  withdraw() {
    (this.closest('.cu--packs') || this).hidden = true;
  }

  async handleEvent(e) {
    const link = e.target.closest('[data-jp-offer-open]');
    if (!link || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (link.hasAttribute('aria-busy')) return;
    link.setAttribute('aria-busy', 'true');
    try {
      const { openPacks } = await import(this.dataset.script);
      await openPacks({ url: this.dataset.url, productId: this.dataset.productId, slot: this.dataset.recSlot, opener: link });
    } catch {
      location.assign(link.href);
    } finally {
      link.removeAttribute('aria-busy');
    }
  }
}

define('joy-packs-offer', JoyPacksOffer);
