import { escapeHtml, formatTag } from '../utils/dom.js';
import { icon } from '../utils/icons.js';
import { ranks } from '../utils/boosters.js';

export function renderAlbum(root, album, all, entities, colors, visit, {removeCopy, clearAlbum} = {}) {
  const number = n => n.toLocaleString('fr-FR');
  const normalize = s => s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  const ids = new Map([...all.keys()].sort().map((key,i) => [key,i+1]));
  const unique = new Set(album.filter(c => all.has(c.key)).map(c => c.key)).size;
  const percent = all.size ? 100*unique/all.size : 0;
  const duplicates = album.reduce((n,c) => n+c.copies-1,0);
  const initials = ['C','P','R','E','L','M'];
  const cards = album.map(c => {
    const entry = all.get(c.key);
    const name = entry?.item.name || 'Fiche indisponible';
    const category = c.key.split(':')[0];
    const label = entities.find(e => e.key === category)?.label || category;
    const tags = (entry?.item.tags || []).map(formatTag);
    return {...c,entry,name,category,label,tags,search:normalize([name,label,...tags].join(' '))};
  });
  root.innerHTML = `<div class="gm-head">
    <div><small>GOONMASTER　 /　 ALBUM</small><h1>Ma collection</h1></div>
    <div class="gm-stats">
      <div><b>${number(unique)}<span>/${number(all.size)}</span></b>Cartes obtenues</div>
      <div><b>${percent.toLocaleString('fr-FR',{maximumFractionDigits:1})} %</b>Complétion<i style="--pct:${percent}%"></i></div>
      <div><b>${number(duplicates)}</b>Doublons</div>
    </div></div>
    <div class="gm-bar">
      <label>${icon('search')}<input type="search" aria-label="Rechercher dans ma collection" placeholder="Nom, catégorie ou tag…"></label>
      <div class="gm-ranks" role="group" aria-label="Rareté">
        <button data-rank="-1" aria-pressed="true">Toutes</button>
        ${ranks.map((rank,i)=>`<button data-rank="${i}" style="--ink:${colors[i]}" title="${rank}" aria-label="${rank}" aria-pressed="false">${initials[i]}</button>`).join('')}
      </div>
      <button data-filter aria-expanded="false">${icon('sliders')} Filtres</button>
      <div class="gm-modes"><button aria-pressed="true">Cartes</button><button aria-pressed="false">Albums</button></div>
    </div>
    <div class="gm-options" hidden>
      <select aria-label="Catégorie"><option value="">Toutes catégories</option></select>
      <select aria-label="Trier par"><option>Rareté décroissante</option><option>Dernières obtenues</option><option>Nom A–Z</option><option>Nombre de copies</option></select>
      <label><input type="checkbox"> Doublons uniquement</label>
      <button data-reset>Réinitialiser</button>
    </div>
    <div class="gm-toolbar">
      <div class="gm-count" role="status"></div>
      ${clearAlbum && cards.length ? '<button class="gm-remove" data-clear-album>Vider ma collection</button>' : ''}
    </div><div class="gm-results"></div>`;
  const get = s => root.querySelector(s);
  const clear = get('[data-clear-album]');
  if (clear) clear.onclick = async () => {
    const total = cards.reduce((sum,c) => sum + c.copies,0);
    if (!confirm(`Vider toute ta collection GoonMaster ? Les ${number(total)} cartes, doublons et cartes masquées par les filtres compris, seront supprimées définitivement.`)) return;
    clear.disabled = true;
    try {
      await clearAlbum();
    } catch {
      clear.disabled = false;
      get('.gm-count').textContent = 'Suppression impossible. Vérifie tes droits et l’installation de boosters.sql.';
    }
  };
  const results = get('.gm-results');
  const search = get('input');
  const [category,sort] = root.querySelectorAll('select');
  for (const entity of entities) category.add(new Option(entity.label,entity.key));
  const copies = get('[type=checkbox]');
  const filters = get('[data-filter]');
  const options = get('.gm-options');
  const modes = [...root.querySelectorAll('.gm-modes button')];
  let rank = -1, grouped = false;
  // Keep the images and handlers alive when filtering or regrouping.
  function createTile(c) {
    const tile = document.createElement('button');
    tile.className = 'gm-tile';
    tile.style.setProperty('--ink',colors[c.rank]);
    tile.disabled = !c.entry;
    tile.title = [c.name,ranks[c.rank],c.label,...c.tags].join(' · ');
    const src = c.entry && (c.entry.item.images?.[0] || c.entry.entity.placeholderImage);
    tile.innerHTML = `<span class="gm-art tier-${c.rank}">
      ${src?`<img loading="lazy" decoding="async" alt="" src="${escapeHtml(src)}">`:''}
      <b>${escapeHtml(c.name)}</b><i title="${ranks[c.rank]}">${initials[c.rank]}</i>
      <small>${escapeHtml(c.entry?.number ? 'Image ' + c.entry.number + '/' + c.entry.total : c.tags[0] || c.label)}</small>
      <code>${ids.has(c.key)?'#'+String(ids.get(c.key)).padStart(4,'0'):''}</code>
      <span class="bo-badge" aria-hidden="true"></span>
    </span><span class="gm-meta"><strong>${ranks[c.rank]}</strong><span>×${number(c.copies)}</span></span>`;
    tile.onclick = () => visit(c.entry);
    if (!removeCopy) return tile;
    const slot = document.createElement('div');
    slot.className = 'gm-slot';
    const remove = document.createElement('button');
    remove.className = 'gm-remove';
    remove.textContent = 'Supprimer';
    remove.setAttribute('aria-label', 'Supprimer un exemplaire de ' + c.name);
    remove.onclick = async () => {
      const quantity = c.copies === 1 ? 'le dernier exemplaire' : 'un exemplaire';
      if (!confirm(`Supprimer ${quantity} de « ${c.name} » (${ranks[c.rank]}) de ta collection ? Cette action est définitive.`)) return;
      remove.disabled = true;
      try {
        await removeCopy(c);
      } catch {
        remove.disabled = false;
        get('.gm-count').textContent = 'Suppression impossible. Vérifie tes droits et la connexion.';
      }
    };
    slot.append(tile,remove);
    return slot;
  }
  let layout;
  let previous;
  const byName = new Intl.Collator('fr');
  function render() {
    const term = normalize(search.value.trim());
    const list = cards.filter(c => (rank < 0 || rank === c.rank) && (!copies.checked || c.copies>1) &&
      (!category.value || category.value===c.category) && c.search.includes(term));
    const key = grouped + ':' + sort.selectedIndex;
    if (layout === key && previous.length === list.length && list.every((c,i) => c === previous[i])) return;
    previous = list;
    layout = key;
    get('.gm-count').textContent = !cards.length ? 'Ton album est vide. Ouvre ton premier booster pour obtenir des cartes.' :
      list.length ? number(list.length) + (list.length===1?' carte':' cartes') : 'Aucune carte ne correspond aux filtres.';
    const sorted = list.slice();
    if (sort.selectedIndex === 0) sorted.sort((a,b)=>b.rank-a.rank);
    if (sort.selectedIndex === 2) sorted.sort((a,b)=>byName.compare(a.name,b.name));
    if (sort.selectedIndex === 3) sorted.sort((a,b)=>b.copies-a.copies);
    const fragment = document.createDocumentFragment();
    const grids = new Map();
    for (const c of sorted) {
      const group = grouped ? (c.entry?.artistKey || c.category) : '';
      if (!grids.has(group)) {
        if (grouped) {
          const title = document.createElement('h4');
          title.textContent = c.entry?.series ? 'Artistes · ' + c.entry.series : c.label;
          fragment.append(title);
        }
        const grid = document.createElement('div');
        grid.className = 'gm-grid';
        grids.set(group,grid);
        fragment.append(grid);
      }
      c.tile ??= createTile(c);
      grids.get(group).append(c.tile);
    }
    results.replaceChildren(fragment);
  }
  function selectRank(value) {
    rank = value;
    root.querySelectorAll('[data-rank]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.rank)===rank)));
    render();
  }
  root.querySelectorAll('[data-rank]').forEach(b=>b.onclick=()=>selectRank(Number(b.dataset.rank)));
  modes.forEach((b,i)=>b.onclick=()=>{
    grouped = i===1;
    modes.forEach(m=>m.setAttribute('aria-pressed',String(m===b)));
    render();
  });
  filters.onclick = () => {
    options.hidden = !options.hidden;
    filters.setAttribute('aria-expanded',String(!options.hidden));
  };
  get('[data-reset]').onclick = () => {
    search.value = category.value = '';
    copies.checked = false;
    sort.selectedIndex = 0;
    selectRank(-1);
  };
  search.oninput = category.onchange = sort.onchange = copies.onchange = render;
  render();
}
