import { setPreview } from '../utils/preview.js';
import { supabase } from '../services/supabaseClient.js';
import { loadRarities } from '../services/rarities.js';
import { cardEntries, ranks } from '../utils/boosters.js';

export async function showCardRanking(panel, entries, open) {
  const root = document.createElement('section');
  root.className = 'space-y-3';
  root.textContent = 'Chargement des cartes…';
  panel.replaceChildren(root);
  let values, catalog;
  try {
    [values,catalog] = await Promise.all([loadRarities(), cardEntries(entries)]);
  } catch {
    root.textContent = 'Chargement impossible. Vérifie la connexion et les droits de modération.';
    return;
  }
  if (!root.isConnected) return;
  const normalize = text => text.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  const cards = catalog.map(c => ({...c, term:normalize([c.item.name,c.entity.label,c.item.created_by,c.number].join(' '))}));
  const selected = new Set();
  const size = 24;
  let page = 0, visible = [];
  root.innerHTML = `<div class="flex flex-wrap items-center justify-between gap-2">
      <h2 class="text-xl font-bold">Classement des cartes</h2><strong data-count></strong>
    </div>
    <p class="text-sm text-muted">Une carte sans rareté reste hors des boosters. Choisis son rang ou sélectionne plusieurs cartes pour les classer ensemble.</p>
    <div class="grid gap-2 sm:grid-cols-3">
      <input class="gx-input" type="search" aria-label="Rechercher une carte" placeholder="Nom, contributeur, numéro…">
      <select class="gx-input" aria-label="Catégorie"><option value="">Toutes les catégories</option></select>
      <select class="gx-input" aria-label="Classement">
        <option value="pending">À classer</option><option value="all">Toutes les cartes</option>
        <option value="selected">Ma sélection</option><option value="ranked">Déjà classées</option>
      </select>
    </div>
    <fieldset class="space-y-3">
      <div class="rounded-xl border border-line bg-night p-3 space-y-2">
        <div class="flex flex-wrap items-center gap-2">
          <button data-all class="gx-btn gx-btn-ghost"></button>
          <button data-clear class="gx-btn gx-btn-ghost">Désélectionner</button>
          <button data-auto class="gx-btn gx-btn-primary"></button>
        </div>
        <p class="text-xs text-muted">Commune 50 % · Peu commune 20 % · Rare 15 % · Épique 15 %. Légendaires et mythiques uniquement en manuel.</p>
      </div>
      <p role="status" class="text-sm"></p>
      <div class="flex flex-wrap items-center gap-3 text-sm">
        <span data-page-info class="mr-auto text-muted"></span>
        <button data-prev class="gx-btn gx-btn-ghost">Précédent</button>
        <button data-next class="gx-btn gx-btn-ghost">Suivant</button>
      </div>
      <div data-grid class="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6"></div>
    </fieldset>`;
  const get = selector => root.querySelector(selector);
  const [category,filter] = root.querySelectorAll('select');
  const search = get('input');
  const grid = get('[data-grid]');
  const status = get('[role=status]');
  const auto = get('[data-auto]');
  const all = get('[data-all]');
  const clear = get('[data-clear]');
  const prev = get('[data-prev]');
  const next = get('[data-next]');
  const fieldset = get('fieldset');
  for (const [key,label] of new Map(cards.map(c=>[c.entity.key,c.entity.label]))) category.add(new Option(label,key));
  ranks.forEach((name,i)=>filter.add(new Option(name,String(i))));
  if (cards.every(c=>values.has(c.key))) filter.value='all';

  function updateSelection() {
    const eligible = visible.filter(c=>(values.get(c.key) ?? -1)<4 && !selected.has(c.key));
    all.textContent = 'Sélectionner les résultats (' + eligible.length + ')';
    all.disabled = !eligible.length;
    clear.disabled = auto.disabled = !selected.size;
    auto.textContent = 'Classement auto · ' + selected.size;
  }
  function render() {
    const term = normalize(search.value.trim());
    const pending = cards.filter(c=>!values.has(c.key)).length;
    get('[data-count]').textContent = pending + ' à classer · ' + (cards.length-pending) + ' en tirage';
    visible = cards.filter(c=>{
      if ((category.value && c.entity.key!==category.value) || !c.term.includes(term)) return false;
      switch (filter.value) {
        case 'all': return true;
        case 'pending': return !values.has(c.key);
        case 'ranked': return values.has(c.key);
        case 'selected': return selected.has(c.key);
        default: return values.get(c.key)===Number(filter.value);
      }
    });
    const pages = Math.ceil(visible.length/size);
    page = Math.max(0,Math.min(page,pages-1));
    prev.disabled = page===0;
    next.disabled = page+1>=pages;
    get('[data-page-info]').textContent = pages ? visible.length+' carte(s) · Page '+(page+1)+' / '+pages :
      filter.value==='pending' && !pending ? 'Tout est classé.' : 'Aucune carte correspondante.';
    updateSelection();
    grid.replaceChildren();
    for (const c of visible.slice(page*size,(page+1)*size)) {
      const tile = document.createElement('article');
      tile.className = 'min-w-0 space-y-2 rounded-xl border border-line p-2 has-[input:checked]:border-accent';
      tile.innerHTML = `<label class="relative block cursor-pointer">
          <img loading="lazy" decoding="async" class="aspect-[4/5] w-full rounded-lg bg-night object-contain" alt="">
          <input type="checkbox" class="absolute left-2 top-2 h-5 w-5 accent-red-500">
        </label>
        <button class="block w-full truncate text-left text-sm font-bold hover:text-accent"></button>
        <p class="text-xs text-muted"></p><select class="gx-input"></select>`;
      const label = c.item.name + (c.number ? ' · Image '+c.number+'/'+c.total : '');
      const box = tile.querySelector('input');
      box.checked = selected.has(c.key);
      box.disabled = values.get(c.key)>=4;
      if (box.disabled) {
        box.parentElement.title = 'Rang protégé · modification manuelle uniquement';
        box.parentElement.className = 'relative block cursor-not-allowed';
      }
      box.setAttribute('aria-label','Sélectionner '+label);
      box.onchange = () => {
        if (box.checked) selected.add(c.key);
        else selected.delete(c.key);
        if (filter.value==='selected') render();
        else updateSelection();
      };
      setPreview(tile.querySelector('img'), c.item.images?.[0] || c.entity.placeholderImage, '180px');
      const link = tile.querySelector('button');
      link.textContent = c.item.name;
      link.title = 'Ouvrir la fiche de '+c.item.name;
      link.onclick = () => open(c.entity,c.original || c.item);
      tile.querySelector('p').textContent = c.entity.label + (c.number ? ' · '+c.number+'/'+c.total : '');
      const rank = tile.querySelector('select');
      rank.setAttribute('aria-label','Rareté de '+label);
      rank.add(new Option('À classer',''));
      rank.options[0].disabled = true;
      ranks.forEach((name,i)=>rank.add(new Option(name,String(i))));
      rank.value = String(values.get(c.key) ?? '');
      rank.onchange = () => save(async () => {
        const rarity = Number(rank.value);
        const {error} = await supabase.from('gx_rarities').upsert({entry_key:c.key,rarity});
        if (error) throw error;
        values.set(c.key,rarity);
        selected.delete(c.key);
        return label+' · '+ranks[rarity]+' enregistrée.';
      });
      grid.append(tile);
    }
  }
  async function save(change) {
    fieldset.disabled = category.disabled = filter.disabled = search.disabled = true;
    status.textContent = 'Enregistrement…';
    try { status.textContent = await change(); }
    catch { status.textContent = 'Enregistrement non confirmé. Vérifie la connexion et l’installation de card-ranking.sql puis recharge les raretés.'; }
    finally {
      fieldset.disabled = category.disabled = filter.disabled = search.disabled = false;
      render();
    }
  }
  all.onclick = () => {
    for (const c of visible) if ((values.get(c.key) ?? -1)<4) selected.add(c.key);
    render();
  };
  clear.onclick = () => { selected.clear(); render(); };
  auto.onclick = () => {
    const keys = [...selected];
    const existing = keys.filter(key=>values.has(key)).length;
    if (!confirm(`Classer aléatoirement les ${keys.length} cartes sélectionnées, y compris celles hors de cette page ?\n${existing} rang(s) existant(s) seront remplacés. Les légendaires et mythiques sont protégées.`)) return;
    save(async () => {
      const {data,error} = await supabase.rpc('gx_rank_selection',{p_keys:keys});
      if (error) throw error;
      selected.clear();
      values = await loadRarities();
      if (filter.value==='selected') filter.value='all';
      return data+' carte(s) classée(s) sur '+keys.length+' sélectionnée(s).';
    });
  };
  prev.onclick = () => { page--; render(); };
  next.onclick = () => { page++; render(); };
  search.oninput = category.onchange = filter.onchange = () => { page=0; render(); };
  render();
}
