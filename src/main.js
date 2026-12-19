import { initBoosterRoutes } from './components/BoosterRoutes.js';
import { canonicalUrl } from './utils/duplicates.js';
import { initProfile, avatarHtml } from './components/Profile.js';
import { initSettings } from './components/Settings.js';
import { initCommunity } from './components/Community.js';
import { initVideos } from './components/Videos.js';
import { initLibrary, recordVisit, keyFor } from './utils/library.js';
import { initShelves } from './components/Library.js';
import { initDiscovery } from './components/Discovery.js';
let shelves;
let community;
const videoPages = new Map();
import './style.css';
import { ENTITIES } from './config/entities.js';
const catalogs = [
  {label:'Catalogue', keys:['artists','manhwas','doujinshis'], route:'videos', people:['artists']},
  {label:'PornDeX', keys:['actrices','cosplayeuses'], route:'porndex-videos', people:['actrices','cosplayeuses']}
];
for (const group of catalogs) {
  group.items = group.keys.map(key=>ENTITIES.find(e=>e.key===key));
  group.items.push({key:group.route,video:true,icon:'play',tagline:group.label,
    label:group.route==='videos'?'Vidéos':'Vidéos PornDeX',placeholderImage:'./favicon-web.png'});
}
const catalogItems = catalogs.flatMap(group=>group.items);
import { entityService } from './services/supabaseClient.js';
import { registerPage, registerLazyPage, switchPage, startRouter, goBack } from './utils/router.js';
import { hydrateIcons } from './utils/icons.js';
import { normalizeTags, escapeHtml, searchText } from './utils/dom.js';
import { initImageFallback } from './utils/imageFallback.js';
import { initAuth, onAuthChange, getUsername, signOut, syncCardSize } from './utils/auth.js';
import { toast } from './components/Toast.js';
import { initLightbox } from './components/Lightbox.js';
import { initAuthModal } from './components/AuthModal.js';
import { createSearchPage } from './components/SearchPage.js';
import { createDetailPage } from './components/DetailPage.js';
import { createEntityForm } from './components/EntityForm.js';
import { createHomeDashboard } from './components/HomeDashboard.js';
import { createGlobalSearch } from './components/GlobalSearch.js';

/** État applicatif : une entrée par catégorie. */
const store = {};
const editTargets = {};
const searchPages = {};
const loadedAt = new Map();
const pending = new Map();
const searches = [];
let dashboard = null;

/** Nombre de requêtes Supabase en cours (pilote les squelettes de l'accueil). */
let activeLoads = 0;

const SIDEBAR_KEY = 'goondex_sidebar';
const CARD_SIZE_KEY = 'goondex_card_size';

/** Tailles d'aperçus proposées dans les préférences. */
const CARD_SIZES = [
  { value: 'sm', label: 'Petit' },
  { value: 'md', label: 'Moyen' },
  { value: 'lg', label: 'Grand' },
];

let authModal = null;

function ensureDarkTheme() {
  document.documentElement.classList.add('dark');
  localStorage.setItem('goondex_theme', 'dark');
}

