import { lightColors } from './src/vendor/geebkit/tailwind-light.mjs'

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: { colors: lightColors },
  },
  plugins: [],
}
