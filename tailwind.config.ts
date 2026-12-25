import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}', './lib/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Identidade CalangoTec: amarelo de competição sobre preto de oficina.
        calango: {
          DEFAULT: '#FFCC00',
          light: '#FFD94D',
          dark: '#D9AD00',
        },
        carbon: {
          950: '#0A0A0A',
          900: '#111111',
          850: '#171717',
          800: '#1F1F1F',
          700: '#303030',
          600: '#404040',
        },
      },
      fontFamily: {
        display: ['var(--font-display)', 'sans-serif'],
        title: ['var(--font-title)', 'var(--font-display)', 'sans-serif'],
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
      },
      borderRadius: { xl: '0.75rem' },
    },
  },
  plugins: [],
};
export default config;
