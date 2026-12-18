/**
 * Authentification par pseudo, sans email visible.
 * Supabase Auth exige un email : on en dérive un email factice et déterministe
 * (pseudo normalisé + domaine local). Aucun email réel n'est collecté ni affiché.
 */
import { supabase } from '../services/supabaseClient.js';

const EMAIL_DOMAIN = '@goondex.local';
const DEFAULT_CARD_SIZE = 'md';

let currentUser = null; // { id, username }
let currentProfile = null; // { id, username, card_size, fap_count }
let initPromise = null;
const listeners = new Set();

/** Pseudo -> email factice normalisé. */
export function usernameToEmail(username) {
  const slug = String(username || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]/g, '');
  return slug ? `${slug}${EMAIL_DOMAIN}` : '';
}

function usernameFromUser(user) {
  const meta = (user && user.user_metadata) || {};
  if (meta.username) return String(meta.username);
  return String((user && user.email) || '').split('@')[0];
}

function account(user) {
  return { id: user.id, username: usernameFromUser(user), joined: user.created_at,
    avatar: user.user_metadata?.gx_avatar };
}

export async function setAvatar(avatar) {
  const { data, error } = await supabase.auth.updateUser({ data: { gx_avatar: avatar } });
  if (error) throw error;
  if (currentUser?.id === data.user.id) {
    currentUser = account(data.user);
    emit();
  }
}

function emit() {
  listeners.forEach((cb) => cb(currentUser, currentProfile));
}

/** S'abonne aux changements d'état ; le rappel est appelé immédiatement. */
export function onAuthChange(cb) {
  listeners.add(cb);
  cb(currentUser, currentProfile);
  return () => listeners.delete(cb);
}

export function getCurrentUser() {
  return currentUser;
}
export function getProfile() {
  return currentProfile;
}
/** Pseudo de l'utilisateur connecté ('' si anonyme). */
export function getUsername() {
  return (currentProfile && currentProfile.username) || (currentUser && currentUser.username) || '';
}
export function getCardSize() {
  return (currentProfile && currentProfile.card_size) || DEFAULT_CARD_SIZE;
}

async function loadProfile(userId, fallbackUsername) {
  const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
  if (error || !data) {
    return { id: userId, username: fallbackUsername, card_size: DEFAULT_CARD_SIZE };
  }
  return {
    id: data.id,
    username: data.pseudo || data.username || fallbackUsername,
    fap_count: data.fap_count,
    card_size: data.card_size || DEFAULT_CARD_SIZE,
  };
}

const pendingFaps = new Set();
const nextFap = new Map();

function showCooldown(until) {
  const seconds = Math.ceil((until - Date.now()) / 1000);
  document.dispatchEvent(new CustomEvent('gx:cooldown', { detail: seconds }));
  return null;
}

export async function incrementFap() {
  const user = currentUser;
  if (!user || pendingFaps.has(user.id)) return null;
  const key = 'gx:next-fap:' + user.id;
  let until = nextFap.get(key) || 0;
  try { until = Math.max(until, Number(localStorage.getItem(key)) || 0); } catch {}
  if (until > Date.now()) return showCooldown(until);
  pendingFaps.add(user.id);
  try {
    const { data, error } = await supabase.rpc('increment_fap');
    const blocked = error?.message === 'fap_cooldown';
    if (error && !blocked) throw error;
    if (!blocked && !Number.isInteger(data)) return null;
    until = Date.now() + (blocked ? Number(error.details) : 300) * 1000;
    nextFap.set(key, until);
    try { localStorage.setItem(key, String(until)); } catch {}
    if (currentUser?.id !== user.id) return null;
    if (blocked) return showCooldown(until);
    if (data > (currentProfile?.fap_count ?? -1)) {
      currentProfile = { ...(currentProfile || user), fap_count: data };
      document.dispatchEvent(new CustomEvent('gx:fap', { detail: data }));
    }
    return data;
  } finally {
    pendingFaps.delete(user.id);
  }
}

async function refreshProfile(user) {
  const profile = await loadProfile(user.id, user.username);
  if (currentUser?.id !== user.id) return;
  // Un clic peut avoir abouti pendant le chargement du profil.
  if (currentProfile?.fap_count > (profile.fap_count ?? -1)) {
    profile.fap_count = currentProfile.fap_count;
  }
  currentProfile = profile;
  emit();
}

/** Initialise la session au démarrage (idempotent). */
export function initAuth() {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      const { data } = await supabase.auth.getSession();
      const session = data && data.session;
      if (session && session.user) {
        currentUser = account(session.user);
        await refreshProfile(currentUser);
      }
    } catch (e) {
      // Session illisible : le site reste consultable en lecture publique.
    }

    supabase.auth.onAuthStateChange((_event, session) => {
      if (session && session.user) {
        if (currentProfile?.id !== session.user.id) currentProfile = null;
        currentUser = account(session.user);
        emit();
        // Profil chargé hors du verrou d'auth (différé) pour éviter tout blocage.
        setTimeout(refreshProfile, 0, currentUser);
      } else {
        currentUser = null;
        currentProfile = null;
        emit();
      }
    });
  })();

  return initPromise;
}

export async function signUp(username, password) {
  const clean = String(username || '').trim();
  const email = usernameToEmail(clean);
  if (!email) throw new Error('Choisissez un pseudo (lettres, chiffres, - et _).');

  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { username: clean } },
  });
  if (error) throw error;

  const user = data && data.user;
  // Supabase renvoie un utilisateur « fantôme » (identities vide) si le pseudo
  // est déjà pris : on le transforme en message clair.
  if (user && Array.isArray(user.identities) && user.identities.length === 0) {
    throw new Error('Ce pseudo est déjà utilisé.');
  }
  if (!user) throw new Error('Inscription impossible pour le moment.');
  if (!data.session) {
    throw new Error(
      'Confirmation par email activée : désactivez-la dans Supabase (Authentication → Providers → Email) pour une connexion par pseudo.'
    );
  }

  // Ligne correspondante dans `profiles` (pseudo + préférence de taille).
  const insertProfile = (column) => supabase
    .from('profiles')
    .insert([{ id: user.id, [column]: clean, card_size: DEFAULT_CARD_SIZE }]);
  let { error: profileError } = await insertProfile('pseudo');
  if (profileError?.code === 'PGRST204' && profileError.message.includes('pseudo')) {
    ({ error: profileError } = await insertProfile('username'));
  }
  if (profileError) {
    // Le compte Auth existe : on n'empêche pas la connexion pour autant.
    console.warn('Profil non créé :', profileError.message);
  } else if (currentUser?.id === user.id) {
    await refreshProfile(currentUser);
  }
}

export async function signIn(username, password) {
  const email = usernameToEmail(username);
  if (!email) throw new Error('Pseudo inconnu.');
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
}

export async function signOut() {
  await supabase.auth.signOut();
}

/** Synchronise la taille des aperçus dans `profiles` (si connecté). */
export async function syncCardSize(size) {
  if (currentProfile) currentProfile = { ...currentProfile, card_size: size };
  if (!currentUser) return;
  const { error } = await supabase.from('profiles').update({ card_size: size }).eq('id', currentUser.id);
  if (error) console.warn('Préférence non synchronisée :', error.message);
}
