import { registerPage } from '../utils/router.js';

export function initBoosterRoutes(options) {
  const page = document.createElement('section');
  page.id = 'page-boosters';
  page.className = 'page hidden booth';
  document.getElementById('app-main').append(page);
  const shelf = document.createElement('section');
  shelf.id = 'page-goonmaster';
  shelf.className = 'page hidden mx-auto w-full max-w-[1216px]';
  document.getElementById('app-main').append(shelf);

  let views, request = 0;
  for (const [id, root] of [['boosters', page], ['goonmaster', shelf]]) {
    async function show() {
      const current = ++request;
      if (!views) {
        root.textContent = 'Chargement…';
        try {
          const { initBoosters } = await import('./Boosters.js');
          if (current !== request || root.classList.contains('hidden')) return;
          page.replaceChildren();
          shelf.replaceChildren();
          views = initBoosters({ ...options, page, shelf });
        } catch {
          if (current !== request) return;
          const retry = document.createElement('button');
          retry.textContent = 'Chargement impossible. Réessayer';
          retry.onclick = show;
          root.replaceChildren(retry);
          return;
        }
      }
      return views[id]();
    }
    registerPage(id, show);
  }
}
