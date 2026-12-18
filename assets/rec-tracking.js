/* Which add to cart came from a recommendation, and which recommendations were seen.
 *
 * A recommendation surface is any element with [data-rec-source] (and [data-rec-anchor], the handle of
 * the product it was shown for); its tiles carry [data-rec-item]=<handle>. The surfaces and their names:
 *   product_addons  "השלימו את הערכה" on the product page (snippets/product-addons)
 *   cart_upsell     "להשלים את הערכה" in the cart drawer and on the cart page (snippets/cart-upsell)
 *   complementary   the related products row under the product page (sections/related-products)
 *
 * An add from a tile sends hidden line item properties: _rec_source, _rec_anchor and _rec_pos (the tile's
 * place in its row, from 1), and _rec_slot, the place on the page ([data-rec-slot] on the surface or an
 * ancestor): pdp_kit, pdp_kit_all (ticked with "כל הערכה"), drawer, cart, buynow_sheet or related. The kit
 * adds _rec_need (charger, screen, case…), _rec_opt (1 = the recommended item, 2+ an alternative) and, in the
 * national buy now test, _rec_exp (buynow_sheet:control or buynow_sheet:sheet, also on the device's line).
 * Shopify hides properties that start with "_" in checkout, and so do the cart lines here
 * (snippets/cart-line). The dashboard reads them off the order lines and the carts.
 *
 * Events, through Shopify.analytics.publish for a custom pixel:
 *   rec_viewed    once per surface and slot per page, when it is on screen with at least one tile;
 *   rec_added     after a successful add, once per recommended line in it;
 *   rec_exposure  a visitor of the buy now test pressed "קנייה עכשיו" with nothing ticked (both arms);
 *   rec_skip      "המשך בלי אביזרים" in the buy now sheet.
 * rec_viewed, rec_exposure and rec_skip also go to the dashboard (window.theme.recEvents.endpoint, theme
 * settings › אביזרים משלימים), with navigator.sendBeacon, only while Shopify's customer privacy API says
 * analytics may be processed. What is sent: the store, the event, the surface and slot, the device's handle,
 * the handles shown (at most 12), the test arm and the page path. No customer, cart or device id.
 * Nothing here changes what the shopper sees.
 */
const SURFACE = '[data-rec-source]';
const ITEM = '[data-rec-item]';
const seen = new Set();

function publish(name, payload) {
  try {
    window.Shopify?.analytics?.publish?.(name, payload);
  } catch {
    /* a pixel that fails must never break the add */
  }
}

/* Shopify's customer privacy API, loaded the way the cookie banner loads it (assets/cookie-banner.js). */
let privacy;
function privacyApi() {
  const ready = () => (typeof window.Shopify?.customerPrivacy?.currentVisitorConsent === 'function' ? window.Shopify.customerPrivacy : null);
  if (ready()) return Promise.resolve(ready());
  if (!privacy) {
    privacy = new Promise((resolve) => {
      const shopify = window.Shopify;
      if (typeof shopify?.loadFeatures !== 'function') return resolve(null);
      const timer = setTimeout(() => resolve(null), 5000);
      try {
        shopify.loadFeatures([{ name: 'consent-tracking-api', version: '0.1' }], (error) => {
          clearTimeout(timer);
          resolve((!error && ready()) || null);
        });
      } catch {
        clearTimeout(timer);
        resolve(null);
      }
    }).then((api) => {
      if (!api) privacy = null;
      return api;
    });
  }
  return privacy;
}

async function analyticsAllowed() {
  const api = await privacyApi();
  try {
    if (typeof api?.analyticsProcessingAllowed === 'function') return api.analyticsProcessingAllowed() === true;
    return api?.currentVisitorConsent?.()?.analytics === 'yes';
  } catch {
    return false;
  }
}

