import { supabase } from '../services/supabaseClient.js';
import { loadRarities } from '../services/rarities.js';
import { cardEntries, ranks } from '../utils/boosters.js';

export function initAdmin({ filters, queue, entries, open, loadReports }) {
  const tabs = document.createElement('div');
  tabs.className = 'flex flex-wrap gap-2';
  const panel = document.createElement('div');
  panel.className = 'space-y-3';
  const search = document.createElement('input');
  search.type = 'search';
  search.className = 'gx-input';
  search.placeholder = 'Nom, catégorie ou contributeur';
  search.setAttribute('aria-label', search.placeholder);
  filters.before(tabs, search, panel);
  const failed = new Set();
  document.addEventListener('gx:image-error', e => failed.add(e.detail));
  let active = 'reports', offset = 0, request = 0;
  const size = 20;
  function button(label, action) {
    const b = document.createElement('button');
    b.className = 'gx-btn gx-btn-ghost';
    b.textContent = label;
    b.onclick = action;
    return b;
  }
  let rarities, cards;
  for (const [id,label] of Object.entries({reports:'Signalements', contributions:'Contributions', rarities:'Raretés', images:'Images', log:'Journal'})) {
    const tab = button(label, () => {
      active = id;
      rarities = null;
      offset = 0;
      search.value = '';
      loadReports();
    });
    tab.dataset.admin = id;
    tabs.append(tab);
  }
  function hide() {
    request++;
    active = 'reports';
    offset = 0;
    search.value = '';
    tabs.hidden = panel.hidden = search.hidden = filters.hidden = true;
    queue.hidden = false;
    panel.replaceChildren();
  }
  function show() {
    const token = ++request;
    tabs.hidden = false;
    for (const tab of tabs.children) {
      const selected = tab.dataset.admin === active;
      tab.setAttribute('aria-pressed', String(selected));
      tab.classList.toggle('gx-btn-primary', selected);
      tab.classList.toggle('gx-btn-ghost', !selected);
    }
    filters.hidden = queue.hidden = active !== 'reports';
    panel.hidden = active === 'reports';
    search.hidden = panel.hidden || active === 'log';
    panel.replaceChildren();
    if (active === 'log') journal(token);
    else if (active === 'rarities' && !rarities) fetchRanks(token);
    else if (!panel.hidden) contributions();
    return active;
  }
  function paginate(more) {
    if (!offset && !more) return;
    const nav = document.createElement('div');
    nav.className = 'flex gap-2';
    if (offset) nav.append(button('Précédent', () => { offset -= size; show(); }));
    if (more) nav.append(button('Suivant', () => { offset += size; show(); }));
    panel.append(nav);
  }
  function contributions() {
    const term = search.value.trim().toLowerCase();
    const images = active === 'images';
    const list = (active === 'rarities' ? cards : entries()).filter(({entity,item}) => {
      if (images && !item.images?.some(url => failed.has(url))) return false;
      return [item.name, entity.label, item.created_by].join(' ').toLowerCase().includes(term);
    });
    panel.textContent = images ? 'Échecs observés dans cet onglet, à vérifier sur la fiche.' : '';
    const count = document.createElement('p');
    count.textContent = list.length ? list.length + ' fiche(s)' : 'Aucune fiche correspondante.';
    panel.append(count);
    for (const {entity,item,key,original,number,total} of list.slice(offset,offset+size)) {
      const row = button([item.name,number && 'Image ' + number + '/' + total,entity.label,item.created_by].filter(Boolean).join(' · '), () => open(entity,original || item));
      row.className += ' w-full break-words !whitespace-normal !h-auto text-left';
      if (active !== 'rarities') panel.append(row);
      else {
        const group = document.createElement('div');
        group.className = 'flex flex-wrap items-center gap-2 sm:flex-nowrap';
        const select = document.createElement('select');
        select.className = 'gx-input sm:max-w-48';
        select.setAttribute('aria-label', 'Rareté de ' + item.name);
        ranks.forEach((name, i) => select.add(new Option(name, String(i))));
        select.value = String(rarities.get(key) ?? 0);
        const status = document.createElement('span');
        status.setAttribute('role', 'status');
        const values = rarities;
        select.onchange = async () => {
          select.disabled = true;
          status.textContent = 'Enregistrement…';
          const rarity = Number(select.value);
          const { error } = await supabase.from('gx_rarities').upsert({entry_key: key, rarity});
          if (error) select.value = String(values.get(key) ?? 0);
          else values.set(key, rarity);
          status.textContent = error ? 'Échec de l’enregistrement' : 'Enregistré';
          select.disabled = false;
        };
        if (number) {
          const preview = document.createElement('img');
          preview.src = item.images[0];
          preview.alt = item.name + ' · Image ' + number;
          preview.className = 'h-24 w-20 shrink-0 rounded-lg object-cover';
          select.setAttribute('aria-label', 'Rareté de ' + preview.alt);
          group.append(preview);
        }
        group.append(row, select, status);
        panel.append(group);
      }
    }
    paginate(offset + size < list.length);
  }
  async function fetchRanks(token) {
    panel.textContent = 'Chargement…';
    try {
      const [values, catalog] = await Promise.all([loadRarities(), cardEntries(entries())]);
      if (token !== request) return;
      cards = catalog;
      rarities = values;
      contributions();
    } catch {
      if (token === request) panel.textContent = 'Raretés indisponibles. Vérifie la connexion et l’installation de boosters.sql.';
    }
  }
  search.oninput = () => { offset = 0; show(); };
  async function journal(token) {
    panel.textContent = 'Chargement…';
    const {data,error} = await supabase.from('gx_activity')
      .select('id,category,title,operation,changed,happened_at,actor')
      .order('id',{ascending:false}).range(offset,offset+size);
    if (token !== request) return;
    panel.textContent = error ? 'Journal inaccessible. Vérifie la connexion et l’installation de admin.sql.' : data.length ? '' : 'Aucune activité enregistrée.';
    if (error) return;
    const actions = {INSERT:'Ajout',UPDATE:'Modification',DELETE:'Suppression'};
    for (const event of data.slice(0,size)) {
      const row = document.createElement('div');
      row.className = 'rounded-xl border border-white/[0.06] bg-[#0E0E12] p-3 break-words text-sm';
      row.textContent = [new Date(event.happened_at).toLocaleString('fr-FR'), actions[event.operation],
        event.category, event.title, event.changed.join(', '), event.actor].filter(Boolean).join(' · ');
      panel.append(row);
    }
    paginate(data.length > size);
  }
  hide();
  return {show,hide};
}
