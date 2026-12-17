import { supabase } from '../services/supabaseClient.js';
import { getUsername } from '../utils/auth.js';
import { registerPage } from '../utils/router.js';

export function initNotifications({ section, entries, open, ready, refresh }) {
  const nav = document.querySelector('[data-nav="notifications"]');
  section.insertAdjacentHTML('beforeend', `
    <div class="flex flex-wrap items-center justify-between gap-3">
      <p class="text-sm text-muted" role="status"></p>
      <button type="button" class="gx-btn gx-btn-ghost">Tout marquer comme lu</button>
    </div>
    <div data-feed class="space-y-2"></div>
    <p class="text-xs text-muted">Les 50 dernières notifications sont conservées. Les changements sont détectés au chargement des données.</p>`);
  const status = section.querySelector('[role=status]');
  const all = section.querySelector('button');
  const feed = section.querySelector('[data-feed]');
  let storageKey, state, temporary;

  let session;
  const messageId = m => JSON.stringify([m.key,m.time,m.label]);

  function merge(remote, local) {
    const messages = new Map();
    for (const msg of [...remote.messages,...local.messages]) {
      const id = messageId(msg);
      if (!messages.get(id)?.read) messages.set(id,msg);
    }
    const newest = (remote.updated || 0) >= (local.updated || 0) ? remote : local;
    return { ...newest, since:Math.min(remote.since,local.since),
      messages:[...messages.values()].sort((a,b)=>b.time-a.time).slice(0,50) };
  }

  async function pull(ctx) {
    const {data,error} = await supabase.from('gx_inbox').select('revision,payload').eq('owner',ctx.id).maybeSingle();
    if (session !== ctx) return;
    ctx.online = !error;
    if (error) return;
    ctx.revision = data?.revision || 0;
    // La fusion peut réutiliser les objets du serveur. Garder une copie pour détecter les lectures.
    ctx.snapshot = structuredClone(data?.payload);
    if (data?.payload?.counts && Array.isArray(data.payload.messages)) {
      state = merge(data.payload,state);
      persist();
    }
  }

  async function push(ctx) {
    if (session !== ctx || !ctx.online) return;
    for (let attempt=0;attempt<2;attempt++) {
      const revision = ctx.revision + 1;
      const table = supabase.from('gx_inbox');
      const payload = structuredClone(state);
      if (ctx.snapshot && JSON.stringify(payload.messages) === JSON.stringify(ctx.snapshot.messages) &&
          JSON.stringify(payload.counts) === JSON.stringify(ctx.snapshot.counts) &&
          JSON.stringify(payload.latest) === JSON.stringify(ctx.snapshot.latest)) return;
      const query = ctx.revision
        ? table.update({revision,payload}).eq('owner',ctx.id).eq('revision',ctx.revision)
        : table.insert({owner:ctx.id,revision,payload});
      const {data,error} = await query.select('revision').maybeSingle();
      if (session !== ctx) return;
      if (data && !error) {
        ctx.snapshot = payload;
        ctx.revision = revision;
        return;
      }
      if (error && error.code !== '23505') break;
      await pull(ctx);
      if (!ctx.online || session !== ctx) return;
    }
    ctx.online = false;
    render();
  }

  function account(id) {
    session = {id, pending:Promise.resolve(), online:false};
    storageKey = id ? 'gx:notifications:v1:' + id : null;
    nav.classList.toggle('hidden', !id);
    temporary = false;
    state = { since: Date.now(), counts: {}, messages: [] };
    if (id) {
      try {
        const saved = JSON.parse(localStorage.getItem(storageKey));
        if (saved?.counts && Array.isArray(saved.messages) && Number.isFinite(saved.since)) state = saved;
      } catch { temporary = true; }
    }
    render();
  }

  function save() {
    persist();
    const ctx = session;
    ctx.pending = ctx.pending.then(() => push(ctx));
  }

  function persist() {
    try { localStorage.setItem(storageKey, JSON.stringify(state)); }
    catch { temporary = true; }
    render();
  }

  async function update(stats) {
    const ctx = session;
    if (!ctx?.id) return;
    ctx.pending = ctx.pending.then(() => pull(ctx));
    await ctx.pending;
    if (session !== ctx) return;
    const name = getUsername();
    if (!storageKey || !name) return;
    const now = Date.now();
    const fresh = [];
    const latest = { ...state.latest };
    for (const {key,item,entity} of entries()) {
      if (item.created_by !== name) {
        const time = Date.parse(item.created_at);
        const since = state.latest?.[entity.key] ?? state.since;
        if (time > since && time <= now) {
          fresh.push({key,time,label:'Nouvelle fiche'});
          latest[entity.key] = Math.max(latest[entity.key] || 0, time);
        }
        continue;
      }
      const row = stats.get(key);
      const votes = Math.max(0, (row?.votes || 0) - (row?.mine != null ? 1 : 0));
      const favorites = row?.favorites || 0;
      const previous = state.counts[key];
      if (previous) {
        const changes = [];
        if (votes > previous.votes) changes.push('Votes +' + (votes - previous.votes));
        if (favorites > previous.favorites) changes.push('Favoris +' + (favorites - previous.favorites));
        if (changes.length) fresh.push({key,time:now,label:changes.join(' · ')});
      }
      state.counts[key] = {votes,favorites};
    }
    state.updated = now;
    state.latest = latest;
    state.messages = fresh.sort((a,b) => b.time - a.time).concat(state.messages).slice(0,50);
    save();
  }

  function render() {
    const unread = state.messages.filter(m => !m.read).length;
    nav.querySelector('[data-dot]').hidden = !unread;
    nav.title = unread ? 'Notifications (' + unread + (unread === 1 ? ' non lue)' : ' non lues)') : 'Notifications';
    nav.setAttribute('aria-label', nav.title);
    feed.replaceChildren();
    all.disabled = !unread;
    all.hidden = !storageKey;
    section.lastElementChild.textContent = session.online
      ? 'Synchronisation avec le compte · 50 dernières notifications au chargement des données.'
      : 'Mode local · 50 dernières notifications sur cet appareil.';
    if (!storageKey) {
      status.textContent = 'Connecte-toi pour consulter tes notifications.';
      return;
    }
    if (section.classList.contains('hidden')) return;
    status.textContent = (unread ? unread + (unread === 1 ? ' non lue' : ' non lues') : 'Tu es à jour.') +
      (temporary ? ' Stockage indisponible sur ce navigateur.' : '');
    if (!state.messages.length) {
      feed.textContent = 'Les nouvelles fiches et les réactions à tes contributions apparaîtront ici.';
      return;
    }
    const lookup = new Map(entries().map(e => [e.key,e]));
    for (const message of state.messages) {
      const entry = lookup.get(message.key);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'gx-panel w-full p-4 text-left transition-colors hover:border-[#E11D48]/60 focus-visible:border-[#E11D48]/60';
      button.innerHTML = '<span class="block text-xs"></span><span class="block break-words font-medium"></span>';
      const label = button.firstElementChild;
      label.className += message.read ? ' text-muted' : ' text-[#F43F5E]';
      label.textContent = (message.read ? '' : '● ') + message.label + ' · ' + new Date(message.time).toLocaleString('fr-FR');
      button.lastElementChild.textContent = entry ? entry.item.name + ' · ' + entry.entity.label : 'Fiche indisponible';
      button.onclick = () => {
        message.read = true;
        save();
        if (entry) open(entry.entity,entry.item);
      };
      feed.append(button);
    }
  }

  all.onclick = () => {
    for (const message of state.messages) message.read = true;
    save();
  };
  registerPage('notifications', async () => {
    status.textContent = 'Chargement…';
    await ready();
    if (storageKey) await refresh();
    render();
  });
  return {account,update};
}
