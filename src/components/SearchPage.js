import { updateGrid } from '../utils/grid.js';
import { animateEntry } from '../utils/router.js';
import { searchText } from '../utils/dom.js';
import { createCard } from './Card.js';
import { createTagFilter } from './TagFilter.js';
import { icon } from '../utils/icons.js';

/**
 * Page de recherche générique : recherche texte + filtre par tags + grille de cartes.
 * Remplace filterArtists / filterManhwas / filterDoujinshis / filterCosplayeuses
 * et initXSearchPage.
 */
export function createSearchPage({ entity, getItems, getAllTags, onOpenDetail, onAdd }) {
  const section = document.createElement('section');
  section.id = `page-${entity.key}-search`;
  section.className = 'page hidden space-y-6';

  section.innerHTML = `
    <header class="flex flex-wrap items-end justify-between gap-4">
      <div>
        <p class="gx-eyebrow">${entity.label} · Collection</p>
        <h2 class="mt-2 text-xl font-semibold tracking-tight text-fg sm:text-2xl">${entity.search.title}</h2>
      </div>
      <div class="flex flex-wrap items-center gap-3">
        <span id="${entity.key}-counter-badge" role="status" class="gx-chip">—</span>
        <button type="button" data-add class="gx-btn gx-btn-primary">
          ${icon('plus', 'h-3.5 w-3.5')}<span>${entity.addCta}</span>
        </button>
      </div>
    </header>

    <div class="gx-panel space-y-4 p-4 sm:p-5">
      <div class="flex flex-col gap-3 sm:flex-row">
      <div class="relative flex-1">
        ${icon('search', 'pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted')}
        <input type="search" aria-label="Rechercher dans cette collection" id="${entity.key}-search-input" autocomplete="off" class="gx-input pl-10" placeholder="${entity.search.placeholder}">
      </div>
      <select aria-label="Trier la collection" class="gx-input sm:w-auto">
        <option value="recent">Derniers ajouts</option>
        <option value="rating">Mieux notés</option>
        <option value="name">Nom · A à Z</option>
        <option value="images">Nombre d’images</option>
      </select>
      </div>
      <div>
        <p class="gx-eyebrow mb-3">${entity.search.filterLabel} · Tous les tags sélectionnés</p>
        <div id="${entity.key}-tags-filter-container" class="flex flex-wrap gap-2"></div>
      </div>
    </div>

    <details class="gx-panel p-3 text-sm">
      <summary class="cursor-pointer">Filtres avancés <span data-active class="text-accent-hover"></span></summary>
      <form data-advanced class="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label>Note minimale<select name="minimum" class="gx-input mt-1"><option value="">Toutes</option>
          ${[1,2,3,4,5].map(n => `<option value="${n}">${n} / 5</option>`).join('')}</select></label>
        <label>Ajout depuis le<input name="since" type="date" class="gx-input mt-1 min-w-0"></label>
        <label>Ajout jusqu’au<input name="until" type="date" class="gx-input mt-1 min-w-0"></label>
        <label>Contributeur<input name="author" class="gx-input mt-1" placeholder="Pseudo"></label>
        <button type="reset" class="gx-btn gx-btn-ghost">Réinitialiser</button>
      </form>
    </details>
    <button data-retry class="gx-btn gx-btn-ghost hidden">Chargement impossible · Réessayer</button>
    <div id="${entity.key}-search-results-container" class="gx-grid"></div>
    <button data-more class="gx-btn gx-btn-ghost hidden w-full">Afficher la suite</button>
  `;

  const input = section.querySelector(`#${entity.key}-search-input`);
  const results = section.querySelector(`#${entity.key}-search-results-container`);
  const badge = section.querySelector(`#${entity.key}-counter-badge`);

  const selected = new Set();
  const advanced = section.querySelector('[data-advanced]');
  advanced.oninput = resetResults;
  advanced.onreset = () => queueMicrotask(resetResults);
  advanced.onsubmit = e => e.preventDefault();
  const sort = section.querySelector('select');
  const more = section.querySelector('[data-more]');
  const retry = section.querySelector('[data-retry]');
  const batch = 24;
  let limit = batch;
  function resetResults() {
    limit = batch;
    render();
  }
  more.addEventListener('click', () => {
    limit += batch;
    render(true);
  });
  sort.addEventListener('change', resetResults);
  let loading = true;
  let dirty = true;

  section.querySelector('[data-add]').addEventListener('click', () => onAdd && onAdd());

  // Le store remplace le tableau à chaque chargement. On ne trie qu'une fois par ordre.
  let source;
  let order;
  let rows;
  let visible = new Map();
  const names = new Intl.Collator('fr', { sensitivity: 'base' });
  function sorted(items) {
    if (source !== items) {
      source = items;
      order = null;
      rows = items.map((item, index) => ({
        item, index,
        text: searchText([item.name, item.description, ...item.tags].join(' ')),
        author: searchText(item.created_by || ''),
        created: Date.parse(item.created_at),
        recent: Date.parse(item.created_at) || Number(item.id) || 0,
        rating: Number(item.rating) || 0,
        images: item.images?.length || 0,
      }));
    }
    if (order !== sort.value) {
      order = sort.value;
      rows.sort((a, b) => (order === 'name'
        ? names.compare(a.item.name, b.item.name) : b[order] - a[order]) || a.index - b.index);
    }
    return rows;
  }

  const filter = createTagFilter({
    container: section.querySelector(`#${entity.key}-tags-filter-container`),
    onSelect: (tag) => {
      if (tag === null) selected.clear();
      else if (selected.has(tag)) selected.delete(tag);
      else selected.add(tag);
      resetResults();
      renderTags();
      animateEntry(results);
    },
  });

  function renderTags() {
    filter.render(getAllTags(), selected);
  }

  /** Squelettes affichés pendant les requêtes Supabase. */
  function renderSkeleton() {
    badge.textContent = 'Chargement…';
    results.innerHTML = Array.from({ length: 10 })
      .map(
        () => `
      <div class="overflow-hidden rounded-xl border border-line bg-surface">
        <div class="gx-skeleton aspect-[5/7] rounded-none"></div>
        <div class="space-y-2.5 p-3.5">
          <div class="gx-skeleton h-3 w-3/4"></div>
          <div class="gx-skeleton h-2.5 w-1/3"></div>
          <div class="gx-skeleton h-2.5 w-full"></div>
        </div>
      </div>`
      )
      .join('');
  }

  function render(append = false) {
    more.classList.add('hidden');
    if (loading) {
      renderSkeleton();
      return;
    }

    const query = searchText(input.value.trim());
    const items = getItems();

    const tags = [...selected];
    const ordered = sorted(items);
    const {minimum,since,until,author} = Object.fromEntries(new FormData(advanced));
    const from = since && Date.parse(since+'T00:00:00');
    const end = until && Date.parse(until+'T23:59:59.999');
    const by = searchText(author.trim());
    const count = [minimum,since,until,by].filter(Boolean).length;
    section.querySelector('[data-active]').textContent = count ? '· ' + count : '';
    const filtered = query || tags.length || count ? ordered.filter(row =>
      (!minimum || row.rating >= Number(minimum)) &&
      (!since || row.created >= from) &&
      (!until || row.created <= end) &&
      (!by || row.author.includes(by)) &&
      (!query || row.text.includes(query)) && tags.every(tag => row.item.tags.includes(tag))
    ) : ordered;

    badge.textContent = `${filtered.length} ${entity.search.counterLabel}${filtered.length > 1 ? 's' : ''}`;

    if (!items.length && retry.onclick) {
      visible.clear();
      results.replaceChildren();
      return;
    }
    if (filtered.length === 0) {
      visible.clear();
      const hasFilter = query || selected.size || count;
      results.innerHTML = `
        <div class="col-span-full flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-line bg-surface/50 py-16 text-center">
          <span class="text-muted/60">${icon('layers', 'h-7 w-7')}</span>
          <p class="text-sm text-fg">${hasFilter ? 'Aucun résultat pour ces critères.' : entity.search.emptyText}</p>
          ${hasFilter ? '<button type="button" class="gx-btn gx-btn-ghost">Effacer la recherche et les filtres</button>' : ''}
        </div>`;
      results.querySelector('button')?.addEventListener('click', () => {
        advanced.reset();
        input.value = '';
        selected.clear();
        renderTags();
        render();
        input.focus();
      });
      return;
    }

    const start = append ? results.childElementCount : 0;
    const next = new Map();
    const slice = filtered.slice(0, limit);
    let unchanged = results.childElementCount === slice.length;
    slice.forEach(({ item, index }, i) => {
      const card = visible.get(item) || createCard(entity, item, index, onOpenDetail);
      if (results.children[i] !== card) unchanged = false;
      next.set(item, card);
    });
    if (append) results.append(...[...next.values()].slice(start));
    else if (!unchanged) updateGrid(results, [...next.values()]);
    visible = next;
    more.classList.toggle('hidden', filtered.length <= limit);
    if (append) results.children[start]?.focus({ preventScroll: true });
  }

  input.addEventListener('input', resetResults);

  return {
    section,
    show() {
      if (!dirty) return;
      dirty = false;
      render();
      if (!loading) renderTags();
    },
    setError(reload) {
      retry.onclick = reload;
      retry.classList.toggle('hidden', !reload);
    },
    setLoading(value) {
      retry.disabled = value;
      results.setAttribute('aria-busy', String(value));
      loading = value;
      dirty = section.classList.contains('hidden');
      if (dirty) return;
      render();
      // Les tags ne sont connus qu'après la réponse Supabase : on reconstruit
      // la barre de filtres dès que le chargement se termine.
      if (!value) {
        renderTags();
        animateEntry(results);
      }
    },
    refresh() {
      render();
      renderTags();
    },
  };
}
