/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,css}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', '"Plus Jakarta Sans"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        display: ['Inter', '"Plus Jakarta Sans"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      colors: {
        /* Fond principal : noir profond */
        night: '#070709',
        /* Surfaces : cartes, panneaux, header, barre latérale, modales.
           Nuance sombre chaude (R > B) pour supprimer tout reflet bleuté. */
        surface: '#120A0D',
        /* Surfaces élevées : survols et puces teintés de crimson */
        elevated: 'rgba(225, 29, 72, 0.12)',
        /* Bordures au repos : gris quasi invisible (le rouge est réservé au
           survol / focus). */
        line: 'rgba(255, 255, 255, 0.06)',
        /* Accent unique : rouge crimson */
        accent: {
          DEFAULT: '#E11D48',
          hover: '#F43F5E',
          deep: '#9F1239',
        },
        /* Textes : titres (blanc clair) et secondaires (gris neutre chaud,
           volontairement sans dominante bleue). */
        fg: '#F8FAFC',
        muted: '#A8A29E',
      },
      boxShadow: {
        soft: '0 1px 2px rgba(0, 0, 0, 0.4)',
        lift: '0 16px 40px -20px rgba(0, 0, 0, 0.95)',
        glow: '0 0 0 1px rgba(225, 29, 72, 0.35), 0 18px 44px -20px rgba(225, 29, 72, 0.5)',
      },
      transitionTimingFunction: {
        smooth: 'cubic-bezier(0.22, 1, 0.36, 1)',
      },
    },
  },
  plugins: [],
};
