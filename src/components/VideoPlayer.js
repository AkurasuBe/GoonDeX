import { library } from '../utils/library.js';
import { icon } from '../utils/icons.js';

export function durationGroup(text) {
  const match = /^(?:(\d+):)?(\d{1,3}):([0-5]\d)$/.exec(String(text || '').trim());
  if (!match || (match[1] && +match[2] > 59)) return 'unknown';
  const seconds = Number(match[1] || 0) * 3600 + Number(match[2]) * 60 + Number(match[3]);
  return seconds < 300 ? 'short' : seconds < 1200 ? 'medium' : 'long';
}

// Une première image du média, sans extraire de pixels ni démarrer la lecture.
export function thumbnail(url) {
  const image = document.createElement('video');
  image.className = 'gx-poster h-full w-full object-cover';
  image.setAttribute('aria-hidden', 'true');
  image.muted = image.playsInline = true;
  image.preload = 'metadata';
  const source = new URL(url);
  if (!source.hash) source.hash = 't=0.1';
  image.dataset.src = source.href;
  return image;
}

export function previewScrub(area, video) {
  const progress = document.createElement('div');
  progress.className = 'absolute inset-x-0 bottom-0 h-1 origin-left bg-accent';
  progress.style.transform = 'scaleX(0)';
  area.append(progress);
  let frame;
  let ratio;
  const paint = value => { progress.style.transform = 'scaleX(' + value + ')'; };
  video.ontimeupdate = () => {
    if (video.duration && !frame) paint(video.currentTime / video.duration);
  };
  area.onpointermove = event => {
    if (event.pointerType !== 'mouse' || !Number.isFinite(video.duration) || !video.duration || !video.seekable.length) return;
    const rect = area.getBoundingClientRect();
    ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    paint(ratio);
    if (!frame) frame = setTimeout(() => {
      frame = null;
      video.currentTime = Math.min(video.duration - 0.01, Math.max(0, ratio * video.duration));
    }, 100);
  };
  return () => {
    clearTimeout(frame);
    area.onpointermove = video.ontimeupdate = null;
    progress.remove();
  };
}

export function createCinema(page,route) {
  const resumeKey = route==='videos' ? 'gx-resume:' : 'gx-porndex-resume:';
  const dialog = document.createElement('dialog');
  dialog.className = 'm-auto w-[96vw] max-w-6xl rounded-2xl border border-line bg-night text-fg backdrop:bg-black/95';
  dialog.setAttribute('aria-labelledby',route+'-film-title');
  dialog.innerHTML = `<header class="flex items-center justify-between gap-3 p-3">
    <h2 class="truncate text-sm font-semibold" id="${route}-film-title"></h2>
    <button class="gx-btn gx-btn-ghost" aria-label="Fermer le lecteur">${icon('x')}</button>
    </header>
    <video playsinline controls class="max-h-[70svh] w-full bg-black"></video>
    <footer class="flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
      <span role="status" class="text-muted"></span>
      <button data-next class="gx-btn gx-btn-ghost">Suivante</button>
      <button data-empty class="gx-btn gx-btn-ghost">Vider la file</button>
      <a target="_blank" rel="noopener noreferrer" class="gx-btn gx-btn-ghost">Ouvrir la source ${icon('externalLink')}</a>
    </footer>`;
  document.body.append(dialog);
  const player = dialog.querySelector('video');
  const message = dialog.querySelector('[role=status]');
  const source = dialog.querySelector('a');
  const queue = new Map();
  const next = dialog.querySelector('[data-next]');
  const empty = dialog.querySelector('[data-empty]');
  let current;
  let lastSave = 0;
  function refresh() {
    next.disabled = empty.disabled = !queue.size;
    next.textContent = 'Suivante (' + queue.size + ')';
    for (const b of page.querySelectorAll('[data-enqueue]')) {
      const queued = queue.has(b.dataset.enqueue);
      b.textContent = queued ? 'Retirer de la file' : '+ File';
      b.setAttribute('aria-pressed',String(queued));
    }
  }
  function advance() {
    const args = queue.values().next().value;
    if (args) play(...args);
  }
  function save() {
    if (!current || library().paused || !Number.isFinite(player.duration)) return;
    try {
      if (player.ended || player.currentTime >= player.duration - 3) localStorage.removeItem(current);
      else if (player.currentTime >= 3) localStorage.setItem(current,String(Math.floor(player.currentTime)));
    } catch { /* Stockage privé */ }
  }
  player.ontimeupdate = () => {
    if (Date.now() - lastSave > 5000) { save(); lastSave = Date.now(); }
  };
  player.onended = () => { save(); advance(); };
  next.onclick = advance;
  empty.onclick = () => { queue.clear(); refresh(); };
  window.addEventListener('pagehide',save);
  function close() {
    if (!dialog.open) return;
    save();
    current = null;
    player.onloadedmetadata = player.onplaying = player.onerror = null;
    player.pause();
    player.removeAttribute('src');
    player.load();
    dialog.close();
    document.documentElement.classList.remove('overflow-hidden');
  }
  dialog.querySelector('button').onclick = close;
  dialog.oncancel = event => { event.preventDefault(); close(); };
  dialog.onclick = event => { if (event.target === dialog) close(); };
  document.addEventListener('gx:navigate', close);
  document.getElementById('gx-discreet').addEventListener('click', close);
  function play(item, url, src, seen) {
    save();
    queue.delete(String(item.id));
    refresh();
    current = library().paused ? null : resumeKey + library().key + ':' + item.id;
    player.onloadedmetadata = () => {
      if (!current || library().paused) return;
      try {
        const at = Number(localStorage.getItem(current));
        if (at >= 3 && at < player.duration - 3) player.currentTime = at;
      } catch { /* Lecture depuis le début */ }
    };
    dialog.querySelector('h2').textContent = item.titleText;
    source.href = url;
    source.onclick = seen;
    message.textContent = src === url ? 'Vidéo originale' : 'Extrait uniquement · Vidéo complète sur le site source';
    player.onerror = () => { message.textContent = 'Lecture impossible. Ouvrez la source pour continuer.'; };
    player.onplaying = seen;
    player.src = src;
    if (!dialog.open) dialog.showModal();
    document.documentElement.classList.add('overflow-hidden');
    player.play().catch(() => { /* Les commandes natives restent accessibles. */ });
  }
  play.bindQueue = (button,item,...rest) => {
    const id = String(item.id);
    button.dataset.enqueue = id;
    button.textContent = queue.has(id) ? 'Retirer de la file' : '+ File';
    button.onclick = () => {
      if (queue.has(id)) queue.delete(id);
      else queue.set(id,[item,...rest]);
      refresh();
    };
  };
  play.reset = () => { close(); queue.clear(); refresh(); };
  play.clearHistory = () => {
    const prefix = resumeKey + library().key + ':';
    for (const key of Object.keys(localStorage)) if (key.startsWith(prefix)) localStorage.removeItem(key);
  };
  return play;
}
