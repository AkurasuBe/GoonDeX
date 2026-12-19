import { initNotifications } from './Notifications.js';
import { initAdmin } from './Admin.js';
import { supabase } from '../services/supabaseClient.js';
import { getCurrentUser, onAuthChange } from '../utils/auth.js';
import { keyFor } from '../utils/library.js';
import { registerPage, switchPage } from '../utils/router.js';
import { escapeHtml } from '../utils/dom.js';
import { icon } from '../utils/icons.js';
import { createCard } from './Card.js';
import { toast } from './Toast.js';

const reasons = { image: 'Image indisponible', link: 'Lien cassé', duplicate: 'Doublon', content: 'Contenu inapproprié', other: 'Autre problème' };
const rankings = {
  weekly: 'Cette semaine', average: 'Mieux notés', favorites: 'Favoris', recent: 'Nouveautés', authors: 'Contributeurs',
};

export function initCommunity({ entries, open, ready, login }) {
  const main = document.getElementById('app-main');
  function page(id, title) {
    const section = document.createElement('section');
    section.className = 'page hidden space-y-5';
    section.id = 'page-' + id;
    section.innerHTML = `<h1 class="text-2xl font-semibold">${title}</h1>`;
    main.append(section);
    return section;
  }
  const trends = page('trends', 'Tendances');
  const moderation = page('moderation', 'Administration');
  moderation.hidden = true;
  const staffLink = document.querySelector('[data-nav="moderation"]');
  const highlights = document.getElementById('home-trends');
  trends.insertAdjacentHTML('beforeend', `<div class="flex flex-wrap gap-2">${Object.entries(rankings).map(([id,title]) =>
    `<button data-sort="${id}" class="gx-chip-toggle">${title}</button>`).join('')}</div>
    <p class="text-sm text-muted" role="status"></p><div data-results></div>`);
  let mode = 'weekly';
  let stats = new Map();
  let moderator = false;
  function syncStaffControls() {
    document.querySelector('[data-swipe-reset]').classList.toggle('hidden', !moderator);
    document.querySelectorAll('[data-delete][data-staff]').forEach(button => { button.hidden = !moderator; });
  }
  let loaded = false;
  let expires = 0;
  let pending;
  let revision = 0;
  let viewer;
  let current;
  let homeRows = [];
  const inbox = initNotifications({ section: page('notifications', 'Notifications'), entries, open, ready, refresh });
  let reportRequest = 0;
  let roleRequest = 0;
  function applyRole(allowed) {
    moderator = allowed;
    staffLink.hidden = !allowed;
    staffLink.classList.toggle('hidden', !allowed);
    syncStaffControls();
    if (!allowed) {
      moderation.hidden = true;
      admin.hide();
      queue.replaceChildren();
    }
  }
  async function verifyModerator() {
    const id = getCurrentUser()?.id;
    const token = ++roleRequest;
    if (!id) {
      applyRole(false);
      return false;
    }
    const { data, error } = await supabase.from('gx_moderators')
      .select('user_id').eq('user_id', id).maybeSingle();
    if (getCurrentUser()?.id !== id) return false;
    const allowed = !error && data?.user_id === id;
    if (token === roleRequest) applyRole(allowed);
    if (error) throw error;
    return allowed;
  }
  const format = value => Number(value).toLocaleString('fr-FR', { maximumFractionDigits: 2 });

  function refresh(force = false) {
    if (!force && pending) return pending;
    if (!force && Date.now() < expires) return Promise.resolve();
    const version = ++revision;
    pending = (async () => {
      try {
        const { data, error } = await supabase.rpc('gx_community');
        if (version !== revision) return;
        if (error || !Array.isArray(data?.items)) throw error || new Error('Données indisponibles');
        stats = new Map(data.items.map(row => [row.key, row]));
        loaded = true;
        ready().then(() => {
          if (version === revision) inbox.update(stats);
        });
        expires = Date.now() + 60000;
      } catch {
        if (version !== revision) return;
        expires = Date.now() + 30000;
      } finally {
        if (version === revision) {
          pending = null;
          if (current?.panel.isConnected) showScore(current);
          renderTrends();
        }
      }
    })();
    return pending;
  }

  function showScore({ panel, key }) {
    const row = stats.get(key);
    const score = panel.querySelector('[data-score]');
    score.textContent = row?.votes ? `${format(row.average)} / 5 · ${row.votes} vote${row.votes > 1 ? 's' : ''}` :
      loaded ? 'Aucun vote pour le moment' : pending ? 'Chargement…' : 'Notes indisponibles';
    const stars = panel.querySelector('[data-votes]');
    stars.replaceChildren();
    panel.querySelector('[data-mine]').textContent = '';
    if (!loaded) {
      if (!pending) {
        const retry = document.createElement('button');
        retry.className = 'gx-btn gx-btn-ghost';
        retry.textContent = 'Réessayer';
        retry.onclick = () => { retry.disabled = true; refresh(true); };
        stars.append(retry);
      }
      return;
    }
    if (!getCurrentUser()) {
      const button = document.createElement('button');
      button.className = 'gx-btn gx-btn-ghost';
      button.textContent = 'Se connecter pour voter';
      button.onclick = login;
      stars.append(button);
      return;
    }
    for (let i = 1; i <= 5; i++) {
      const button = document.createElement('button');
      button.className = 'grid min-h-11 flex-1 place-items-center rounded-lg hover:bg-accent/10 hover:text-accent-hover ' +
        (i <= row?.mine ? 'text-accent-hover' : 'text-muted');
      button.setAttribute('aria-label', 'Donner ' + i + ' sur 5');
      button.setAttribute('aria-pressed', String(row?.mine === i));
      button.innerHTML = icon('star', 'h-5 w-5', {fill: i <= row?.mine ? 'currentColor' : 'none'});
      button.onclick = async () => {
        if (row?.mine === i) return;
        const id = viewer;
        for (const star of stars.children) star.disabled = true;
        try {
          const { error } = await supabase.rpc('gx_rate', { p_key: key, p_score: i });
          if (error) throw error;
          if (viewer !== id) return;
          toast.success('Votre note a été enregistrée.');
          await refresh(true);
        } catch { toast.error('Note non enregistrée. Réessayez plus tard.'); }
        finally { for (const star of stars.children) star.disabled = false; }
      };
      stars.append(button);
    }
    const label = panel.querySelector('[data-mine]');
    label.textContent = row?.mine ? 'Votre note · ' + row.mine + ' / 5' : 'Votre note';
  }

  function decorate(section, entity, item) {
    const key = keyFor(entity, item);
    const panel = document.createElement('div');
    panel.className = 'gx-panel space-y-2 p-4';
    panel.innerHTML = `<p class="gx-eyebrow">Note de la communauté</p>
      <p class="font-semibold" data-score aria-live="polite"></p>
      <p class="text-xs text-muted">Note d’origine · ${Number(item.rating) || 0} / 5</p>
      <p data-mine class="text-xs text-muted"></p><div class="flex" data-votes></div>`;
    const aside = section.querySelector('aside');
    aside.firstElementChild.after(panel);
    const remove = section.querySelector('[data-delete]');
    if (remove) {
      remove.dataset.staff = '';
      remove.hidden = !moderator;
    }
    current = { panel, key };
    refresh();
    showScore(current);
    const report = document.createElement('details');
    report.className = 'gx-panel p-4 text-sm';
    report.innerHTML = `<summary class="cursor-pointer text-muted hover:text-fg">Signaler un problème</summary>
      <form class="mt-4 space-y-3">
        <select name="reason" class="gx-input" aria-label="Motif du signalement">
          ${Object.entries(reasons).map(([id, label]) => `<option value="${id}">${label}</option>`).join('')}
        </select>
        <textarea name="details" maxlength="500" class="gx-input" placeholder="Précisions (facultatif)" aria-label="Précisions"></textarea>
        <button class="gx-btn gx-btn-ghost">Envoyer le signalement</button>
      </form>`;
    aside.append(report);
    const form = report.querySelector('form');
    form.onsubmit = async event => {
      event.preventDefault();
      if (!getCurrentUser()) return login();
      const button = form.querySelector('button');
      button.disabled = true;
      try {
        const { error } = await supabase.rpc('gx_report', { p_key: key, p_reason: form.elements.reason.value, p_details: form.elements.details.value.trim() });
        if (error) throw error;
        form.reset();
        report.open = false;
        toast.success('Signalement transmis à la modération.');
      } catch (error) {
        toast.error(error.code === '23505' ? 'Ce problème est déjà en attente.' : 'Envoi impossible. Votre signalement n’a pas été transmis.');
      } finally { button.disabled = false; }
    };
  }

  function ranked(field, limit) {
    const value = e => field === 'recent' ? Date.parse(e.item.created_at) || Number(e.item.id) || 0 : stats.get(e.key)?.[field] || 0;
    return entries().filter(e => field === 'recent' || value(e) > 0)
      .sort((a,b) => value(b) - value(a) || (stats.get(b.key)?.votes || 0) - (stats.get(a.key)?.votes || 0)).slice(0, limit);
  }

  function result(entry, field) {
    const { entity, item, index, key } = entry;
    const wrap = document.createElement('div');
    wrap.className = 'min-w-0 space-y-2';
    const row = stats.get(key);
    const text = document.createElement('p');
    text.className = 'text-center text-xs font-medium text-accent-hover';
    if (field === 'average') text.textContent = format(row.average) + ' / 5 · ' + row.votes + ' votes';
    if (field === 'weekly') text.textContent = row.weekly + (row.weekly === 1 ? ' vote' : ' votes') + ' sur 7 jours';
    if (field === 'favorites') text.textContent = row.favorites + ' favoris';
    wrap.append(createCard(entity, item, index, () => open(entity,item)), text);
    return wrap;
  }

  function renderTrends() {
    if (!highlights.closest('.page').classList.contains('hidden')) {
      const top = stats.size ? ranked('weekly', 4) : [];
      highlights.hidden = !top.length;
      if (top.length !== homeRows.length || top.some((e, i) => homeRows[i].entry !== e || homeRows[i].count !== stats.get(e.key).weekly)) {
        highlights.querySelector('.gx-grid').replaceChildren(...top.map(entry => result(entry, 'weekly')));
        homeRows = top.map(entry => ({ entry, count: stats.get(entry.key).weekly }));
      }
    }
    if (trends.classList.contains('hidden')) return;
    trends.querySelectorAll('[data-sort]').forEach(button => {
      button.classList.toggle('is-active', button.dataset.sort === mode);
      button.setAttribute('aria-pressed', String(button.dataset.sort === mode));
    });
    const grid = trends.querySelector('[data-results]');
    const status = trends.querySelector('[role=status]');
    grid.replaceChildren();
    if (mode === 'authors') {
      grid.className = 'gx-panel divide-y divide-white/[0.06]';
      const counts = new Map();
      for (const { item } of entries()) if (item.created_by) counts.set(item.created_by, (counts.get(item.created_by) || 0) + 1);
      status.textContent = counts.size ? 'Les dix premiers pseudos par nombre de fiches attribuées.' : 'Aucune contribution attribuée.';
      for (const [name, count] of [...counts].sort((a,b) => b[1] - a[1]).slice(0,10)) {
        const line = document.createElement('p');
        line.className = 'flex justify-between gap-3 p-4 text-sm';
        line.innerHTML = `<span class="truncate">${escapeHtml(name)}</span><strong class="text-accent-hover">${count}</strong>`;
        grid.append(line);
      }
      return;
    }
    const rows = ranked(mode, 24);
    grid.className = 'gx-grid';
    status.textContent = rows.length ? (mode === 'weekly' ? 'Nouveaux votes sur les sept derniers jours.' : rankings[mode] + ' · Top ' + rows.length) :
      mode !== 'recent' && !loaded ? 'Classement communautaire indisponible. Les nouveautés et les contributions restent accessibles.' : 'Pas encore de résultats.';
    grid.append(...rows.map(entry => result(entry, mode)));
  }
  trends.querySelectorAll('[data-sort]').forEach(btn => btn.onclick = () => { mode = btn.dataset.sort; renderTrends(); });
  registerPage('trends', async () => {
    await Promise.all([ready(), refresh()]);
    renderTrends();
  });

  const filters = document.createElement('select');
  filters.className = 'gx-input sm:max-w-xs';
  filters.setAttribute('aria-label', 'État des signalements');
  const states = { open: 'En attente', resolved: 'Résolus', dismissed: 'Classés sans suite' };
  for (const [value, label] of Object.entries(states)) filters.add(new Option(label,value));
  const queue = document.createElement('div');
  queue.className = 'space-y-3';
  moderation.append(filters, queue);
  const admin = initAdmin({ filters, queue, entries, open, loadReports });
  const fields = 'id,item_key,reason,details,status,created_at';
  async function loadReports() {
    const token = ++reportRequest;
    queue.textContent = 'Chargement…';
    await ready();
    if (token !== reportRequest || moderation.classList.contains('hidden')) return;
    let allowed;
    try { allowed = await verifyModerator(); }
    catch { allowed = false; }
    if (token !== reportRequest) return;
    if (!allowed || !moderator) {
      if (!moderation.classList.contains('hidden')) switchPage('home', null, true);
      return;
    }
    moderation.hidden = false;
    if (admin.show() !== 'reports') return;
    const { data, error } = await supabase.from('gx_reports').select(fields).eq('status', filters.value).order('created_at', { ascending: false });
    if (token !== reportRequest || !moderator) return;
    queue.textContent = error ? 'Chargement impossible.' : data.length ? '' : 'Aucun signalement dans cette catégorie.';
    if (error) return;
    const lookup = new Map(entries().map(e => [e.key,e]));
    for (const row of data) {
      const entry = lookup.get(row.item_key);
      const box = document.createElement('article');
      box.className = 'gx-panel space-y-3 p-4';
      box.innerHTML = `<p class="gx-eyebrow">${escapeHtml(reasons[row.reason])} · ${new Date(row.created_at).toLocaleDateString('fr-FR')}</p>
        <button class="break-words font-semibold hover:text-accent-hover">${escapeHtml(entry?.item.name || row.item_key)}</button>
        <p class="break-words text-sm text-muted">${escapeHtml(row.details)}</p><div class="flex flex-wrap gap-2"></div>`;
      box.querySelector('button').onclick = () => entry && open(entry.entity,entry.item);
      for (const [status, label] of Object.entries({open:'Rouvrir',resolved:'Résoudre',dismissed:'Classer sans suite'})) {
        if (status === row.status) continue;
        const action = document.createElement('button');
        action.className = 'gx-btn gx-btn-ghost';
        action.textContent = label;
        action.onclick = async () => {
          action.disabled = true;
          const result = await supabase.from('gx_reports').update({status}).eq('id',row.id).eq('status',row.status).select('id').maybeSingle();
          if (result.error || !result.data) toast.error('Modification impossible. Actualisez la liste.');
          await loadReports();
        };
        box.lastElementChild.append(action);
      }
      queue.append(box);
    }
  }
  filters.onchange = loadReports;
  registerPage('moderation', () => {
    moderation.hidden = true;
    return loadReports();
  });
  onAuthChange(user => {
    const id = user?.id ?? null;
    if (id === viewer) return;
    viewer = id;
    inbox.account(id);
    revision++;
    reportRequest++;
    pending = null;
    expires = 0;
    loaded = false;
    roleRequest++;
    stats.clear();
    applyRole(false);
    if (current?.panel.isConnected) showScore(current);
    for (const form of main.querySelectorAll('aside details form')) form.reset();
    setTimeout(() => {
      if (!moderation.classList.contains('hidden')) loadReports();
      else {
        if (id) verifyModerator().catch(() => {});
        if (!trends.classList.contains('hidden') || current?.panel.isConnected || history.state?.pageId === 'home' || id) refresh();
      }
    }, 0);
  });
  return { decorate, verifyModerator, isModerator: () => moderator, home: async () => { await ready(); await refresh(); renderTrends(); } };
}