/* --- COLONNE LATÉRALE COMPACTABLE (style Gemini) --- */
function initSidebar() {
  const root = document.documentElement;
  const sidebar = document.getElementById('app-sidebar');
  const toggle = document.getElementById('gx-sidebar-toggle');
  const drawerOpen = document.getElementById('gx-drawer-open');
  const overlay = document.getElementById('gx-drawer-overlay');

  // Repliée par défaut ; l'état est ensuite mémorisé à chaque basculement.
  root.dataset.sidebar = localStorage.getItem(SIDEBAR_KEY) === 'expanded' ? 'expanded' : 'collapsed';

  function syncToggleLabel() {
    if (!toggle) return;
    const isCollapsed = root.dataset.sidebar === 'collapsed';
    const label = window.innerWidth < 1024 ? 'Fermer le menu' : isCollapsed ? 'Déplier le panneau' : 'Replier le panneau';
    toggle.setAttribute('title', label);
    toggle.setAttribute('aria-label', label);
  }

  function setCollapsed(collapsed) {
    root.dataset.sidebar = collapsed ? 'collapsed' : 'expanded';
    localStorage.setItem(SIDEBAR_KEY, collapsed ? 'collapsed' : 'expanded');
    syncToggleLabel();
  }

  syncToggleLabel();
  toggle.addEventListener('click', () => {
    if (desktop.matches) setCollapsed(root.dataset.sidebar !== 'collapsed');
    else {
      closeDrawer();
      drawerOpen.focus();
    }
  });

  // Tiroir repliable sur mobile.
  const desktop = window.matchMedia('(min-width: 1024px)');
  const openDrawer = () => {
    sidebar.inert = false;
    drawerOpen.setAttribute('aria-expanded', 'true');
    toggle.focus({ preventScroll: true });
    if (sidebar) sidebar.classList.remove('-translate-x-full');
    if (overlay) overlay.classList.remove('hidden');
  };
  const closeDrawer = () => {
    sidebar.inert = !desktop.matches;
    drawerOpen.setAttribute('aria-expanded', 'false');
    if (sidebar) sidebar.classList.add('-translate-x-full');
    if (overlay) overlay.classList.add('hidden');
  };
  closeDrawer();
  desktop.addEventListener('change', closeDrawer);
  document.addEventListener('gx:navigate', closeDrawer);
  desktop.addEventListener('change', syncToggleLabel);
  drawerOpen.addEventListener('click', openDrawer);
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || overlay.classList.contains('hidden')) return;
    if (sidebar.querySelector('[aria-expanded="true"]') || document.querySelector('#auth-modal:not(.opacity-0)')) return;
    closeDrawer();
    drawerOpen.focus();
  });
  if (overlay) overlay.addEventListener('click', closeDrawer);

  // Referme le tiroir après une navigation (mobile uniquement).
  document.addEventListener('click', (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (target && target.closest('[data-page]') && window.innerWidth < 1024) closeDrawer();
  });
}

/* --- MENU « AJOUTER » : un seul bouton, puis choix du type de contenu --- */
function initAddMenu() {
  const toggle = document.getElementById('gx-add-menu-toggle');
  const menu = document.getElementById('gx-add-menu');
  if (!toggle || !menu) return;

  const choices = catalogItems;
  menu.innerHTML = choices.map(
    (entity) => `
      <button type="button" role="menuitem" data-page="${entity.key}-add" class="gx-menu-item group">
        <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-accent/10 text-accent transition-colors duration-200 group-hover:border-accent/60" data-icon="${entity.icon}" data-icon-class="h-4 w-4"></span>
        <span class="flex min-w-0 flex-col">
          <span class="truncate text-[13px] font-medium text-fg">${entity.label}</span>
          <span class="truncate text-[10px] uppercase tracking-[0.14em] text-muted">${entity.tagline}</span>
        </span>
      </button>`
  ).join('');
  hydrateIcons(menu);

  /** Ancre le menu au bouton (bureau) ou le centre dans la fenêtre (mobile). */
  function position() {
    const rect = toggle.getBoundingClientRect();
    const w = menu.offsetWidth;
    const h = menu.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const mobile = vw < 1024;

    let left = mobile ? (vw - w) / 2 : rect.right + 10;
    let top = mobile ? (vh - h) / 2 : rect.top;
    left = Math.min(Math.max(12, left), vw - w - 12);
    top = Math.min(Math.max(12, top), vh - h - 12);

    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
  }

  function show() {
    menu.classList.remove('hidden');
    position();
    toggle.setAttribute('aria-expanded', 'true');
  }
  function hide() {
    menu.classList.add('hidden');
    toggle.setAttribute('aria-expanded', 'false');
  }

  toggle.addEventListener('click', () => {
    if (menu.classList.contains('hidden')) show();
    else hide();
  });

  // Un choix referme le menu ; la navigation reste gérée par wireNavigation().
  menu.addEventListener('click', (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (target && target.closest('[data-page]')) hide();
  });

  document.addEventListener('click', (e) => {
    if (menu.classList.contains('hidden')) return;
    const target = e.target instanceof Element ? e.target : null;
    if (target && (menu.contains(target) || toggle.contains(target))) return;
    hide();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hide();
  });

  window.addEventListener('resize', hide);
  window.addEventListener('scroll', hide, true);
}

/* --- COMPTE UTILISATEUR & PRÉFÉRENCES D'AFFICHAGE --- */
/** Applique la taille d'aperçus aux grilles via <html data-card-size>. */
function applyCardSize(size) {
  const value = CARD_SIZES.some((s) => s.value === size) ? size : 'md';
  document.documentElement.dataset.cardSize = value;
  return value;
}

