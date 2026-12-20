import { previewAttrs } from '../utils/preview.js';
import { escapeHtml, searchText } from '../utils/dom.js';
import { icon } from '../utils/icons.js';
import { watchImage } from '../utils/imageFallback.js';
import { starsHtml } from '../utils/stars.js';

const MAX_RESULTS = 8;
const index = new WeakMap();
function matches(item, query) {
  if (!index.has(item)) index.set(item, searchText([item.name, ...item.tags].join('\n')));
  return index.get(item).includes(query);
}

/**
 * Recherche globale : interroge les 4 catégories en mémoire (store déjà chargé
 * depuis Supabase) sur le titre OU les tags, et affiche un menu de résultats.
 * Utilisée à la fois par le header (toutes pages) et par l'accueil.
 */
export function createGlobalSearch({ input, resultsEl, entities, getItems, onOpenItem }) {
  if (!input || !resultsEl) return { refresh() {} };

  let items = [];
  let active = -1;
  input.type = 'search';
  input.setAttribute('aria-label', 'Rechercher dans toutes les collections');
  input.setAttribute('aria-controls', resultsEl.id);
  if (input.id === 'global-search-input') {
    document.addEventListener('keydown', e => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('[aria-modal=true]:not([inert])')
          || e.target.closest?.('input, textarea, select, [contenteditable]')) return;
      e.preventDefault();
      input.focus();
      input.select();
    });
  }


  function render() {
    const raw = input.value.trim();
    const query = searchText(raw);
    active = -1;
    input.removeAttribute('aria-activedescendant');

    if (!query) {
      items = [];
      resultsEl.classList.add('hidden');
      resultsEl.innerHTML = '';
      return;
    }

    const found = [];
    for (const entity of entities) {
      const video = entity.video;
      if (!video && found.length >= MAX_RESULTS) continue;
      for (const item of getItems(entity.key)) {
        if (!matches(item, query)) continue;
        if (video && found.length === MAX_RESULTS) found.pop();
        found.push({ entity, item });
        if (found.length === MAX_RESULTS) break;
      }
    }
    resultsEl.classList.remove('hidden');
    if (found.length && found.length === items.length && found.every((hit, i) => hit.item === items[i].item)) {
      resultsEl.querySelectorAll('[data-result]').forEach(btn => btn.classList.remove('bg-accent/15'));
      return;
    }
    items = found;

    if (items.length === 0) {
      resultsEl.innerHTML = `
        <div class="gx-panel flex items-center justify-center gap-2 p-4 text-xs italic text-muted">
          ${icon('search', 'h-4 w-4')}<span>Aucun résultat pour « ${escapeHtml(raw)} ».</span>
        </div>`;
      return;
    }

    resultsEl.innerHTML = `
      <div class="gx-panel max-h-[60vh] space-y-1 overflow-y-auto p-1.5">
        ${items
          .map(
            ({ entity, item }, i) => `
          <button type="button" id="${resultsEl.id}-${i}" data-result="${i}" class="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors duration-200 hover:bg-accent/10">
            <span class="h-11 w-8 shrink-0 overflow-hidden rounded-md border border-line bg-night">
              <img loading="lazy" ${previewAttrs((item.images && item.images[0]) || entity.placeholderImage, '32px')} alt="" class="h-full w-full object-cover">
            </span>
            <span class="min-w-0 flex-1">
              <span class="block truncate text-[13px] font-medium text-fg">${escapeHtml(item.name)}</span>
              <span class="mt-0.5 flex items-center gap-2">
                <span class="inline-flex items-center gap-1 text-[10px] uppercase tracking-wider text-muted">${icon(entity.icon, 'h-3 w-3')}${escapeHtml(entity.label)}</span>
                ${starsHtml(item.rating || 0, 'h-3 w-3')}
              </span>
            </span>
            <span class="shrink-0 text-muted">${icon('chevronRight', 'h-4 w-4')}</span>
          </button>`
          )
          .join('')}
      </div>`;

    resultsEl.querySelectorAll('img').forEach((img,i) => watchImage(img, items[i].item.images));
    resultsEl.querySelectorAll('[data-result]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const entry = items[Number(btn.dataset.result)];
        if (entry) {
          onOpenItem(entry.entity, entry.item);
          resultsEl.classList.add('hidden');
          input.blur();
        }
      });
    });
  }

  input.addEventListener('input', render);
  input.addEventListener('focus', render);
  input.addEventListener('keydown', (e) => {
    if (resultsEl.classList.contains('hidden')) return;
    if (items.length && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      active = e.key === 'ArrowDown' ? (active + 1) % items.length : active <= 0 ? items.length - 1 : active - 1;
      resultsEl.querySelectorAll('[data-result]').forEach((btn, i) => {
        btn.classList.toggle('bg-accent/15', i === active);
        if (i === active) {
          input.setAttribute('aria-activedescendant', btn.id);
          btn.scrollIntoView({ block: 'nearest' });
        }
      });
    } else if (e.key === 'Enter' && items.length > 0) {
      e.preventDefault();
      const entry = items[Math.max(active, 0)];
      onOpenItem(entry.entity, entry.item);
      resultsEl.classList.add('hidden');
      input.blur();
    } else if (e.key === 'Escape') {
      resultsEl.classList.add('hidden');
      input.blur();
    }
  });

  document.addEventListener('gx:navigate', () => resultsEl.classList.add('hidden'));
  document.addEventListener('click', (e) => {
    const target = e.target instanceof Node ? e.target : null;
    if (target && !input.contains(target) && !resultsEl.contains(target)) {
      resultsEl.classList.add('hidden');
    }
  });

  return { refresh() { if (document.activeElement === input) render(); } };
}
