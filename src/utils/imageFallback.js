import { observeGridImage } from './preview.js';

const FALLBACK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="500" viewBox="0 0 400 500">
  <rect width="400" height="500" fill="#0E0E12"/>
  <rect x="12" y="12" width="376" height="476" rx="16" fill="none" stroke="#E11D48" stroke-opacity="0.25" stroke-width="2" stroke-dasharray="9 7"/>
  <g fill="none" stroke="#E11D48" stroke-opacity="0.45" stroke-width="7" stroke-linecap="round" stroke-linejoin="round">
    <rect x="128" y="180" width="144" height="112" rx="14"/>
    <circle cx="166" cy="212" r="11"/>
    <path d="M136 278l36-36a13 13 0 0 1 18 0l24 24 12-12a13 13 0 0 1 18 0l16 16"/>
  </g>
  <path d="M140 320 268 172" stroke="#E11D48" stroke-width="8" stroke-linecap="round" opacity="0.85"/>
  <text x="200" y="372" text-anchor="middle" font-family="Inter, ui-sans-serif, system-ui, sans-serif" font-size="15" letter-spacing="3" fill="#F43F5E" fill-opacity="0.7">VISUEL INDISPONIBLE</text>
</svg>`;

export const FALLBACK_IMAGE = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(FALLBACK_SVG)}`;

const covers = new WeakMap();
const watched = new WeakSet();

// Only a real failure of the current request should replace the image.
// Slow, lazy and superseded requests must never be reported to moderation.
function handleFailure(img) {
  if (img.hasAttribute('data-no-fallback') || !img.complete || img.naturalWidth) return;
  const src = img.getAttribute('src');
  if (!src || src === FALLBACK_IMAGE) return;
  // Une miniature absente ne signifie pas que la fiche est cassée.
  if (img.hasAttribute('data-preview')) {
    img.removeAttribute('data-preview');
    img.removeAttribute('sizes');
    img.removeAttribute('srcset');
    return;
  }
  const source = img.currentSrc || img.src;
  if (source && !source.startsWith('data:')) {
    document.dispatchEvent(new CustomEvent('gx:image-error', { detail: source }));
  }
  img.removeAttribute('srcset');
  const cover = covers.get(img);
  if (cover && src === cover.urls[cover.index]) {
    // At most two alternatives, only on directory covers, never on a specific card.
    while (++cover.index < Math.min(3, cover.urls.length)) {
      const alternative = cover.urls[cover.index];
      if (alternative && !cover.urls.slice(0,cover.index).includes(alternative)) {
        img.src = alternative;
        return;
      }
    }
  }
  covers.delete(img);
  img.src = FALLBACK_IMAGE;
}

function onImageError(event) {
  if (event.target instanceof HTMLImageElement) handleFailure(event.target);
}

export function watchImage(img, urls) {
  if (!img || img.hasAttribute('data-no-fallback')) return img;
  img.decoding = 'async';
  observeGridImage(img);
  if (Array.isArray(urls) && urls.length > 1) covers.set(img, {urls,index:0});
  // Gallery images can finish before insertion into the document.
  if (!img.isConnected && !watched.has(img)) {
    watched.add(img);
    img.addEventListener('error', onImageError);
  }
  if (img.complete && !img.naturalWidth) handleFailure(img);
  return img;
}

export function initImageFallback() {
  window.addEventListener('error', event => {
    if (!watched.has(event.target)) onImageError(event);
  }, true);
}
