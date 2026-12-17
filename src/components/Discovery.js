import { registerPage } from '../utils/router.js';
import { library, favoriteButton } from '../utils/library.js';
import { swipe } from '../utils/gallery.js';
import { escapeHtml, formatTag } from '../utils/dom.js';
import { watchImage } from '../utils/imageFallback.js';
import { icon } from '../utils/icons.js';

export function initDiscovery({ entities, entries, open, ready }) {
  const section = document.createElement('section');
  section.id = 'page-discover';
  section.className = 'page hidden mx-auto max-w-3xl space-y-4';
  section.innerHTML = `<header class="flex flex-wrap items-center justify-between gap-3">
    <h1 class="text-2xl font-semibold">Découverte</h1>
    <label class="flex items-center gap-2 text-sm text-muted"><input class="h-4 w-4 accent-accent" type="checkbox"> Masquer les fiches consultées</label>
    </header>
    <div class="grid gap-2 sm:grid-cols-2">
      <select class="gx-input" aria-label="Catégorie"></select>
      <select class="gx-input" aria-label="Tag"></select>
    </div>
    <div data-stage class="gx-panel overflow-hidden"></div>`;
  document.getElementById('app-main').append(section);
  const [category, tag] = section.querySelectorAll('select');
  const unseen = section.querySelector('input');
  const stage = section.querySelector('[data-stage]');
  category.add(new Option('Toutes les catégories', ''));
  entities.forEach(e => category.add(new Option(e.label, e.key)));
  const passed = new Set();
  let active;
  function show() {
    const seen = new Set(library().recent);
    const pool = entries().filter(e => (!category.value || e.entity.key === category.value) &&
      (!tag.value || e.item.tags.includes(tag.value)) && (!unseen.checked || !seen.has(e.key)));
    const candidates = pool.filter(e => !passed.has(e.key));
    active = candidates.find(e => e.key === active?.key) || candidates[Math.floor(Math.random() * candidates.length)];
    if (!active) {
      stage.innerHTML = `<div class="space-y-4 p-8 text-center text-sm text-muted">
        <p>${pool.length ? 'Vous avez parcouru toute la sélection.' : 'Aucune fiche pour ces filtres.'}</p>
        <button class="gx-btn gx-btn-ghost">${pool.length ? 'Recommencer' : 'Effacer les filtres'}</button></div>`;
      stage.querySelector('button').onclick = () => {
        if (!pool.length) {
          category.value = tag.value = '';
          unseen.checked = false;
        }
        reset();
      };
      return;
    }
    const { entity, item, key } = active;
    stage.innerHTML = `<button data-reveal class="block w-full bg-night" aria-label="Ouvrir la fiche">
      <img class="h-[48svh] w-full object-contain" src="${escapeHtml(item.images?.[0] || entity.placeholderImage)}" alt="${escapeHtml(item.name)}">
      </button>
      <div class="space-y-3 p-4 sm:p-5">
        <p class="gx-eyebrow">${escapeHtml(entity.label)}</p>
        <h2 class="break-words text-xl font-semibold">${escapeHtml(item.name)}</h2>
        <div class="flex flex-wrap gap-1">${item.tags.slice(0, 5).map(t => `<span class="gx-chip">${escapeHtml(formatTag(t))}</span>`).join('')}</div>
        <div data-controls class="flex flex-wrap items-center gap-2">
          <button data-open class="gx-btn gx-btn-primary h-11 flex-1">Voir la fiche</button>
          <button data-skip class="gx-btn gx-btn-ghost h-11">Passer ${icon('chevronRight')}</button>
        </div>
      </div>`;
    watchImage(stage.querySelector('img'));
    stage.querySelector('[data-controls]').prepend(favoriteButton(key));
    stage.querySelector('[data-reveal]').onclick = stage.querySelector('[data-open]').onclick = () => open(entity, item);
    stage.querySelector('[data-skip]').onclick = skip;
  }
  function skip() {
    if (!active) return;
    passed.add(active.key);
    show();
  }
  function reset() {
    active = null;
    passed.clear();
    show();
  }
  section.addEventListener('change', reset);
  swipe(stage, skip);
  document.addEventListener('keydown', e => {
    if (!section.classList.contains('hidden') && e.key === 'ArrowRight' && !e.altKey &&
        !e.target.closest?.('input,select,textarea,[role=dialog]')) skip();
  });
  registerPage('discover', async () => {
    await ready();
    const previous = tag.value;
    tag.replaceChildren(new Option('Tous les tags', ''));
    const tags = [...new Set(entries().flatMap(e => e.item.tags))].sort();
    tags.forEach(t => tag.add(new Option(formatTag(t), t)));
    if (tags.includes(previous)) tag.value = previous;
    show();
  });
}
