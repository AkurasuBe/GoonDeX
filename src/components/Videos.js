import { previewAttrs } from '../utils/preview.js';
import { canonicalUrl } from '../utils/duplicates.js';
import { createCinema, previewScrub, durationGroup, thumbnail } from './VideoPlayer.js';
import { library } from '../utils/library.js';
import { updateGrid } from '../utils/grid.js';
import { registerPage, switchPage } from '../utils/router.js';
import { escapeHtml, searchText } from '../utils/dom.js';
import { supabase } from '../services/supabaseClient.js';
import { initAuth, onAuthChange } from '../utils/auth.js';
import { icon } from '../utils/icons.js';
import { toast } from './Toast.js';

function webUrl(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
  } catch { return ''; }
}

export function initVideos(login, artists, onCatalog, route = 'videos') {
  const separate = route === 'porndex-videos';
  const catalog = separate ? 'porndex' : 'goondex';
  const page = document.createElement('section');
  page.className = 'page hidden space-y-5';
  page.id = 'page-' + route;
  page.innerHTML = `
    <header class="flex flex-wrap items-center justify-between gap-3">
      <div><h1 class="text-2xl font-semibold">${separate?'Vidéos PornDeX':'Vidéos'}</h1>
      <p class="mt-1 text-xs text-muted">Catalogue partagé · Liste « À regarder plus tard » privée.</p></div>
      <button data-add class="gx-btn gx-btn-primary">${icon('plus')} Ajouter une vidéo</button>
    </header>
    <details data-legacy hidden class="gx-panel space-y-3 p-4 text-sm">
      <summary class="cursor-pointer">Anciens liens sur cet appareil</summary>
      <p class="text-xs text-muted">Vérifiez chaque lien avant de le publier. Les copies locales restent sur cet appareil.</p>
      <div class="space-y-2"></div>
    </details>
    <form class="gx-panel hidden space-y-4 p-4 sm:p-6">
      <h2 class="font-semibold"></h2>
      <div class="grid gap-4 sm:grid-cols-2">
        <label class="text-sm">Titre<input name="titleText" class="gx-input mt-2" required maxlength="160"></label>
        <label class="text-sm">Lien original<input name="url" type="url" placeholder="https://…" class="gx-input mt-2" required></label>
        <label class="text-sm">Miniature (facultatif)<input type="url" name="poster" class="gx-input mt-2" placeholder="https://…"></label>
        <label class="text-sm">Aperçu (facultatif)<input type="url" name="preview" class="gx-input mt-2" placeholder="https://…/extrait.mp4"></label>
        <label class="text-sm">${separate?'Actrice ou cosplayeuse':'Artiste'} (facultatif)<input name="artist" list="${route}-artists" class="gx-input mt-2"><datalist id="${route}-artists"></datalist></label>
        <label class="text-sm">Tags (facultatif)<input name="tags" class="gx-input mt-2" placeholder="Séparés par des virgules"></label>
        <label class="text-sm">Durée (facultatif)<input name="duration" class="gx-input mt-2" placeholder="12:45" maxlength="12"></label>
        <label class="text-sm">Note sur 5 (facultatif)<input type="number" min="1" max="5" name="rating" class="gx-input mt-2"></label>
      </div>
      <label class="block text-sm">Description (facultatif)<textarea name="description" rows="2" class="gx-input mt-2"></textarea></label>
      <p class="text-xs leading-relaxed text-muted">Un lien direct MP4 ou WebM sert aussi d’aperçu. Pour une page web, ajoutez un extrait vidéo direct. Ces informations seront publiques. N’ajoutez pas de lien privé.</p>
      <div class="flex flex-wrap gap-2"><button class="gx-btn gx-btn-primary">Enregistrer</button>
      <button type="button" class="gx-btn gx-btn-ghost" data-cancel>Annuler</button></div>
    </form>
    <div class="flex flex-wrap items-center gap-3">
      <input type="search" aria-label="Rechercher une vidéo" class="gx-input sm:max-w-sm" placeholder="Titre, artiste ou tag…">
      <select data-length aria-label="Durée" class="gx-input sm:w-auto">
        <option value="">Toutes les durées</option><option value="short">Moins de 5 min</option>
        <option value="medium">5 à moins de 20 min</option><option value="long">20 min et plus</option>
        <option value="unknown">Durée inconnue</option>
      </select>
      <label class="flex items-center gap-2 text-sm text-muted"><input data-later type="checkbox" class="h-4 w-4 accent-accent"> À regarder plus tard</label>
      <label class="flex items-center gap-2 text-sm text-muted"><input data-auto type="checkbox" class="h-4 w-4 accent-accent"> Aperçu au survol</label>
    </div>
    <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
      <button data-clear-seen type="button" class="hover:text-fg">Effacer les repères de lecture</button>
      <button data-reset type="button" class="gx-btn gx-btn-ghost">Réinitialiser les filtres</button>
    </div>
    <div data-status role="status" class="empty:hidden text-sm text-muted"></div>
    <div data-list class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3"></div>`;
  document.getElementById('app-main').append(page);
  const form = page.querySelector('form');
  const list = page.querySelector('[data-list]');
  const search = page.querySelector('[type=search]');
  const later = page.querySelector('[data-later]');
  const length = page.querySelector('[data-length]');
  if (separate) search.placeholder = 'Titre, actrice, cosplayeuse ou tag…';
  const cinema = createCinema(page,route);
  let selectedId;
  let seen = new Set();
  const seenKey = () => (separate?'gx-porndex-seen:':'gx-video-seen:') + (viewer || 'guest');
  function markSeen(item, marker) {
    if (library().paused || seen.has(item.id)) return;
    seen.add(item.id);
    marker.hidden = false;
    try { localStorage.setItem(seenKey(), JSON.stringify([...seen].slice(-500))); } catch { /* En mémoire */ }
  }
  page.querySelector('[data-clear-seen]').onclick = () => {
    seen.clear();
    cinema.clearHistory();
    localStorage.removeItem(seenKey());
    list.querySelectorAll('[data-seen]').forEach(label => { label.hidden = true; });
  };
  const posters = new IntersectionObserver(records => {
    for (const { target, isIntersecting } of records) {
      if (!isIntersecting || !target.isConnected || target.hasAttribute('src') || document.documentElement.classList.contains('gx-discreet')) continue;
      target.src = target.dataset.src;
      posters.unobserve(target);
    }
  });
  const auto = page.querySelector('[data-auto]');
  auto.checked = !navigator.connection?.saveData && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const status = page.querySelector('[data-status]');
  const legacy = page.querySelector('[data-legacy]');
  const submit = form.querySelector('button');
  let viewer;
  let request = 0;
  let opening = false;
  let loading = false;
  let failed = false;
  let importing;
  let items = [];
  let legacyCatalog = false;
  let editing;
  let timer;
  let playing;
  let observer;

  function stop() {
    clearTimeout(timer);
    if (!playing) return;
    const { video, button, cleanup } = playing;
    cleanup();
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
    playing = { video, button, cleanup: previewScrub(container, video) };
    button.textContent = 'Arrêter';
    button.removeAttribute('title');
    delete button.dataset.failed;
    container.insertBefore(video, container.lastElementChild);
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

  function showLegacy() {
    if (separate) return;
    const box = legacy.querySelector('div');
    box.replaceChildren();
    for (const owner of viewer ? [viewer, 'guest'] : ['guest']) {
      let old;
      try { old = JSON.parse(localStorage.getItem('goondex:videos:' + owner)); } catch { continue; }
      if (!Array.isArray(old)) continue;
      for (const item of old) {
        if (!webUrl(item?.url)) continue;
        const row = document.createElement('div');
        row.className = 'flex flex-wrap items-center justify-between gap-2';
        const title = document.createElement('a');
        title.className = 'min-w-0 flex-1 truncate hover:text-accent-hover';
        title.href = webUrl(item.url);
        title.target = '_blank';
        title.rel = 'noopener noreferrer';
        title.textContent = item.titleText || item.url;
        const button = document.createElement('button');
        button.className = 'gx-btn gx-btn-ghost';
        const shared = items.find(x => x.url === title.href);
        if (shared) {
          button.textContent = item.later && !shared.later ? 'À regarder plus tard' : 'Déjà publiée';
          button.disabled = !item.later || shared.later;
          button.onclick = () => toggleWatch(shared, button);
        } else {
          button.textContent = 'Vérifier et publier';
          button.onclick = () => edit(null, item);
        }
        row.append(title, button);
        box.append(row);
      }
    }
    legacy.hidden = !box.childElementCount;
  }

  async function load() {
    const version = ++request;
    loading = true;
    failed = false;
    status.textContent = 'Chargement des vidéos…';
    list.setAttribute('aria-busy', 'true');
    const background = page.classList.contains('hidden');
    const fields = background ? 'id,title,artist,tags,poster,rating' : viewer ? '*,video_watchlist(video_id)' : '*';
    try {
      const rows = [];
      const size = 200;
      legacyCatalog = false;
      for (;;) {
        const query = supabase.from('videos').select(fields);
        if (!legacyCatalog) query.eq('catalog',catalog);
        const { data, error } = await query
          .order('created_at', { ascending: false }).order('id', { ascending: false })
          .range(rows.length, rows.length + size - 1);
        if (version !== request) return;
        if (error?.code==='42703' && !separate && !legacyCatalog && !rows.length) {
          legacyCatalog = true;
          continue;
        }
        if (error) throw error;
        rows.push(...data);
        if (data.length < size) break;
      }
      items = rows.map(row => ({ ...row, titleText: row.title, later: !!row.video_watchlist?.length }));
      onCatalog(items.map(item => ({
        id: item.id, name: item.title, images: [webUrl(item.poster)], rating: item.rating,
        tags: [item.artist || '', item.tags || ''],
      })));
      status.replaceChildren();
    } catch (error) {
      if (version !== request) return;
      failed = true;
      status.textContent = error.code==='42703' ? 'Mise à jour porndex.sql requise. ' : 'Catalogue indisponible. ';
      const retry = document.createElement('button');
      retry.className = 'gx-btn gx-btn-ghost';
      retry.textContent = 'Réessayer';
      retry.onclick = load;
      status.append(retry);
    } finally {
      if (version === request) {
        loading = false;
        list.setAttribute('aria-busy', 'false');
        if (!background && !page.classList.contains('hidden')) {
          render();
          showLegacy();
        }
      }
    }
  }

  async function toggleWatch(item, button) {
    if (!viewer) return login();
    const account = viewer;
    button.disabled = true;
    try {
      const table = supabase.from('video_watchlist');
      const { error } = await (item.later ? table.delete().eq('video_id', item.id).eq('user_id', account)
        : table.insert({ video_id: item.id }));
      if (account !== viewer) return;
      if (error && error.code !== '23505') throw error;
      items = items.map(x => x.id === item.id ? { ...x, later: !item.later } : x);
      render();
      showLegacy();
      if (loading) await load();
    } catch { toast.error('Impossible de modifier la liste privée.'); }
    finally { button.disabled = false; }
  }

  function edit(item, source = null) {
    if (!viewer) return login(() => {
      if (viewer && !page.classList.contains('hidden')) edit(null, source);
    });
    if (submit.disabled) return;
    stop();
    editing = item;
    importing = source;
    form.reset();
    form.querySelector('datalist').replaceChildren(...artists().map(item => new Option(item.name, item.name)));
    form.querySelector('h2').textContent = item ? 'Modifier la vidéo' : 'Nouvelle vidéo';
    for (const field of form.querySelectorAll('[name]')) {
      field.value = (source || item)?.[field.name] ?? '';
      field.setCustomValidity('');
    }
    submit.textContent = item ? 'Enregistrer' : 'Publier la vidéo';
    form.classList.remove('hidden');
    form.elements.titleText.focus();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  const textIndex = new WeakMap();
  let cards = new Map();
  function render() {
    stop();
    posters.disconnect();
    const query = searchText(search.value.trim());
    const profiles = new Map(artists().map(a=>[searchText(a.name.trim()),a]));
    const shown = items.filter(item => {
      if (selectedId && item.id !== selectedId) return false;
      if (length.value && durationGroup(item.duration) !== length.value) return false;
      if (later.checked && !item.later) return false;
      if (!query) return true;
      if (!textIndex.has(item)) textIndex.set(item, searchText([item.titleText, item.artist, item.tags].join(' ')));
      return textIndex.get(item).includes(query);
    });
    if (!shown.length) {
      cards.clear();
      if (!items.length && (loading || failed)) {
        list.replaceChildren();
        return;
      }
      list.innerHTML = `<div class="gx-panel col-span-full space-y-3 px-5 py-12 text-center">
        <span class="inline-flex text-accent-hover">${icon('play', 'h-8 w-8')}</span>
        <p class="font-semibold">${items.length ? 'Aucune vidéo pour ces critères.' : 'Le catalogue est vide.'}</p>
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
      const original = /\.(mp4|webm|m4v|ogv)$/i.test(new URL(url).pathname) ? url : '';
      const src = webUrl(item.preview) || original;
      const poster = webUrl(item.poster);
      const card = document.createElement('article');
      card.className = 'gx-panel min-w-0 overflow-hidden transition-colors hover:border-accent/60';
      card.innerHTML = `
        <a data-reveal class="relative block aspect-video overflow-hidden bg-night" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" aria-label="Ouvrir la vidéo dans un nouvel onglet">
          ${poster ? `<img loading="lazy" decoding="async" referrerpolicy="no-referrer" class="h-full w-full object-cover" alt="" ${previewAttrs(poster, '360px')}>` : ''}
          <span class="absolute inset-0 grid place-items-center text-fg">${icon('play', 'h-12 w-12 rounded-full bg-night/80 p-3')}</span>
          <span data-seen class="absolute left-2 top-2 rounded bg-night/90 px-2 py-1 text-xs text-accent-hover" ${seen.has(item.id) ? '' : 'hidden'}>Consultée</span>
          ${item.duration ? `<span class="absolute bottom-2 right-2 rounded bg-night/90 px-2 py-1 text-xs">${escapeHtml(item.duration)}</span>` : ''}
        </a>
        <div class="space-y-3 p-4">
          <details>
            <summary class="cursor-pointer break-words text-sm font-semibold hover:text-accent-hover">${escapeHtml(item.titleText)}</summary>
            <p class="mt-2 whitespace-pre-wrap break-words text-sm text-muted">${escapeHtml(item.description || 'Aucune description.')}</p>
            ${viewer && item.owner_id === viewer ? '<div class="mt-3 flex flex-wrap gap-2"><button data-edit class="gx-btn gx-btn-ghost">Modifier</button><button data-delete class="gx-btn gx-btn-danger">Supprimer</button></div>' : ''}
          </details>
          <p class="truncate text-xs text-muted">${escapeHtml([item.artist, new URL(url).hostname, item.tags, item.rating && '★ ' + item.rating].filter(Boolean).join(' · '))}</p>
          <div class="flex flex-wrap items-center gap-2">
            <button data-watch aria-label="À regarder plus tard" title="À regarder plus tard" aria-pressed="${!!item.later}" class="gx-btn gx-btn-ghost h-11 w-11 !p-0 aria-pressed:text-accent-hover aria-pressed:border-accent/60">${icon('clock')}</button>
            ${src ? '<button data-play class="gx-btn gx-btn-ghost h-11">Aperçu</button>' : ''}
            ${src ? '<button data-cinema class="gx-btn gx-btn-ghost h-11">Cinéma</button><button data-enqueue class="gx-btn gx-btn-ghost h-11">+ File</button>' : ''}
            <a class="gx-btn gx-btn-ghost ml-auto h-11" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">Ouvrir ${icon('externalLink')}</a>
          </div>
        </div>`;
      const area = card.querySelector('[data-reveal]');
      const marker = card.querySelector('[data-seen]');
      const visited = () => markSeen(item, marker);
      for (const link of card.querySelectorAll('a')) {
        link.onclick = visited;
        link.onauxclick = event => { if (event.button === 1) visited(); };
      }
      if (!poster && src && !navigator.connection?.saveData) area.prepend(thumbnail(src));
      const artist = item.artist && profiles.get(searchText(item.artist.trim()));
      if (artist) {
        const link = document.createElement('button');
        link.className = 'block max-w-full truncate text-xs text-accent-hover hover:underline';
        link.textContent = 'Fiche · ' + artist.name;
        link.onclick = () => switchPage(artist.key+'-detail', String(artist.id ?? artist.name));
        card.querySelector('details').after(link);
      }
      const button = card.querySelector('[data-play]');
      if (button) {
        cinema.bindQueue(card.querySelector('[data-enqueue]'), item, url, original || src, visited);
        card.querySelector('[data-cinema]').onclick = () => {
          if (document.documentElement.classList.contains('gx-discreet')) {
            toast.info('Désactivez le mode discret pour ouvrir le lecteur.');
            return;
          }
          stop();
          cinema(item, url, original || src, visited);
        };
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
      const watch = card.querySelector('[data-watch]');
      watch.onclick = () => toggleWatch(item, watch);
      const remove = card.querySelector('[data-delete]');
      if (remove) {
        card.querySelector('[data-edit]').onclick = () => edit(item);
        remove.onclick = async () => {
          if (!confirm('Supprimer cette vidéo du catalogue pour tout le monde ?')) return;
          remove.disabled = true;
          try {
            const { data, error } = await supabase.from('videos').delete().eq('id',item.id).select('id').single();
            if (error || !data) throw error;
            if (selectedId === item.id) resetFilters();
            if (editing?.id === item.id) form.classList.add('hidden');
            await load();
          } catch { toast.error('Suppression impossible.'); }
          finally { remove.disabled = false; }
        };
      }
      next.set(item, card);
    }
    cards = next;
    updateGrid(list, cards.values());
    list.querySelectorAll('.gx-poster:not([src])').forEach(el => posters.observe(el));
  }

  form.oninput = e => e.target.setCustomValidity('');
  form.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled) return;
    if (!viewer) return login();
    const account = viewer;
    const values = Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, v.trim()]));
    for (const field of form.querySelectorAll('[name]')) {
      if (field.required && !values[field.name]) field.setCustomValidity('Ce champ est obligatoire.');
      if (field.type === 'url' && field.value && !webUrl(field.value)) field.setCustomValidity('Utilisez une adresse HTTP ou HTTPS.');
      if (!field.reportValidity()) return;
    }
    if (items.some(x => canonicalUrl(x.url) === canonicalUrl(values.url) && x.id !== editing?.id)) {
      toast.info('Cette vidéo est déjà enregistrée.');
      return;
    }
    const { titleText, ...row } = values;
    row.title = titleText;
    row.url = webUrl(row.url);
    row.rating = row.rating ? Number(row.rating) : null;
    const label = submit.textContent;
    submit.disabled = true;
    submit.textContent = 'Enregistrement…';
    try {
      const table = supabase.from('videos');
      const query = editing ? table.update(row).eq('id',editing.id) : table.insert(legacyCatalog ? row : {...row,catalog});
      const { data, error } = await query.select('id').single();
      if (account !== viewer) return;
      if (error || !data) throw error;
      if (importing?.later) {
        const result = await supabase.from('video_watchlist').insert({video_id:data.id});
        if (result.error) toast.error('Vidéo publiée, mais liste privée non mise à jour.');
      }
      if (account !== viewer) return;
      resetFilters();
      form.classList.add('hidden');
      toast.success(editing ? 'Vidéo modifiée.' : 'Vidéo publiée.');
      await load();
    } catch (error) {
      toast.error(error?.code === '23505' ? 'Ce lien est déjà publié.' : 'Enregistrement impossible. Vérifiez la connexion et les droits.');
    } finally {
      submit.disabled = false;
      submit.textContent = label;
    }
  };
  page.querySelector('[data-add]').onclick = () => edit(null);
  page.querySelector('[data-cancel]').onclick = () => form.classList.add('hidden');
  auto.onchange = stop;
  const change = () => { selectedId = null; render(); };
  length.onchange = later.onchange = search.oninput = change;
  function resetFilters() {
    selectedId = null;
    search.value = length.value = '';
    later.checked = false;
  }
  page.querySelector('[data-reset]').onclick = () => { resetFilters(); render(); };
  document.addEventListener('visibilitychange', stop);
  document.addEventListener('gx:navigate', stop);
  document.getElementById('gx-discreet').addEventListener('click', () => {
    stop();
    if (!page.classList.contains('hidden')) render();
  });
  onAuthChange(user => {
    const id = user?.id ?? null;
    if (id === viewer) return;
    cinema.reset();
    viewer = id;
    try { seen = new Set(JSON.parse(localStorage.getItem(seenKey()) || '[]')); }
    catch { seen = new Set(); }
    request++;
    stop();
    items = [];
    editing = importing = null;
    cards.clear();
    list.replaceChildren();
    legacy.hidden = true;
    legacy.querySelector('div').replaceChildren();
    form.reset();
    form.classList.add('hidden');
    search.value = '';
    later.checked = false;
    if (!opening && !page.classList.contains('hidden')) setTimeout(() => {
      if (viewer === id && !page.classList.contains('hidden')) {
        load();
        if (viewer && history.state?.item === 'add' && form.classList.contains('hidden')) edit(null);
      }
    }, 0);
  });
  registerPage(route, async action => {
    opening = true;
    await initAuth();
    opening = false;
    if (page.classList.contains('hidden') || history.state?.item !== action) return;
    if (action && action !== 'add') {
      resetFilters();
      selectedId = action;
    } else if (selectedId) resetFilters();
    if (action === 'add') edit(null);
    else form.classList.add('hidden');
    await load();
  });
  return { load, refreshArtists() {
    if (!page.classList.contains('hidden')) {
      cards.clear();
      render();
      form.querySelector('datalist').replaceChildren(...artists().map(item => new Option(item.name, item.name)));
    }
  } };
}
