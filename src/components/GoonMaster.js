import { previewAttrs } from '../utils/preview.js';
import { escapeHtml, formatTag } from '../utils/dom.js';
import { icon } from '../utils/icons.js';
import { ranks } from '../utils/boosters.js';

export function animateCard(tile, holo) {
  if (holo) tile.classList.add('gm-holo');
  let frame;
  tile.onpointermove = event => {
    if (event.pointerType === 'touch' || frame || document.documentElement.classList.contains('gx-no-motion') ||
        matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      const rect = tile.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const x = (event.clientX - rect.left) / rect.width;
      const y = (event.clientY - rect.top) / rect.height;
      tile.style.setProperty('--shine-x', x*100+'%');
      tile.style.setProperty('--shine-y', y*100+'%');
      tile.style.setProperty('--tilt-x', (0.5-y)*12+'deg');
      tile.style.setProperty('--tilt-y', (x-0.5)*12+'deg');
    });
  };
  tile.onpointerleave = () => {
    cancelAnimationFrame(frame);
    frame = null;
    for (const prop of ['--shine-x','--shine-y','--tilt-x','--tilt-y']) tile.style.removeProperty(prop);
  };
}

export const colors = ['#cbd5e1', '#6ee7b7', '#60a5fa', '#c084fc', '#fbbf24', '#fb7185'];

