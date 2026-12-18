/** @type {import('tailwindcss').Config} */

// `indigo` is the brand colour slot: it reads CSS variables set from Settings → Company
// (see src/brand.js), so admins can re-colour the app without a rebuild.
const brand = (shade) => `rgb(var(--brand-${shade}) / <alpha-value>)`
const shades = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]

export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        indigo: Object.fromEntries(shades.map((s) => [s, brand(s)])),
        // Greys follow the theme (src/index.css): stock slate in light mode, the Discord-style greys in dark mode
        slate: Object.fromEntries([50, ...shades].map((s) => [s, `rgb(var(--slate-${s}) / <alpha-value>)`])),
        // accents and status colours: stock in light mode, Discord's in dark mode (link blue, green, yellow, red)
        ...Object.fromEntries([['cyan', [100, 200, 300, 400, 500]], ['emerald', [300, 400, 500]], ['amber', [300, 400, 500]], ['rose', [300, 400, 500, 600]]]
          .map(([name, steps]) => [name, Object.fromEntries(steps.map((s) => [s, `rgb(var(--${name}-${s}) / <alpha-value>)`]))])),
        // dark-mode surfaces, darkest to lightest: page, sidebar / top bar, cards, inputs and hover
        surface: {
          page: 'rgb(var(--surface-page) / <alpha-value>)', side: 'rgb(var(--surface-side) / <alpha-value>)',
          card: 'rgb(var(--surface-card) / <alpha-value>)', raised: 'rgb(var(--surface-raised) / <alpha-value>)',
        },
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['"DM Mono"', 'ui-monospace', 'Cascadia Mono', 'Consolas', 'monospace'],
      },
      keyframes: {
        pulseDot: { '0%': { boxShadow: '0 0 0 0 rgba(16,185,129,.55)' }, '70%': { boxShadow: '0 0 0 6px rgba(16,185,129,0)' }, '100%': { boxShadow: '0 0 0 0 rgba(16,185,129,0)' } },
      },
      animation: { 'pulse-dot': 'pulseDot 2s ease-out infinite' },
    },
  },
  plugins: [],
}
