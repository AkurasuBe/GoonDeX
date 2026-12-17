import { initSocial, shareButton } from './Social.js';
import { updateGrid } from '../utils/grid.js';
import { createCard } from './Card.js';
import { escapeHtml, searchText } from '../utils/dom.js';
import { keyFor, library, changeLibrary, favoriteButton, syncLibrary } from '../utils/library.js';
import { registerPage } from '../utils/router.js';
import { toast } from './Toast.js';

function newCollection(key) {
  const name = prompt('Nom de la collection')?.trim();
  if (!name) return;
  if (library().collections.some(c => searchText(c.name) === searchText(name))) {
    toast.info('Ce nom existe déjà.');
    return;
  }
  changeLibrary(s => s.collections.push({ name, keys: key ? [key] : [] }), true);
  toast.success('Collection créée.');
}

function picker(key) {
  const select = document.createElement('select');
  select.className = 'gx-input min-w-0 !text-xs';
  select.setAttribute('aria-label', 'Gérer les collections de cette fiche');
  select.innerHTML = '<option value="">Collections…</option><option value="new">+ Créer une collection</option>' +
    library().collections.map((c, i) => `<option value="${i}">${c.keys.includes(key) ? 'Retirer de' : 'Ajouter à'} · ${escapeHtml(c.name)}</option>`).join('');
  select.onchange = () => {
    const value = select.value;
    select.value = '';
    if (!value) return;
    if (value === 'new') return newCollection(key);
    const collection = library().collections[Number(value)];
    const included = collection.keys.includes(key);
    changeLibrary(() => {
      collection.keys = included ? collection.keys.filter(x => x !== key) : [key, ...collection.keys];
    }, true);
    toast.success(included ? 'Fiche retirée de la collection.' : 'Fiche ajoutée à la collection.');
  };
  return select;
}

