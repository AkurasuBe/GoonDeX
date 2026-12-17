import { updateGrid } from '../utils/grid.js';
import { registerPage } from '../utils/router.js';
import { escapeHtml, searchText } from '../utils/dom.js';
import { onAuthChange } from '../utils/auth.js';
import { icon } from '../utils/icons.js';
import { toast } from './Toast.js';

function webUrl(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
  } catch { return ''; }
}

export function initVideos() {
  const page = document.createElement('section');
  page.className = 'page hidden space-y-5';
  page.id = 'page-videos';
  page.innerHTML = `
    <header class="flex flex-wrap items-center justify-between gap-3">
      <div><h1 class="text-2xl font-semibold">Vidéos</h1>
      <p class="mt-1 text-xs text-muted">Liens personnels enregistrés sur cet appareil.</p></div>
      <button data-add class="gx-btn gx-btn-primary">${icon('plus')} Ajouter une vidéo</button>
    </header>
    <form class="gx-panel hidden space-y-4 p-4 sm:p-6">
      <h2 class="font-semibold"></h2>
      <div class="grid gap-4 sm:grid-cols-2">
        <label class="text-sm">Titre<input name="titleText" class="gx-input mt-2" required maxlength="160"></label>
        <label class="text-sm">Lien original<input name="url" type="url" placeholder="https://…" class="gx-input mt-2" required></label>
        <label class="text-sm">Miniature (facultatif)<input type="url" name="poster" class="gx-input mt-2" placeholder="https://…"></label>
        <label class="text-sm">Aperçu (facultatif)<input type="url" name="preview" class="gx-input mt-2" placeholder="https://…/extrait.mp4"></label>
        <label class="text-sm">Artiste (facultatif)<input name="artist" class="gx-input mt-2"></label>
        <label class="text-sm">Tags (facultatif)<input name="tags" class="gx-input mt-2" placeholder="Séparés par des virgules"></label>
        <label class="text-sm">Durée (facultatif)<input name="duration" class="gx-input mt-2" placeholder="12:45" maxlength="12"></label>
        <label class="text-sm">Note sur 5 (facultatif)<input type="number" min="1" max="5" name="rating" class="gx-input mt-2"></label>
      </div>
      <label class="block text-sm">Description (facultatif)<textarea name="description" rows="2" class="gx-input mt-2"></textarea></label>
      <p class="text-xs leading-relaxed text-muted">Un lien direct MP4 ou WebM sert aussi d’aperçu. Pour une page web, ajoutez un extrait vidéo direct. Seuls les liens sont enregistrés.</p>
      <div class="flex flex-wrap gap-2"><button class="gx-btn gx-btn-primary">Enregistrer</button>
      <button type="button" class="gx-btn gx-btn-ghost" data-cancel>Annuler</button></div>
    </form>
    <div class="flex flex-wrap items-center gap-3">
      <input type="search" aria-label="Rechercher une vidéo" class="gx-input sm:max-w-sm" placeholder="Titre, artiste ou tag…">
      <label class="flex items-center gap-2 text-sm text-muted"><input data-later type="checkbox" class="h-4 w-4 accent-accent"> À regarder plus tard</label>
      <label class="flex items-center gap-2 text-sm text-muted"><input data-auto type="checkbox" class="h-4 w-4 accent-accent"> Aperçu au survol</label>
    </div>
    <div data-list class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3"></div>`;
  document.getElementById('app-main').append(page);
  const form = page.querySelector('form');
  const list = page.querySelector('[data-list]');
  const search = page.querySelector('[type=search]');
  const later = page.querySelector('[data-later]');
  const auto = page.querySelector('[data-auto]');
  auto.checked = !navigator.connection?.saveData && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  let storageKey;
  let items = [];
  let editing;
  let timer;
  let playing;
  let observer;

  function stop() {
    clearTimeout(timer);
    if (!playing) return;
    const { video, button } = playing;
    playing = null;
    observer?.disconnect();
    video.pause();
    video.removeAttribute('src');
    video.load();
    video.remove();
    button.textContent = 'Aperçu';
  }

  function start(container, src, button) {
    stop();
    const video = document.createElement('video');
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.className = 'absolute inset-0 h-full w-full bg-night object-contain';
    playing = { video, button };
    button.textContent = 'Arrêter';
    button.removeAttribute('title');
    delete button.dataset.failed;
    container.append(video);
    observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting && playing?.video === video) stop();
    });
    observer.observe(video);
    video.src = src;
    video.play().catch(() => {
      if (playing?.video !== video) return;
      stop();
      button.textContent = 'Réessayer';
      button.title = 'Aperçu indisponible. Le lien original reste accessible.';
      button.dataset.failed = 'true';
    });
  }

  function save(next) {
    try { localStorage.setItem(storageKey, JSON.stringify(next)); }
    catch {
      toast.error('Stockage local indisponible.');
      return false;
    }
    items = next;
    render();
    return true;
  }

  function edit(item) {
    stop();
    editing = item;
    form.reset();
    form.querySelector('h2').textContent = item ? 'Modifier la vidéo' : 'Nouvelle vidéo';
    for (const field of form.querySelectorAll('[name]')) {
      field.value = item?.[field.name] || '';
      field.setCustomValidity('');
    }
    form.classList.remove('hidden');
    form.elements.titleText.focus();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  const textIndex = new WeakMap();
  let cards = new Map();
  function render() {
    stop();
    const query = searchText(search.value.trim());
    const shown = items.filter(item => {
      if (later.checked && !item.later) return false;
      if (!query) return true;
      if (!textIndex.has(item)) textIndex.set(item, searchText([item.titleText, item.artist, item.tags].join(' ')));
      return textIndex.get(item).includes(query);
    });
    if (!shown.length) {
      cards.clear();
      list.innerHTML = `<div class="gx-panel col-span-full space-y-3 px-5 py-12 text-center">
        <span class="inline-flex text-accent-hover">${icon('play', 'h-8 w-8')}</span>
        <p class="font-semibold">${items.length ? 'Aucune vidéo pour ces critères.' : 'Votre vidéothèque est vide.'}</p>
        <p class="text-sm text-muted">${items.length ? 'Modifiez vos filtres pour retrouver vos liens.' : 'Ajoutez un lien pour retrouver une vidéo ici.'}</p>
      </div>`;
      return;
    }
    const next = new Map();
    for (const item of shown) {
      if (cards.has(item)) {
        next.set(item, cards.get(item));
        continue;
      }
      const url = webUrl(item.url);
      if (!url) continue;
      const src = webUrl(item.preview) || (/\.(mp4|webm)$/i.test(new URL(url).pathname) ? url : '');
      const poster = webUrl(item.poster);
      const card = document.createElement('article');
      card.className = 'gx-panel min-w-0 overflow-hidden transition-colors hover:border-accent/60';
      card.innerHTML = `
        <a data-reveal class="relative block aspect-video overflow-hidden bg-night" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" aria-label="Ouvrir la vidéo dans un nouvel onglet">
          ${poster ? `<img loading="lazy" decoding="async" referrerpolicy="no-referrer" class="h-full w-full object-cover" alt="" src="${escapeHtml(poster)}">` : ''}
          <span class="absolute inset-0 grid place-items-center text-fg">${icon('play', 'h-12 w-12 rounded-full bg-night/80 p-3')}</span>
          ${item.duration ? `<span class="absolute bottom-2 right-2 rounded bg-night/90 px-2 py-1 text-xs">${escapeHtml(item.duration)}</span>` : ''}
        </a>
        <div class="space-y-3 p-4">
          <details>
            <summary class="cursor-pointer break-words text-sm font-semibold hover:text-accent-hover">${escapeHtml(item.titleText)}</summary>
            <p class="mt-2 whitespace-pre-wrap break-words text-sm text-muted">${escapeHtml(item.description || 'Aucune description.')}</p>
            <div class="mt-3 flex flex-wrap gap-2"><button data-edit class="gx-btn gx-btn-ghost">Modifier</button><button data-delete class="gx-btn gx-btn-danger">Supprimer</button></div>
          </details>
          <p class="truncate text-xs text-muted">${escapeHtml([item.artist, new URL(url).hostname, item.tags, item.rating && '★ ' + item.rating].filter(Boolean).join(' · '))}</p>
          <div class="flex flex-wrap items-center gap-2">
            <button data-watch aria-label="À regarder plus tard" title="À regarder plus tard" aria-pressed="${!!item.later}" class="gx-btn gx-btn-ghost h-11 w-11 !p-0 aria-pressed:text-accent-hover aria-pressed:border-accent/60">${icon('clock')}</button>
            ${src ? '<button data-play class="gx-btn gx-btn-ghost h-11">Aperçu</button>' : ''}
            <a class="gx-btn gx-btn-ghost ml-auto h-11" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">Ouvrir ${icon('externalLink')}</a>
          </div>
        </div>`;
      const area = card.querySelector('[data-reveal]');
      const button = card.querySelector('[data-play]');
      if (button) {
        area.onpointerenter = event => {
          if (event.pointerType !== 'mouse' || !auto.checked || button.dataset.failed ||
              document.documentElement.classList.contains('gx-discreet')) return;
          stop();
          timer = setTimeout(() => start(area, src, button), 350);
        };
        area.onpointerleave = () => {
          clearTimeout(timer);
          if (playing?.button === button) stop();
        };
        button.onclick = () => {
          if (playing?.button === button) return stop();
          if (document.documentElement.classList.contains('gx-discreet')) {
            toast.info('Désactivez le mode discret pour lancer un aperçu.');
            return;
          }
          start(area, src, button);
        };
      }
      card.querySelector('[data-watch]').onclick = () => save(items.map(x => x === item ? { ...x, later: !x.later } : x));
      card.querySelector('[data-edit]').onclick = () => edit(item);
      card.querySelector('[data-delete]').onclick = () => {
        if (confirm('Retirer ce lien de votre vidéothèque ?') && save(items.filter(x => x !== item)) && editing?.id === item.id) form.classList.add('hidden');
      };
      next.set(item, card);
    }
    cards = next;
    updateGrid(list, cards.values());
  }

  form.oninput = e => e.target.setCustomValidity('');
  form.onsubmit = event => {
    event.preventDefault();
    const values = Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, v.trim()]));
    for (const field of form.querySelectorAll('[name]')) {
      if (field.required && !values[field.name]) field.setCustomValidity('Ce champ est obligatoire.');
      if (field.type === 'url' && field.value && !webUrl(field.value)) field.setCustomValidity('Utilisez une adresse HTTP ou HTTPS.');
      if (!field.reportValidity()) return;
    }
    if (items.some(x => webUrl(x.url) === webUrl(values.url) && x.id !== editing?.id)) {
      toast.info('Cette vidéo est déjà enregistrée.');
      return;
    }
    search.value = '';
    later.checked = false;
    const next = editing ? items.map(x => x.id === editing.id ? { ...x, ...values } : x)
      : [{ ...values, id: Date.now() }, ...items];
    if (save(next)) form.classList.add('hidden');
  };
  page.querySelector('[data-add]').onclick = () => edit(null);
  page.querySelector('[data-cancel]').onclick = () => form.classList.add('hidden');
  auto.onchange = stop;
  later.onchange = render;
  search.oninput = render;
  document.addEventListener('visibilitychange', stop);
  document.addEventListener('gx:navigate', stop);
  document.getElementById('gx-discreet').addEventListener('click', stop);
  onAuthChange(user => {
    const key = 'goondex:videos:' + (user?.id || 'guest');
    if (key === storageKey) return;
    storageKey = key;
    form.reset();
    form.classList.add('hidden');
    search.value = '';
    later.checked = false;
    try { items = JSON.parse(localStorage.getItem(key)) || []; } catch { items = []; }
    if (!page.classList.contains('hidden')) render();
    else {
      list.replaceChildren();
      cards.clear();
    }
  });
  registerPage('videos', action => {
    render();
    if (action === 'add') edit(null);
  });
}