/* One event to the dashboard: small, no customer data, never in the way of the page. */
async function beacon(type, payload) {
  const cfg = window.theme?.recEvents;
  if (!cfg?.endpoint || !navigator.sendBeacon) return;
  if (!(await analyticsAllowed())) return;
  const body = {
    v: 1,
    store: cfg.store || '',
    type,
    source: payload.source || null,
    slot: payload.slot || null,
    anchor: payload.anchor || null,
    items: (payload.items || []).slice(0, 12),
    exp: payload.exp || null,
    page: location.pathname.slice(0, 200),
  };
  try {
    navigator.sendBeacon(cfg.endpoint, new Blob([JSON.stringify(body)], { type: 'text/plain;charset=UTF-8' }));
  } catch {
    /* never break the page */
  }
}

/* An event that is not a view or an add: the buy now test's exposure and skip. */
export function recEvent(type, payload = {}) {
  publish(`rec_${type}`, { ...payload, page: location.pathname });
  beacon(type, payload);
}

/* The properties for an add made from `el` (a tile, its button or its checkbox); {} outside a surface.
   `extra` adds or overrides properties (the kit's _rec_pos, _rec_need, _rec_opt, _rec_slot, _rec_exp). */
export function recProperties(el, extra = {}) {
  const surface = el?.closest?.(SURFACE);
  if (!surface) return {};
  const props = { _rec_source: surface.dataset.recSource };
  if (surface.dataset.recAnchor) props._rec_anchor = surface.dataset.recAnchor;
  const item = el.closest(ITEM);
  const list = item && (item.closest('[data-rec-list]') || surface);
  const pos = list ? [...list.querySelectorAll(ITEM)].indexOf(item) + 1 : 0;
  if (pos > 0) props._rec_pos = String(pos);
  const slot = el.closest('[data-rec-slot]')?.dataset.recSlot;
  if (slot) props._rec_slot = slot;
  for (const [key, value] of Object.entries(extra)) {
    if (value === undefined || value === null || value === '') delete props[key];
    else props[key] = String(value);
  }
  return props;
}

/* After a successful /cart/add: one rec_added per line that came from a surface. */
export function recAdded(items) {
  for (const item of items || []) {
    const p = item?.properties;
    if (!p?._rec_source) continue;
    publish('rec_added', {
      source: p._rec_source,
      anchor: p._rec_anchor || null,
      position: Number(p._rec_pos) || null,
      variant_id: String(item.id ?? item.variant_id ?? ''),
      quantity: Number(item.quantity) || 1,
      page: location.pathname,
    });
  }
}

const shown = (el) => (el.checkVisibility ? el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) : !!el.offsetParent);

function check(surface) {
  const source = surface.dataset.recSource;
  const slot = surface.closest('[data-rec-slot]')?.dataset.recSlot || '';
  const key = `${source}|${slot}`;
  if (!surface.isConnected || (source && seen.has(key))) return io?.unobserve(surface);
  if (!source || !surface.__recIn || !shown(surface)) return;
  const handles = [...surface.querySelectorAll(ITEM)].filter(shown).map((i) => i.dataset.recItem).filter(Boolean);
  if (!handles.length) return;
  seen.add(key);
  io?.unobserve(surface);
  const payload = { source, slot: slot || null, anchor: surface.dataset.recAnchor || null, items: handles.slice(0, 12) };
  publish('rec_viewed', { ...payload, page: location.pathname });
  beacon('view', payload);
}

const io = 'IntersectionObserver' in window
  ? new IntersectionObserver((entries) => {
    for (const entry of entries) {
      entry.target.__recIn = entry.isIntersecting;
      check(entry.target);
    }
  }, { threshold: [0, 0.25, 0.5, 1] })
  : null;

/* Watch every surface under `root` that is not watched yet, and look again at the ones on screen (their
   tiles may just have arrived). Surfaces fill and re-render on their own, so they call this too. */
export function recScan(root = document) {
  if (!io) return;
  const list = [...(root.matches?.(SURFACE) ? [root] : []), ...root.querySelectorAll(SURFACE)];
  for (const surface of list) {
    if (!surface.__recWatched) {
      surface.__recWatched = true;
      io.observe(surface);
    } else check(surface);
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => recScan());
else recScan();
document.addEventListener('shopify:section:load', (e) => recScan(e.target));
