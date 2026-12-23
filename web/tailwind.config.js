/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        serif: ['Georgia', ' Cambria', '"Times New Roman"', 'Times', 'serif'],
        sans: [
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'Roboto',
          'sans-serif',
        ],
      },
      colors: {
        paper: 'var(--bg-page)',
        card: 'var(--bg-card)',
        chip: 'var(--bg-chip)',
        ink: 'var(--text-primary)',
        muted: 'var(--text-muted)',
        line: 'var(--border-subtle)',
        accent: 'var(--accent-primary)',
        'accent-soft': 'var(--accent-soft)',
        'accent-solid': 'var(--accent-solid)',
        'accent-ink': 'var(--accent-on-solid)',
        success: 'var(--status-success)',
      },
    },
  },
  plugins: [],
};
