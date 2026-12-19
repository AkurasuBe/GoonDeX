import { searchText } from '../utils/dom.js';
import './artistQuiz.css';

const normalize = name => searchText(name.trim()).replace(/[\s._-]+/g,'');
const pick = list => list[Math.floor(Math.random()*list.length)];

// Compare the typed prefix with one insertion, deletion, substitution or transposition.
function nearPrefix(query, name) {
  if (query.length < 3 || name.length < query.length-1) return false;
  let i = 0;
  while (i < query.length && query[i] === name[i]) i++;
  const rest = query.slice(i+1);
  return name.startsWith(rest,i+1) && i < name.length ||
    name.startsWith(rest,i) || name.startsWith(query.slice(i),i+1) ||
    (query[i] === name[i+1] && query[i+1] === name[i] && name.startsWith(query.slice(i+2),i+2));
}

export function suggestArtists(artists, text) {
  const query = normalize(text);
  if (!query) return [];
  const groups = [[],[],[],[]];
  for (const artist of artists) {
    const key = artist.key;
    if (key === query) groups[0].push(artist);
    else if (key.startsWith(query)) groups[1].push(artist);
    else if (key.includes(query)) groups[2].push(artist);
    else if (nearPrefix(query,key)) groups[3].push(artist);
  }
  return groups.flat().slice(0,6);
}