function initAccount() {
  const accountEl = document.getElementById('gx-account');
  const prefsMenu = document.getElementById('gx-prefs-menu');
  if (!accountEl || !prefsMenu) return;

  // Choix mémorisé localement : fonctionne même déconnecté.
  let cardSize = applyCardSize(localStorage.getItem(CARD_SIZE_KEY) || 'md');

  const prefsAnchor = () => accountEl.querySelector('#gx-pref-toggle');

  function renderPrefs() {
    prefsMenu.innerHTML = CARD_SIZES.map(
      (s) => `
      <button type="button" role="menuitemradio" data-size="${s.value}" aria-checked="${s.value === cardSize}" class="gx-menu-item">
        <span class="flex-1 text-left text-[13px] text-fg">${s.label}</span>
        <span class="${s.value === cardSize ? 'text-accent' : 'invisible'} shrink-0" data-icon="check" data-icon-class="h-4 w-4"></span>
      </button>`
    ).join('');
    prefsMenu.insertAdjacentHTML('beforeend', '<button role="menuitem" class="gx-menu-item text-xs" data-page="settings">Plus de réglages</button>');
    hydrateIcons(prefsMenu);
  }

  function showPrefs() {
    const anchor = prefsAnchor();
    if (!anchor) return;
    renderPrefs();
    prefsMenu.classList.remove('hidden');

    const rect = anchor.getBoundingClientRect();
    const w = prefsMenu.offsetWidth;
    const h = prefsMenu.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const mobile = vw < 1024;
    let left = mobile ? (vw - w) / 2 : rect.right + 10;
    let top = mobile ? (vh - h) / 2 : rect.bottom - h;
    left = Math.min(Math.max(12, left), vw - w - 12);
    top = Math.min(Math.max(12, top), vh - h - 12);
    prefsMenu.style.left = `${left}px`;
    prefsMenu.style.top = `${top}px`;
    anchor.setAttribute('aria-expanded', 'true');
  }

  function hidePrefs() {
    prefsMenu.classList.add('hidden');
    const anchor = prefsAnchor();
    if (anchor) anchor.setAttribute('aria-expanded', 'false');
  }

  function setCardSize(size) {
    cardSize = applyCardSize(size);
    localStorage.setItem(CARD_SIZE_KEY, cardSize);
    syncCardSize(cardSize); // sans effet si déconnecté
  }

  function wireEvents() {
    const openBtn = accountEl.querySelector('#gx-auth-open');
    if (openBtn) openBtn.addEventListener('click', () => authModal && authModal.open('signin'));

    const logoutBtn = accountEl.querySelector('#gx-auth-logout');
    if (logoutBtn)
      logoutBtn.addEventListener('click', async () => {
        hidePrefs();
        await signOut();
        toast.info('Vous êtes déconnecté.');
      });

    const prefBtn = prefsAnchor();
    if (prefBtn)
      prefBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (prefsMenu.classList.contains('hidden')) showPrefs();
        else hidePrefs();
      });
  }

  function renderAccount(user, profile) {
    if (user) {
      const username = (profile && profile.username) || user.username || 'Utilisateur';
      accountEl.innerHTML = `
        <button type="button" data-user data-page="profile" data-nav="profile" aria-label="Mon profil" class="gx-account-btn" title="${escapeHtml(username)} · Fapometer ${profile?.fap_count ?? '—'}">
          <span class="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-full bg-accent/15 text-[11px] font-semibold text-accent-hover">${avatarHtml(user)}</span>
          <span class="gx-hide-collapsed min-w-0 text-left">
            <span class="block truncate">${escapeHtml(username)}</span>
            <span class="block text-[11px] text-muted">Fapometer <strong id="gx-fap-count" aria-live="polite" class="text-accent tabular-nums">${profile?.fap_count ?? '—'}</strong></span>
          </span>
        </button>
        <div class="mt-1 flex items-center gap-1">
          <button id="gx-pref-toggle" type="button" class="gx-account-btn flex-1" title="Préférences" aria-haspopup="menu" aria-expanded="false">
            <span class="shrink-0" data-icon="sliders" data-icon-class="h-[18px] w-[18px]"></span>
            <span class="gx-hide-collapsed">Préférences</span>
          </button>
          <button id="gx-auth-logout" type="button" class="gx-account-btn w-auto shrink-0" title="Déconnexion" aria-label="Déconnexion">
            <span class="shrink-0" data-icon="logout" data-icon-class="h-[18px] w-[18px]"></span>
          </button>
        </div>`;
    } else {
      accountEl.innerHTML = `
        <button id="gx-auth-open" type="button" class="gx-account-btn" title="Se connecter">
          <span class="shrink-0" data-icon="user" data-icon-class="h-[18px] w-[18px]"></span>
          <span class="gx-hide-collapsed">Connexion</span>
        </button>`;
    }
    hydrateIcons(accountEl);
    wireEvents();
  }

  prefsMenu.addEventListener('click', (e) => {
    const target = e.target instanceof Element ? e.target : null;
    const btn = target && target.closest('[data-size]');
    if (!btn) { if (target?.closest('[data-page]')) hidePrefs(); return; }
    setCardSize(btn.dataset.size);
    hidePrefs();
  });

  document.addEventListener('click', (e) => {
    if (prefsMenu.classList.contains('hidden')) return;
    const target = e.target instanceof Element ? e.target : null;
    const anchor = prefsAnchor();
    if (target && (prefsMenu.contains(target) || (anchor && anchor.contains(target)))) return;
    hidePrefs();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hidePrefs();
  });
  window.addEventListener('resize', hidePrefs);
  window.addEventListener('scroll', hidePrefs, true);

  // Suit la connexion / déconnexion et adopte la préférence du profil.
  document.addEventListener('gx:cooldown', ({ detail }) => {
    toast.info(`Prochain point Fapometer dans ${Math.floor(detail / 60)} min ${detail % 60} s.`);
  });
  document.addEventListener('gx:fap', ({ detail }) => {
    const count = accountEl.querySelector('#gx-fap-count');
    if (count) {
      count.textContent = detail;
      count.closest('[data-user]').title = getUsername() + ' · Fapometer ' + detail;
    }
    toast.success('+1 Fapometer', 1800);
  });
  onAuthChange((user, profile) => {
    renderAccount(user, profile);
    if (user && profile && profile.card_size) {
      cardSize = applyCardSize(profile.card_size);
      localStorage.setItem(CARD_SIZE_KEY, cardSize);
    }
    if (!user) hidePrefs();
  });
}

