import { gridAttrs } from '../utils/preview.js';
import { favoriteButton, keyFor } from '../utils/library.js';
import { escapeHtml, formatTag, normalizeTags } from '../utils/dom.js';
import { icon } from '../utils/icons.js';
import { watchImage } from '../utils/imageFallback.js';

const MAX_TAGS = 3;

/**
 * Carte générique, partagée par les 4 catégories.
 * Remplace createArtistCard / createManhwaCard / createDoujinshiCard / createCosplayeuseCard.
 */
export function createCard(entity, item, index, onOpen, preview = false) {
  const card = document.createElement('article');
  card.className = 'gx-card group relative cursor-pointer';
  const tags = normalizeTags(item.tags);
  const visibleTags = tags.slice(0, MAX_TAGS);
  const extraTags = tags.length - visibleTags.length;

  const tagsHtml =
    visibleTags
      .map(
        (t) =>
          `<span class="rounded-md border border-line bg-accent/15 px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wider text-accent-hover">${escapeHtml(formatTag(t))}</span>`
      )
      .join('') + (extraTags > 0 ? `<span class="px-1 py-0.5 text-[9px] text-muted/70">+${extraTags}</span>` : '');

  const cover = (item.images && item.images[0]) || entity.placeholderImage;
  const rating = item.rating || 0;
  const linkLabel = item.links && item.links.length > 0 ? escapeHtml(item.links[0].name) : 'Aucun lien';

  card.innerHTML = `
    <div class="relative overflow-hidden rounded-xl border border-line bg-surface transition-all duration-200 group-hover:-translate-y-1 group-hover:border-accent/60 group-hover:bg-accent/5 group-hover:shadow-lift">
      <div class="relative aspect-[5/7] overflow-hidden bg-night">
        <img
          ${gridAttrs(cover)}
          alt="${escapeHtml(item.name)}"
          loading="lazy"
          class="h-full w-full object-cover opacity-90 transition-all duration-200 group-hover:scale-105 group-hover:opacity-100"
        >
        <div class="pointer-events-none absolute inset-0 bg-gradient-to-t from-surface via-transparent to-transparent"></div>

        ${
          rating > 0
            ? `<div class="gx-card-rating absolute right-2.5 top-2.5 flex items-center gap-1 rounded-md border border-line bg-[#070709]/80 px-1.5 py-1 backdrop-blur-sm">
                 <span class="text-accent">${icon('star', 'h-3 w-3', { fill: 'currentColor', strokeWidth: 1 })}</span>
                 <span class="text-[10px] font-semibold text-fg">${rating}</span>
               </div>`
            : ''
        }

        ${
          item.images && item.images.length > 1
            ? `<div class="absolute left-2.5 top-2.5 flex items-center gap-1 rounded-md border border-line bg-[#070709]/80 px-1.5 py-1 text-[10px] text-muted backdrop-blur-sm">
                 ${icon('images', 'h-3 w-3')}<span>${item.images.length}</span>
               </div>`
            : ''
        }

        <span class="absolute bottom-2 left-2.5 text-[10px] font-medium tracking-[0.2em] text-muted">#${String(index + 1).padStart(3, '0')}</span>
      </div>

      <div class="space-y-2.5 p-3.5">
        <h3 class="line-clamp-2 text-[13px] font-medium leading-snug text-fg transition-colors duration-200 group-hover:text-accent-hover">${escapeHtml(item.name)}</h3>
        <div class="gx-card-tags flex flex-wrap items-center gap-1">${tagsHtml}</div>
        <div class="flex items-center gap-1.5 pt-2.5 text-[10px] uppercase tracking-wider text-muted">
          <span class="shrink-0 text-muted/70">${icon(entity.linkIcon, 'h-3 w-3')}</span>
          <span class="truncate">${linkLabel}</span>
        </div>
      </div>
    </div>
  `;

  if (!preview) {
    const link = document.createElement('button');
    link.type = 'button';
    link.className = 'absolute inset-0 rounded-xl';
    link.setAttribute('aria-label', 'Voir la fiche de ' + item.name);
    link.onclick = () => onOpen(index);
    card.firstElementChild.append(link, favoriteButton(keyFor(entity, item), true));
  }
  watchImage(card.querySelector('img'), item.images);

  return card;
}
