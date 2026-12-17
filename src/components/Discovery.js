import { initGoonSwipe } from './GoonSwipe.js';
import { dailyRank, recommend } from '../utils/recommendations.js';
import { registerPage } from '../utils/router.js';
import { library, favoriteButton } from '../utils/library.js';
import { swipe } from '../utils/gallery.js';
import { escapeHtml, formatTag } from '../utils/dom.js';
import { watchImage } from '../utils/imageFallback.js';
import { icon } from '../utils/icons.js';

export function initDiscovery({ entities, entries, open, ready, isModerator }) {
  const section = document.createElement('section');
  section.id = 'page-discover';
  section.className = 'page hidden mx-auto max-w-4xl space-y-4';
  section.innerHTML = `<header class="flex flex-wrap items-center justify-between gap-3">
    <h1 class="text-2xl font-semibold">Découverte</h1>
    <label class="flex items-center gap-2 text-sm text-muted"><input class="h-4 w-4 accent-accent" type="checkbox"> Masquer les fiches consultées</label>
    <button data-filter-toggle aria-controls="gx-swipe-filters" aria-expanded="false" class="gx-btn gx-btn-ghost">Filtres</button>
    </header>
    <div data-modes class="flex flex-wrap gap-2">
      <button data-mode="swipe">GoonSwipe</button>
      <button data-mode="personal">Pour toi</button>
      <button data-mode="daily">Sélection du jour</button>
      <button data-mode="random">Aléatoire</button>
    </div>
    <div id="gx-swipe-filters" class="grid grid-cols-2 gap-2 sm:grid-cols-3">
      <select class="gx-input col-span-2 sm:col-span-1" aria-label="Catégorie"></select>
      <select class="gx-input" aria-label="Tag"></select>
      <select class="gx-input" aria-label="Tag à exclure"></select>
      <button data-swipe-reset class="gx-btn gx-btn-ghost hidden col-span-full justify-self-start text-accent-hover">Réinitialiser mon GoonSwipe</button>
    </div>
    <div class="flex items-center justify-between gap-2">
      <button data-back class="gx-btn gx-btn-ghost">${icon('chevronLeft')} Précédente</button>
      <span data-progress class="text-xs text-muted" aria-live="polite"></span>
    </div>
    <div data-stage class="gx-panel overflow-hidden"></div>`;
  document.getElementById('app-main').append(section);
  const [category, tag, exclude] = section.querySelectorAll('select');
  const unseen = section.querySelector('input');
  const filterToggle = section.querySelector('[data-filter-toggle]');
  const fields = section.querySelector('#gx-swipe-filters');
  const label = unseen.closest('label');
  filterToggle.onclick = () => {
    filterToggle.setAttribute('aria-expanded', String(fields.classList.toggle('is-open')));
  };
  const stage = section.querySelector('[data-stage]');
  category.add(new Option('Toutes les catégories', ''));
  entities.forEach(e => category.add(new Option(e.label, e.key)));
  const back = section.querySelector('[data-back]');
  const progress = section.querySelector('[data-progress]');
  const game = initGoonSwipe({stage,back,progress,entries,open,isModerator,clearFilters() {
    category.value = tag.value = exclude.value = '';
    unseen.checked = false;
    build();
  }});
  section.querySelector('[data-swipe-reset]').onclick = () => {
    if (mode !== 'swipe' || !isModerator()) return;
    if (!confirm('Réinitialiser ta progression GoonSwipe sur ce navigateur ? Tes favoris et collections seront conservés. Les favoris réapparaîtront pour ce test jusqu’au rechargement.')) return;
    game.reset();
    fields.classList.remove('is-open');
    filterToggle.setAttribute('aria-expanded','false');
  };
  let mode = 'swipe';
  let visit;
  let deck = [];
  let cursor = 0;
  let owner;
  let connected;
  let day;

  function build(keep = false) {
    const current = keep ? deck[cursor]?.entry.key : null;
    const catalog = entries();
    const seen = new Set(library().recent);
    const pool = catalog.filter(e => (!category.value || e.entity.key === category.value) &&
      (!tag.value || e.item.tags.includes(tag.value)) && (!unseen.checked || !seen.has(e.key)) &&
      (!exclude.value || !e.item.tags.includes(exclude.value)));
    if (mode === 'swipe') {
      const filters = [category.value,tag.value,exclude.value,unseen.checked].filter(Boolean).length;
      filterToggle.textContent = filters ? 'Filtres · ' + filters : 'Filtres';
      owner = library().key;
      connected = library().connected;
      return game.start(pool);
    }
    if (mode === 'personal') {
      deck = recommend(catalog, pool, library());
    } else if (mode === 'daily') {
      deck = pool.map(entry => ({entry,rank:dailyRank(entry.key)}))
        .sort((a,b) => a.rank - b.rank).slice(0,10);
    } else {
      const order = new Map(keep ? deck.map(({entry},i) => [entry.key,i]) : []);
      deck = pool.map(entry => ({entry, rank:order.get(entry.key) ?? (order.size + Math.random())}))
        .sort((a,b) => a.rank - b.rank);
    }
    cursor = current ? Math.max(0, deck.findIndex(row => row.entry.key === current)) : 0;
    day = new Date().toDateString();
    owner = library().key;
    connected = library().connected;
    show();
  }

  function show() {
    back.disabled = cursor === 0;
    progress.textContent = deck.length ? Math.min(cursor + 1, deck.length) + ' / ' + deck.length : '';
    const row = deck[cursor];
    const active = row?.entry;
    if (!active) {
      const allLiked = !deck.length && mode === 'personal' && !category.value && !tag.value && !exclude.value && !unseen.checked;

      stage.innerHTML = `<div class="space-y-4 p-8 text-center text-sm text-muted">
        <p>${deck.length ? 'Vous avez parcouru toute la sélection.' : allLiked ? 'Aucune suggestion hors favoris pour le moment.' : 'Aucune fiche pour ces filtres.'}</p>
        <button class="gx-btn gx-btn-ghost">${deck.length ? 'Recommencer' : allLiked ? 'Explorer au hasard' : 'Effacer les filtres'}</button></div>`;
      stage.querySelector('button').onclick = () => {
        if (allLiked) return selectMode('random');
        if (!deck.length) {
          category.value = tag.value = exclude.value = '';
          unseen.checked = false;
        }
        build();
      };
      return;
    }
    const { entity, item, key } = active;
    stage.innerHTML = `<button data-reveal class="block w-full bg-night" aria-label="Ouvrir la fiche">
      <img class="h-[52svh] w-full object-contain" src="${escapeHtml(item.images?.[0] || entity.placeholderImage)}" alt="${escapeHtml(item.name)}">
      </button>
      <div class="space-y-3 p-4 sm:p-5">
        <p class="gx-eyebrow">${escapeHtml(entity.label)}</p>
        ${mode === 'personal' ? '<p class="text-sm text-muted" data-reason></p>' : ''}
        <h2 class="break-words text-xl font-semibold">${escapeHtml(item.name)}</h2>
        <div class="flex flex-wrap gap-1">${item.tags.slice(0, 5).map(t => `<span class="gx-chip">${escapeHtml(formatTag(t))}</span>`).join('')}</div>
        <div data-controls class="flex flex-wrap items-center gap-2">
          <button data-open class="gx-btn gx-btn-primary h-11 flex-1">Voir la fiche</button>
          <button data-skip class="gx-btn gx-btn-ghost h-11">Passer ${icon('chevronRight')}</button>
        </div>
      </div>`;
    if (mode === 'personal') {
      stage.querySelector('[data-reason]').textContent = row.matches.length
        ? (library().paused ? 'Tags de tes favoris · ' : 'Tags de tes favoris ou visites · ') + row.matches.map(formatTag).join(', ')
        : row.score ? 'Une catégorie que tu consultes ou ajoutes en favori.'
          : 'À explorer · Ajoute des favoris pour affiner les suggestions.';
    }
    watchImage(stage.querySelector('img'));
    stage.querySelector('[data-controls]').prepend(favoriteButton(key));
    stage.querySelector('[data-reveal]').onclick = stage.querySelector('[data-open]').onclick = () => open(entity, item);
    stage.querySelector('[data-skip]').onclick = skip;
  }
  function move(step) {
    if (cursor + step < 0 || cursor + step > deck.length) return;
    cursor += step;
    show();
  }
  function skip() { move(1); }
  back.onclick = () => mode === 'swipe' ? game.cancel() : move(-1);
  function selectMode(next) {
    game.stop();
    mode = next;
    section.classList.toggle('gx-swiping', mode === 'swipe');
    if (mode === 'swipe') fields.append(label);
    else filterToggle.before(label);
    back.textContent = mode === 'swipe' ? '↶ Annuler' : '‹ Précédente';
    for (const button of section.querySelectorAll('[data-mode]')) {
      const selected = mode === button.dataset.mode;
      button.className = 'gx-btn ' + (selected ? 'gx-btn-primary' : 'gx-btn-ghost');
      button.setAttribute('aria-pressed', String(selected));
    }
    build();
  }
  section.querySelectorAll('[data-mode]').forEach(button => {
    button.onclick = () => selectMode(button.dataset.mode);
  });
  section.addEventListener('change', e => {
    if (tag.value && tag.value === exclude.value) (e.target === tag ? exclude : tag).value = '';
    build();
  });
  swipe(stage, step => { if (mode !== 'swipe') move(step); });
  document.addEventListener('keydown', e => {
    if (section.classList.contains('hidden') || e.altKey || e.ctrlKey || e.metaKey ||
        e.target.closest?.('input,select,textarea,[role=dialog]') || document.querySelector('[aria-modal=true]:not(.hidden):not(.opacity-0)')) return;
    if (mode === 'swipe') {
      if (document.querySelector('dialog[open], #gx-drawer-open[aria-expanded=true]')) return;
      return game.key(e);
    }
    if (e.key === 'ArrowRight') move(1);
    if (e.key === 'ArrowLeft') move(-1);
  });
  document.addEventListener('gx:library', () => {
    if (section.classList.contains('hidden')) return;
    if (owner !== library().key) selectMode('swipe');
    else if (['personal','swipe'].includes(mode) && !connected && library().connected) build();
  });
  registerPage('discover', async () => {
    await ready();
    const excluded = exclude.value;
    exclude.replaceChildren(new Option('Tag à exclure', ''));
    const previous = tag.value;
    tag.replaceChildren(new Option('Tous les tags', ''));
    const tags = [...new Set(entries().flatMap(e => e.item.tags))].sort();
    tags.forEach(t => tag.add(new Option(formatTag(t), t)));
    tags.forEach(t => exclude.add(new Option(formatTag(t), t)));
    if (tags.includes(excluded)) exclude.value = excluded;
    if (tags.includes(previous)) tag.value = previous;
    const returning = visit === history.state.key;
    visit = history.state.key;
    if (!returning || owner !== library().key) selectMode('swipe');
    else build(day === new Date().toDateString());
  });
}
