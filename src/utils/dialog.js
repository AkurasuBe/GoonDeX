export function dialogFocus(modal, initial, close) {
  let origin;
  modal.addEventListener('keydown', event => {
    if (event.key !== 'Tab') return;
    const buttons = [...modal.querySelectorAll('button:enabled,input:enabled,[href]')].filter(el => el.getClientRects().length);
    const first = buttons[0];
    const last = buttons.at(-1);
    if (event.shiftKey ? document.activeElement === first : document.activeElement === last) {
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    }
  });
  document.addEventListener('gx:navigate', () => { if (!modal.inert) close(); });
  return {
    open() {
      origin = document.activeElement;
      modal.inert = false;
      document.documentElement.classList.add('overflow-hidden');
      initial.focus({ preventScroll: true });
    },
    close() {
      modal.inert = true;
      document.documentElement.classList.remove('overflow-hidden');
      const target = origin?.isConnected ? origin : document.querySelector('#gx-pref-toggle, #gx-auth-open');
      target?.focus({ preventScroll: true });
    },
  };
}