/* --- NAVIGATION --- */
/**
 * Délégation d'événements au niveau du document : les clics fonctionnent pour
 * les boutons présents dans le HTML statique ET pour ceux créés dynamiquement
 * (cartes de l'accueil, etc.), sans dépendre de l'ordre d'initialisation.
 */
function wireNavigation() {
  document.addEventListener('click', (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;

    if (target.closest('[data-theme-toggle]')) {
      ensureDarkTheme();
      return;
    }

    const pageBtn = target.closest('[data-page]');
    if (pageBtn?.dataset.page.endsWith('videos-add')) switchPage(pageBtn.dataset.page.slice(0,-4), 'add');
    else if (pageBtn) switchPage(pageBtn.dataset.page);
  });
}

/** Ouvre la fiche détail d'une entrée précise (depuis la recherche, les derniers
 *  ajouts ou le tirage aléatoire de l'accueil). */
function openEntityItem(entity, item) {
  switchPage(`${entity.key}-detail`, String(item.id ?? item.name));
}

/* --- DONNÉES --- */
function loadEntity(entity, force = false) {
  const key = entity.key;
  if (pending.has(key) && !force) return pending.get(key);
  if (!force && Date.now() - (loadedAt.get(key) || 0) < 180000) return;
  const page = searchPages[key];
  const initial = !loadedAt.has(key);
  if (initial) {
    page.setLoading(true);
    activeLoads++;
    dashboard.setLoading(true);
  }
  const task = Promise.resolve().then(async () => {
    try {
      const { data, error } = await entityService.list(entity.table);
      if (error) throw error;
      if (pending.get(key) !== task) return;
      store[key] = (data || []).map(item => ({ ...item, tags: normalizeTags(item.tags) }));
      loadedAt.set(key, Date.now());
      page.setError(null);
      for (const group of catalogs) if (group.people.includes(key)) videoPages.get(group.route).refreshArtists();
      searches.forEach(search => search.refresh());
    } catch (error) {
      if (pending.get(key) !== task) return;
      console.warn('Chargement', error);
      loadedAt.delete(key);
      page.setError(() => loadEntity(entity, true));
    } finally {
      if (initial) activeLoads--;
      if (pending.get(key) === task) {
        pending.delete(key);
        page.setLoading(false);
      }
      dashboard.setLoading(activeLoads > 0);
      dashboard.refresh();
      if (!activeLoads) shelves?.render();
    }
  });
  pending.set(key, task);
  return task;
}

