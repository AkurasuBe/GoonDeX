import { createCard } from './Card.js';
import { escapeHtml } from '../utils/dom.js';
import { icon } from '../utils/icons.js';
import { StarPicker } from '../utils/stars.js';
import { createTagInput } from './TagInput.js';

const ROW_BTN = 'remove-row gx-btn gx-btn-danger shrink-0 !px-3';

/**
 * Formulaire générique (ajout & modification) pour les 4 catégories.
 * Remplace initXAddPage / addXImageInput / addXLinkInput / setXFormRating /
 * addEditXImageInput / addEditXLinkInput / setEditXFormRating et les 8 blocs onsubmit.
 */
export function createEntityForm({ entity, mode, getAllTags, onSubmit, onCancel }) {
  const isEdit = mode === 'edit';
  const labels = entity.add;

  const section = document.createElement('section');
  section.id = `page-${entity.key}-${mode}`;
  section.className = 'page hidden space-y-6';

  section.innerHTML = `
    <header class="mx-auto flex w-full max-w-3xl flex-wrap items-end justify-between gap-4">
      <div>
        <p class="gx-eyebrow">${entity.label} · ${isEdit ? 'Édition' : 'Nouvelle entrée'}</p>
        <h2 class="mt-2 text-xl font-semibold tracking-tight text-fg sm:text-2xl">${
          isEdit ? entity.edit.heading : entity.add.heading
        }</h2>
      </div>
      ${
        isEdit
          ? `<button type="button" data-cancel class="gx-btn gx-btn-ghost">${icon('x', 'h-3.5 w-3.5')}<span>Annuler</span></button>`
          : '<button data-clear type="button" class="gx-btn gx-btn-ghost">Effacer le brouillon</button>'
      }
    </header>

    <form data-form novalidate class="gx-panel mx-auto w-full max-w-3xl space-y-6 p-5 sm:p-8">
      <div class="space-y-4">
        <p class="gx-eyebrow">Identité</p>
        <div>
          <label class="gx-label">${labels.nameLabel}</label>
          <input type="text" data-name required class="gx-input">
        </div>
        <div>
          <label class="gx-label">${labels.imageLabel} · Couverture</label>
          <input type="url" data-primary required class="gx-input" placeholder="https://...">
        </div>
        <div>
          <label class="gx-label">${labels.extraImagesLabel}</label>
          <div data-images class="mb-2 space-y-2"></div>
          <button type="button" data-add-image class="inline-flex items-center gap-1.5 text-[11px] font-semibold text-accent transition-colors duration-200 hover:text-accent-hover">
            ${icon('plus', 'h-3 w-3')} Ajouter une autre image
          </button>
        </div>
      </div>

      <div data-preview class="hidden rounded-xl border border-line bg-night p-3">
        <p class="gx-eyebrow mb-3">Aperçu de la carte</p>
        <div class="flex flex-wrap gap-4">
          <div data-card class="pointer-events-none w-40" inert></div>
          <div data-strip class="flex min-w-0 flex-1 flex-wrap content-start gap-2"></div>
        </div>
      </div>
      <div class="gx-rule"></div>

      <div class="space-y-4">
        <p class="gx-eyebrow">Évaluation</p>
        <div>
          <label class="gx-label">${isEdit ? 'Note' : 'Note initiale'}</label>
          <div data-stars class="flex cursor-pointer items-center gap-1.5 py-1"></div>
          <input type="hidden" data-rating value="5">
        </div>
      </div>

      <div class="gx-rule"></div>

      <div class="space-y-4">
        <p class="gx-eyebrow">Contenu</p>
        <div>
          <label class="gx-label">${labels.descLabel} <span class="normal-case tracking-normal">(facultatif)</span></label>
          <textarea data-description rows="4" class="gx-input"></textarea>
        </div>
        <div class="relative">
          <label class="gx-label">${entity.tagLabel}</label>
          <div data-selected-tags class="mb-2 flex min-h-[42px] flex-wrap items-center gap-1.5 rounded-lg border border-line bg-night p-2"></div>
          <input type="text" data-tag-input class="gx-input" placeholder="${entity.tagPlaceholder}" autocomplete="off">
          <div data-tag-dropdown class="absolute left-0 right-0 z-50 mt-1 hidden max-h-40 overflow-y-auto rounded-lg border border-line bg-surface shadow-lift"></div>
        </div>
      </div>

      <div class="gx-rule"></div>

      <div class="space-y-4">
        <p class="gx-eyebrow">Références</p>
        <div>
          <label class="gx-label">${labels.linksLabel}</label>
          <div data-links class="mb-2 space-y-2"></div>
          <button type="button" data-add-link class="inline-flex items-center gap-1.5 text-[11px] font-semibold text-accent transition-colors duration-200 hover:text-accent-hover">
            ${icon('plus', 'h-3 w-3')} Ajouter un autre lien
          </button>
        </div>
      </div>

      <p data-error role="alert" class="empty:hidden rounded-lg border border-accent/40 bg-accent/5 p-3 text-sm text-fg"></p>
      <button type="submit" class="gx-btn gx-btn-primary w-full">${
        isEdit ? entity.edit.submitLabel : entity.add.submitLabel
      }</button>
    </form>
  `;

  const form = section.querySelector('[data-form]');
  const imagesContainer = section.querySelector('[data-images]');
  const linksContainer = section.querySelector('[data-links]');
  const starPicker = new StarPicker(section.querySelector('[data-stars]'), section.querySelector('[data-rating]'));

  let tags = [];
  const tagInput = createTagInput({
    input: section.querySelector('[data-tag-input]'),
    dropdown: section.querySelector('[data-tag-dropdown]'),
    container: section.querySelector('[data-selected-tags]'),
    getTags: () => tags,
    getAllTags,
  });

  const preview = form.querySelector('[data-preview]');
  const strip = form.querySelector('[data-strip]');
  const card = form.querySelector('[data-card]');
  let timer;
  let previousFields = [];
  let previousUrls = [];
  function refresh() {
    clearTimeout(timer);
    const fields = [...form.querySelectorAll('[data-primary],[data-extra-image]')];
    const urls = fields.map(field => field.value.trim());
    const valid = url => {
      try { return ['http:', 'https:'].includes(new URL(url).protocol); }
      catch { return false; }
    };
    preview.classList.toggle('hidden', !urls.some(Boolean));
    card.replaceChildren();
    if (!urls.some(Boolean)) {
      strip.replaceChildren();
      previousFields = [];
      previousUrls = [];
      return;
    }
    const item = {
      name: form.querySelector('[data-name]').value || 'Sans titre',
      rating: Number(form.querySelector('[data-rating]').value),
      tags, images: [valid(urls[0]) ? urls[0] : entity.placeholderImage, ...urls.slice(1).filter(valid)],
      links: [...form.querySelectorAll('[data-link-name]')].filter(el => el.value).map(el => ({ name: el.value })),
    };
    card.append(createCard(entity, item, 0, () => {}, true));
    if (fields.length === previousFields.length &&
        fields.every((field, i) => field === previousFields[i] && urls[i] === previousUrls[i])) return;
    previousFields = fields;
    previousUrls = urls;
    strip.replaceChildren();
    urls.forEach((url, i) => {
      const tile = document.createElement('div');
      tile.className = 'w-24 space-y-1 text-center text-xs text-muted';
      tile.innerHTML = `<p>${i ? 'Image ' + (i + 1) : 'Couverture'}</p>
        <div class="grid h-24 place-items-center overflow-hidden rounded-lg border border-line bg-surface"></div>
        <div class="flex justify-center gap-1"></div>`;
      const box = tile.children[1];
      box.textContent = url ? 'URL invalide' : 'Vide';
      if (valid(url)) {
        const img = new Image();
        img.className = 'h-24 w-full object-cover';
        img.dataset.noFallback = '';
        img.alt = '';
        img.decoding = 'async';
        img.loading = 'lazy';
        img.onerror = () => { box.textContent = 'Inaccessible'; };
        img.src = url;
        box.replaceChildren(img);
      }
      for (const delta of [-1, 1]) {
        const j = i + delta;
        if (!fields[j]) continue;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'gx-btn gx-btn-ghost h-11 w-11';
        btn.setAttribute('aria-label', 'Déplacer le visuel ' + (i + 1) + ' en position ' + (j + 1));
        btn.textContent = delta < 0 ? '←' : '→';
        btn.onclick = () => {
          [fields[i].value, fields[j].value] = [fields[j].value, fields[i].value];
          clearError();
          refresh();
        };
        tile.lastElementChild.append(btn);
      }
      strip.append(tile);
    });
  }
  function schedulePreview() {
    clearTimeout(timer);
    timer = setTimeout(refresh, 300);
  }
  form.addEventListener('input', event => {
    if (event.target.matches('[data-name],[data-primary],[data-extra-image],[data-link-name]')) schedulePreview();
  });
  form.addEventListener('click', event => {
    if (event.target.closest('[data-stars], [data-selected-tags], [data-tag-dropdown], [data-add-image], .remove-row')) schedulePreview();
  }, true);
  form.querySelector('[data-tag-input]').addEventListener('keydown', event => {
    if (event.key === 'Enter') schedulePreview();
  });
  form.querySelectorAll('label').forEach((label, i) => {
    const field = label.parentElement.querySelector('input:not([type=hidden]), textarea');
    if (field && !field.closest('[data-links], [data-images]')) {
      field.id = section.id + '-field-' + i;
      label.htmlFor = field.id;
    }
  });

  function addImageInput(value = '') {
    const div = document.createElement('div');
    div.className = 'flex gap-2';
    div.innerHTML = `
      <input type="url" value="${escapeHtml(value)}" aria-label="Image supplémentaire" data-extra-image class="gx-input" placeholder="https://...">
      <button type="button" class="${ROW_BTN}" aria-label="Retirer cette image">${icon('x', 'h-3.5 w-3.5')}</button>
    `;
    div.querySelector('.remove-row').addEventListener('click', () => div.remove());
    imagesContainer.appendChild(div);
  }

  function addLinkInput(name = '', url = '') {
    const div = document.createElement('div');
    div.className = 'flex gap-2';
    div.innerHTML = `
      <input type="text" value="${escapeHtml(name)}" aria-label="Nom du site" data-link-name class="gx-input w-1/3" placeholder="Nom du site">
      <input type="url" value="${escapeHtml(url)}" aria-label="Adresse du site" data-link-url class="gx-input w-2/3" placeholder="https://...">
      <button type="button" class="${ROW_BTN}" aria-label="Retirer ce lien">${icon('x', 'h-3.5 w-3.5')}</button>
    `;
    div.querySelector('.remove-row').addEventListener('click', () => div.remove());
    linksContainer.appendChild(div);
  }

  section.querySelector('[data-add-image]').addEventListener('click', () => addImageInput());
  section.querySelector('[data-add-link]').addEventListener('click', () => addLinkInput());

  const cancelBtn = section.querySelector('[data-cancel]');
  if (cancelBtn) cancelBtn.addEventListener('click', () => onCancel && onCancel());

  const submit = form.querySelector('[type="submit"]');
  const errorBox = form.querySelector('[data-error]');
  function clearError() {
    errorBox.textContent = '';
    const invalid = form.querySelector('[aria-invalid]');
    invalid?.removeAttribute('aria-invalid');
    invalid?.removeAttribute('aria-describedby');
    form.querySelector('[data-inline-error]')?.remove();
  }
  form.addEventListener('input', clearError);
  form.addEventListener('click', event => {
    if (event.target.closest('.remove-row')) clearError();
  }, true);

  function reset() {
    clearError();
    form.reset();
    imagesContainer.innerHTML = '';
    linksContainer.innerHTML = '';
    addLinkInput();
    tags = [];
    tagInput.renderSelected();
    starPicker.set(5);
    refresh();
  }

  function fill(item) {
    clearError();
    section.querySelector('[data-name]').value = item.name || '';
    section.querySelector('[data-primary]').value = (item.images && item.images[0]) || '';
    section.querySelector('[data-description]').value = item.description || '';
    starPicker.set(item.rating || 5);

    tags = [...(item.tags || [])];
    tagInput.renderSelected();

    imagesContainer.innerHTML = '';
    if (item.images && item.images.length > 1) {
      item.images.slice(1).forEach((img) => addImageInput(img));
    }

    linksContainer.innerHTML = '';
    if (item.links && item.links.length > 0) {
      item.links.forEach((l) => addLinkInput(l.name, l.url));
    } else {
      addLinkInput();
    }
    refresh();
  }

  section.querySelector('[data-clear]')?.addEventListener('click', () => {
    if (confirm('Effacer les informations saisies ?')) reset();
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (submit.disabled) return;
    clearError();
    for (const field of form.querySelectorAll('input, textarea')) {
      let message = '';
      if (field.required && !field.value.trim()) message = 'Ce champ est obligatoire.';
      else if (field.type === 'url' && field.value && (!field.validity.valid || !/^https?:\/\//i.test(field.value))) {
        message = 'Saisissez une adresse complète, par exemple https://exemple.fr/image.jpg.';
      } else if (field.matches('[data-link-url], [data-link-name]') && !field.value.trim()
          && field.parentElement.querySelector(field.type === 'url' ? '[data-link-name]' : '[data-link-url]').value.trim()) {
        message = 'Indiquez le nom et l’adresse du site ou retirez ce lien.';
      } else if (!field.validity.valid) message = field.validationMessage;
      if (message) {
        field.setAttribute('aria-invalid', 'true');
        const note = document.createElement('p');
        note.id = section.id + '-field-error';
        note.dataset.inlineError = '';
        note.className = 'mt-1 text-xs text-accent-hover';
        note.textContent = message;
        field.setAttribute('aria-describedby', note.id);
        const row = field.closest('[data-images] > div, [data-links] > div');
        (row || field).after(note);
        field.focus();
        return;
      }
    }

    const name = section.querySelector('[data-name]').value.trim();
    const primaryImg = section.querySelector('[data-primary]').value.trim();
    const description = section.querySelector('[data-description]').value.trim();
    const rating = parseInt(section.querySelector('[data-rating]').value, 10) || 5;

    const extraImgs = Array.from(section.querySelectorAll('[data-extra-image]'))
      .map((i) => i.value.trim())
      .filter(Boolean);
    const images = [primaryImg, ...extraImgs];

    const linkNames = Array.from(section.querySelectorAll('[data-link-name]'));
    const linkUrls = Array.from(section.querySelectorAll('[data-link-url]'));
    const links = [];
    linkNames.forEach((nameInput, i) => {
      const urlInput = linkUrls[i];
      if (nameInput.value.trim() && urlInput && urlInput.value.trim()) {
        links.push({ name: nameInput.value.trim(), url: urlInput.value.trim() });
      }
    });

    const label = submit.textContent;
    submit.disabled = true;
    submit.textContent = 'Enregistrement…';
    form.setAttribute('aria-busy', 'true');
    try {
      await onSubmit({ name, images, description, rating, tags: [...tags], links });
      if (!isEdit) reset();
    } catch (error) {
      if (error.code === 'cancelled') return;
      console.warn('Enregistrement impossible', error);
      const messages = {
        '23505': 'Cette entrée existe déjà dans la collection.',
        '42501': 'Votre compte ne permet pas cette opération.',
      };
      errorBox.textContent = messages[error.code] || 'Enregistrement impossible. Vérifiez votre connexion et réessayez.';
    } finally {
      submit.disabled = false;
      submit.textContent = label;
      form.removeAttribute('aria-busy');
    }
  });

  if (!isEdit) reset();

  return { section, reset, fill, refresh };
}