export function initShelves({ entities, getItems, open, ready }) {
  const main = document.getElementById('app-main');
  const recent = document.getElementById('home-recent');
  let sources = [];
  let catalog = [];
  let lookup;
  function entries() {
    if (entities.some((entity, i) => sources[i] !== getItems(entity.key))) {
      sources = entities.map(entity => getItems(entity.key));
      catalog = entities.flatMap((entity, i) => sources[i].map((item, index) =>
        ({ entity, item, index, key: keyFor(entity, item) })));
      lookup = null;
    }
    return catalog;
  }
  function resolve(keys) {
    if (!keys.length) return [];
    const all = entries();
    lookup ??= new Map(all.map(entry => [entry.key, entry]));
    return keys.map(k => lookup.get(k)).filter(Boolean);
  }
  let lastShown = [];
  const card = ({ entity, item, index }) => createCard(entity, item, index, () => open(entity, item));

  function page(id, title) {
    const section = document.createElement('section');
    section.className = 'page hidden space-y-5';
    section.id = 'page-' + id;
    section.innerHTML = `<div class="flex flex-wrap items-center justify-between gap-3">
      <h1 class="text-2xl font-semibold">${title}</h1><div data-actions class="flex flex-wrap gap-2"></div></div>
      <p data-status class="text-xs text-muted"></p><div data-grid class="gx-grid"></div>`;
    main.append(section);
    return section;
  }

  const decorateSocial = initSocial({page, entries, resolve, card, ready});
  const fav = page('favorites', 'Mes favoris');
  const past = page('history', 'Historique');
  const gridCaches = new WeakMap();
  let chosen = '';
  let detail;
  function render() {
    const { favorites, collections, recent: history, paused, userId, connected, conflict, dirty } = library();
    if (!recent.closest('.page').classList.contains('hidden')) {
      const last = paused ? [] : resolve(history).slice(0, 4);
      recent.hidden = !last.length;
      if (lastShown.length !== last.length || last.some((entry, i) => lastShown[i] !== entry)) {
        recent.querySelector('.gx-grid').replaceChildren(...last.map(card));
        lastShown = last;
      }
    }
    if (detail?.isConnected && !detail.closest('.page').classList.contains('hidden')) {
      detail.lastElementChild.replaceWith(picker(detail.dataset.key));
    }
    const showHistory = !past.classList.contains('hidden');
    const section = showHistory ? past : fav;
    if (section.classList.contains('hidden')) return;
    const actions = section.querySelector('[data-actions]');
    const status = section.querySelector('[data-status]');
    const grid = section.querySelector('[data-grid]');
    let keys;
    if (showHistory) {
      keys = history;
      status.textContent = paused ? 'Historique suspendu. Les visites ne sont plus enregistrées dans GOON-DEX.' :
        'Les 100 dernières fiches consultées sur cet appareil. Cet historique reste local.';
      actions.innerHTML = `<button class="gx-btn gx-btn-ghost">${paused ? 'Reprendre' : 'Suspendre'}</button>
        <button class="gx-btn gx-btn-ghost" ${history.length ? '' : 'disabled'}>Tout effacer</button>`;
      actions.firstElementChild.onclick = () => changeLibrary(s => { s.paused = !paused; });
      actions.lastElementChild.onclick = () => {
        if (confirm('Effacer tout l’historique de GOON-DEX sur cet appareil ?')) changeLibrary(s => { s.recent = []; });
      };
    } else {
      const current = collections.find(c => c.name === chosen);
      if (!current) chosen = '';
      keys = current?.keys ?? favorites;
      status.textContent = conflict ? 'Deux versions existent. La copie locale est conservée. Synchronisation suspendue.' :
        connected && !dirty ? 'Bibliothèque synchronisée avec votre compte.' : 'Bibliothèque enregistrée sur cet appareil.';
      actions.innerHTML = '<button class="gx-btn gx-btn-primary">+ Collection</button>';
      actions.firstElementChild.onclick = () => newCollection();
      if (userId && !connected) {
        const retry = document.createElement('button');
        retry.className = 'gx-btn gx-btn-ghost';
        retry.textContent = 'Synchroniser';
        retry.onclick = syncLibrary;
        actions.append(retry);
      }
      if (current) {
        const remove = document.createElement('button');
        remove.className = 'gx-btn gx-btn-ghost';
        remove.textContent = 'Supprimer la collection';
        remove.onclick = () => {
          if (confirm('Supprimer cette collection ? Les fiches seront conservées. Si tu as partagé une copie, son lien reste actif jusqu’à révocation dans Abonnements.')) {
            changeLibrary(s => { s.collections = collections.filter(c => c !== current); }, true);
          }
        };
        if (userId) actions.append(shareButton(current));
        actions.append(remove);
      }
      let tabs = section.querySelector('[data-tabs]');
      if (!tabs) {
        tabs = document.createElement('div');
        tabs.dataset.tabs = '';
        tabs.className = 'flex flex-wrap gap-2';
        grid.before(tabs);
      }
      tabs.replaceChildren();
      for (const name of ['', ...collections.map(c => c.name)]) {
        const button = document.createElement('button');
        button.className = 'gx-chip-toggle max-w-full break-all ' + (name === chosen ? 'is-active' : '');
        button.textContent = name || 'Tous les favoris';
        button.onclick = () => { chosen = name; render(); };
        tabs.append(button);
      }
    }
    const cachedCards = gridCaches.get(grid) || new Map();
    const nextCache = new Map();
    const nodes = [];
    for (const entry of resolve(keys)) {
      const cached = cachedCards.get(entry.item);
      // Une carte par vue, pour ne pas déplacer les éléments d’une page à l’autre.
      if (cached) {
        if (!showHistory) cached.lastElementChild.replaceWith(picker(entry.key));
        nextCache.set(entry.item, cached);
        nodes.push(cached);
        continue;
      }
      const wrap = document.createElement('div');
      wrap.className = 'min-w-0 space-y-2';
      wrap.append(card(entry));
      if (showHistory) {
        const forget = document.createElement('button');
        forget.className = 'gx-btn gx-btn-ghost w-full';
        forget.textContent = 'Oublier';
        forget.onclick = () => changeLibrary(s => { s.recent = s.recent.filter(k => k !== entry.key); });
        wrap.append(forget);
      } else wrap.append(picker(entry.key));
      nodes.push(wrap);
      nextCache.set(entry.item, wrap);
    }
    gridCaches.set(grid, nextCache);
    updateGrid(grid, nodes);
    if (!grid.childElementCount) {
      grid.innerHTML = `<p class="gx-panel col-span-full p-8 text-center text-sm text-muted">${keys.length ?
        'Ces fiches ne sont pas disponibles actuellement.' : showHistory ? 'Aucune consultation enregistrée.' :
        chosen ? 'Ajoutez une fiche depuis son menu Collections.' : 'Touchez le cœur d’une fiche pour la retrouver ici.'}</p>`;
    }
  }

  for (const id of ['favorites', 'history']) registerPage(id, async () => {
    await ready();
    render();
  });
  document.addEventListener('gx:library', render);
  function decorate(section, entity, item) {
    const key = keyFor(entity, item);
    detail = document.createElement('div');
    detail.dataset.key = key;
    detail.className = 'flex items-center gap-2';
    detail.append(favoriteButton(key), picker(key));
    section.querySelector('aside').prepend(detail);
    decorateSocial(detail,key,item.created_by);
    const tags = new Set(item.tags);
    const favorites = new Set(library().favorites);
    const suggestions = [];
    for (const entry of entries()) {
      if (entry.key === key) continue;
      let score = entry.entity === entity ? 2 : 0;
      for (const tag of entry.item.tags) if (tags.has(tag)) score += 5;
      score += Number(entry.item.rating || 0) / 5 + (favorites.has(entry.key) ? 1 : 0);
      if (suggestions.length === 4 && score <= suggestions[3].score) continue;
      let i = suggestions.length;
      while (i && suggestions[i - 1].score < score) i--;
      suggestions.splice(i, 0, { entry, score });
      if (suggestions.length > 4) suggestions.pop();
    }
    if (!suggestions.length) return;
    const related = document.createElement('section');
    related.className = 'mt-8';
    related.innerHTML = '<h2 class="mb-4 text-base font-semibold">Vous pourriez aussi aimer</h2><div class="gx-grid"></div>';
    related.lastElementChild.append(...suggestions.map(({ entry }) => card(entry)));
    section.lastElementChild.append(related);
  }
  return { render, decorate, entries };
}