function checkDuplicate(entity, data, original) {
  const others = store[entity.key].filter(x => x !== original && (original?.id == null || x.id !== original.id));
  const title = text => searchText(text || '').replace(/[\s._-]+/g, '');
  const name = title(data.name);
  const links = item => [...(item.images || []), ...(item.links || []).map(x => x.url)].filter(Boolean);
  const urls = new Set(links(data).map(canonicalUrl));
  if (others.some(x => x.name?.trim().toLowerCase() === data.name.trim().toLowerCase())) {
    throw Object.assign(new Error('Doublon'), { code:'23505' });
  }
  const similar = others.find(x => (name && title(x.name) === name) || links(x).some(url => urls.has(canonicalUrl(url))));
  if (similar && !confirm('Le titre, une image ou un lien correspond à « ' + similar.name + ' ». Continuer ?')) {
    throw Object.assign(new Error('Annulé'), { code:'cancelled' });
  }
}

async function submitNew(entity, data) {
  await loadEntity(entity);
  checkDuplicate(entity, data);
  // Horodatage + traçabilité du créateur : garantit un created_at exploitable
  // par le tri des « Derniers ajouts » et un created_by renseigné (ou null).
  const payload = {
    ...data,
    created_at: data.created_at || new Date().toISOString(),
    created_by: getUsername() || null,
  };
  const { error } = await entityService.create(entity.table, payload);
  if (error) throw error;
  toast.success(`${data.name} a rejoint la collection ${entity.label}.`);
  await loadEntity(entity, true);
  switchPage(`${entity.key}-search`, null, true);
}

async function submitEdit(entity, data) {
  checkDuplicate(entity, data, editTargets[entity.key]);
  const { error } = await entityService.update(entity.table, editTargets[entity.key], data);
  if (error) throw error;
  toast.success('Modifications enregistrées.');
  await loadEntity(entity, true);
  switchPage(`${entity.key}-search`, null, true);
}

async function deleteItem(entity, item) {
  if (!community.isModerator() || !confirm(`Supprimer définitivement « ${item.name} » ?`)) return;
  const { error } = await entityService.remove(entity.table, item);
  if (error) {
    toast.error(`Suppression impossible : ${error.message}`);
    return;
  }
  toast.success(`${item.name} a été retiré du répertoire.`);
  await loadEntity(entity, true);
  switchPage(`${entity.key}-search`, null, true);
}

/* --- CONSTRUCTION DES PAGES D'UNE CATÉGORIE --- */
function buildEntity(entity) {
  store[entity.key] = [];

  let source;
  let tags;
  function getAllTags() {
    if (source !== store[entity.key]) {
      source = store[entity.key];
      tags = [...new Set(source.flatMap(item => item.tags))].sort();
    }
    return tags;
  }
  let addForm;
  let editForm;
  registerLazyPage(`${entity.key}-add`, () => {
    addForm = createEntityForm({
      entity, mode: 'add', getAllTags,
      onSubmit: data => submitNew(entity, data),
    });
    return addForm.section;
  }, () => addForm.refresh());

  const searchPage = createSearchPage({
    entity,
    getItems: () => store[entity.key],
    getAllTags,
    onOpenDetail: (index) => openEntityItem(entity, store[entity.key][index]),
    onAdd: () => switchPage(`${entity.key}-add`),
  });
  searchPages[entity.key] = searchPage;

  const detailPage = createDetailPage({
    entity,
    getItems: () => store[entity.key],
    onEdit: (item) => switchPage(`${entity.key}-edit`, String(item.id ?? item.name)),
    onDelete: (item) => deleteItem(entity, item),
  });
  for (const mode of ['edit', 'detail']) {
    const show = async (id) => {
      const view = mode === 'edit' ? editForm : detailPage;
      if (!loadedAt.has(entity.key)) await loadEntity(entity);
      await initAuth();
      if (view.section.classList.contains('hidden') || history.state?.item !== id) return;
      const index = store[entity.key].findIndex(item => String(item.id ?? item.name) === id);
      if (index < 0) {
        toast.error('Fiche indisponible.');
        switchPage(`${entity.key}-search`, null, true);
      } else if (mode === 'detail') {
        detailPage.open(index);
        const item = store[entity.key][index];
        recordVisit(keyFor(entity, item));
        shelves.decorate(view.section, entity, item);
        community.decorate(view.section, entity, item);
        const group = catalogs.find(g=>g.people.includes(entity.key));
        if (group) showArtistVideos(item,entity.key,group.route);
      } else {
        const item = store[entity.key][index];
        editTargets[entity.key] = item;
        if (editForm.item !== item) editForm.fill(item);
        editForm.item = item;
      }
    };
    if (mode === 'detail') registerPage(`${entity.key}-detail`, show);
    else registerLazyPage(`${entity.key}-edit`, () => {
      editForm = createEntityForm({
        entity, mode: 'edit', getAllTags,
        onCancel: () => goBack(`${entity.key}-search`),
        onSubmit: data => submitEdit(entity, data),
      });
      return editForm.section;
    }, show);
  }

  document.getElementById('app-main').append(searchPage.section, detailPage.section);

  registerPage(`${entity.key}-search`, () => {
    const task = loadEntity(entity);
    searchPage.show();
    if (!loadedAt.has(entity.key)) return task;
  });

}

