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
        /* Fond principal (noir / anthracite profond) */
        night: '#0B0C0E',
        /* Surfaces : cartes & panneaux */
        surface: '#13151A',
        /* Surfaces élevées (survol, champs, puces) */
        elevated: '#181B22',
        /* Bordures fines et discrètes */
        line: '#23262F',
        /* Accent unique : indigo moderne */
        accent: {
          DEFAULT: '#6366F1',
          hover: '#818CF8',
        },
        /* Textes : titres (blanc cassé) et secondaires (gris neutre) */
        fg: '#F3F4F6',
        muted: '#9CA3AF',
      },
      boxShadow: {
        soft: '0 1px 2px rgba(0, 0, 0, 0.4)',
        lift: '0 16px 40px -20px rgba(0, 0, 0, 0.95)',
        glow: '0 0 0 1px rgba(99, 102, 241, 0.35), 0 18px 44px -20px rgba(99, 102, 241, 0.5)',
      },
      transitionTimingFunction: {
        smooth: 'cubic-bezier(0.22, 1, 0.36, 1)',
      },
    },
  },
  plugins: [],
};
