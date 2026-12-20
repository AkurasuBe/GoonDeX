import { setPreview } from '../utils/preview.js';
import { escapeHtml, formatTag, normalizeTags } from '../utils/dom.js';
import { icon } from '../utils/icons.js';
import { starsHtml } from '../utils/stars.js';
import { watchImage } from '../utils/imageFallback.js';
import { galleryImage, swipe } from '../utils/gallery.js';
import { goBack } from '../utils/router.js';
import { openLightbox } from './Lightbox.js';
import { incrementFap } from '../utils/auth.js';

/**
 * Fiche détaillée générique : hero flouté + galerie + lightbox + actions.
 * Remplace showXDetail / renderXDetailContent / changeXDetailImage.
 */
export function createDetailPage({ entity, getItems, onEdit, onDelete }) {
  const section = document.createElement('section');
  section.id = `page-${entity.key}-detail`;
  section.className = 'page hidden -mt-4 space-y-3 lg:-mt-6';
  section.innerHTML = `
    <div class="flex items-center justify-between gap-2">
      <button data-back class="gx-btn gx-btn-ghost min-w-0 px-2.5 py-1.5">
        ${icon('arrowLeft', 'h-3.5 w-3.5 shrink-0')}<span class="truncate">Retour · ${escapeHtml(entity.label)}</span>
      </button>
      <button type="button" class="gx-btn gx-btn-ghost shrink-0 px-2.5 py-1.5" data-share>Copier le lien</button>
    </div>
    <div id="${entity.key}-detail-content"></div>
  `;

  const content = section.querySelector(`#${entity.key}-detail-content`);
  if (entity.key === 'artists') {
    const trackLink = (event) => {
      if (event.button !== (event.type === 'auxclick' ? 1 : 0)) return;
      const link = event.target.closest('a[href]');
      if (!link || !['https:', 'http:'].includes(link.protocol) || link.origin === location.origin) return;
      incrementFap().catch((error) => console.warn('Fapometer indisponible', error.message));
    };
    content.addEventListener('click', trackLink);
    content.addEventListener('auxclick', trackLink);
  }
  let currentIndex = null;
  let imageIndex = 0;
  let thumbnailObserver;

  const back = section.querySelector('[data-back]');
  back.addEventListener('click', () => goBack(`${entity.key}-search`));
  const share = section.querySelector('[data-share]');
  share.onclick = async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      share.textContent = 'Lien copié';
      setTimeout(() => { share.textContent = 'Copier le lien'; }, 1800);
    } catch {
      prompt('Copier le lien de la fiche', location.href);
    }
  };
  let step;
  document.addEventListener('keydown', e => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    if (document.getElementById('gx-drawer-open')?.getAttribute('aria-expanded') === 'true') return;
    if (section.hidden || section.classList.contains('hidden') || e.altKey || e.ctrlKey || e.metaKey ||
        document.querySelector('[aria-modal=true]:not([inert])') || e.target.closest?.('input,textarea,select')) return;
    if (e.key === 'ArrowLeft') step?.(-1);
    if (e.key === 'ArrowRight') step?.(1);
  });

  function render() {
    const item = getItems()[currentIndex];
    if (!item) return;

    const images = item.images && item.images.length > 0 ? item.images : [entity.placeholderImage];
    const currentImg = images[imageIndex] || images[0];
    const total = images.length;

    const tagsHtml = normalizeTags(item.tags)
      .map(
        (t) =>
          `<span class="rounded-md border border-line bg-accent/15 px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-accent-hover">${escapeHtml(formatTag(t))}</span>`
      )
      .join(' ');

    const linksHtml = (item.links || [])
      .map(
        (l) => `
        <a href="${escapeHtml(l.url)}" target="_blank" rel="noopener" class="group flex items-center gap-2.5 rounded-lg border border-line bg-elevated px-3 py-2.5 text-xs text-muted transition-all duration-200 hover:border-accent/60 hover:text-fg">
          <span class="shrink-0 text-muted/70">${icon(entity.linkIcon, 'h-3.5 w-3.5')}</span>
          <span class="truncate">${escapeHtml(l.name)}</span>
          <span class="ml-auto shrink-0 text-muted/60 transition-transform group-hover:text-accent-hover motion-safe:group-hover:translate-x-0.5">${icon('externalLink', 'h-3.5 w-3.5')}</span>
        </a>`
      )
      .join('');

    const thumbHtml =
      total > 1
        ? `<div class="flex gap-2 overflow-x-auto pb-1">
            ${images
              .map(
                (img, idx) => `
              <button type="button" data-thumb="${idx}" aria-label="Visuel ${idx+1}" aria-pressed="${idx === imageIndex}" class="h-16 w-16 shrink-0 overflow-hidden rounded-lg border transition-all duration-200 ${
                idx === imageIndex
                  ? 'border-accent opacity-100'
                  : 'border-line opacity-50 hover:opacity-100'
              }">
                <img loading="lazy" decoding="async" fetchpriority="low" data-src="${escapeHtml(img)}" alt="" class="h-full w-full object-cover">
              </button>`
              )
              .join('')}
          </div>`
        : '';

    content.innerHTML = `
      <div class="mb-3">
        <div class="relative overflow-hidden rounded-2xl border border-line">
          <img src="${escapeHtml(images[0])}" alt="" aria-hidden="true" class="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover opacity-30 blur-3xl">
          <div class="pointer-events-none absolute inset-0 bg-gradient-to-t from-night via-night/85 to-night/40"></div>

          <div class="relative px-4 py-3 sm:px-5 sm:py-4">
            <div class="flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
              <div class="min-w-0">
                <p class="gx-eyebrow">${entity.label} · #${String(currentIndex + 1).padStart(3, '0')}</p>
                <h1 class="mt-1 break-words text-xl font-semibold leading-tight tracking-tight text-fg sm:text-2xl">${escapeHtml(item.name)}</h1>

              </div>
              <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
                <div class="flex items-center gap-2">
                  ${starsHtml(item.rating, 'h-4 w-4')}
                  <span class="text-[10px] uppercase tracking-[0.2em] text-muted">${(item.rating || 0)} / 5</span>
                </div>
                <span class="h-4 w-px bg-line"></span>
                <span class="gx-chip">${icon('images', 'h-3 w-3')} ${total} visuel${total > 1 ? 's' : ''}</span>
                ${
                  item.created_by
                    ? `<span class="h-4 w-px bg-line"></span>
                       <span class="text-[10px] uppercase tracking-[0.2em] text-muted">Ajouté par ${escapeHtml(item.created_by)}</span>`
                    : ''
                }
              </div>
            </div>

            ${tagsHtml ? `<div class="mt-2 flex flex-wrap gap-1.5">${tagsHtml}</div>` : ''}
          </div>
        </div>
      </div>

      <div class="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div class="min-w-0 space-y-4">
          <div class="relative flex items-center justify-center ${total > 1 ? 'h-[min(85svh,95vw)] px-[52px] sm:px-[72px]' : ''}">
            ${total > 1 ? `
              <button type="button" data-prev aria-label="Visuel précédent" class="absolute left-0 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-xl border border-line bg-surface text-fg transition-colors hover:border-accent/60 hover:text-accent-hover sm:h-14 sm:w-14">${icon('chevronLeft', 'h-7 w-7 sm:h-8 sm:w-8')}</button>
              <button type="button" data-next aria-label="Visuel suivant" class="absolute right-0 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-xl border border-line bg-surface text-fg transition-colors hover:border-accent/60 hover:text-accent-hover sm:h-14 sm:w-14">${icon('chevronRight', 'h-7 w-7 sm:h-8 sm:w-8')}</button>
            ` : ''}
            <div data-frame tabindex="0" role="button" aria-label="Agrandir le visuel" class="group relative inline-flex max-h-[85vh] max-w-full items-center justify-center rounded-2xl border border-line bg-surface p-2 sm:p-3">
              <img data-zoom fetchpriority="high" src="${escapeHtml(currentImg)}" alt="${escapeHtml(item.name)}" class="block h-auto ${total > 1 ? 'max-h-[calc(min(85svh,95vw)-26px)]' : 'max-h-[85vh]'} w-auto max-w-full cursor-zoom-in rounded-xl object-contain transition-transform duration-200 group-hover:scale-[1.01]">

              ${
                total > 1
                  ? `<div data-counter aria-live="polite" class="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-md border border-line bg-[#070709]/80 px-3 py-1 text-[10px] font-medium tracking-[0.2em] text-muted backdrop-blur-sm">${imageIndex + 1} / ${total}</div>`
                  : ''
              }

              <div class="pointer-events-none absolute right-2 top-2 rounded-md border border-line bg-[#070709]/80 p-2 text-muted opacity-0 backdrop-blur-sm transition-opacity duration-200 group-hover:opacity-100">
                ${icon('zoomIn', 'h-4 w-4')}
              </div>
            </div>
          </div>

          ${thumbHtml}
        </div>

        <aside class="space-y-4">
          <div class="gx-panel p-5">
            <p class="gx-eyebrow mb-3">Synopsis</p>
            <p class="whitespace-pre-line text-[13px] leading-relaxed text-muted">${escapeHtml(item.description) || '<span class="italic text-muted/70">Aucune description.</span>'}</p>
          </div>

          <div class="gx-panel p-5">
            <p class="gx-eyebrow mb-3">${entity.linksHeading}</p>
            <div class="max-h-56 space-y-2 overflow-y-auto">${linksHtml || '<p class="text-xs italic text-muted/70">Aucun lien disponible</p>'}</div>
          </div>

          <div class="flex gap-2">
            <button type="button" data-edit class="gx-btn gx-btn-ghost flex-1">${icon('pencil', 'h-3.5 w-3.5')}<span>Modifier</span></button>
            <button type="button" data-delete hidden class="gx-btn gx-btn-danger flex-1">${icon('trash', 'h-3.5 w-3.5')}<span>Supprimer</span></button>
          </div>
        </aside>
      </div>
    `;

    thumbnailObserver?.disconnect();
    content.querySelectorAll('img[src]').forEach(img => watchImage(img));
    const frame = content.querySelector('[data-frame]');
    frame.addEventListener('click', () => openLightbox(images, imageIndex));
    frame.addEventListener('keydown', event => {
      if (['Enter', ' '].includes(event.key)) {
        event.preventDefault();
        frame.click();
      }
    });
    step = null;
    if (total > 1) {
      const thumbs = [...content.querySelectorAll('[data-thumb]')];
      // Native lazy loading may fetch an entire horizontal strip of originals.
      thumbnailObserver = new IntersectionObserver((records, observer) => {
        for (const {target, isIntersecting} of records) {
          if (!isIntersecting || !target.isConnected) continue;
          observer.unobserve(target);
          setPreview(target, target.dataset.src, '64px');
          delete target.dataset.src;
        }
      }, {root:thumbs[0].parentElement, rootMargin:'0px 96px'});
      thumbs.forEach(thumb => thumbnailObserver.observe(thumb.querySelector('img')));
      step = galleryImage(frame, images, imageIndex, index => {
        const previous = imageIndex;
        imageIndex = index;
        frame.querySelector('[data-counter]').textContent = `${index + 1} / ${total}`;
        for (const i of [previous, index]) {
          const thumb = thumbs[i];
          thumb.setAttribute('aria-pressed', i === index);
          thumb.classList.toggle('border-accent', i === index);
          thumb.classList.toggle('border-line', i !== index);
          thumb.classList.toggle('opacity-50', i !== index);
          thumb.classList.toggle('opacity-100', i === index);
        }
        const thumb = thumbs[index];
        const rail = thumb.parentElement;
        rail.scrollLeft += thumb.getBoundingClientRect().left - rail.getBoundingClientRect().left
          - (rail.clientWidth - thumb.clientWidth) / 2;
      });
      swipe(frame.parentElement, step);
      content.querySelector('[data-prev]').onclick = () => step(-1);
      content.querySelector('[data-next]').onclick = () => step(1);
      thumbs.forEach((thumb, i) => thumb.onclick = () => step(0, i));
    }
    content.querySelector('[data-edit]').addEventListener('click', () => onEdit(item));
    content.querySelector('[data-delete]').addEventListener('click', () => onDelete(item));
  }

  return {
    section,
    open(index) {
      currentIndex = index;
      imageIndex = 0;
      render();
      back.querySelector('span').textContent = history.state?.from === 'home' ? 'Retour à l’accueil' : 'Retour · ' + entity.label;
    },
  };
}
