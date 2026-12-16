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
  const { error } = await entityService.create(entity.table, data);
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
  ENTITIES.forEach(buildEntity);
  initGlobalSearch();
  ENTITIES.forEach(loadEntity);
  switchPage('home');
}

init();
