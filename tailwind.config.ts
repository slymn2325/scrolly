import type { Config } from 'tailwindcss';

const cikColor = (cssVar: string): string =>
  (({ opacityValue }: { opacityValue?: string }) => {
    if (opacityValue !== undefined) {
      const numeric = Number(opacityValue);
      if (Number.isFinite(numeric)) {
        const alphaPct = `${Math.round(numeric * 1000) / 10}%`;
        return `color-mix(in srgb, var(${cssVar}) ${alphaPct}, transparent)`;
      }
    }
    return `var(${cssVar})`;
  }) as unknown as string;

const config: Config = {
  darkMode: 'class',
  content: [
    './app/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
    './utils/**/*.{js,ts,jsx,tsx,mdx}',
    './i18n/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        canvas: cikColor('--bg-canvas'),
        subtle: cikColor('--bg-subtle'),
        accent: {
          DEFAULT: cikColor('--accent-primary'),
          hover: cikColor('--accent-primary-hover'),
        },
        success: cikColor('--accent-success'),
        'amber-brand': cikColor('--accent-amber'),
        danger: cikColor('--accent-danger'),
        cik: {
          bg: cikColor('--cik-bg'),
          'bg-elevated': cikColor('--cik-bg-elevated'),
          surface: cikColor('--cik-surface'),
          'surface-2': cikColor('--cik-surface-2'),
          text: cikColor('--cik-text'),
          'text-2': cikColor('--cik-text-2'),
          muted: cikColor('--cik-muted'),
          'text-3': cikColor('--cik-text-3'),
          line: cikColor('--cik-line'),
          pink: cikColor('--cik-pink'),
          berry: cikColor('--cik-berry'),
          cta: cikColor('--cik-cta'),
          'on-cta': cikColor('--cik-on-cta'),
          'on-berry': cikColor('--cik-on-berry'),
          mint: cikColor('--cik-mint'),
          'mint-text': cikColor('--cik-mint-text'),
          butter: cikColor('--cik-butter'),
          'butter-text': cikColor('--cik-butter-text'),
          rose: cikColor('--cik-rose'),
          'rose-text': cikColor('--cik-rose-text'),
          ice: cikColor('--cik-ice'),
          'ice-soft': cikColor('--cik-ice-soft'),
          'ice-border': cikColor('--cik-ice-border'),
          'ice-text': cikColor('--cik-ice-text'),
          'ice-icon': cikColor('--cik-ice-icon'),
          focus: cikColor('--cik-focus'),
          'sticker-rim': cikColor('--cik-sticker-rim'),
        },
        cream: '#F8FAFC',
        midnight: '#090D16',
        ink: '#0F172A',
        mute: '#475569',
        brand: '#4F46E5',
        'violet-soft': '#EEF2FF',
        peach: '#D97706',
        gold: '#D97706',
        mint: '#059669',
        night: '#090D16',
        'night-2': '#111827',
        surface: '#FFFFFF',
        pastel: {
          lavender: '#EEF2FF',
          mint: '#D1FAE5',
          coral: '#FEE2E2',
          sun: '#FEF3C7',
          sky: '#E0F2FE',
          rose: '#EEF2FF',
        },
      },
      boxShadow: {
        sticker: 'var(--cik-e2)',
        'sticker-press': 'var(--cik-e-press)',
        e1: 'var(--cik-e1)',
        e3: 'var(--cik-e3)',
        cozy: '0 8px 24px -8px rgba(15, 23, 42, 0.10), 0 2px 6px -1px rgba(15, 23, 42, 0.05)',
        'cozy-lg': '0 16px 40px -12px rgba(15, 23, 42, 0.14), 0 4px 12px -2px rgba(15, 23, 42, 0.06)',
        pill: '0 4px 12px -4px rgba(15, 23, 42, 0.12)',
        dock: '0 10px 30px -12px rgba(9, 13, 22, 0.35)',
      },
      borderRadius: {
        card: '16px',
        nest: '14px',
        ctl: '12px',
        xs: '6px',
        'cik-sm': '8px',
        'cik-md': '12px',
        'cik-lg': '16px',
        sticker: '16px',
        sheet: '20px',
        pill: '999px',
      },
      zIndex: {
        content: 'var(--z-content)',
        hud: 'var(--z-hud)',
        rail: 'var(--z-rail)',
        dock: 'var(--z-dock)',
        sheet: 'var(--z-sheet)',
        modal: 'var(--z-modal)',
        toast: 'var(--z-toast)',
        statusbar: 'var(--z-statusbar)',
      },
      fontFamily: {
        sans: ['var(--font-text)'],
        display: ['var(--font-display)'],
        mono: ['var(--font-mono)'],
        lumen: ['var(--font-text)'],
        'lumen-display': ['var(--font-display)'],
      },
    },
  },
  plugins: [],
};

export default config;
