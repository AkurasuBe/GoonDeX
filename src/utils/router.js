/**
 * Routeur interne : affiche une seule page `.page` à la fois
 * et met en surbrillance l'entrée de navigation correspondante
 * (barre latérale desktop + barre inférieure mobile).
 */
const handlers = {};
const factories = new Map();

// Les pages coûteuses ne sont construites qu’à leur première ouverture.
export function registerLazyPage(pageId, create, onShow) {
  factories.set(pageId, create);
  registerPage(pageId, onShow);
}

export function animateEntry(element) {
  if (document.documentElement.classList.contains('gx-no-motion') || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  element.animate(
    [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'translateY(0)' }],
    { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
  );
}

export function registerPage(pageId, onShow) {
  handlers[pageId] = onShow;
}

/** Détermine l'entrée de nav à surligner pour une page donnée. */
function navTarget(pageId) {
  if (!pageId.includes('-')) return pageId;
  const match = pageId.match(/^([a-z]+)-(search|add|detail|edit)$/);
  if (!match) return pageId;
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

  if (factories.has(pageId)) {
    document.getElementById('app-main').append(factories.get(pageId)());
    factories.delete(pageId);
  }
  const target = document.getElementById(`page-${pageId}`);
  if (target) {
    target.classList.remove('hidden');
    animateEntry(target);
  }

  const active = navTarget(pageId);
  document.querySelectorAll('[data-nav]').forEach((el) => {
    const isActive = el.dataset.nav === active;
    el.classList.toggle('is-active', isActive);
    if (isActive) {
      const group = el.closest('details.gx-nav-group');
      if (group) group.open = true;
    }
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
  const start = document.documentElement.dataset.start;
  if (!location.hash && start && Object.hasOwn(handlers, start)) switchPage(start, null, true);
  else fromUrl();
}
