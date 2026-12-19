import { switchPage } from '../utils/router.js';
import { renderAlbum, animateCard, colors } from './GoonMaster.js';
import { icon } from '../utils/icons.js';
import './boosters.css';
import { supabase } from '../services/supabaseClient.js';
import { getCurrentUser, onAuthChange } from '../utils/auth.js';
import { boosterAudio } from '../utils/boosterAudio.js';
import { cardEntries, ranks } from '../utils/boosters.js';
import { guestDraw, guestState, weights } from '../utils/guestPacks.js';

import { loadRarities } from '../services/rarities.js';
import { escapeHtml, formatTag } from '../utils/dom.js';

const premiumCost = 30;
const premiumRates = [25,22,20,18,12,3];

export function initBoosters({ page, shelf, entities, entries, ready, open, verifyModerator }) {
  page.innerHTML = `<header><span class="bo-count"></span><h1 id="pack-title">Boosters <span>GoonMasters</span></h1>
      <div class="bo-tools">
        <button class="bo-album">Catalogue GoonMaster</button>
        <button class="bo-sound"></button>
        <button data-page="home">Accueil</button>
      </div>
    </header>
    <div class="bo-types" role="group" aria-label="Type de booster" hidden>
      <button aria-pressed="true">Classique</button>
      <button aria-pressed="false">Prisme · ${premiumCost} ✦</button>
    </div>
    <div class="bo-stage">
      <button class="bo-pack" aria-label="Ouvrir le booster">
        <span class="bo-rise" aria-hidden="true"></span><span class="bo-lid"></span><span class="bo-body">
          <small>GOON-DEX  •  ÉDITION 01</small><span class="bo-mark"></span>
          <em></em><b></b><small class="bo-serial"></small>
        </span>
        <span class="bo-guide" aria-hidden="true"></span>
      </button>
      <div class="bo-deal"></div>
    </div>
    <div class="bo-quota"></div>
    <div class="bo-pity"></div>
    <p role="status"></p>
    <div class="bo-progress"></div>
    <span class="bo-help">Clique, glisse ou appuie sur Espace</span>
    <div class="bo-quantity" role="group" aria-label="Nombre de boosters classiques" hidden>
      <button aria-pressed="true">×1</button><button aria-pressed="false">×5</button><button aria-pressed="false">×10</button>
    </div>
    <div class="bo-actions">
      <button class="bo-skip" title="Passer à la prochaine carte épique, légendaire ou mythique">Prochaine Épique ou +</button>
      <button class="bo-action"></button>
      <button class="bo-bonus gm-credit" hidden></button>
    </div>
    <footer aria-live="polite"></footer>`;
  page.setAttribute('aria-labelledby', 'pack-title');
  const find = selector => page.querySelector(selector);
  const tagNames = item => [...new Set((item.tags || []).map(formatTag).filter(Boolean))];
  const pack = find('.bo-pack');
  const types = find('.bo-types');
  let premium = false;
  const wrapper = new Image(), prism = new Image();
  function showWrapper() {
    const image = premium && prism.naturalWidth ? prism : wrapper;
    pack.classList.toggle('bo-prism-fallback', premium && image === wrapper);
    if (!image.naturalWidth) return;
    pack.style.setProperty('--wrapper', `url("${image.src}")`);
    pack.style.aspectRatio = image.naturalWidth + ' / ' + image.naturalHeight;
    pack.classList.add('bo-illustrated');
  }
  wrapper.onload = prism.onload = showWrapper;
  function showRates() {
    const rates = premium ? premiumRates : weights;
    find('footer').innerHTML = `<strong>Taux par carte · ${premium ? 'Prisme' : 'Classique'}</strong>
      ${ranks.map((r,i)=>`<span style="--ink:${colors[i]}">${r} <b>${rates[i].toLocaleString('fr-FR')} %</b></span>`).join('')}
      <span style="--ink:#c4b5fd">Holo <b>8 %</b></span>
      <small>Holo indépendante de la rareté. Taux hors garanties, ajustés selon les rangs disponibles.</small>`;
  }
  const deal = find('.bo-deal');
  const action = find('.bo-action');
  const bonus = find('.bo-bonus');
  const selector = find('.bo-quantity');
  const choices = [1,5,10].map((n,i)=>[n,selector.children[i]]);
  let quantity = 1;
  function choose(n) {
    quantity = n;
    for (const [value,button] of choices) button.setAttribute('aria-pressed',String(n===value));
    action.textContent = n>1 ? `Ouvrir ${n} boosters` : 'Ouvrir le booster';
    pack.setAttribute('aria-label',action.textContent);
  }
  for (const [n,button] of choices) button.onclick = () => choose(n);
  bonus.onclick = () => {
    if (confirm('Dépenser 10 éclats pour ouvrir un booster avec une carte holographique garantie ?')) draw(true);
  };
  const skip = find('.bo-skip');
  const status = find('p');
  let session = 0;
  const audio = boosterAudio(find('.bo-sound'));
  let albumRequest = 0;
  const album = find('.bo-album');
  const quota = find('.bo-quota');
  const pity = find('.bo-pity');
  let timer, remaining = 0;
  let owner = getCurrentUser()?.id;
  onAuthChange(user => {
    if (owner !== user?.id) {
      owner = user?.id;
      albumRequest++;
      shelf.replaceChildren();
      if (!shelf.classList.contains('hidden')) setTimeout(showAlbum, 0);
      if (!page.classList.contains('hidden')) setTimeout(() => {
        if (!page.classList.contains('hidden')) prepare();
      },0);
    }
  });
  async function rpc(name, params) {
    const { data,error } = await supabase.rpc(name,params);
    if (error) throw error;
    return data;
  }
  const indexes = new WeakMap();
  async function lookup() {
    const cards = await cardEntries(entries());
    if (!indexes.has(cards)) indexes.set(cards, new Map(cards.map(e => [e.key,e])));
    return indexes.get(cards);
  }
  async function packState(album) {
    const [state, allowed] = await Promise.all([
      rpc('gx_pack_state', {p_album:album}), verifyModerator()
    ]);
    return { ...state, verifiedRole: allowed };
  }
  function displayQuota(state) {
    clearInterval(timer);
    if (state.pity) {
      pity.innerHTML = [50,150].map((goal,i) => {
        const left = goal - state.pity[i];
        return `<span style="color:${colors[i+4]}">${ranks[i+4]} · ${left} booster${left===1?'':'s'} max.</span>`;
      }).join('');
      pity.title = 'Boosters restants avant chaque garantie, sous réserve qu’une carte de ce rang soit disponible.';
    }
    if (state.moderator === true && state.unlimited === true) {
      remaining = Infinity;
      quota.textContent = '∞ Boosters illimités';
      return;
    }
    remaining = state.remaining;
    const label = `${remaining}/10 disponibles` + (owner ? '' : ' · Invité · collection locale');
    quota.textContent = label + (state.refill ? ' · +1 toutes les 8 min' : '');
    if (!state.wait) return;
    const until = Date.now() + state.wait * 1000;
    function tick() {
      const seconds = Math.max(0, Math.ceil((until-Date.now())/1000));
      quota.textContent = label + ' · +1 dans ' + Math.floor(seconds/60) + ' min ' + String(seconds%60).padStart(2,'0') + ' s';
      if (!seconds) prepare();
    }
    timer = setInterval(tick,1000);
    tick();
  }
  album.onclick = () => {
    switchPage('goonmaster');
  };
  async function showAlbum() {
    if (shelf.classList.contains('hidden')) return;
    const token = ++albumRequest;
    shelf.textContent = 'Chargement de la collection…';
    try {
      await ready();
      if (token !== albumRequest) return;
      const [state, catalog] = await Promise.all([owner ? packState(true) : guestState(),lookup()]);
      if (token !== albumRequest) return;
      async function changeAlbum(method, params) {
        if (token !== albumRequest) return;
        await rpc(method, params);
        if (token === albumRequest) await showAlbum();
      }
      const controls = state.verifiedRole && state.moderator === true ? {
        clearAlbum: () => changeAlbum('gx_clear_pack_album', {})
      } : {};
      if (Array.isArray(state.showcase)) {
        controls.pins = state.showcase;
        controls.pin = (card,add) => rpc('gx_pin_card',{
          p_key:card.key,p_rank:card.rank,p_holo:!!card.holo,p_pin:add
        });
        controls.recycleAll = count => changeAlbum('gx_recycle_all',{p_count:count});
      }
      if (Number.isInteger(state.credits)) {
        controls.credits = state.credits;
        controls.boosters = () => switchPage('boosters');
        controls.recycle = c => changeAlbum('gx_recycle', {
          p_key:c.key, p_rank:c.rank, p_holo:!!c.holo, p_count:c.copies-1
        });
      }
      renderAlbum(shelf, state.album, catalog, entities, colors, entry => open(entry.entity,entry.original || entry.item), controls);
      if (!controls.pin) {
        const notice = document.createElement('p');
        notice.className = 'text-sm text-muted';
        notice.textContent = owner ? 'Vitrine indisponible. La mise à jour des boosters sur Supabase est nécessaire.' :
          state.temporary ? 'Collection invité temporaire · stockage indisponible.' :
          'Collection invité · enregistrée dans ce navigateur uniquement, séparée de ton compte.';
        shelf.querySelector('.gm-toolbar').after(notice);
      }
    } catch {
      if (token === albumRequest) shelf.textContent = 'Catalogue inaccessible. Vérifie la connexion et l’installation de boosters.sql.';
    }
  }
  function clearReveal() {
    find('.bo-burst')?.remove();
    page.classList.remove('teasing');
    find('.bo-teaser')?.remove();
  }
  document.addEventListener('gx:navigate', () => {
    if (page.classList.contains('hidden')) return;
    clearReveal();
    clearInterval(timer);
    audio.stop();
    session++;
    deal.replaceChildren();
  });
  function prepare() {
    clearReveal();
    if (!wrapper.src) wrapper.src = './booster.png';
    if (premium && !prism.src) prism.src = './booster-prisme.png';
    showWrapper();
    showRates();
    types.hidden = true;
    page.classList.toggle('bo-prism',premium);
    clearInterval(timer);
    remaining = 0;
    pity.replaceChildren();
    quota.textContent = '';
    album.disabled = false;
    page.removeAttribute('style');
    session++;
    page.onkeydown = null;
    find('.bo-progress').replaceChildren();
    find('.bo-count').textContent = '';
    page.classList.remove('opening','dealt','summary','bo-multi');
    selector.hidden = true;
    deal.replaceChildren();
    pack.disabled = action.disabled = true;
    action.textContent = 'Ouvrir le booster';
    bonus.hidden = true;
    action.onclick = pack.onclick = () => draw();
    status.textContent = 'Chargement…';
    const token = session;
    return Promise.all([ready().then(lookup), owner ? rpc('gx_pack_state',{p_album:false}) : guestState()]).then(([catalog,state]) => {
      if (session !== token) return;
      if (state && !Number.isInteger(state.remaining)) {
        status.textContent = 'Quota indisponible. Mets à jour boosters.sql dans Supabase.';
        return;
      }
      const size = catalog.size;
      types.hidden = false;
      Array.from(types.children).forEach((button,i) => {
        button.setAttribute('aria-pressed',String(premium === Boolean(i)));
        button.onclick = () => {
          if (premium === Boolean(i)) return;
          premium = Boolean(i);
          prepare();
        };
      });
      if (premium) {
        const credits = owner ? state.credits ?? 0 : 0;
        displayQuota({...state,wait:0});
        quota.textContent = owner ? `Solde · ${credits} éclats` : 'Connexion requise pour dépenser des éclats';
        action.textContent = `Ouvrir Prisme · ${premiumCost} éclats`;
        pack.setAttribute('aria-label',action.textContent);
        find('.bo-body b').textContent = 'Prisme';
        find('.bo-serial').textContent = 'GX / 5 CARTES';
        action.disabled = pack.disabled = !size || credits < premiumCost;
        status.textContent = !owner ? 'Les boosters classiques restent accessibles sans compte.'
          : credits < premiumCost ? `Il manque ${premiumCost-credits} éclats. Recycle tes doublons dans le catalogue.`
          : '5 cartes · Glisse sur le haut du sachet pour le déchirer';
        return;
      }
      displayQuota(state);
      for (const [n,button] of choices) {
        button.disabled = remaining<n;
        button.title = button.disabled ? `Il faut ${n} booster(s) disponibles` : `Jusqu’à ${5*n} cartes`;
      }
      choose(quantity>remaining ? 1 : quantity);
      selector.hidden = false;
      if (Number.isInteger(state?.credits)) {
        bonus.hidden = false;
        bonus.disabled = !size || state.credits < 10;
        bonus.textContent = `✦ Holo garantie · ${state.credits} éclats (coût 10)`;
      }
      find('.bo-body b').textContent = 'Toutes catégories';
      find('.bo-serial').textContent = 'GX / ' + Math.min(5,size) + (size > 1 ? ' CARTES' : ' CARTE');
      action.disabled = pack.disabled = !size || !remaining;
      status.textContent = !size ? 'Aucune fiche disponible' : action.disabled ? '' : 'Glisse sur le haut du sachet pour le déchirer';
    }).catch(() => {
      if (session === token) status.textContent = 'Boosters indisponibles. Vérifie la connexion et l’installation de boosters.sql.';
    });
  }
  let tearStart;
  const guide = find('.bo-guide');
  function trackCut(event) {
    if (tearStart === undefined || !event.isPrimary) return;
    const rect = guide.getBoundingClientRect();
    const progress = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    guide.style.setProperty('--cut', progress * 100 + '%');
  }
  function resetCut() {
    tearStart = undefined;
    guide.style.removeProperty('--cut');
  }
  pack.onpointerdown = event => {
    const rect = pack.getBoundingClientRect();
    if (pack.disabled || !event.isPrimary || event.button !== 0 || event.clientY > rect.top + rect.height * .25) return;
    tearStart = event.clientX;
    trackCut(event);
    pack.setPointerCapture(event.pointerId);
  };
  pack.onpointermove = trackCut;
  pack.onpointercancel = pack.onlostpointercapture = resetCut;
  pack.onpointerup = event => {
    if (tearStart === undefined || !event.isPrimary) return;
    const distance = Math.abs(event.clientX - tearStart);
    resetCut();
    if (distance > pack.offsetWidth * .32) {
      pack.addEventListener('click', e => e.stopImmediatePropagation(), {once:true,capture:true,signal:AbortSignal.timeout(350)});
      draw();
    }
  };
  async function draw(special = false) {
    if (special ? bonus.disabled || bonus.hidden : pack.disabled) return;
    if (!owner && (special || premium)) return;
    const count = special || premium ? 1 : quantity;
    if (remaining < count && !special && !premium) return;
    if (premium && !confirm(`Dépenser ${premiumCost} éclats pour ouvrir un booster Prisme de 5 cartes ?`)) return;
    types.hidden = true;
    selector.hidden = true;
    clearInterval(timer);
    bonus.hidden = true;
    audio.unlock();
    album.disabled = true;
    const id = ++session;
    pack.disabled = action.disabled = true;
    status.textContent = 'Préparation du tirage…';
    try {
      let state;
      // Include the price so an older deployment cannot charge the previous rate.
      if (owner) state = count>1 ? await rpc(count===10?'gx_open_ten':'gx_open_five',{}) :
        await rpc('gx_open_pack',{p_category:premium?'premium'+premiumCost:special?'bonus':'',p_series:''});
      else {
        const [catalog,rarities] = await Promise.all([lookup(),loadRarities()]);
        if (id !== session || owner) return;
        state = await guestDraw(catalog,rarities,count);
      }
      if (id !== session) return;
      album.disabled = false;
      if (!state.cards?.length) {
        await prepare();
        if (premium && session === id+1 && state.premium_unavailable) {
          status.textContent = 'Prisme nécessite 5 cartes classées dont une légendaire et une mythique dans le catalogue. Aucun débit.';
        } else if (premium && session === id+1 && state.cards?.length === 0) {
          status.textContent = 'Prisme indisponible. Vérifie premium.sql dans Supabase. Aucun débit.';
        } else if (state.cards?.length === 0 && session === id + 1) {
          status.textContent = 'Aucune carte classée disponible. Aucun booster ni éclat consommé.';
        }
        return;
      }
      const all = await lookup();
      if (id !== session) return;
      const cards = state.cards.map(({key,rank,holo}) => ({entry:all.get(key),rank,holo}))
        .filter(c => c.entry).sort((a,b) => a.rank - b.rank);
      if (!cards.length) {
        prepare();
        quota.textContent = 'Cartes enregistrées. Actualise le site pour les afficher.';
        return;
      }
      const highest = Math.max(...state.cards.map(card => card.rank));
      page.style.setProperty('--glow', colors[highest]);
      // Finish the router's entry motion before the pack takes over.
      for (const animation of page.getAnimations()) {
        if (animation.effect?.getComputedTiming().endTime < Infinity) animation.finish();
      }
      page.classList.toggle('bo-multi',count>1);
      page.classList.add('opening');
      quota.textContent = '';
      const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches ||
        document.documentElement.classList.contains('gx-no-motion');
      if (!reduced) audio.tear();
      status.textContent = 'Ouverture…';
      // Start loading the actual card images while the wrapper is opening.
      const opening = reduced ? null : new Promise(resolve => setTimeout(resolve, 1530));
      const progress = find('.bo-progress');
      const nodes = cards.map(({entry: {entity,item,number,total}, rank, holo}, i) => {
        const theme = number ? 'Image ' + number + '/' + total : tagNames(item)[0] || entity.label;
        const card = document.createElement('button');
        card.className = `bo-card tier-${rank}`;
        animateCard(card, holo);
        card.style.setProperty('--ink', colors[rank]);
        card.setAttribute('aria-label', 'Retourner la carte ' + (i + 1));
        card.innerHTML = `<span class="bo-tilt"><span class="bo-spin">
          <span class="bo-back"><span class="bo-seal"><span class="bo-mark"></span></span><small>GOON-DEX</small></span>
          <span class="bo-face">
            <img decoding="async" draggable="false" alt="">
            <strong>${ranks[rank]}${holo?' ✦ Holo':''}</strong><i class="bo-badge"></i>
            <span><small>${escapeHtml(theme)}</small><b>${escapeHtml(item.name)}</b></span>
          </span></span></span>`;
        const thumb = document.createElement('span');
        thumb.style.setProperty('--ink', colors[rank]);
        progress.append(thumb);
        card.hidden = true;
        deal.append(card);
        return card;
      });
      const images = nodes.map(node => node.querySelector('img'));
      function loadCard(i, priority, lazy = false) {
        const img = images[i];
        if (!img) return;
        if (priority === 'high' || !img.hasAttribute('src')) img.fetchPriority = priority;
        if (img.hasAttribute('src')) return;
        const {item,entity} = cards[i].entry;
        img.loading = lazy ? 'lazy' : 'eager';
        img.src = item.images?.[0] || entity.placeholderImage;
      }
      function preloadTurn(i) {
        loadCard(i,'high');
        if (navigator.connection?.saveData) return;
        loadCard(i+1,'low');
        loadCard(i+2,'low');
      }
      preloadTurn(0);
      if (opening) await opening;
      if (id !== session) return;
      page.classList.add('dealt');
      let index = 0, finished = false, busy = false;
      let skippedThumbnails = Promise.resolve();
      function markSeen(i) {
        const thumb = progress.children[i];
        if (thumb.classList.contains('visible')) return;
        thumb.classList.add('visible');
        if (images[i].hasAttribute('src')) {
          thumb.append(images[i].cloneNode());
        } else if (!navigator.connection?.saveData) {
          // A skip can span dozens of cards. Fill their small previews one at a time.
          skippedThumbnails = skippedThumbnails.then(() => {
            if (finished || session !== id) return;
            loadCard(i,'low');
            thumb.append(images[i].cloneNode());
            return images[i].decode().catch(() => {});
          });
        }
      }
      function labelCard(i) {
        const {entry:{item,entity},rank} = cards[i];
        nodes[i].setAttribute('aria-label', `${item.name}, ${ranks[rank]}${cards[i].holo?' holographique':''} — ${entity.label}`);
      }
      function summary() {
        clearReveal();
        finished = true;
        page.classList.add('summary');
        const ordered = nodes.map((_,i) => i).sort((a,b) => cards[b].rank - cards[a].rank);
        if (count>1) deal.replaceChildren(...ordered.map(i => nodes[i]));
        const middle = Math.floor(nodes.length / 2);
        page.style.setProperty('--glow', nodes[ordered[0]].style.getPropertyValue('--ink'));
        ordered.forEach((cardIndex, i) => {
          const card = nodes[cardIndex];
          loadCard(cardIndex, i < 5 ? 'high' : 'auto', i >= 5);
          const pos = middle + (i % 2 ? -1 : 1) * Math.ceil(i / 2);
          const x = pos - (nodes.length - 1) / 2;
          card.hidden = false;
          labelCard(cardIndex);
          card.classList.add('shown');
          card.style.cssText += `;--x:${x};--y:${Math.abs(x)};z-index:${10-i};animation-delay:${i*75}ms`;
          const {entity,item,original} = cards[cardIndex].entry;
          card.onclick = () => { open(entity,original || item); };
          card.onpointerdown = card.onpointerup = null;
        });
        status.textContent = (count>1 ? count+' boosters · '+nodes.length+' cartes · ' : '') + 'Sélectionne une carte pour voir sa fiche';
        action.textContent = 'Nouveau booster';
        action.onclick = prepare;
        action.focus({preventScroll:true});
      }
      function next() {
        if (busy || finished) return;
        clearReveal();
        busy = true;
        if (!reduced) audio.slide();
        const previous = nodes[index];
        const move = reduced ? null : previous.animate([
          {transform:'translateX(0)'}, {transform:'translateX(-85%) rotate(-18deg)',opacity:0}
        ], {duration:230, easing:'ease-in',fill:'forwards'});
        const advance = () => {
          if (finished || session !== id || previous !== nodes[index]) return;
          previous.hidden = true;
          move?.cancel();
          if (++index === nodes.length) summary();
          else show();
        };
        if (move) move.onfinish = advance;
        else advance();
      }
      function show() {
        if (index) preloadTurn(index);
        const card = nodes[index];
        const help = find('.bo-help');
        help.textContent = '';
        const current = () => !finished && session === id && nodes[index] === card;
        skip.disabled = index === nodes.length - 1;
        const {rank,entry:{entity,item,series,number,total}} = cards[index];
        page.style.setProperty('--glow', colors[rank]);
        card.hidden = false;
        card.focus({preventScroll:true});
        find('.bo-count').textContent = `${index+1} / ${nodes.length}`;
        status.textContent = '';
        let start;
        card.onpointerdown = e => { start = e.clientX; card.setPointerCapture(e.pointerId); };
        card.onpointerup = e => {
          if (Math.abs(e.clientX-start) > 40) next();
        };
        card.onclick = next;
        const tags = tagNames(item);
        const theme = series || tags[0];
        const hints = tags.filter(t => t !== theme).slice(0,2);
        const flip = () => {
          if (!current()) return;
          if (!reduced) audio.flip(rank);
          status.textContent = '';
          card.onclick = next;
          card.classList.add('shown');
          if (rank >= 4 && !reduced) {
            const mythic = rank === 5;
            const burst = document.createElement('span');
            burst.className = 'bo-burst ' + (mythic ? 'bo-mythic' : 'bo-legendary');
            burst.setAttribute('aria-hidden','true');
            burst.innerHTML = '<i class="bo-rays"></i><i class="bo-wave"></i><i class="bo-rays bo-gold"></i>';
            if (mythic) {
              burst.insertAdjacentHTML('beforeend','<i class="bo-wave bo-echo"></i><i class="bo-eclipse"></i><i class="bo-beam"></i>');
            }
            deal.before(burst);
            setTimeout(() => burst.remove(),mythic ? 2600 : 1850);
          }
          const reveal = () => {
            if (!current()) return;
            labelCard(index);
            markSeen(index);
            const details = [number ? 'Image ' + number + '/' + total : entity.label, ...hints];
            status.innerHTML = `<strong>${ranks[rank]}${cards[index].holo?' ✦ Holographique':''}</strong><b>${escapeHtml(item.name)}</b>
              <span>${theme && !series ? '<em>Série · ' + escapeHtml(theme) + '</em>　' : ''}${details.map(escapeHtml).join(' · ')}</span>`;
            busy = false;
            help.textContent = 'Clique, glisse ou appuie sur Espace';
            audio.reveal(rank);
            if (reduced) return;
            const count = 10 + rank * 9;
            for (let i=0; i<count; i++) {
              const spark = document.createElement('i');
              if (rank === 5 && i%3 === 0) spark.className = 'bo-comet';
              card.append(spark);
              const ray = `rotate(${360*i/count}deg)`;
              spark.animate([
                {transform:ray+' translateY(60px)',opacity:1},
                {transform:ray+` translateY(${155+Math.random()*160}px) scale(.1)`,opacity:0}
              ], {duration:650+rank*110,delay:rank===5 ? (i%3)*155 : 0}).onfinish = () => spark.remove();
            }
          };
          if (reduced) reveal();
          else setTimeout(reveal, 310);
        };
        function waitForFlip() {
          if (!current()) return;
          clearReveal();
          status.textContent = 'Appuie sur la carte pour la retourner';
          card.onclick = flip;
        }
        busy = true;
        if (reduced || rank < 4) return waitForFlip();
        setTimeout(() => {
          if (!current()) return;
          const teaser = document.createElement('div');
          teaser.className = 'bo-teaser';
          const duration = 2400;
          teaser.style.setProperty('--teaser-duration', duration + 'ms');
          teaser.setAttribute('role','status');
          teaser.innerHTML = `<div class="bo-hint">
            <div class="bo-emblem">${icon(entity.icon,'h-10 w-10')}</div>
            <div class="bo-clues">
              <small>Série :</small>
              <strong>${escapeHtml(entity.label)}</strong>
              <div>${tags.filter(t => t.toLowerCase() !== item.name.toLowerCase()).slice(0,2).map(t => '<span>#' + escapeHtml(t) + '</span>').join('')}</div>
            </div>
          </div>`;
          teaser.prepend(card.querySelector('img').cloneNode());
          page.classList.add('teasing');
          find('.bo-stage').append(teaser);
          audio.tease(rank);
          setTimeout(waitForFlip, duration);
        }, 280 + rank * 45);
      }
      action.disabled = false;
      skip.onclick = () => {
        if (finished || session !== id) return;
        const target = cards.findIndex((c,i) => i > index && c.rank >= 3);
        nodes[index].getAnimations().forEach(a => a.cancel());
        clearReveal();
        if (target < 0) return summary();
        nodes[index].hidden = true;
        while (index < target) markSeen(index++);
        show();
      };
      action.textContent = 'Tout révéler';
      action.onclick = () => { if (!finished) {
        nodes[index].getAnimations().forEach(a => a.cancel());
        summary();
      } };
      page.onkeydown = e => {
        if (e.code === 'Space' && e.target === nodes[index]) return;
        if (finished || session !== id || e.target.closest('.bo-tools, .bo-actions') || !['Space','ArrowRight'].includes(e.code) || e.target.closest('form')) return;
        e.preventDefault();
        next();
      };
      show();
    } catch (error) {
      if (id !== session) return;
      await prepare();
      if (session === id+1) status.textContent = count>1 && error.code==='PGRST202'
        ? `Ouverture ×${count} indisponible. Installe ${count===10?'open-ten':'open-five'}.sql dans Supabase.`
        : 'Tirage non confirmé. Vérifie ta collection avant de réessayer.';
    }
  }
  return { boosters: prepare, goonmaster: showAlbum };
}
