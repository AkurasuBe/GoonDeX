import { supabase } from '../services/supabaseClient.js';
import { getCurrentUser, getUsername, onAuthChange } from '../utils/auth.js';
import { registerPage, switchPage } from '../utils/router.js';
import { toast } from './Toast.js';

function button(label, action) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'gx-btn gx-btn-ghost';
  b.textContent = label;
  b.onclick = action;
  return b;
}

async function copy(id) {
  const url = new URL(location.href);
  url.hash = 'shared/' + id;
  try { await navigator.clipboard.writeText(url.href); toast.success('Lien copié.'); }
  catch { prompt('Lien public', url.href); }
}

export function shareButton(collection) {
  return button('Partager', async e => {
    if (!confirm('Publier une copie de « ' + collection.name + ' » accessible à toute personne ayant le lien ? Si un lien existe déjà, son contenu sera remplacé.')) return;
    const b = e.currentTarget;
    const user = getCurrentUser();
    if (!user) return toast.info('Connecte-toi pour partager une collection.');
    b.disabled = true;
    const {data,error} = await supabase.from('gx_shares').upsert({
      owner:user.id, name:collection.name, items:collection.keys
    }, {onConflict:'owner,name'}).select('id').single();
    b.disabled = false;
    if (getCurrentUser()?.id !== user.id) return;
    if (error) return toast.error('Partage impossible. Vérifie la connexion et social.sql.');
    copy(data.id);
  });
}