function showArtistVideos(artist,key,route) {
  const section = document.querySelector('#page-'+key+'-detail:not(.hidden)');
  if (!section) return;
  section.querySelector('[data-artist-videos]')?.remove();
  const related = store[route].filter(video => searchText(video.tags[0].trim()) === searchText(artist.name.trim()));
  if (!related.length) return;
  const panel = document.createElement('div');
  panel.className = 'gx-panel space-y-3 p-4';
  panel.dataset.artistVideos = '';
  panel.innerHTML = '<p class="gx-eyebrow">Vidéos associées</p>';
  for (const video of related) {
    const button = document.createElement('button');
    button.className = 'gx-btn gx-btn-ghost w-full !justify-start break-all text-left';
    button.textContent = '▷ ' + video.name;
    button.onclick = () => switchPage(route, video.id);
    panel.append(button);
  }
  section.querySelector('aside').append(panel);
}

/** Recherche globale : header (toutes pages) + accueil. */
function initGlobalSearch() {
  const options = {
    entities: catalogItems,
    getItems: (key) => store[key] || [],
    onOpenItem: (entity,item) => entity.video ? switchPage(entity.key, item.id) : openEntityItem(entity,item),
  };

  searches.push(createGlobalSearch({
    ...options,
    input: document.getElementById('global-search-input'),
    resultsEl: document.getElementById('global-search-results'),
  }));

  searches.push(createGlobalSearch({
    ...options,
    input: document.getElementById('home-search-input'),
    resultsEl: document.getElementById('home-search-results'),
  }));
}

