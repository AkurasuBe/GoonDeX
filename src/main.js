import './style.css';
import { ENTITIES, DELETE_PASSWORD } from './config/entities.js';
import { entityService } from './services/supabaseClient.js';
import { registerPage, switchPage } from './utils/router.js';
import { hydrateIcons } from './utils/icons.js';
import { normalizeTags } from './utils/dom.js';
import { initImageFallback } from './utils/imageFallback.js';
import { toast } from './components/Toast.js';
import { initLightbox } from './components/Lightbox.js';
import { createSearchPage } from './components/SearchPage.js';
import { createDetailPage } from './components/DetailPage.js';
import { createEntityForm } from './components/EntityForm.js';
import { createHomeDashboard } from './components/HomeDashboard.js';
import { createGlobalSearch } from './components/GlobalSearch.js';

/** État applicatif : une entrée par catégorie. */
const store = {};
const editTargets = {};
const searchPages = {};
const detailPages = {};
let dashboard = null;

/** Nombre de requêtes Supabase en cours (pilote les squelettes de l'accueil). */
let activeLoads = 0;

const SIDEBAR_KEY = 'goondex_sidebar';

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
    const label = isCollapsed ? 'Déplier le panneau' : 'Replier le panneau';
    toggle.setAttribute('title', label);
    toggle.setAttribute('aria-label', label);
  }

  function setCollapsed(collapsed) {
    root.dataset.sidebar = collapsed ? 'collapsed' : 'expanded';
    localStorage.setItem(SIDEBAR_KEY, collapsed ? 'collapsed' : 'expanded');
    syncToggleLabel();
  }

  syncToggleLabel();
  if (toggle) toggle.addEventListener('click', () => setCollapsed(root.dataset.sidebar !== 'collapsed'));

  // Tiroir repliable sur mobile.
  const openDrawer = () => {
    if (sidebar) sidebar.classList.remove('-translate-x-full');
    if (overlay) overlay.classList.remove('hidden');
  };
  const closeDrawer = () => {
    if (sidebar) sidebar.classList.add('-translate-x-full');
    if (overlay) overlay.classList.add('hidden');
  };
  if (drawerOpen) drawerOpen.addEventListener('click', openDrawer);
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

  menu.innerHTML = ENTITIES.map(
    (entity) => `
      <button type="button" role="menuitem" data-page="${entity.key}-add" class="gx-menu-item group">
        <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-elevated text-accent transition-colors duration-200 group-hover:border-accent/40" data-icon="${entity.icon}" data-icon-class="h-4 w-4"></span>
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
    if (pageBtn) switchPage(pageBtn.dataset.page);
  });
}

/** Ouvre la fiche détail d'une entrée précise (depuis la recherche, les derniers
 *  ajouts ou le tirage aléatoire de l'accueil). */
function openEntityItem(entity, item) {
  const page = detailPages[entity.key];
  const index = (store[entity.key] || []).indexOf(item);
  if (!page || index === -1) return;
  page.open(index);
}

/* --- DONNÉES --- */
async function loadEntity(entity) {
  const page = searchPages[entity.key];
  if (page) page.setLoading(true);

  activeLoads += 1;
  if (dashboard) dashboard.setLoading(true);

  const { data, error } = await entityService.list(entity.table);

  activeLoads = Math.max(0, activeLoads - 1);

  if (error) {
    toast.error(`Chargement impossible · ${entity.label} : ${error.message}`);
  } else {
    store[entity.key] = (data || []).map((item) => ({
      ...item,
      tags: normalizeTags(item.tags),
    }));
  }

  if (page) page.setLoading(false);
  if (dashboard) {
    // Les squelettes disparaissent dès que toutes les catégories ont répondu.
    dashboard.setLoading(activeLoads > 0);
    dashboard.refresh();
  }
}

async function submitNew(entity, data) {
  // Horodatage explicite : garantit un created_at exploitable par le tri des
  // « Derniers ajouts », même si la table n'a pas de default now().
  const payload = data.created_at ? data : { ...data, created_at: new Date().toISOString() };
  const { error } = await entityService.create(entity.table, payload);
  if (error) {
    toast.error(`Ajout impossible : ${error.message}`);
    return;
  }
  toast.success(`${data.name} a rejoint la collection ${entity.label}.`);
  await loadEntity(entity);
  switchPage(`${entity.key}-search`);
}

async function submitEdit(entity, data) {
  const { error } = await entityService.update(entity.table, editTargets[entity.key], data);
  if (error) {
    toast.error(`Modification impossible : ${error.message}`);
    return;
  }
  toast.success('Modifications enregistrées.');
  await loadEntity(entity);
  switchPage(`${entity.key}-search`);
}

async function deleteItem(entity, item) {
  const pwd = prompt(entity.deletePrompt);
  if (pwd !== DELETE_PASSWORD) {
    if (pwd !== null) toast.error('Mot de passe incorrect.');
    return;
  }

  const { error } = await entityService.remove(entity.table, item.name);
  if (error) {
    toast.error(`Suppression impossible : ${error.message}`);
    return;
  }
  toast.success(`${item.name} a été retiré du répertoire.`);
  await loadEntity(entity);
  switchPage(`${entity.key}-search`);
}

/* --- CONSTRUCTION DES PAGES D'UNE CATÉGORIE --- */
function buildEntity(entity) {
  store[entity.key] = [];

  const getAllTags = () => [...new Set(store[entity.key].flatMap((i) => i.tags || []))].sort();

  const addForm = createEntityForm({
    entity,
    mode: 'add',
    getAllTags,
    onSubmit: (data) => submitNew(entity, data),
  });

  const editForm = createEntityForm({
    entity,
    mode: 'edit',
    getAllTags,
    onCancel: () => switchPage(`${entity.key}-detail`),
    onSubmit: (data) => submitEdit(entity, data),
  });

  const searchPage = createSearchPage({
    entity,
    getItems: () => store[entity.key],
    getAllTags,
    onOpenDetail: (index) => detailPage.open(index),
    onAdd: () => switchPage(`${entity.key}-add`),
  });
  searchPages[entity.key] = searchPage;

  const detailPage = createDetailPage({
    entity,
    getItems: () => store[entity.key],
    onEdit: (item) => {
      editTargets[entity.key] = item.name;
      editForm.fill(item);
      switchPage(`${entity.key}-edit`);
    },
    onDelete: (item) => deleteItem(entity, item),
  });
  detailPages[entity.key] = detailPage;

  document
    .getElementById('app-main')
    .append(searchPage.section, detailPage.section, addForm.section, editForm.section);

  registerPage(`${entity.key}-search`, () => loadEntity(entity));
  registerPage(`${entity.key}-add`, () => addForm.reset());
}

/** Recherche globale : header (toutes pages) + accueil. */
function initGlobalSearch() {
  const options = {
    entities: ENTITIES,
    getItems: (key) => store[key] || [],
    onOpenItem: openEntityItem,
  };

  createGlobalSearch({
    ...options,
    input: document.getElementById('global-search-input'),
    resultsEl: document.getElementById('global-search-results'),
  });

  createGlobalSearch({
    ...options,
    input: document.getElementById('home-search-input'),
    resultsEl: document.getElementById('home-search-results'),
  });
}

function init() {
  ensureDarkTheme();
  initSidebar();
  initImageFallback();
  hydrateIcons();
  initLightbox();
  dashboard = createHomeDashboard({
    entities: ENTITIES,
    getItems: (key) => store[key] || [],
    onOpenItem: openEntityItem,
  });
  wireNavigation();
  initAddMenu();
  ENTITIES.forEach(buildEntity);
  initGlobalSearch();
  ENTITIES.forEach(loadEntity);
  switchPage('home');
}

init();
