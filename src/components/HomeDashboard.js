import { escapeHtml } from '../utils/dom.js';
import { icon } from '../utils/icons.js';
import { watchImage } from '../utils/imageFallback.js';
import { starsHtml } from '../utils/stars.js';
import { supabase } from '../services/supabaseClient.js';
import { getProfile, onAuthChange } from '../utils/auth.js';

function initLeaderboard(entities, getItems, onOpenItem) {
  const panel = document.getElementById('home-leaderboard');
  if (!panel) return;
  let request = 0;
  let viewer;
  let previous = new Map();
  let column = 'pseudo';
  let selected = null;
  const options = document.getElementById('ranking-options');
  const info = document.getElementById('ranking-info');
  const hint = info.textContent;
  const contributions = [
    { label: 'Contributions', hint: 'Nombre total de fiches ajoutées par utilisateur.' },
    { label: 'Contributions · 7 jours', days: 7, hint: 'Fiches ajoutées au cours des 7 derniers jours.' },
    { label: 'Polyvalence', categories: true, hint: 'Nombre de catégories différentes dans lesquelles chaque utilisateur a ajouté une fiche.' },
  ];
  for (const entity of [null, ...contributions, ...entities]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = entity?.label ?? 'Fapometer';
    button.className = 'gx-btn gx-btn-ghost aria-pressed:bg-accent/15 aria-pressed:text-accent-hover';
    button.setAttribute('aria-pressed', String(!entity));
    button.onclick = () => {
      selected = entity;
      for (const child of options.children) child.setAttribute('aria-pressed', String(child === button));
      info.textContent = entity?.hint ?? (entity ? 'Top 10 des fiches les mieux notées sur 5.' : hint);
      refreshLeaderboard();
    };
    options.append(button);
  }

  function renderUsers(rows) {
    const me = getProfile()?.username;
    let rank = 1;
    panel.innerHTML = `<ol class="divide-y divide-white/[0.06]">${rows.map(({ pseudo, score }, i) => {
      if (i && rows[i - 1].score !== score) rank = i + 1;
      return `
      <li class="flex items-center gap-3 px-4 py-3 ${me && pseudo === me ? 'bg-accent/15 ring-1 ring-inset ring-accent/40' : ''} ${rank <= 3 ? 'bg-accent/5 font-semibold' : ''}">
        <span class="w-9 shrink-0 text-center text-xs tabular-nums ${rank <= 3 ? 'rounded-md bg-accent/15 py-1 text-accent-hover' : ''}">${['1er', '2e', '3e'][rank - 1] ?? rank}</span>
        <span class="min-w-0 flex-1 truncate text-fg">${escapeHtml(pseudo)}</span>${me && pseudo === me ? '<span class="text-xs text-accent-hover">Vous</span>' : ''}
        <strong class="shrink-0 tabular-nums text-accent">${escapeHtml(String(score))}</strong>
      </li>`;
    }).join('')}</ol>`;
  }

  function renderContributors(mode) {
    const now = Date.now();
    const counts = new Map();
    for (const { key } of entities) {
      const seen = new Set();
      for (const item of getItems(key) || []) {
        const name = item.created_by?.trim();
        if (!name || (mode.categories && seen.has(name))) continue;
        if (mode.days) {
          const age = now - Date.parse(item.created_at);
          if (!(age >= 0 && age < mode.days * 86400000)) continue;
        }
        seen.add(name);
        counts.set(name, (counts.get(name) || 0) + 1);
      }
    }
    const rows = Array.from(counts, ([pseudo, score]) => ({ pseudo, score }))
      .sort((a, b) => b.score - a.score || a.pseudo.localeCompare(b.pseudo, 'fr'));
    if (!rows.length) {
      panel.innerHTML = '<p class="p-4">Aucune contribution attribuée pour ce classement.</p>';
      return;
    }
    renderUsers(rows.slice(0, 10));
    const score = counts.get(getProfile()?.username);
    if (score) {
      const rank = rows.findIndex(row => row.score === score) + 1;
      const unit = mode.categories ? 'catégorie' : 'fiche';
      panel.insertAdjacentHTML('beforeend', `<p class="border-t border-line bg-accent/5 p-4 text-xs text-fg">Votre rang · #${rank} · ${score} ${unit}${score > 1 ? 's' : ''}</p>`);
    }
  }

  function renderLocalRanking() {
    if (!selected) return;
    if (contributions.includes(selected)) return renderContributors(selected);
    const entity = selected;
    const rows = (getItems(entity.key) || []).filter(item => item.rating > 0)
      .sort((a, b) => b.rating - a.rating || a.name.localeCompare(b.name, 'fr')).slice(0, 10);
    if (!rows.length) {
      panel.innerHTML = '<p class="p-4">Aucune fiche notée pour le moment.</p>';
      return;
    }
    let rank = 1;
    panel.innerHTML = `<ol class="divide-y divide-white/[0.06]">${rows.map((item, i) => {
      if (i && Number(item.rating) !== Number(rows[i - 1].rating)) rank = i + 1;
      return `<li><button type="button" class="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-accent/10">
        <span class="w-9 text-center text-xs">#${rank}</span>
        <span class="flex-1 truncate text-fg">${escapeHtml(item.name)}</span>
        <strong class="text-accent">${Number(item.rating).toLocaleString('fr-FR')}/5</strong>
      </button></li>`;
    }).join('')}</ol>`;
    panel.querySelectorAll('button').forEach((button, i) => {
      button.onclick = () => onOpenItem(entity, rows[i]);
    });
  }

  async function personalRank(version) {
    const score = getProfile()?.fap_count;
    if (!viewer || !Number.isInteger(score)) return;
    // Le nombre de scores strictement supérieurs donne un rang partagé en cas d’égalité.
    const { data, count, error } = await supabase.from('profiles')
      .select('fap_count', { count: 'exact' }).gt('fap_count', score)
      .order('fap_count', { ascending: true }).limit(1);
    if (version !== request || error || count == null) return;
    const summary = document.createElement('p');
    summary.className = 'border-t border-line bg-accent/5 px-4 py-4 text-xs leading-relaxed text-fg';
    summary.textContent = `Votre rang · #${count + 1} · ${score} pts` + (data.length
      ? ` · Encore ${data[0].fap_count - score + 1} pts pour dépasser le score suivant` : ' · En tête du classement');
    panel.append(summary);
  }

  const topTen = (column) => supabase.from('profiles')
    .select(column === 'pseudo' ? 'pseudo, fap_count' : 'pseudo:username, fap_count')
    .order('fap_count', { ascending: false })
    .order(column)
    .limit(10);

  async function refreshLeaderboard() {
    const version = ++request;
    if (selected) {
      panel.setAttribute('aria-busy', 'false');
      return renderLocalRanking();
    }
    panel.setAttribute('aria-busy', 'true');
    try {
      let result = await topTen(column);
      if (result.error?.code === '42703' && column === 'pseudo') {
        column = 'username';
        result = await topTen(column);
      }
      if (version !== request) return;
      if (result.error) throw result.error;
      if (!result.data.length) {
        panel.innerHTML = `<div class="flex flex-col items-center gap-2 px-4 py-10 text-center">
          ${icon('layers', 'h-5 w-5 text-accent-hover')}
          <p class="font-medium text-fg">Le classement est encore vide.</p>
          <p class="text-xs">Connectez-vous et ouvrez un lien sur une fiche artiste pour marquer un point.</p>
        </div>`;
        return;
      }
      renderUsers(result.data.map(({ pseudo, fap_count }) => ({ pseudo, score: fap_count })));
      const scores = panel.querySelectorAll('strong');
      result.data.forEach(({ pseudo, fap_count }, i) => {
        if (previous.has(pseudo) && previous.get(pseudo) !== fap_count) scores[i].classList.add('gx-score');
      });
      previous = new Map(result.data.map(row => [row.pseudo, row.fap_count]));
      personalRank(version).catch(error => console.warn('Rang indisponible', error));
    } catch (error) {
      if (version !== request) return;
      console.warn('Fapometer', error.message);
      panel.innerHTML = '<div class="p-4">Classement indisponible. <button class="gx-btn gx-btn-ghost">Réessayer</button></div>';
      panel.querySelector('button').onclick = refreshLeaderboard;
    } finally {
      if (version === request) panel.setAttribute('aria-busy', 'false');
    }
  }

  document.addEventListener('gx:fap', refreshLeaderboard);
  let profileScore;
  onAuthChange((user, profile) => {
    const id = user?.id ?? null;
    if (viewer === id && profileScore === profile?.fap_count) return;
    profileScore = profile?.fap_count;
    viewer = id;
    refreshLeaderboard();
  });
  return { refreshLeaderboard, renderLocalRanking };
}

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
  const { refreshLeaderboard, renderLocalRanking } = initLeaderboard(entities, getItems, onOpenItem) || {};

  /* --- 1. Cartes de catégories (badge doré → badge accent) --- */
  collectionsEl.innerHTML = entities
    .map(
      (entity) => `
      <button type="button" data-page="${entity.key}-search" class="group relative overflow-hidden rounded-xl border border-line bg-surface p-5 text-left transition-all duration-200 hover:-translate-y-1 hover:border-accent/60 hover:bg-accent/5 hover:shadow-lift">
        <span class="absolute inset-0 bg-accent/5 opacity-0 transition-opacity duration-200 group-hover:opacity-100"></span>
        <span class="relative flex items-start justify-between gap-3">
          <span class="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-line bg-elevated text-muted transition-colors duration-200 group-hover:border-accent/60 group-hover:text-accent">
            ${icon(entity.icon, 'h-[18px] w-[18px]')}
          </span>
          <span data-count="${entity.key}" class="gx-chip-accent" title="Entrées enregistrées">
            ${icon('layers', 'h-3 w-3')}<span data-count-value>—</span>
          </span>
        </span>
        <span class="relative mt-4 block text-sm font-semibold tracking-tight text-fg">${escapeHtml(entity.label)}</span>
        <span class="relative mt-1 block truncate text-[11px] text-muted">${escapeHtml(entity.tagline)}</span>
        <span class="relative mt-5 flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.2em] text-muted transition-colors duration-200 group-hover:text-accent">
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
    latestItems = [];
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
  // Ne garder que les quatre meilleures entrées pendant le parcours.
  function renderLatest() {
    const latest = [];
    for (const entity of entities) {
      for (const item of getItems(entity.key)) {
        const date = Date.parse(item.created_at);
        const id = Number(item.id);
        const candidate = { entity, item, date, id: Number.isNaN(id) ? -Infinity : id };
        const position = latest.findIndex(other => {
          if (Number.isFinite(date) && Number.isFinite(other.date) && date !== other.date) return date > other.date;
          return candidate.id > other.id;
        });
        if (position === -1 && latest.length === LATEST_COUNT) continue;
        latest.splice(position === -1 ? latest.length : position, 0, candidate);
        if (latest.length > LATEST_COUNT) latest.pop();
      }
    }
    if (latest.length && latest.length === latestItems.length &&
        latest.every((entry, i) => entry.item === latestItems[i].item)) return;
    latestItems = latest;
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
        <button type="button" data-latest="${i}" class="group relative overflow-hidden rounded-xl border border-line bg-surface text-left transition-all duration-200 hover:-translate-y-1 hover:border-accent/60 hover:bg-accent/5 hover:shadow-lift">
          <div class="relative aspect-[5/7] overflow-hidden bg-night">
            <img src="${escapeHtml((item.images && item.images[0]) || entity.placeholderImage)}" alt="${escapeHtml(item.name)}" loading="lazy" class="h-full w-full object-cover opacity-90 transition-all duration-200 group-hover:scale-105 group-hover:opacity-100">
            <div class="pointer-events-none absolute inset-0 bg-gradient-to-t from-surface via-transparent to-transparent"></div>
            <span class="absolute left-2 top-2 inline-flex items-center gap-1 rounded-md border border-line bg-[#070709]/80 px-1.5 py-1 text-[9px] font-medium uppercase tracking-wider text-fg backdrop-blur-sm">
              ${icon(entity.icon, 'h-3 w-3')}<span>${escapeHtml(entity.label)}</span>
            </span>
          </div>
          <div class="space-y-2 p-3">
            <h3 class="line-clamp-2 text-[12px] font-medium leading-snug text-fg transition-colors duration-200 group-hover:text-accent-hover">${escapeHtml(item.name)}</h3>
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
    const total = entities.reduce((n, entity) => n + getItems(entity.key).length, 0);
    let index = Math.floor(Math.random() * total);
    for (const entity of entities) {
      const items = getItems(entity.key);
      if (index < items.length) return onOpenItem(entity, items[index]);
      index -= items.length;
    }
  }
  if (randomBtn) randomBtn.addEventListener('click', openRandom);

  function refresh() {
    renderCounters();
    renderLocalRanking?.();
    if (!loading) renderLatest();
  }

  renderSkeleton();
  refresh();
  return {
    refresh,
    refreshLeaderboard,
    setLoading(value) {
      if (loading === value) return;
      loading = value;
      if (loading) renderSkeleton();
    },
  };
}
