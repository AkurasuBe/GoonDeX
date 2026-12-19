import { watchImage } from './imageFallback.js';

export function swipe(element, step) {
  let start;
  element.addEventListener('touchstart', e => {
    start = e.touches.length === 1 ? e.touches[0] : null;
  }, { passive: true });
  element.addEventListener('touchend', e => {
    if (!start) return;
    const dx = e.changedTouches[0].clientX - start.clientX;
    const dy = e.changedTouches[0].clientY - start.clientY;
    if (Math.abs(dx) > Math.max(50, Math.abs(dy) * 1.5)) step(dx < 0 ? 1 : -1);
    start = null;
  });
}

export function galleryImage(frame, urls, initial, changed) {
  let index = initial;
  let request = 0;
  let image = frame.querySelector('[data-zoom]');
  const neighbors = new Map();
  function preload() {
    if (navigator.connection?.saveData || !frame.isConnected || frame.closest('.page.hidden')) return;
    const wanted = new Set([(index + 1) % urls.length, (index + urls.length - 1) % urls.length]);
    for (const i of neighbors.keys()) if (!wanted.has(i)) neighbors.delete(i);
    for (const i of wanted) {
      if (neighbors.has(i)) continue;
      const neighbor = new Image();
      neighbor.fetchPriority = 'low';
      neighbor.decoding = 'async';
      neighbor.src = urls[i];
      neighbors.set(i, neighbor);
    }
  }
  if (image.complete) requestAnimationFrame(preload);
  else image.addEventListener('load', preload, {once:true});
  return (delta, target) => {
    const version = ++request;
    index = target ?? (index + delta + urls.length) % urls.length;
    const next = neighbors.get(index) || new Image();
    next.decoding = 'async';
    neighbors.delete(index);
    next.fetchPriority = 'high';
    next.alt = image.alt;
    next.className = image.className;
    next.dataset.zoom = '';
    function present() {
      if (request !== version || !frame.isConnected) return;
      const previous = image;
      image = next;
      previous.replaceWith(next);
      if (!document.documentElement.classList.contains('gx-no-motion') && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const timing = { duration: 230, easing: 'ease-out' };
        previous.removeAttribute('data-zoom');
        previous.classList.add('absolute', 'pointer-events-none');
        frame.prepend(previous);
        previous.animate([{ opacity: 1 }, { opacity: 0 }], timing).onfinish = () => previous.remove();
        next.animate([{ opacity: 0 }, { opacity: 1 }], timing);
      }
      changed(index);
      preload();
    }
    if (!next.hasAttribute('src')) next.src = urls[index];
    watchImage(next);
    if (next.complete && next.naturalWidth) present();
    else next.addEventListener('load', present, { once: true });
  };
}
