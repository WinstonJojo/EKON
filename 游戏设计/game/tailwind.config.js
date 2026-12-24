/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        walnut: {
          DEFAULT: '#24170F',
          dark: '#160D08',
          mid: '#342217',
          light: '#4A3122',
        },
        parchment: {
          DEFAULT: '#EFE5D0',
          light: '#F7F0E0',
          aged: '#DFD0B1',
          dark: '#C5B08B',
        },
        brass: {
          DEFAULT: '#C49A45',
          light: '#DFBE73',
          dark: '#8C6A27',
        },
        wax: {
          DEFAULT: '#A83226',
          dark: '#6E1D15',
          bright: '#D14334',
        },
        ink: {
          DEFAULT: '#1D1815',
          muted: '#574B40',
        },
      },
      fontFamily: {
        serif: ['Georgia', 'Palatino Linotype', 'Book Antiqua', 'Songti SC', 'STSong', 'serif'],
        mono: ['Courier New', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
        sans: ['system-ui', '-apple-system', 'PingFang SC', 'Helvetica Neue', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
