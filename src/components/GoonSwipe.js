import { changeLibrary, library } from '../utils/library.js';
import { recommend } from '../utils/recommendations.js';
import { icon } from '../utils/icons.js';
import { watchImage } from '../utils/imageFallback.js';

const shelf = 'À découvrir';
const actions = {
  pass: ['x', 'Passer', '#ff506c'],
  later: ['star', shelf, '#38b9ff'],
  like: ['heart', 'Favori', '#25e6a3'],
};

function applyChoice(action, key) {
  const record = {action,key};
  if (action === 'pass') return record;
  const collection = library().collections.find(c => c.name === shelf);
  const keys = action === 'like' ? library().favorites : collection?.keys;
  if (keys?.includes(key)) return record;
  record.added = true;
  record.created = action === 'later' && !collection;
  changeLibrary(state => {
    if (record.created) state.collections.push({name:shelf,keys:[key]});
    else keys.unshift(key);
  },true);
  return record;
}

function revert({key,action,added,created}) {
  if (!added) return;
  changeLibrary(state => {
    if (action === 'like') state.favorites = state.favorites.filter(k => k !== key);
    else {
      const col = state.collections.find(c => c.name === shelf);
      if (!col) return;
      col.keys = col.keys.filter(k => k !== key);
      if (created && !col.keys.length) state.collections = state.collections.filter(c => c !== col);
    }
  },true);
}

