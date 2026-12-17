import { dialogFocus } from '../utils/dialog.js';
/**
 * Modale de connexion / inscription par pseudo + mot de passe.
 * L'email n'est jamais demandé à l'utilisateur (voir utils/auth.js).
 */
import { signIn, signUp } from '../utils/auth.js';

function translateError(err) {
  const msg = (err && err.message) || '';
  if (/Invalid login credentials/i.test(msg)) return 'Pseudo ou mot de passe incorrect.';
  if (/already registered|already exists|already used/i.test(msg)) return 'Ce pseudo est déjà utilisé.';
  if (/Password should be at least|at least 6/i.test(msg)) return 'Le mot de passe doit contenir au moins 6 caractères.';
  if (/rate limit|too many/i.test(msg)) return 'Trop de tentatives, réessayez dans un instant.';
  return msg || 'Une erreur est survenue.';
}

export function initAuthModal() {
  const modal = document.getElementById('auth-modal');
  if (!modal) return { open() {}, close() {} };

  const form = document.getElementById('auth-form');
  const usernameInput = document.getElementById('auth-username');
  const passwordInput = document.getElementById('auth-password');
  const titleEl = document.getElementById('auth-title');
  const subtitleEl = document.getElementById('auth-subtitle');
  const submitEl = document.getElementById('auth-submit');
  const switchBtn = document.getElementById('auth-switch');
  const errorEl = document.getElementById('auth-error');
  const closeBtn = document.getElementById('auth-close');

  let mode = 'signin';
  let onSuccess = null;

  function render() {
    const isSignUp = mode === 'signup';
    titleEl.textContent = isSignUp ? 'Créer un compte' : 'Connexion';
    subtitleEl.textContent = isSignUp
      ? 'Choisissez un pseudo et un mot de passe — aucun email requis.'
      : 'Entrez votre pseudo et votre mot de passe.';
    submitEl.textContent = isSignUp ? "S'inscrire" : 'Se connecter';
    switchBtn.textContent = isSignUp ? "J'ai déjà un compte" : 'Créer un compte';
    passwordInput.setAttribute('autocomplete', isSignUp ? 'new-password' : 'current-password');
  }

  function setError(message) {
    errorEl.textContent = message;
    errorEl.classList.remove('hidden');
  }

  const focus = dialogFocus(modal, usernameInput, close);
  function open(next = 'signin', cb = null) {
    mode = next;
    onSuccess = cb;
    form.reset();
    errorEl.classList.add('hidden');
    render();
    modal.classList.remove('opacity-0', 'pointer-events-none');
    modal.classList.add('opacity-100', 'pointer-events-auto');
    focus.open();
  }

  function close() {
    focus.close();
    modal.classList.add('opacity-0', 'pointer-events-none');
    modal.classList.remove('opacity-100', 'pointer-events-auto');
  }

  closeBtn.addEventListener('click', close);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) close();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modal.classList.contains('opacity-0')) close();
  });

  switchBtn.addEventListener('click', () => {
    mode = mode === 'signin' ? 'signup' : 'signin';
    errorEl.classList.add('hidden');
    render();
    usernameInput.focus();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = usernameInput.value.trim();
    const password = passwordInput.value;
    errorEl.classList.add('hidden');

    if (!username || !password) {
      setError('Pseudo et mot de passe requis.');
      return;
    }
    if (mode === 'signup' && password.length < 6) {
      setError('Le mot de passe doit contenir au moins 6 caractères.');
      return;
    }

    submitEl.disabled = true;
    submitEl.textContent = mode === 'signup' ? 'Inscription…' : 'Connexion…';
    try {
      if (mode === 'signup') await signUp(username, password);
      else await signIn(username, password);
      close();
      if (onSuccess) onSuccess();
    } catch (err) {
      setError(translateError(err));
    } finally {
      submitEl.disabled = false;
      submitEl.textContent = mode === 'signup' ? "S'inscrire" : 'Se connecter';
    }
  });

  return { open, close };
}