export function initSocial({page, entries, resolve, card, ready}) {
  const shared = page('shared','Collection partagée');
  const social = page('social','Abonnements et partages');
  const compare = page('compare','Comparateur');
  const nav = document.querySelector('[data-nav=social]');
  let follows = new Set();
  let selected = [];
  let owner;
  let loading;
  const grid = p => p.querySelector('[data-grid]');
  const status = p => p.querySelector('[data-status]');
  const actions = p => p.querySelector('[data-actions]');
  function cards(p, rows) {
    const target = grid(p);
    target.replaceChildren();
    let offset = 0;
    const more = button('Afficher la suite', append);
    function append() {
      more.remove();
      target.append(...rows.slice(offset,offset+24).map(card));
      offset += 24;
      if (offset < rows.length) target.append(more);
    }
    append();
  }
  async function load(id) {
    const {data,error} = await supabase.from('gx_following').select('author').eq('owner',id);
    if (owner !== id || error || !Array.isArray(data)) return false;
    follows = new Set(data.map(row => row.author));
    refreshButtons();
    return true;
  }
  function refreshButtons() {
    for (const b of document.querySelectorAll('[data-follow]')) {
      b.hidden = !owner || b.dataset.follow === getUsername();
      b.textContent = (follows.has(b.dataset.follow) ? 'Ne plus suivre ' : 'Suivre ') + b.dataset.follow;
    }
  }
  onAuthChange(user => {
    const id = user?.id || null;
    if (id === owner) return;
    owner = id;
    selected = [];
    follows.clear();
    nav.classList.toggle('hidden',!id);
    for (const p of [social,compare]) {
      actions(p).replaceChildren();
      grid(p).replaceChildren();
      status(p).textContent = 'Connecte-toi pour accéder à tes abonnements.';
    }
    refreshButtons();
    loading = id ? load(id) : null;
  });
  function follow(author) {
    const b = button('',async () => {
      const id = owner;
      if (!id) return;
      b.disabled = true;
      await loading;
      if (id !== owner) { b.disabled = false; return; }
      const remove = follows.has(author);
      const table = supabase.from('gx_following');
      const {error} = await (remove ? table.delete().eq('owner',id).eq('author',author) : table.insert({owner:id,author}));
      b.disabled = false;
      if (owner !== id) return;
      if (error) return toast.error('Abonnement impossible. Vérifie la connexion et social.sql.');
      if (remove) follows.delete(author);
      else follows.add(author);
      refreshButtons();
      if (!social.classList.contains('hidden')) renderSocial();
    });
    b.dataset.follow = author;
    return b;
  }
  registerPage('shared', async id => {
    const token = history.state.key;
    shared.querySelector('h1').textContent = 'Collection partagée';
    grid(shared).replaceChildren();
    status(shared).textContent = 'Chargement…';
    await ready();
    const {data,error} = await supabase.rpc('gx_shared',{p_id:id});
    if (history.state.key !== token) return;
    if (error || !Array.isArray(data?.items)) {
      status(shared).textContent = 'Lien invalide, révoqué ou inaccessible.';
      return;
    }
    shared.querySelector('h1').textContent = data.name;
    const rows = resolve(data.items);
    status(shared).textContent = rows.length + ' fiche(s) disponibles';
    cards(shared, rows);
  });
  async function renderSocial() {
    const id = owner;
    const token = history.state.key;
    if (!id) return;
    actions(social).replaceChildren();
    grid(social).replaceChildren();
    status(social).textContent = 'Chargement…';
    const [ok,shares] = await Promise.all([loading, supabase.from('gx_shares').select('id,name').eq('owner',id), ready()]);
    if (owner !== id || history.state.key !== token) return;
    if (!ok || shares.error) {
      status(social).textContent = 'Synchronisation impossible. Vérifie la connexion et social.sql.';
      actions(social).append(button('Réessayer', () => { loading = load(id); renderSocial(); }));
      return;
    }
    for (const author of follows) actions(social).append(follow(author));
    refreshButtons();
    for (const share of shares.data || []) {
      const revoke = button('Révoquer',async () => {
        if (!confirm('Désactiver ce lien public ?')) return;
        const {error} = await supabase.from('gx_shares').delete().eq('id',share.id);
        if (error) toast.error('Révocation impossible.');
        else renderSocial();
      });
      actions(social).append(button('Copier · ' + share.name, () => copy(share.id)),revoke);
    }
    const rows = entries().filter(e => follows.has(e.item.created_by))
      .sort((a,b) => Date.parse(b.item.created_at) - Date.parse(a.item.created_at));
    status(social).textContent = rows.length ? 'Dernières fiches des contributeurs suivis' :
      'Pour remplir ce fil, suis un contributeur depuis une fiche. Les liens partagés se gèrent ici.';
    cards(social, rows);
  }
  registerPage('social',async () => { await ready(); return renderSocial(); });
  registerPage('compare',async () => {
    await ready();
    const rows = resolve(selected);
    grid(compare).className = 'grid grid-cols-2 gap-3';
    grid(compare).replaceChildren();
    status(compare).textContent = rows.length === 2 ? 'Comparaison des deux fiches' : 'Sélectionne deux fiches à comparer.';
    actions(compare).replaceChildren(button('Effacer', () => { selected = []; switchPage('favorites'); }));
    for (const entry of rows) {
      const wrap = document.createElement('div');
      wrap.className = 'min-w-0 space-y-3 break-words';
      const info = document.createElement('p');
      info.className = 'gx-panel p-3 text-sm';
      const {item,entity} = entry;
      info.textContent = [entity.label, (item.rating || 0) + '/5', item.images.length + ' images', ...item.tags].join(' · ');
      wrap.append(card(entry),info);
      grid(compare).append(wrap);
    }
  });
  return function decorate(container,key,author) {
    const bar = document.createElement('div');
    bar.className = 'flex flex-wrap gap-2';
    if (author) bar.append(follow(author));
    const pick = button(selected.length === 1 && selected.includes(key) ? 'Annuler la comparaison' : 'Comparer', () => {
      if (selected.length === 2) selected = [];
      if (selected.includes(key)) {
        selected = [];
        pick.textContent = 'Comparer';
        return;
      }
      selected.push(key);
      if (selected.length === 2) switchPage('compare');
      else {
        pick.textContent = 'Annuler la comparaison';
        toast.info('Sur une autre fiche, clique sur Comparer.');
      }
    });
    bar.append(pick);
    container.after(bar);
    refreshButtons();
  };
}
