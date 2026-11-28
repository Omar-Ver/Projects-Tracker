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
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
    },
  },
  plugins: [],
}
