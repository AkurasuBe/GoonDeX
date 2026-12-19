import { registerPage } from '../utils/router.js';
import { createCard } from './Card.js';

const storage = 'gx-display-v1';
const defaults = { layout:'grid', shape:'portrait', strict:false, compact:false, tags:true, ratings:true, motion:true, start:'home' };

export function initSettings({ entries, open, ready }) {
  const values = { ...defaults };
  try { Object.assign(values, JSON.parse(localStorage.getItem(storage))); } catch { /* Première visite. */ }
  const page = document.createElement('section');
  page.className = 'page hidden mx-auto max-w-4xl space-y-5';
  page.id = 'page-settings';
  page.innerHTML = `<h1 class="text-2xl font-semibold">Préférences d’affichage</h1>
    <p class="text-sm text-muted">Ces choix s’appliquent à ce navigateur.</p>
    <form class="gx-panel space-y-5 p-4 sm:p-6">
      <div class="grid gap-4 sm:grid-cols-3">
        <label class="text-sm">Présentation<select name="layout" class="gx-input mt-2"><option value="grid">Grille</option><option value="list">Liste</option></select></label>
        <label class="text-sm">Format des cartes<select name="shape" class="gx-input mt-2"><option value="portrait">Portrait</option><option value="square">Carré</option><option value="auto">Adaptatif</option></select></label>
        <label class="text-sm">Au démarrage<select name="start" class="gx-input mt-2">
          <option value="home">Accueil</option><option value="discover">Découverte</option><option value="favorites">Favoris</option>
          <option value="trends">Tendances</option><option value="videos">Vidéos</option><option value="porndex-videos">Vidéos PornDeX</option><option value="history">Historique</option>
        </select></label>
      </div>
      <div class="grid sm:grid-cols-2">${Object.entries({strict:'Mode discret (D) · garder le flou au survol',compact:'Mode compact',tags:'Afficher les tags',ratings:'Afficher les notes',motion:'Autoriser les animations'}).map(([name,label]) =>
        `<label class="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" name="${name}" class="h-4 w-4 accent-accent">${label}</label>`).join('')}</div>
      <button type="button" class="gx-btn gx-btn-ghost">Réinitialiser l’affichage</button>
    </form>
    <div class="gx-panel space-y-3 p-4"><h2 class="font-semibold">Installer GOON-DEX</h2>
      <p class="text-sm text-muted">Dans le menu du navigateur, choisis Installer ou Ajouter à l’écran d’accueil. Le catalogue nécessite une connexion.</p>
      <button data-install hidden class="gx-btn gx-btn-primary">Installer</button>
    </div>
    <h2 class="gx-eyebrow">Aperçu</h2><div class="gx-grid"></div>`;
  document.getElementById('app-main').append(page);
  const install = page.querySelector('[data-install]');
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    install.hidden = false;
    install.onclick = async () => { install.hidden = true; await event.prompt(); };
  });
  const form = page.querySelector('form');
  function apply() {
    const root = document.documentElement;
    for (const [key, value] of Object.entries(defaults)) {
      const field = form.elements[key];
      if (typeof value === 'boolean') field.checked = values[key];
      else {
        field.value = values[key];
        if (!field.value) field.value = values[key] = value;
      }
    }
    root.classList.toggle('gx-strict',values.strict);
    root.dataset.layout = values.layout;
    root.dataset.shape = values.shape;
    root.classList.toggle('gx-compact', values.compact);
    root.classList.toggle('gx-no-tags', !values.tags);
    root.classList.toggle('gx-no-ratings', !values.ratings);
    root.classList.toggle('gx-no-motion', !values.motion);
    root.dataset.start = values.start;
    try { localStorage.setItem(storage, JSON.stringify(values)); } catch { /* Réglages en mémoire. */ }
  }
  form.onchange = event => {
    const field = event.target;
    values[field.name] = field.type === 'checkbox' ? field.checked : field.value;
    apply();
  };
  form.querySelector('button').onclick = () => { Object.assign(values, defaults); apply(); };
  apply();
  registerPage('settings', async () => {
    await ready();
    page.querySelector('.gx-grid').replaceChildren(...entries().slice(0, 3).map(({entity,item,index}) =>
      createCard(entity,item,index,() => open(entity,item))));
  });
}