export function renderAlbum(root, album, all, entities, colors, visit, {clearAlbum, recycle, credits, boosters, pins, pin, recycleAll, showcase} = {}) {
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
  if (showcase) {
    root.replaceChildren(...cards.filter(c=>c.entry).map(createTile));
    return;
  }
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
      <label><input type="checkbox" data-holo> Holographiques uniquement</label>
      <button data-reset>Réinitialiser</button>
    </div>
    <div class="gm-toolbar">
      <div class="gm-count" role="status"></div>
      ${pin ? '<button data-page="profile" class="gm-credit" data-showcase></button>' : ''}
      <div class="gm-economy">
        ${recycleAll && duplicates ? `<button class="gm-credit" data-bulk>Recycler tous les doublons · +${number(duplicates)} ✦</button>` : ''}
        ${recycle ? `<button class="gm-credit" data-wallet>✦ ${number(credits)} éclats · Booster holo pour 10 →</button>` : ''}
      </div>
      ${clearAlbum && cards.length ? '<button class="gm-remove" data-clear-album>Vider ma collection</button>' : ''}
    </div><div class="gm-results"></div>`;
  const get = s => root.querySelector(s);
  const bulk = get('[data-bulk]');
  if (bulk) bulk.onclick = async () => {
    if (!confirm(`Recycler définitivement les ${number(duplicates)} doublons de toute la collection, filtres ignorés, pour ${number(duplicates)} éclats ? Tu conserveras un exemplaire de chaque image, rareté et variante holo.`)) return;
    bulk.disabled = true;
    try { await recycleAll(duplicates); }
    catch {
      bulk.disabled = false;
      get('.gm-count').textContent = 'Recyclage non confirmé. Actualise ta collection.';
    }
  };
  const same = (a,b) => a.key===b.key && a.rank===b.rank && !!a.holo===!!b.holo;
  const pinButtons = new Map();
  let savingPin = false;
  function updatePins(buttons = pinButtons) {
    get('[data-showcase]').textContent = '★ Ma vitrine · '+pins.length+'/5';
    for (const [c,button] of buttons) {
      const active = pins.some(p=>same(p,c));
      button.setAttribute('aria-pressed',String(active));
      button.disabled = savingPin || (!active && (!c.entry || pins.length>=5));
      button.title = active ? 'Retirer de la vitrine' : pins.length>=5 ? 'Vitrine complète' : 'Ajouter à la vitrine du profil';
      button.setAttribute('aria-label', [button.title,c.name,c.entry?.number,ranks[c.rank],c.holo && 'Holo'].filter(Boolean).join(' · '));
    }
  }
  if (pin) updatePins();
  if (recycle) get('[data-wallet]').onclick = boosters;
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
  const holo = get('[data-holo]');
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
    animateCard(tile, c.holo);
    tile.title = [c.name,ranks[c.rank],...(c.holo ? ['Holographique'] : []),c.label,...c.tags].join(' · ');
    const src = c.entry && (c.entry.item.images?.[0] || c.entry.entity.placeholderImage);
    tile.innerHTML = `<span class="gm-art tier-${c.rank}">
      ${src?`<img loading="lazy" decoding="async" alt="" ${previewAttrs(src)}>`:''}
      <b>${escapeHtml(c.name)}</b><i title="${ranks[c.rank]}">${initials[c.rank]}</i>
      <small>${escapeHtml(c.entry?.number ? 'Image ' + c.entry.number + '/' + c.entry.total : c.tags[0] || c.label)}</small>
      <code>${ids.has(c.key)?'#'+String(ids.get(c.key)).padStart(4,'0'):''}</code>
      <span class="bo-badge" aria-hidden="true"></span>
    </span><span class="gm-meta"><strong>${ranks[c.rank]}</strong>${c.holo?'<em>✦ Holo</em>':''}<span>×${number(c.copies)}</span></span>`;
    tile.onclick = () => visit(c.entry);
    if (showcase) {
      tile.querySelector('.gm-meta span').remove();
      return tile;
    }
    const surplus = c.copies - 1;
    const individual = !recycleAll && recycle && surplus;
    if (!pin && !individual) return tile;
    const slot = document.createElement('div');
    slot.className = 'gm-slot';
    slot.append(tile);
    if (pin) {
      const button = document.createElement('button');
      button.className = 'gm-pin';
      button.style.setProperty('--ink',colors[c.rank]);
      button.innerHTML = icon('star','gm-pin-star',{strokeWidth:1.9});
      button.onclick = async () => {
        const index = pins.findIndex(p=>same(p,c));
        savingPin = true;
        updatePins();
        try {
          await pin(c,index<0);
          if (index<0) pins.push(c);
          else pins.splice(index,1);
        } catch {
          get('.gm-count').textContent = 'Vitrine non mise à jour. Actualise la collection.';
        } finally {
          savingPin = false;
          updatePins();
        }
      };
      pinButtons.set(c,button);
      updatePins([[c,button]]);
      slot.append(button);
    }
    if (individual) {
      const button = document.createElement('button');
      button.className = 'gm-credit';
      button.textContent = 'Recycler · +' + number(surplus) + ' ✦';
      button.onclick = async () => {
        const label = [c.name,c.entry?.number && 'Image ' + c.entry.number,ranks[c.rank],c.holo && 'Holo'].filter(Boolean).join(' · ');
        if (!confirm(`Recycler ${surplus} exemplaire(s) de « ${label} » pour ${surplus} éclat(s) ? Tu garderas un exemplaire. Cette action est définitive.`)) return;
        button.disabled = true;
        try { await recycle(c); }
        catch {
          button.disabled = false;
          get('.gm-count').textContent = 'Recyclage impossible. Actualise ta collection avant de réessayer.';
        }
      };
      slot.append(button);
    }
    return slot;
  }
  let layout;
  let previous;
  const byName = new Intl.Collator('fr');
  const artists = new Map();
  const owned = new Set(cards.map(c => c.key));
  const expanded = new Set();
  function appendArtists(fragment, sorted, term) {
    if (category.value && category.value !== 'artists') return;
    if (!artists.size) {
      for (const entry of all.values()) {
        if (!entry.artistKey) continue;
        if (!artists.has(entry.artistKey)) artists.set(entry.artistKey, {
          name:entry.series, images:[], count:0,
          search:normalize([entry.series,entry.entity.label,...(entry.item.tags || []).map(formatTag)].join(' '))
        });
        const artist = artists.get(entry.artistKey);
        artist.images.push(entry);
        if (owned.has(entry.key)) artist.count++;
      }
    }
    const matches = new Map();
    for (const c of sorted) {
      if (!c.entry?.artistKey) continue;
      if (!matches.has(c.key)) matches.set(c.key,[]);
      matches.get(c.key).push(c);
    }
    const filtered = rank >= 0 || copies.checked || holo.checked;
    const series = [...artists].filter(([,a]) => a.search.includes(term) &&
      (!filtered || a.images.some(e => matches.has(e.key))));
    series.sort(([,a],[,b]) => byName.compare(a.name,b.name));
    if (sort.selectedIndex !== 2) {
      const order = new Map();
      for (const c of sorted) if (!order.has(c.entry?.artistKey)) order.set(c.entry?.artistKey,order.size);
      series.sort(([a],[b]) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity));
    }
    if (series.length) {
      const heading = document.createElement('h4');
      heading.textContent = 'Artistes · ' + series.filter(([,a]) => a.count === a.images.length).length + '/' + series.length + ' terminés';
      fragment.append(heading);
    }
    for (const [id,a] of series) {
      const total = a.images.length;
      const done = a.count === total;
      const details = document.createElement('details');
      details.className = 'gm-series' + (done ? ' complete' : '');
      const cover = a.images.find(e => matches.has(e.key));
      details.innerHTML = `<summary>
        ${cover ? `<img alt="" loading="lazy" decoding="async" ${previewAttrs(cover.item.images[0])}>` : '<span>?</span>'}
        <div><b>${escapeHtml(a.name)}</b>
        <progress value="${a.count}" max="${total}" aria-label="Progression"></progress></div>
        <small>${done ? '✦ Complet · ' : ''}${a.count}/${total}</small></summary>`;
      const fill = () => {
        if (!details.open || details.children.length > 1) return;
        const grid = document.createElement('div');
        grid.className = 'gm-grid';
        for (const entry of a.images) {
          const variants = matches.get(entry.key);
          if (variants) {
            for (const c of variants) grid.append(c.tile ??= createTile(c));
          } else if (!filtered) {
            const slot = document.createElement('div');
            slot.className = 'gm-missing';
            slot.textContent = 'Image ' + entry.number + ' · À découvrir';
            grid.append(slot);
          }
        }
        details.append(grid);
      };
      details.ontoggle = () => {
        if (!details.isConnected) return;
        if (details.open) expanded.add(id);
        else expanded.delete(id);
        fill();
      };
      details.open = expanded.has(id);
      fill();
      fragment.append(details);
    }
  }
  function render() {
    const term = normalize(search.value.trim());
    const list = cards.filter(c => (rank < 0 || rank === c.rank) && (!copies.checked || c.copies>1) &&
      (!holo.checked || c.holo) && (!category.value || category.value===c.category) && c.search.includes(term));
    const key = grouped ? JSON.stringify([term,rank,category.value,copies.checked,holo.checked,sort.selectedIndex]) : 'cards:'+sort.selectedIndex;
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
    if (grouped) appendArtists(fragment,sorted,term);
    for (const c of sorted) {
      if (grouped && c.entry?.artistKey) continue;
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
    copies.checked = holo.checked = false;
    sort.selectedIndex = 0;
    selectRank(-1);
  };
  search.oninput = category.onchange = sort.onchange = copies.onchange = holo.onchange = render;
  render();
}
