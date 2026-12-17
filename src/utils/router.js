/**
 * Routeur interne : affiche une seule page `.page` à la fois
 * et met en surbrillance l'entrée de navigation correspondante
 * (barre latérale desktop + barre inférieure mobile).
 */
const handlers = {};

export function registerPage(pageId, onShow) {
  handlers[pageId] = onShow;
}

/** Détermine l'entrée de nav à surligner pour une page donnée. */
function navTarget(pageId) {
  if (pageId === 'home') return 'home';
  const match = pageId.match(/^([a-z]+)-(search|add|detail|edit)$/);
  if (!match) return null;
  const [, key, kind] = match;
  // Toutes les pages d'ajout partagent la même entrée « Ajouter ».
  if (kind === 'add') return 'add';
  return kind === 'detail' || kind === 'edit' ? `${key}-search` : pageId;
}

// Une URL avec fragment fonctionne aussi sous le sous-répertoire GitHub Pages.
let current;
const positions = new Map();
let sequence = 0;

export function goBack(fallback) {
  if (current?.from) history.back();
  else switchPage(fallback, null, true);
}

function show(route) {
  const { pageId, item, key } = route;
  current = route;
  const version = ++sequence;
  document.dispatchEvent(new Event('gx:navigate'));
  document.querySelectorAll('.page').forEach((p) => p.classList.add('hidden'));

  const target = document.getElementById(`page-${pageId}`);
  if (target) {
    target.classList.remove('hidden');
    // Rejoue l'animation d'apparition à chaque changement de page.
    target.classList.remove('gx-fade');
    void target.offsetWidth;
    target.classList.add('gx-fade');
  }

  const active = navTarget(pageId);
  document.querySelectorAll('[data-nav]').forEach((el) => {
    const isActive = el.dataset.nav === active;
    el.classList.toggle('is-active', isActive);
    el.setAttribute('aria-current', isActive ? 'page' : 'false');
  });

  const ready = handlers[pageId]?.(item);
  Promise.resolve(ready).then(() => requestAnimationFrame(() => {
    if (version !== sequence) return;
    window.scrollTo({ top: positions.get(key) || 0, behavior: 'instant' });
  }));
}

export function switchPage(pageId, item = null, replace = false) {
  if (current) positions.set(current.key, window.scrollY);
  const route = { pageId, item, key: `${Date.now()}-${sequence}`, from: !replace && current?.pageId };
  const path = pageId === 'home' ? location.pathname + location.search
    : '#' + pageId + (item == null ? '' : '/' + encodeURIComponent(item));
  history[replace ? 'replaceState' : 'pushState'](route, '', path);
  show(route);
}

function fromUrl() {
  const [page, raw] = location.hash.slice(1).split('/');
  let item;
  try { item = raw && decodeURIComponent(raw); } catch { item = null; }
  const valid = Object.hasOwn(handlers, page) && (!/-(detail|edit)$/.test(page) || item);
  switchPage(valid ? page : 'home', valid ? item : null, true);
}

export function startRouter() {
  history.scrollRestoration = 'manual';
  window.addEventListener('popstate', (event) => {
    if (current) positions.set(current.key, window.scrollY);
    if (event.state?.key && Object.hasOwn(handlers, event.state.pageId)) show(event.state);
    else fromUrl();
  });
  fromUrl();
}