export function createArtistQuiz(page, getArtists, open) {
  page.innerHTML = `<header class="aq-header">
    <div><p class="gx-eyebrow">Quiz · Artistes</p><h1>Devine l’artiste</h1></div>
    <div class="aq-score">Série en cours <b>0</b></div>
  </header>
  <div class="aq-game">
    <div class="aq-image" data-reveal><span>Chargement de l’image…</span></div>
    <div class="aq-panel gx-panel">
      <small class="gx-eyebrow" data-round></small>
      <h2>Qui a créé cette image ?</h2>
      <p class="text-sm text-muted">Tape les premières lettres et choisis un nom. Tu as cinq essais.</p>
      <form autocomplete="off">
        <div class="aq-search">
          <input class="gx-input" type="text" role="combobox" aria-label="Nom de l’artiste" aria-controls="aq-list" aria-expanded="false" aria-autocomplete="list" placeholder="Nom de l’artiste…" spellcheck="false" autocapitalize="off" maxlength="128">
          <button type="submit" class="gx-btn gx-btn-primary">Valider</button>
        </div>
        <div id="aq-list" role="listbox" aria-label="Artistes proposés" hidden></div>
      </form>
      <p role="status" class="aq-message"></p>
      <ol aria-label="Essais"></ol>
      <div class="aq-actions">
        <button data-answer class="gx-btn gx-btn-ghost">Voir la réponse</button>
        <button data-visit class="gx-btn gx-btn-ghost" hidden>Fiche artiste</button>
        <button data-next class="gx-btn gx-btn-primary" hidden>Image suivante →</button>
      </div>
    </div>
  </div>`;
  const q = selector => page.querySelector(selector);
  const input = q('input'), list = q('#aq-list'), form = q('form');
  const message = q('[role=status]'), frame = q('.aq-image');
  const answer = q('[data-answer]'), next = q('[data-next]'), visit = q('[data-visit]');
  let artists = [], target, matches = [], active = -1, round = 0, streak = 0;
  let previousUrl, loading = false, finished = true, source;
  const guesses = new Set();

  function close() {
    active = -1;
    list.hidden = true;
    input.setAttribute('aria-expanded','false');
    input.removeAttribute('aria-activedescendant');
  }
  function highlight(index) {
    active = index;
    [...list.children].forEach((el,i)=>el.setAttribute('aria-selected',String(index===i)));
    input.setAttribute('aria-activedescendant',list.children[index].id);
    list.children[index].scrollIntoView({block:'nearest'});
  }
  function suggest() {
    close();
    matches = suggestArtists(artists,input.value);
    list.replaceChildren();
    message.textContent = input.value.trim() && !matches.length ? 'Aucun artiste trouvé. Essaie une autre orthographe.' : '';
    if (!matches.length) return;
    matches.forEach((artist,i)=>{
      const option = document.createElement('div');
      option.id = 'aq-option-'+i;
      option.setAttribute('role','option');
      option.textContent = artist.name;
      option.onmousedown = e => e.preventDefault();
      option.onclick = () => guess(artist);
      list.append(option);
    });
    input.setAttribute('aria-expanded','true');
    list.hidden = false;
    highlight(0);
  }
  function finish(won) {
    finished = true;
    close();
    form.hidden = answer.hidden = true;
    next.hidden = visit.hidden = false;
    streak = won ? streak+1 : 0;
    q('.aq-score b').textContent = streak;
    message.textContent = (won ? 'Bien joué ! ' : 'La réponse était ') + target.name + '.';
    message.classList.toggle('aq-win',won);
    next.focus({preventScroll:true});
  }
  function guess(artist) {
    if (finished || loading || !artist) return;
    close();
    input.value = '';
    if (guesses.has(artist.name)) {
      message.textContent = 'Déjà essayé. Tu gardes tes essais restants.';
      return;
    }
    guesses.add(artist.name);
    const correct = artist.name === target.name;
    const row = document.createElement('li');
    row.textContent = (correct ? '✓ ' : '× ') + artist.name;
    if (correct) row.className = 'aq-win';
    q('ol').prepend(row);
    if (correct || guesses.size===5) return finish(correct);
    const left = 5-guesses.size;
    message.textContent = left===1 ? 'Dernier essai !' : 'Encore '+left+' essais.';
    input.focus({preventScroll:true});
  }
  input.oninput = suggest;
  form.onfocusout = e => { if (!form.contains(e.relatedTarget)) close(); };
  input.onclick = () => { if (list.hidden && input.value) suggest(); };
  input.onkeydown = e => {
    if (e.isComposing) return;
    if (e.key==='Escape') close();
    if (e.key==='ArrowDown' || e.key==='ArrowUp') {
      e.preventDefault();
      if (list.hidden) suggest();
      else highlight((active+(e.key==='ArrowDown'?1:-1)+matches.length)%matches.length);
    }
  };
  form.onsubmit = e => {
    e.preventDefault();
    if (list.hidden) suggest();
    if (active>=0) guess(matches[active]);
  };
  answer.onclick = () => finish(false);
  visit.onclick = () => open(target.item);
  next.onclick = start;

  async function start() {
    if (loading) return;
    loading = true;
    finished = true;
    close();
    input.value = '';
    guesses.clear();
    q('ol').replaceChildren();
    message.textContent = '';
    message.classList.remove('aq-win');
    form.hidden = next.hidden = visit.hidden = answer.hidden = true;
    frame.removeAttribute('data-unblur');
    frame.textContent = 'Chargement de l’image…';
    q('[data-round]').textContent = 'Manche '+String(round+1).padStart(2,'0');
    const items = getArtists();
    const seen = new Set();
    artists = [];
    for (const item of items) {
      const name = item.name?.trim();
      if (!name || !Array.isArray(item.images)) continue;
      const urls = item.images.filter(url=>typeof url==='string' && url.trim() && !url.startsWith('data:image/svg+xml'));
      if (!urls.length || seen.has(name)) continue;
      seen.add(name);
      artists.push({name,key:normalize(name),item,urls});
    }
    artists.sort((a,b)=>a.name.localeCompare(b.name,'fr'));
    const candidates = artists.filter(a=>a.name!==target?.name);
    if (!candidates.length) candidates.push(...artists);
    for (let attempt=0; candidates.length && attempt<6; attempt++) {
      const artist = pick(candidates);
      const url = pick(artist.urls.filter(u=>u!==previousUrl)) || artist.urls[0];
      const img = new Image();
      img.alt = 'Illustration de l’artiste mystère';
      img.draggable = false;
      img.dataset.noFallback = '';
      const ok = await new Promise(resolve=>{
        const timer = setTimeout(()=>resolve(false),7000);
        img.onload = img.onerror = e => { clearTimeout(timer); resolve(e.type==='load'); };
        img.src = url;
      });
      if (!ok) {
        if (page.classList.contains('hidden')) {
          loading = false;
          source = null;
          return;
        }
        artist.urls = artist.urls.filter(u=>u!==url);
        if (!artist.urls.length) candidates.splice(candidates.indexOf(artist),1);
        continue;
      }
      source = items;
      previousUrl = url;
      target = artist;
      round++;
      frame.replaceChildren(img);
      form.hidden = answer.hidden = false;
      loading = finished = false;
      next.textContent = 'Image suivante →';
      return;
    }
    loading = false;
    source = null;
    frame.textContent = 'Image indisponible';
    message.textContent = 'Impossible de charger une image. Réessaie dans un instant.';
    next.hidden = false;
    next.textContent = 'Réessayer';
  }
  return () => {
    if (source !== getArtists()) return start();
  };
}