function initPageControls() {
  const privacy = document.getElementById('gx-discreet');
  function discreet(on) {
    conceal();
    document.documentElement.classList.toggle('gx-discreet', on);
    privacy.setAttribute('aria-pressed', String(on));
    localStorage.setItem('gx-discreet', String(on));
  }
  discreet(localStorage.getItem('gx-discreet') === 'true');
  privacy.onclick = () => discreet(privacy.getAttribute('aria-pressed') !== 'true');
  document.addEventListener('keydown', e => {
    if (e.key?.toLowerCase() === 'd' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey &&
        !e.target.closest?.('input,textarea,select,[contenteditable]')) privacy.click();
  });
  function conceal() {
    document.querySelectorAll('[data-unblur]').forEach(el => el.removeAttribute('data-unblur'));
  }
  document.addEventListener('gx:navigate', conceal);
  document.addEventListener('visibilitychange', conceal);
  document.addEventListener('click', event => {
    if (!document.documentElement.classList.contains('gx-discreet') || !matchMedia('(hover: none)').matches) return;
    const target = event.target.closest?.('article,[data-frame],[data-reveal],[data-latest],#lightbox-inner');
    const revealed = target?.hasAttribute('data-unblur');
    conceal();
    if (!target || revealed || event.target.closest('[data-favorite],#lightbox-close,#lightbox-next,#lightbox-prev')) return;
    event.preventDefault();
    event.stopPropagation();
    target.setAttribute('data-unblur', '');
  }, true);
  const up = document.getElementById('gx-up');
  up.onclick = () => window.scrollTo({ top: 0, behavior: document.documentElement.classList.contains('gx-no-motion') || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  window.addEventListener('scroll', () => up.classList.toggle('hidden', scrollY < 700), { passive: true });

  const sidebar = document.getElementById('app-sidebar');
  const tip = document.getElementById('gx-tip');
  const hide = () => tip.classList.add('hidden');
  function show(event) {
    const button = event.target.closest('[title]');
    if (!button?.title || document.documentElement.dataset.sidebar !== 'collapsed' || innerWidth < 1024) return;
    const rect = button.getBoundingClientRect();
    tip.textContent = button.title;
    tip.style.top = Math.min(innerHeight - 44, Math.max(4, rect.top + rect.height / 2 - 18)) + 'px';
    tip.classList.remove('hidden');
  }
  sidebar.addEventListener('mouseover', show);
  sidebar.addEventListener('focusin', show);
  for (const event of ['mouseout', 'focusout', 'click', 'scroll']) sidebar.addEventListener(event, hide, true);
  window.addEventListener('resize', hide);
  document.addEventListener('gx:navigate', hide);
}

function init() {
  ensureDarkTheme();
  initSidebar();
  initPageControls();
  initImageFallback();
  hydrateIcons();
  initLightbox();
  authModal = initAuthModal();
  initAccount();
  initLibrary();
  for (const {route,people} of catalogs) {
    store[route] = [];
    const profiles = () => people.flatMap(key=>(store[key] || []).map(({id,name})=>({id,name,key})));
    videoPages.set(route,initVideos(done=>authModal.open('signin',done),profiles,catalog=>{
      store[route] = catalog;
      searches.forEach(search=>search.refresh());
      dashboard?.renderCounters();
      const key = people.find(k=>history.state?.pageId===k+'-detail');
      if (key) {
        const artist = store[key].find(item=>String(item.id ?? item.name)===history.state.item);
        if (artist) showArtistVideos(artist,key,route);
      }
    },route));
  }
  const authReady = initAuth();
  dashboard = createHomeDashboard({
    catalogs,
    entities: ENTITIES,
    getItems: (key) => store[key] || [],
    onOpenItem: openEntityItem,
  });
  wireNavigation();
  initAddMenu();
  ENTITIES.forEach(buildEntity);
  initGlobalSearch();
  const ready = () => Promise.all([authReady, ...pending.values()]);
  shelves = initShelves({ entities: ENTITIES, getItems: key => store[key], open: openEntityItem, ready });
  const shared = { entries: shelves.entries, open: openEntityItem, ready, login: () => authModal.open('signin') };
  initDiscovery({ entities: ENTITIES, ...shared, isModerator: () => community?.isModerator() === true });
  initProfile(shared);
  let quiz;
  registerLazyPage('quiz', () => {
    const section = document.createElement('section');
    section.id = 'page-quiz';
    section.className = 'page hidden mx-auto max-w-5xl';
    return section;
  }, async () => {
    const section = document.getElementById('page-quiz');
    if (!quiz) section.textContent = 'Chargement du jeu…';
    try {
      const [{ createArtistQuiz }] = await Promise.all([import('./components/ArtistQuiz.js'), ready()]);
      if (section.classList.contains('hidden')) return;
      quiz ??= createArtistQuiz(section, () => store.artists || [], item => openEntityItem(ENTITIES.find(e => e.key === 'artists'), item));
      quiz();
    } catch {
      section.textContent = 'Jeu indisponible. Actualise la page pour réessayer.';
    }
  });
  initSettings(shared);
  community = initCommunity(shared);
  initBoosterRoutes({ ...shared, entities: ENTITIES, verifyModerator: community.verifyModerator });
  let visitedHome = Boolean(location.hash);
  registerPage('home', () => {
    shelves.render();
    if (visitedHome) dashboard.refreshLeaderboard();
    visitedHome = true;
    const tasks = ENTITIES.map(entity => loadEntity(entity));
    community.home();
    if (activeLoads) return Promise.all(tasks);
  });
  ENTITIES.forEach(entity => loadEntity(entity));
  startRouter();
  for (const [route,view] of videoPages) if (history.state.pageId!==route) authReady.then(()=>{
    if (history.state.pageId!==route) view.load();
  });
}

init();

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => console.warn('Installation hors ligne indisponible.'));
}
