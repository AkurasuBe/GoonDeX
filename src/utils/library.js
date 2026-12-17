import { supabase } from '../services/supabaseClient.js';
import { onAuthChange } from './auth.js';
import { icon } from './icons.js';
import { toast } from '../components/Toast.js';

export const keyFor = (entity, item) => entity.key + ':' + (item.id ?? item.name);
export const library = () => state;
let state;

function read(user) {
  const key = 'goondex:library:' + (user?.id || 'guest');
  let saved;
  try { saved = JSON.parse(localStorage.getItem(key)); } catch { /* Stockage privé indisponible. */ }
  return {
    key, userId: user?.id, favorites: [], collections: [], recent: [], paused: false,
    revision: 0, dirty: false, ...saved, connected: false, busy: false, changes: 0,
  };
}

function save() {
  const { favorites, collections, recent, paused, revision, dirty } = state;
  try {
    localStorage.setItem(state.key, JSON.stringify({ favorites, collections, recent, paused, revision, dirty }));
  } catch {
    toast.error('Stockage indisponible. Changements conservés uniquement dans cet onglet.');
  }
}

function notify() {
  const favorites = new Set(state.favorites);
  for (const button of document.querySelectorAll('[data-favorite]')) {
    if ((button.getAttribute('aria-pressed') === 'true') !== favorites.has(button.dataset.favorite)) updateButton(button);
  }
  document.dispatchEvent(new Event('gx:library'));
}

export function initLibrary() {
  onAuthChange(user => {
    if (state && state.userId === user?.id) return;
    state = read(user);
    notify();
    if (user) syncLibrary();
  });
}

export async function syncLibrary() {
  const local = state;
  if (!local.userId || local.busy) return;
  local.busy = true;
  try {
    const table = () => supabase.from('user_libraries');
    if (!local.connected) {
      const { data, error } = await table().select('favorites,collections,revision')
        .eq('user_id', local.userId).maybeSingle();
      if (state !== local) return;
      if (error) throw error;
      if (!local.dirty) {
        Object.assign(local, data || { favorites: [], collections: [], revision: 0 });
      } else if (local.revision !== (data?.revision || 0)) {
        throw new Error('conflict');
      }
      local.connected = true;
      local.conflict = false;
    }
    while (local.dirty && state === local) {
      const { favorites, collections, revision, changes } = local;
      const row = { favorites, collections, revision: revision + 1 };
      const query = revision
        ? table().update(row).eq('user_id', local.userId).eq('revision', revision)
        : table().insert({ ...row, user_id: local.userId });
      const { data, error } = await query.select('revision').maybeSingle();
      if (state !== local) return;
      if (error || !data) {
        local.dirty = true;
        throw error || new Error('conflict');
      }
      local.revision = data.revision;
      local.dirty = changes !== local.changes;
      save();
    }
  } catch (error) {
    local.connected = false;
    if (state === local && (error.message === 'conflict' || error.code === '23505')) {
      local.conflict = true;
    }
  } finally {
    local.busy = false;
    if (state === local) {
      save();
      notify();
    }
  }
}

export function changeLibrary(change, remote = false) {
  change(state);
  if (remote) {
    state.changes++;
    state.dirty = true;
  }
  save();
  notify();
  if (remote && state.connected) syncLibrary();
}

export function recordVisit(key) {
  if (state.paused || state.recent[0] === key) return;
  // Les listes sont recalculées à leur réouverture, sans reconstruire la fiche active.
  state.recent = [key, ...state.recent.filter(x => x !== key)].slice(0, 100);
  save();
  document.dispatchEvent(new Event('gx:visit'));
}

function updateButton(button) {
  const active = state.favorites.includes(button.dataset.favorite);
  button.setAttribute('aria-pressed', String(active));
  button.title = active ? 'Retirer des favoris' : 'Ajouter aux favoris';
  button.setAttribute('aria-label', button.title);
}

export function favoriteButton(key, floating = false) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.favorite = key;
  button.className = 'gx-favorite gx-btn gx-btn-ghost h-11 w-11 !p-0 ' +
    (floating ? 'absolute bottom-2 right-2 z-10 !bg-night/90' : '');
  button.innerHTML = icon('heart', 'h-5 w-5');
  updateButton(button);
  button.onclick = () => changeLibrary(s => {
    s.favorites = s.favorites.includes(key) ? s.favorites.filter(x => x !== key) : [key, ...s.favorites];
  }, true);
  return button;
}
