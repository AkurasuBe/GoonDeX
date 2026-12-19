import { supabase } from '../services/supabaseClient.js';
import { showCardRanking } from './CardRanking.js';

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
  for (const [id,label] of Object.entries({reports:'Signalements', contributions:'Contributions', rarities:'Raretés', images:'Images', log:'Journal'})) {
    const tab = button(label, () => {
      active = id;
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
    search.hidden = panel.hidden || active === 'log' || active === 'rarities';
    panel.replaceChildren();
    if (active === 'log') journal(token);
    else if (active === 'rarities') showCardRanking(panel, entries(), open);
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
    const list = entries().filter(({entity,item}) => {
      if (images && !item.images?.some(url => failed.has(url))) return false;
      return [item.name, entity.label, item.created_by].join(' ').toLowerCase().includes(term);
    });
    panel.textContent = images ? 'Échecs observés dans cet onglet, à vérifier sur la fiche.' : '';
    const count = document.createElement('p');
    count.textContent = list.length ? list.length + ' fiche(s)' : 'Aucune fiche correspondante.';
    panel.append(count);
    for (const {entity,item} of list.slice(offset,offset+size)) {
      const row = button([item.name,entity.label,item.created_by].filter(Boolean).join(' · '), () => open(entity,item));
      row.className += ' w-full break-words !whitespace-normal !h-auto text-left';
      panel.append(row);
    }
    paginate(offset + size < list.length);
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
