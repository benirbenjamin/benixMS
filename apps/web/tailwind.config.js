/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#eef4ff',
          100: '#d9e6ff',
          200: '#bcd3ff',
          300: '#8fb5ff',
          400: '#5b8cff',
          500: '#3366ff',
          600: '#1f4fe6',
          700: '#1a3fc4',
          800: '#1a369e',
          900: '#1b337c',
        },
      },
    },
  },
  plugins: [],
};
