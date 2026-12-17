import { escapeHtml } from '../utils/dom.js';
import { icon } from '../utils/icons.js';
import { watchImage } from '../utils/imageFallback.js';
import { starsHtml } from '../utils/stars.js';

const LATEST_COUNT = 4;
const SKELETON_LATEST = 4;

/**
 * Tableau de bord de l'accueil : compteurs par catégorie, derniers ajouts
 * toutes catégories et entrée aléatoire. Les données proviennent du store
 * déjà chargé via Supabase. La recherche globale est gérée par GlobalSearch.
 */
export function createHomeDashboard({ entities, getItems, onOpenItem }) {
  const collectionsEl = document.getElementById('home-collections');
  const latestEl = document.getElementById('home-latest');
  const randomBtn = document.getElementById('home-random');
  if (!collectionsEl || !latestEl) return { refresh() {}, setLoading() {} };

  let latestItems = [];
  let loading = true;

  /* --- 1. Cartes de catégories (badge doré → badge accent) --- */
  collectionsEl.innerHTML = entities
    .map(
      (entity) => `
      <button type="button" data-page="${entity.key}-search" class="group relative overflow-hidden rounded-xl border border-line bg-surface p-5 text-left transition-all duration-300 hover:-translate-y-1 hover:border-accent/60 hover:bg-accent/5 hover:shadow-lift">
        <span class="absolute inset-0 bg-accent/5 opacity-0 transition-opacity duration-300 group-hover:opacity-100"></span>
        <span class="relative flex items-start justify-between gap-3">
          <span class="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-line bg-elevated text-muted transition-colors duration-300 group-hover:border-accent/60 group-hover:text-accent">
            ${icon(entity.icon, 'h-[18px] w-[18px]')}
          </span>
          <span data-count="${entity.key}" class="gx-chip-accent" title="Entrées enregistrées">
            ${icon('layers', 'h-3 w-3')}<span data-count-value>—</span>
          </span>
        </span>
        <span class="relative mt-4 block text-sm font-semibold tracking-tight text-fg">${escapeHtml(entity.label)}</span>
        <span class="relative mt-1 block truncate text-[11px] text-muted">${escapeHtml(entity.tagline)}</span>
        <span class="relative mt-5 flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.2em] text-muted transition-colors duration-300 group-hover:text-accent">
          Explorer ${icon('chevronRight', 'h-3 w-3')}
        </span>
      </button>`
    )
    .join('');

  function renderCounters() {
    collectionsEl.querySelectorAll('[data-count]').forEach((badge) => {
      const value = badge.querySelector('[data-count-value]');
      if (!value) return;
      const items = getItems(badge.dataset.count) || [];
      value.textContent = String(items.length);
    });
  }

  /** Squelettes affichés pendant la requête Supabase. */
  function renderSkeleton() {
    latestEl.innerHTML = Array.from({ length: SKELETON_LATEST })
      .map(
        () => `
      <div class="overflow-hidden rounded-xl border border-line bg-surface">
        <div class="gx-skeleton aspect-[5/7] rounded-none"></div>
        <div class="space-y-2 p-3">
          <div class="gx-skeleton h-3 w-4/5"></div>
          <div class="gx-skeleton h-2.5 w-2/5"></div>
        </div>
      </div>`
      )
      .join('');
  }

  /* --- 2. Derniers ajouts toutes catégories --- */
  /** Fusionne les 4 catégories en taguant chaque entrée avec son origine. */
  function collectAll() {
    const all = [];
    entities.forEach((entity) => {
      const items = getItems(entity.key) || [];
      items.forEach((item) => all.push({ entity, item }));
    });
    return all;
  }

  /** Horodatage exploitable (ms) ou null si absent/invalide. */
  function createdTime(item) {
    const t = Date.parse(item && item.created_at);
    return Number.isNaN(t) ? null : t;
  }

  /** Repli de tri : identifiant décroissant (null/valeurs non numériques ignorés). */
  function idValue(item) {
    const n = Number(item && item.id);
    return Number.isNaN(n) ? -Infinity : n;
  }

  function renderLatest() {
    if (loading) {
      renderSkeleton();
      return;
    }

    latestItems = collectAll()
      .sort((a, b) => {
        const ta = createdTime(a.item);
        const tb = createdTime(b.item);
        // Date de création décroissante quand elle est connue des deux côtés.
        if (ta !== null && tb !== null && ta !== tb) return tb - ta;
        // Dates absentes ou identiques : repli sur l'id décroissant.
        return idValue(b.item) - idValue(a.item);
      })
      .slice(0, LATEST_COUNT);

    if (latestItems.length === 0) {
      latestEl.innerHTML = `
        <div class="col-span-full flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-line bg-surface/50 py-12 text-center">
          <span class="text-muted/60">${icon('layers', 'h-6 w-6')}</span>
          <p class="text-xs italic text-muted">Aucune entrée pour le moment.</p>
        </div>`;
      return;
    }

    latestEl.innerHTML = latestItems
      .map(
        ({ entity, item }, i) => `
        <button type="button" data-latest="${i}" class="group relative overflow-hidden rounded-xl border border-line bg-surface text-left transition-all duration-300 hover:-translate-y-1 hover:border-accent/60 hover:bg-accent/5 hover:shadow-lift">
          <div class="relative aspect-[5/7] overflow-hidden bg-night">
            <img src="${escapeHtml((item.images && item.images[0]) || entity.placeholderImage)}" alt="${escapeHtml(item.name)}" loading="lazy" class="h-full w-full object-cover opacity-90 transition-all duration-500 group-hover:scale-105 group-hover:opacity-100">
            <div class="pointer-events-none absolute inset-0 bg-gradient-to-t from-surface via-transparent to-transparent"></div>
            <span class="absolute left-2 top-2 inline-flex items-center gap-1 rounded-md border border-line bg-[#070709]/80 px-1.5 py-1 text-[9px] font-medium uppercase tracking-wider text-fg backdrop-blur-sm">
              ${icon(entity.icon, 'h-3 w-3')}<span>${escapeHtml(entity.label)}</span>
            </span>
          </div>
          <div class="space-y-2 p-3">
            <h3 class="line-clamp-2 text-[12px] font-medium leading-snug text-fg transition-colors duration-300 group-hover:text-accent-hover">${escapeHtml(item.name)}</h3>
            <div class="flex items-center gap-2">
              ${starsHtml(item.rating || 0, 'h-3 w-3')}
              <span class="text-[10px] text-muted">${item.rating || 0}/5</span>
            </div>
          </div>
        </button>`
      )
      .join('');

    latestEl.querySelectorAll('img').forEach((img) => watchImage(img));
    latestEl.querySelectorAll('[data-latest]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const entry = latestItems[Number(btn.dataset.latest)];
        if (entry) onOpenItem(entry.entity, entry.item);
      });
    });
  }

  /* --- 3. Entrée aléatoire --- */
  function openRandom() {
    const all = collectAll();
    if (all.length === 0) return;
    const pick = all[Math.floor(Math.random() * all.length)];
    onOpenItem(pick.entity, pick.item);
  }
  if (randomBtn) randomBtn.addEventListener('click', openRandom);

  function refresh() {
    renderCounters();
    renderLatest();
  }

  refresh();
  return {
    refresh,
    setLoading(value) {
      loading = value;
      renderLatest();
    },
  };
}
