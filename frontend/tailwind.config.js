/** @type {import('tailwindcss').Config} */
// Shifa design tokens — "calm clinical luxury".
// Warm canvas/surfaces, deep green-black ink, one teal brand accent,
// warm sand accent used sparingly, muted semantics. Light is the hero
// theme; dark is a warm near-black (never pure #000 or navy).
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        primary: {
          DEFAULT: '#0f766e',
          hover: '#0b5a54',
          soft: '#e6f4f1',
          softdark: '#0a2f2a',
          ring: '#5eead4',
        },
        branddeep: '#0b3d38',
        accent: {
          DEFAULT: '#c8a15a',
          soft: '#f7efdd',
          softdark: '#33270f',
          strong: '#755a28',
          dark: '#e8bd6a',
        },
        // Badge pairs (soft bg + DEFAULT text, softdark bg + dark text) are
        // tuned for WCAG AA >= 4.5:1 in both themes — see
        // scripts/check-contrast.mjs.
        success: { DEFAULT: '#256b4c', soft: '#e3f1ea', softdark: '#12291d', dark: '#7fd6a4' },
        warning: { DEFAULT: '#8a5a12', soft: '#faf0dc', softdark: '#33270d', dark: '#f0c35c' },
        danger: { DEFAULT: '#b4443b', soft: '#f9e9e7', softdark: '#331815', dark: '#f1948a' },
        info: { DEFAULT: '#3b6ea5', soft: '#e9f1f8', softdark: '#132636', dark: '#8fc1f0' },
        page: 'rgb(var(--bg-page) / <alpha-value>)',
        surface: 'rgb(var(--bg-surface) / <alpha-value>)',
        surfacemuted: 'rgb(var(--bg-surface-muted) / <alpha-value>)',
        line: 'rgb(var(--border-line) / <alpha-value>)',
        ink: 'rgb(var(--text-primary) / <alpha-value>)',
        inksecondary: 'rgb(var(--text-secondary) / <alpha-value>)',
        inkmuted: 'rgb(var(--text-muted) / <alpha-value>)',
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        display: ['Fraunces', 'Georgia', 'ui-serif', 'serif'],
      },
      borderRadius: {
        control: '10px',
        card: '16px',
      },
      boxShadow: {
        card: '0 1px 2px rgba(16,35,31,.04), 0 8px 24px -12px rgba(16,35,31,.10)',
        pop: '0 2px 6px rgba(16,35,31,.06), 0 16px 40px -12px rgba(16,35,31,.18)',
        buttonprimary: 'inset 0 1px 0 rgba(255,255,255,.18), 0 1px 2px rgba(16,35,31,.12)',
      },
      transitionDuration: {
        fast: '150ms',
      },
      maxWidth: {
        content: '1280px',
        wide: '1440px',
        wide2: '1680px',
        wide3: '1920px',
      },
    },
  },
  plugins: [],
};
