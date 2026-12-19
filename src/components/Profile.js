import { supabase } from '../services/supabaseClient.js';
import { cardEntries } from '../utils/boosters.js';
import { getCurrentUser, getUsername, onAuthChange, setAvatar } from '../utils/auth.js';
import { library } from '../utils/library.js';
import { registerPage } from '../utils/router.js';
import { escapeHtml } from '../utils/dom.js';
import { icon } from '../utils/icons.js';
import { toast } from './Toast.js';

const avatars = { initial: 'Initiale', crown: 'Couronne', sparkles: 'Éclats', heart: 'Cœur', compass: 'Boussole', moon: 'Lune' };

function imageUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

export function avatarHtml(user, size = 'h-4 w-4') {
  const src = imageUrl(user.avatar);
  if (src) return `<img alt="" referrerpolicy="no-referrer" class="block h-full min-h-0 w-full min-w-0 rounded-full object-cover" src="${escapeHtml(src)}">`;
  if (user.avatar !== 'initial' && Object.hasOwn(avatars, user.avatar)) return icon(user.avatar, size);
  return escapeHtml((user.name || getUsername()).slice(0, 1).toUpperCase());
}

export function initProfile({ entries, ready, login, open }) {
  const page = document.createElement('section');
  page.className = 'page hidden mx-auto max-w-4xl space-y-6';
  page.id = 'page-profile';
  document.getElementById('app-main').append(page);

  let options;
  let owner;
  let saved = new Set();
  let syncing = false;
  const cacheKey = () => 'gx-badges:' + owner;

  function contributionsList(name) {
    const box = document.createElement('section');
    box.className = 'gx-panel divide-y divide-white/[0.06] overflow-hidden';
    const rows = entries().filter(e => e.item.created_by === name);
    box.innerHTML = `<h2 class="p-4 font-semibold">Contributions · ${rows.length}</h2>`;
    for (const {entity,item} of rows) {
      const button = document.createElement('button');
      button.className = 'flex w-full items-center justify-between gap-3 p-4 text-left text-sm hover:bg-accent/10';
      button.innerHTML = `<span class="truncate">${escapeHtml(item.name)}</span><span class="text-xs text-muted">${escapeHtml(entity.label)}</span>`;
      button.onclick = () => open(entity,item);
      box.append(button);
    }
    page.append(box);
  }

  async function saveOptions(visible = null) {
    if (!options || syncing) return;
    const id = owner;
    syncing = true;
    try {
      const { data, error } = await supabase.rpc('gx_save_options', { p_visible:visible, p_badges:[...saved] });
      if (id !== owner) return;
      if (error || !data) throw error;
      options = data;
      if (visible !== null) toast.success(data.visible ? 'Profil public activé.' : 'Profil privé.');
    } catch {
      if (owner !== id) return;
      options = null;
      toast.error('Synchronisation du profil indisponible. Les badges restent sur cet appareil.');
    } finally {
      if (id === owner) {
        syncing = false;
        render();
      }
    }
  }

  async function showcase(name = null) {
    const root = document.createElement('section');
    root.className = 'gx-panel space-y-4 p-5';
    root.hidden = true;
    page.firstElementChild.after(root);
    try {
      const {data,error} = await supabase.rpc('gx_showcase',{p_name:name});
      if (error) throw error;
      if (!root.isConnected || (!data?.length && name)) return;
      root.innerHTML = `<div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="font-semibold">Vitrine GoonMaster</h2>
        ${name ? '' : '<button data-page="goonmaster" class="gx-btn gx-btn-ghost">Choisir mes cartes</button>'}
      </div><div class="gm-grid gm-showcase"></div>`;
      const grid = root.lastElementChild;
      if (data.length) {
        const [{renderAlbum,colors}] = await Promise.all([
          import('./GoonMaster.js'),import('./boosters.css')
        ]);
        const catalog = await cardEntries(entries());
        if (!root.isConnected) return;
        const all = new Map(catalog.map(c=>[c.key,c]));
        renderAlbum(grid,data.map(c=>({...c,copies:1})),all,[],colors,
          c=>open(c.entity,c.original || c.item),{showcase:true});
      }
      if (!grid.children.length) {
        if (name) return;
        grid.className = 'text-sm text-muted';
        grid.textContent = 'Sélectionne jusqu’à cinq cartes dans ta collection. Elles apparaîtront ici dans l’ordre choisi.';
      }
      root.hidden = false;
    } catch (error) {
      if (name || !root.isConnected) return;
      root.textContent = error?.code === 'PGRST202'
        ? 'Vitrine GoonMaster indisponible. La mise à jour des boosters sur Supabase est nécessaire.'
        : 'Vitrine GoonMaster indisponible. Réessaie dans un instant.';
      root.setAttribute('role','status');
      root.hidden = false;
    }
  }

  function render() {
    if (page.classList.contains('hidden') || history.state?.item) return;
    const user = getCurrentUser();
    if (!user) {
      page.innerHTML = '<div class="gx-panel space-y-4 p-6"><h1 class="text-xl font-semibold">Mon profil</h1><p class="text-sm text-muted">Connectez-vous pour retrouver votre profil et vos badges.</p><button class="gx-btn gx-btn-primary">Se connecter</button></div>';
      page.querySelector('button').onclick = login;
      return;
    }
    const username = getUsername();
    const contributions = entries().filter(e => e.item.created_by === username).length;
    const { favorites, recent, collections } = library();
    const joined = new Date(user.joined);
    const validDate = !Number.isNaN(joined.getTime());
    const months = validDate ? Math.max(0, (new Date().getFullYear() - joined.getFullYear()) * 12 +
      new Date().getMonth() - joined.getMonth() - Number(new Date().getDate() < joined.getDate())) : 0;
    const badges = [
      ['sparkles', 'Nouveau venu', 'Compte créé', 1, 1],
      ['compass', 'Explorateur', 'Fiches distinctes dans l’historique', recent.length, 50],
      ['heart', 'Collectionneur', 'Favoris', favorites.length, 25],
      ['pencil', 'Contributeur', 'Contributions', contributions, 10],
      ['layers', 'Archiviste', 'Contributions', contributions, 50],
      ['crown', 'Vétéran', 'Mois d’ancienneté', months, 6],
    ];
    for (const [symbol,,,value,goal] of badges) if (value >= goal) saved.add(symbol);
    try { localStorage.setItem(cacheKey(), JSON.stringify([...saved])); } catch { /* Hors stockage */ }
    if (options && [...saved].some(id => !options.badges.includes(id))) saveOptions();
    const liked = new Set(favorites);
    const visits = new Set(recent);
    const breakdown = new Map();
    const monthly = Array(6).fill(0);
    const today = new Date();
    for (const {key,entity,item} of entries()) {
      if (!breakdown.has(entity.label)) breakdown.set(entity.label, [0,0,0]);
      const row = breakdown.get(entity.label);
      if (liked.has(key)) row[0]++;
      if (visits.has(key)) row[1]++;
      if (item.created_by === username) {
        row[2]++;
        const added = new Date(item.created_at);
        const ago = 12*(today.getFullYear()-added.getFullYear()) + today.getMonth()-added.getMonth();
        if (ago >= 0 && ago < 6) monthly[5-ago]++;
      }
    }
    const earned = badges.filter(([symbol]) => saved.has(symbol)).length;
    page.innerHTML = `
      <div class="gx-panel space-y-5 p-5 sm:p-7">
        <div class="flex items-center gap-4">
          <button type="button" class="relative h-16 w-16 shrink-0 rounded-full" data-edit-avatar aria-haspopup="dialog" aria-label="Modifier ma photo de profil" title="Modifier ma photo de profil">
            <span class="flex h-full w-full items-center justify-center overflow-hidden rounded-full border border-accent/40 bg-accent/10 text-2xl text-accent-hover">${avatarHtml(user, 'h-8 w-8')}</span>
            <span class="absolute bottom-0 right-0 grid h-6 w-6 place-items-center rounded-full border-2 border-surface bg-accent text-white">${icon('pencil','h-3 w-3')}</span>
          </button>
          <div class="min-w-0"><p class="gx-eyebrow">Mon profil</p>
            <h1 class="my-1 break-words text-2xl font-semibold">${escapeHtml(username)}</h1>
            <p class="text-xs text-muted">${validDate ? 'Membre depuis le ' + joined.toLocaleDateString('fr-FR') : 'Compte connecté'}</p>
          </div>
        </div>
        <div class="space-y-2 rounded-xl border border-line bg-night p-4">
          <label class="flex items-center gap-3 text-sm font-medium">
            <input data-public type="checkbox" class="h-4 w-4 accent-accent" ${options?.visible ? 'checked' : ''} ${!options || syncing ? 'disabled' : ''}> Profil public
          </label>
          <p class="text-xs leading-relaxed text-muted">${options ? 'Le profil public affiche votre pseudo, votre avatar, votre vitrine et vos contributions. Le reste de la collection, les badges et statistiques restent privés.' : 'Options de visibilité indisponibles. Vérifiez la connexion et la migration du profil.'}</p>
          ${options?.visible ? '<button data-copy class="gx-btn gx-btn-ghost">Copier le lien public</button>' : ''}
        </div>
        <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
          ${[[contributions,'Contributions'],[favorites.length,'Favoris'],[collections.length,'Collections'],[recent.length,'Historique']].map(([value,label]) =>
            `<div class="rounded-xl border border-line bg-night p-3"><strong class="text-xl tabular-nums">${value}</strong><p class="text-xs text-muted">${label}</p></div>`).join('')}
        </div>
        <p class="text-xs leading-relaxed text-muted">Vos contributions correspondent aux fiches attribuées à votre pseudo. L’historique reste sur cet appareil.</p>
      </div>
      <div class="gx-panel space-y-4 p-5">
        <h2 class="font-semibold">Niveau ${earned + 1} · ${earned === badges.length ? 'Tous les badges obtenus' : 'Un niveau par badge obtenu'}</h2>
        <p class="gx-eyebrow">Contributions des six derniers mois</p>
        <div class="grid grid-cols-6 gap-2 text-center text-xs">
          ${monthly.map((n,i) => `<div class="flex flex-col justify-end gap-1">${n}
            <div class="rounded bg-accent" style="height:${Math.max(2,60*n/Math.max(1,...monthly))}px"></div>
            ${new Date(today.getFullYear(),today.getMonth()+i-5,1).toLocaleDateString('fr-FR',{month:'short'})}</div>`).join('')}
        </div>
        <div class="grid grid-cols-[2fr_1fr_1fr_1fr] gap-2 text-right text-xs">
          <span></span><span>Favoris</span><span>Visites¹</span><span>Ajouts</span>
          ${[...breakdown].sort((a,b)=>b[1][0]-a[1][0]).map(([label,row]) => `<span class="text-left break-all">${escapeHtml(label)}</span>${row.map(n=>`<span>${n}</span>`).join('')}`).join('')}
        </div>
        <p class="text-xs text-muted">¹ Fiches distinctes dans l’historique de cet appareil.</p>
      </div>
      <h2 class="text-lg font-semibold">Badges <span class="text-sm text-accent-hover">${earned} / ${badges.length}</span></h2>
      <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        ${badges.map(([symbol,name,description,value,goal]) => `
          <div class="gx-panel space-y-3 p-4">
            <div class="flex items-center gap-3 ${saved.has(symbol) ? 'text-accent-hover' : 'text-muted'}">${icon(symbol,'h-5 w-5')}<strong>${name}</strong></div>
            <p class="text-xs text-muted">${description} · ${saved.has(symbol) ? 'Obtenu' : value + ' / ' + goal}</p>
            <div class="h-1 overflow-hidden rounded bg-white/10"><div class="h-full bg-accent" style="width:${saved.has(symbol) ? 100 : Math.min(100,100*value/goal)}%"></div></div>
          </div>`).join('')}
      </div>
      <button data-page="settings" class="gx-btn gx-btn-ghost">${icon('sliders')} Préférences d’affichage</button>`;
    contributionsList(username);
    showcase();
    page.querySelector('[data-public]').onchange = e => {
      e.target.disabled = true;
      saveOptions(e.target.checked);
    };
    page.querySelector('[data-copy]')?.addEventListener('click', async () => {
      const url = new URL(location.pathname, location.origin);
      url.hash = 'profile/' + encodeURIComponent(username);
      try { await navigator.clipboard.writeText(url.href); toast.success('Lien copié.'); }
      catch { prompt('Lien public', url.href); }
    });
    page.querySelector('[data-edit-avatar]').onclick = () => editAvatar(user);
  }

  const picker = document.createElement('dialog');
  picker.className = 'gx-panel m-auto w-[92vw] max-w-md space-y-5 p-5 text-fg backdrop:bg-black/75 backdrop:backdrop-blur-sm';
  picker.setAttribute('aria-labelledby', 'gx-picture-title');
  document.body.append(picker);
  document.addEventListener('gx:navigate', () => picker.close());

  function editAvatar(user) {
    picker.innerHTML = `
      <div class="flex items-center justify-between gap-3">
        <h2 id="gx-picture-title" class="text-lg font-semibold">Photo de profil</h2>
        <form method="dialog"><button class="gx-btn gx-btn-ghost" aria-label="Fermer">×</button></form>
      </div>
        <div class="flex flex-wrap gap-2" role="group" aria-label="Choisir mon avatar">
          ${Object.entries(avatars).map(([id, label]) => `<button data-avatar="${id}" title="${label}" aria-label="${label}" aria-pressed="${id === (user.avatar || 'initial')}" class="gx-btn gx-btn-ghost h-11 w-11 !p-0 aria-pressed:border-accent aria-pressed:text-accent-hover">${avatarHtml({avatar:id})}</button>`).join('')}
        </div>
        <form class="flex flex-wrap gap-2" data-picture>
          <label for="gx-picture-url" class="w-full text-sm text-muted">Ou utiliser une image en ligne</label>
          <input id="gx-picture-url" required type="url" aria-label="Adresse HTTPS de l’avatar" placeholder="https://…/avatar.jpg" class="gx-input min-w-0 flex-auto sm:!w-auto" maxlength="1500" value="${escapeHtml(imageUrl(user.avatar))}">
          <button class="gx-btn gx-btn-primary">Utiliser cette image</button>
        </form>
      <p role="alert" class="text-sm text-accent-hover empty:hidden"></p>`;
    const form = picker.querySelector('[data-picture]');
    const error = picker.querySelector('[role=alert]');
    const controls = picker.querySelectorAll('[data-avatar], [data-picture] button, input');
    async function save(value, checkImage = false) {
      error.textContent = '';
      controls.forEach(el => { el.disabled = true; });
      try {
        if (checkImage) {
          const image = new Image();
          image.referrerPolicy = 'no-referrer';
          image.src = value;
          await image.decode();
        }
        if (!picker.open || !form.isConnected || getCurrentUser()?.id !== user.id) return;
        await setAvatar(value);
        if (form.isConnected) picker.close();
      } catch {
        error.textContent = 'Impossible d’enregistrer la photo. Vérifiez l’image et réessayez.';
      } finally {
        controls.forEach(el => { el.disabled = false; });
      }
    }
    form.onsubmit = e => {
      e.preventDefault();
      const src = imageUrl(form.querySelector('input').value);
      if (!src) error.textContent = 'Utilisez une adresse HTTPS valide.';
      else save(src, true);
    };
    picker.querySelectorAll('[data-avatar]').forEach(button => {
      button.onclick = () => button.getAttribute('aria-pressed') === 'true' ? picker.close() : save(button.dataset.avatar);
    });
    picker.showModal();
  }
  registerPage('profile', async name => {
    const token = history.state.key;
    page.innerHTML = '<p class="text-sm text-muted">Chargement du profil…</p>';
    await ready();
    if (token !== history.state.key) return;
    if (!name) return render();
    const { data, error } = await supabase.rpc('gx_public_profile', { p_name:name });
    if (token !== history.state.key) return;
    if (!data || error) {
      page.textContent = 'Profil privé ou indisponible.';
      return;
    }
    page.innerHTML = `<div class="gx-panel flex items-center gap-4 p-5"><div class="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-accent/10 text-accent-hover">${avatarHtml(data, 'h-8 w-8')}</div><h1 class="break-all text-xl font-semibold">${escapeHtml(data.name)}</h1></div>`;
    contributionsList(data.name);
    showcase(data.name);
  });

  function milestones() {
    if (!owner || owner !== library().userId) return;
    const before = saved.size;
    if (library().favorites.length >= 25) saved.add('heart');
    if (library().recent.length >= 50) saved.add('compass');
    if (saved.size !== before) {
      try { localStorage.setItem(cacheKey(), JSON.stringify([...saved])); } catch { /* Mémoire */ }
      saveOptions();
      toast.success('Nouveau badge obtenu !');
    }
  }
  onAuthChange(user => {
    if (owner === user?.id) return render();
    picker.close();
    owner = user?.id;
    syncing = false;
    options = null;
    saved = new Set();
    if (!user) return render();
    try { saved = new Set(JSON.parse(localStorage.getItem(cacheKey()) || '[]')); } catch { /* Cache absent */ }
    render();
    setTimeout(async () => {
      if (owner !== user.id) return;
      const {data,error} = await supabase.from('gx_profile_options').select('visible,badges').eq('user_id',user.id).maybeSingle();
      if (owner !== user.id || error) return;
      options = data || {visible:false,badges:[]};
      for (const badge of options.badges || []) saved.add(badge);
      milestones();
      render();
    }, 0);
  });
  document.addEventListener('gx:visit', milestones);
  document.addEventListener('gx:library', () => { milestones(); render(); });
}
