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
        // Command-center dark surfaces: page #060B14, primary #0F172A, secondary #111E32
        slate: {
          50: '#f8fafc', 100: '#f1f5f9', 200: '#e2e8f0', 300: '#cbd5e1',
          // secondary text shades follow the theme: darker on light backgrounds, lighter on dark ones (src/index.css)
          400: 'rgb(var(--slate-400) / <alpha-value>)', 500: 'rgb(var(--slate-500) / <alpha-value>)',
          600: '#475569', 700: '#334155', 800: '#111e32', 900: '#0f172a', 950: '#060b14',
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
