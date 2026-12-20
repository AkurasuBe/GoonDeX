import { escapeHtml } from './dom.js';

// Utiliser uniquement les variantes du même hébergeur. Les largeurs des
// couvertures à taille fixe sont estimées pour un portrait au format 5/7.
export function previewSet(src) {
  if (typeof src !== 'string' || !src.startsWith('https://') || /[\s,]/.test(src)) return '';
  let url;
  try { url = new URL(src); } catch { return ''; }
  if (url.username || url.password || url.hash) return '';
  const variants = [];
  if (url.hostname === 'wimg.rule34.xxx' && /^\/{1,2}images\/\d+\/[\w-]+\.(?:jpe?g|png|webp)$/i.test(url.pathname)
      && (!url.search || /^\?\d+$/.test(url.search))) {
    url.pathname = url.pathname.replace('/images/', '/thumbnails/').replace(/([^/]+)\.\w+$/, 'thumbnail_$1.jpg');
    url.search = '';
    variants.push(url.href + ' 180w', src + ' 1024w');
  } else if (url.hostname === 'omegascans.org' && url.pathname === '/_next/image' && url.searchParams.has('url')) {
    const width = Number(url.searchParams.get('w'));
    if (!Number.isInteger(width) || width <= 96) return '';
    for (const size of [96, 128, 256, 384, 640, 750]) {
      if (size >= width) break;
      url.searchParams.set('w', size);
      variants.push(url.href + ' ' + size + 'w');
    }
    variants.push(src + ' ' + width + 'w');
  } else if (url.hostname === 'pbs.twimg.com' && url.pathname.startsWith('/media/')
      && ['orig', 'large', 'medium'].includes(url.searchParams.get('name'))) {
    url.searchParams.set('name', 'small');
    variants.push(url.href + ' 480w', src + ' 1024w');
  }
  return variants.join(', ');
}

// Déclarer srcset avant src pour éviter de lancer deux téléchargements.
export function previewAttrs(src, fallbackSize = '240px') {
  const set = previewSet(src);
  const attrs = set ? `data-preview sizes="auto, ${escapeHtml(fallbackSize)}" srcset="${escapeHtml(set)}" ` : '';
  return attrs + `src="${escapeHtml(src)}"`;
}

// Les grilles peuvent être masquées à leur création. Attendre la mise en
// page avant de donner une URL au navigateur, puis suivre les préférences.
export function gridAttrs(src) {
  if (!globalThis.ResizeObserver || !previewSet(src)) return `src="${escapeHtml(src)}"`;
  return `data-grid-src="${escapeHtml(src)}"`;
}

export function observeGridImage(img) {
  const src = img.dataset.gridSrc;
  if (!src) return;
  delete img.dataset.gridSrc;
  const observer = new ResizeObserver(([entry]) => {
    const width = Math.ceil(entry.contentRect.width);
    if (!width) return;
    if (!img.hasAttribute('src')) setPreview(img, src, width + 'px');
    else if (img.hasAttribute('data-preview')) img.sizes = width + 'px';
    else observer.disconnect();
  });
  observer.observe(img);
}

export function setPreview(img, src, fallbackSize) {
  const set = previewSet(src);
  if (set) {
    img.dataset.preview = '';
    img.sizes = fallbackSize;
    img.srcset = set;
  }
  img.src = src;
}