export function initGoonSwipe({stage,back,progress,entries,open,clearFilters,isModerator}) {
  let testing = false;
  let owner, saved, pool, undo, busy, generation = 0;
  let choose;
  const stats = [];
  function stop() {
    generation++;
    choose = null;
    busy = false;
  }
  function save() {
    if (library().paused) return;
    try { localStorage.setItem(owner, JSON.stringify(saved)); } catch { /* Session en mémoire */ }
  }
  function start(filtered) {
    pool = filtered;
    const id = 'gx:swipe:' + library().key + (library().paused ? ':private' : '');
    if (id !== owner) {
      testing = false;
      owner = id;
      stats.length = 0;
      undo = null;
      saved = {done:[],passed:[]};
      try {
        const data = !library().paused && JSON.parse(localStorage.getItem(id));
        if (Array.isArray(data?.done) && Array.isArray(data.passed)) saved = data;
      } catch { /* Première visite */ }
    }
    draw();
  }
  function reset() {
    if (!isModerator() || !library().userId) return;
    const key = 'gx:swipe:' + library().key;
    try { localStorage.removeItem(key); } catch { /* Session en mémoire */ }
    stop();
    owner = key + (library().paused ? ':private' : '');
    saved = {done:[],passed:[]};
    stats.length = 0;
    undo = null;
    testing = true;
    clearFilters();
  }
  function cancel() {
    if (busy || !undo) return;
    const last = undo;
    undo = null;
    revert(last);
    saved.done = saved.done.filter(k => k !== last.key);
    saved.passed = saved.passed.filter(k => k !== last.key);
    stats.pop();
    saved.next = last.key;
    save();
    draw();
  }
  function draw() {
    stop();
    const version = generation;
    const done = new Set(saved.done);
    const passed = new Set(saved.passed);
    const rows = recommend(entries(),pool.filter(e => !done.has(e.key)),library(),testing && isModerator());
    const list = rows.filter(r => !passed.has(r.entry.key)).concat(rows.filter(r => passed.has(r.entry.key)));
    const current = list.findIndex(r => r.entry.key === saved.next);
    if (current > 0) list.unshift(...list.splice(current,1));
    back.disabled = !undo;
    progress.textContent = stats.filter(a=>a==='like').length + ' ♥ · ' +
      stats.filter(a=>a==='pass').length + ' passées · ' + list.length + ' restantes';
    stage.replaceChildren();
    if (!list.length) {
      const restart = pool.some(e => done.has(e.key) && !library().favorites.includes(e.key));
      stage.innerHTML = '<div class="space-y-3 p-8 text-center"><p></p><button class="gx-btn gx-btn-primary"></button></div>';
      stage.querySelector('p').textContent = restart ? 'Sélection terminée !' : 'Aucune nouvelle fiche hors favoris.';
      const button = stage.querySelector('button');
      if (!restart && pool.length === entries().length && pool.length > 0) {
        button.remove();
        return;
      }
      button.textContent = restart ? 'Revoir cette sélection' : 'Effacer les filtres';
      button.onclick = () => {
        if (!restart) return clearFilters();
        const keys = new Set(pool.map(e => e.key));
        saved.done = saved.done.filter(k => !keys.has(k));
        undo = null;
        save();
        draw();
      };
      return;
    }
    const {entry} = list[0];
    const {key,item,entity} = entry;
    saved.next = key;
    save();
    const images = item.images?.length ? item.images : [entity.placeholderImage];
    stage.innerHTML = `<div class="gx-stack">
      <button data-swipe-card data-reveal aria-label="Image suivante · Double clic pour ouvrir la fiche">
        <img draggable="false" alt="">
        <span data-photos aria-hidden="true">${images.length > 1 && images.length <= 20 ? '<i></i>'.repeat(images.length) : ''}</span>
        <span data-stamp></span><span data-index></span>
        <span data-caption><strong class="block break-words text-lg"></strong><small></small></span>
      </button>
      <div class="gx-swipe-actions" role="group" aria-label="Actions de la fiche">
        <button data-undo title="Annuler" aria-label="Annuler le dernier geste" ${undo ? '' : 'disabled'}>
          ${icon('rewind','h-6 w-6',{strokeWidth:2.6})}</button>
        ${Object.entries(actions).map(([id,[symbol,label,color]]) =>
          `<button data-choice="${id}" style="color:${color}" title="${label}" aria-label="${label}">
            ${icon(symbol,'h-7 w-7',{strokeWidth:id === 'pass' ? 3.8 : 1.6,fill:id === 'pass' ? 'none' : 'currentColor'})}
          </button>`).join('')}
        <button data-full title="Voir la fiche" aria-label="Voir la fiche">${icon('info','h-6 w-6',{strokeWidth:2.4})}</button>
      </div>
    </div>`;
    stage.querySelector('[data-undo]').onclick = cancel;
    const card = stage.querySelector('[data-swipe-card]');
    const img = card.querySelector('img');
    const stamp = card.querySelector('[data-stamp]');
    const stack = card.parentElement;
    if (list[1]) {
      const next = document.createElement('img');
      next.alt = '';
      next.fetchPriority = 'low';
      next.src = list[1].entry.item.images?.[0] || list[1].entry.entity.placeholderImage;
      stack.prepend(next);
      watchImage(next);
    }
    card.querySelector('strong').textContent = item.name;
    card.querySelector('small').textContent = [entity.label,...item.tags.slice(0,3)].join(' · ');
    let index = 0;
    function photo() {
      img.fetchPriority = 'high';
      img.src = images[index];
      img.alt = item.name;
      watchImage(img);
      card.querySelectorAll('[data-photos] i').forEach((bar,i) => bar.classList.toggle('active',i === index));
      const counter = card.querySelector('[data-index]');
      counter.hidden = images.length <= 20;
      counter.textContent = (index+1) + ' / ' + images.length;
    }
    photo();
    const reveal = () => { if (!busy && version === generation) open(entity,item); };
    stage.querySelector('[data-full]').onclick = reveal;
    let lastTap = 0;
    let suppressUntil = 0;
    card.onclick = e => {
      if (busy || version !== generation || Date.now() < suppressUntil) return;
      if (!e.detail || Date.now()-lastTap < 320) return reveal();
      lastTap = Date.now();
      index = (index+1) % images.length;
      photo();
    };
    choose = action => {
      if (busy || version !== generation) return;
      busy = true;
      back.disabled = true;
      undo = applyChoice(action,key);
      saved.done.push(key);
      if (action === 'pass') saved.passed.push(key);
      saved.next = list[1]?.entry.key;
      stats.push(action);
      save();
      const direction = action === 'later' ? 'translateY(-120%)' :
        action === 'like' ? 'translateX(135%) rotate(18deg)' : 'translateX(-135%) rotate(-18deg)';
      stack.classList.add('leaving');
      const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('gx-no-motion');
      const animation = card.animate([{transform:card.style.transform || 'none'}, {transform:direction,opacity:0}],
        {duration:reduced ? 0 : 210,easing:'ease-in',fill:'forwards'});
      animation.finished.then(() => { if (version === generation) draw(); });
    };
    for (const b of stage.querySelectorAll('[data-choice]')) b.onclick = () => choose(b.dataset.choice);
    let origin;
    card.onpointerdown = e => {
      if (busy || !e.isPrimary || e.button !== 0) return;
      card.setPointerCapture(e.pointerId);
      origin = e;
      card.style.transition = 'none';
    };
    function drag(e) {
      const x = e.clientX-origin.clientX, y = e.clientY-origin.clientY;
      const vertical = Math.abs(y) > Math.abs(x);
      const action = vertical ? (y < 0 ? 'later' : null) : x < 0 ? 'pass' : 'like';
      const distance = Math.max(Math.abs(x),Math.abs(y));
      card.style.transform = `translate(${x}px,${Math.min(y,40)}px) rotate(${x/22}deg)`;
      stamp.style.opacity = action ? Math.min(1,distance/65) : 0;
      if (action) {
        stamp.textContent = actions[action][1];
        stamp.style.color = actions[action][2];
      }
      return distance > Math.min(90,card.clientWidth*.23) && action;
    }
    card.onpointermove = e => { if (origin?.pointerId === e.pointerId) drag(e); };
    card.onpointerup = e => {
      if (origin?.pointerId !== e.pointerId) return;
      const action = drag(e);
      if (action) choose(action);
      else {
        if (Math.hypot(e.clientX-origin.clientX,e.clientY-origin.clientY)>9) {
          suppressUntil = Date.now() + 150;
        }
        reset();
      }
      origin = null;
    };
    function reset() {
      origin = null;
      card.style.transition = 'transform 180ms ease-out';
      card.style.transform = '';
      stamp.style.opacity = 0;
    }
    card.onpointercancel = reset;
  }
  return {start,stop,cancel,reset,key(e) {
    const action = {ArrowRight:'like',ArrowLeft:'pass',ArrowUp:'later'}[e.key];
    if (!action && e.key !== 'Backspace') return;
    e.preventDefault();
    if (e.repeat) return;
    if (action) choose?.(action);
    else cancel();
  }};
}
