import type { Config } from 'tailwindcss'
import tailwindcssAnimate from 'tailwindcss-animate'

const config: Config = {
  darkMode: ['class'],
  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}',
  ],
  theme: {
    container: {
      center: true,
      padding: '2rem',
      screens: {
        '2xl': '1400px',
      },
    },
    extend: {
      colors: {
        // Design tokens: one warm-grey neutral scale and one slate-blue accent.
        // Legacy class names (slate, gray, zinc, indigo, blue...) map onto them.
        slate: { 50: '#FAFAF8', 100: '#F3F2EE', 200: '#E7E5E0', 300: '#D6D3CC', 400: '#A8A69F', 500: '#6B6A66', 600: '#55544F', 700: '#3F3E3A', 800: '#2B2B28', 900: '#1C1C1A', 950: '#121211' },
        gray: { 50: '#FAFAF8', 100: '#F3F2EE', 200: '#E7E5E0', 300: '#D6D3CC', 400: '#A8A69F', 500: '#6B6A66', 600: '#55544F', 700: '#3F3E3A', 800: '#2B2B28', 900: '#1C1C1A', 950: '#121211' },
        zinc: { 50: '#FAFAF8', 100: '#F3F2EE', 200: '#E7E5E0', 300: '#D6D3CC', 400: '#A8A69F', 500: '#6B6A66', 600: '#55544F', 700: '#3F3E3A', 800: '#2B2B28', 900: '#1C1C1A', 950: '#121211' },
        neutral: { 50: '#FAFAF8', 100: '#F3F2EE', 200: '#E7E5E0', 300: '#D6D3CC', 400: '#A8A69F', 500: '#6B6A66', 600: '#55544F', 700: '#3F3E3A', 800: '#2B2B28', 900: '#1C1C1A', 950: '#121211' },
        stone: { 50: '#FAFAF8', 100: '#F3F2EE', 200: '#E7E5E0', 300: '#D6D3CC', 400: '#A8A69F', 500: '#6B6A66', 600: '#55544F', 700: '#3F3E3A', 800: '#2B2B28', 900: '#1C1C1A', 950: '#121211' },
        indigo: { 50: '#EEF2F7', 100: '#DCE5EF', 200: '#BCCCDF', 300: '#93AAC7', 400: '#5F80A8', 500: '#3E6490', 600: '#27476E', 700: '#1F3A5B', 800: '#182D47', 900: '#112035', 950: '#0A1523' },
        blue: { 50: '#EEF2F7', 100: '#DCE5EF', 200: '#BCCCDF', 300: '#93AAC7', 400: '#5F80A8', 500: '#3E6490', 600: '#27476E', 700: '#1F3A5B', 800: '#182D47', 900: '#112035', 950: '#0A1523' },
        violet: { 50: '#EEF2F7', 100: '#DCE5EF', 200: '#BCCCDF', 300: '#93AAC7', 400: '#5F80A8', 500: '#3E6490', 600: '#27476E', 700: '#1F3A5B', 800: '#182D47', 900: '#112035', 950: '#0A1523' },
        purple: { 50: '#EEF2F7', 100: '#DCE5EF', 200: '#BCCCDF', 300: '#93AAC7', 400: '#5F80A8', 500: '#3E6490', 600: '#27476E', 700: '#1F3A5B', 800: '#182D47', 900: '#112035', 950: '#0A1523' },
        sky: { 50: '#EEF2F7', 100: '#DCE5EF', 200: '#BCCCDF', 300: '#93AAC7', 400: '#5F80A8', 500: '#3E6490', 600: '#27476E', 700: '#1F3A5B', 800: '#182D47', 900: '#112035', 950: '#0A1523' },
        cyan: { 50: '#EEF2F7', 100: '#DCE5EF', 200: '#BCCCDF', 300: '#93AAC7', 400: '#5F80A8', 500: '#3E6490', 600: '#27476E', 700: '#1F3A5B', 800: '#182D47', 900: '#112035', 950: '#0A1523' },
        emerald: { 50: '#F1F8F4', 100: '#DDEEE4', 200: '#BBDDC9', 300: '#8FC4A5', 400: '#5FA57E', 500: '#3F8D63', 600: '#2E7D4F', 700: '#25663F', 800: '#1D5133', 900: '#163D27' },
        green: { 50: '#F1F8F4', 100: '#DDEEE4', 200: '#BBDDC9', 300: '#8FC4A5', 400: '#5FA57E', 500: '#3F8D63', 600: '#2E7D4F', 700: '#25663F', 800: '#1D5133', 900: '#163D27' },
        amber: { 50: '#FBF6EC', 100: '#F5EAD0', 200: '#EBD5A2', 300: '#DDBB6E', 400: '#CDA044', 500: '#C28D2B', 600: '#B7791F', 700: '#935F18', 800: '#744A14', 900: '#5A3A10' },
        red: { 50: '#FCF3F2', 100: '#F8E1DF', 200: '#F0C0BC', 300: '#E3978F', 400: '#D26B60', 500: '#C44A3E', 600: '#B42318', 700: '#921C13', 800: '#74170F', 900: '#5A120C' },
        rose: { 50: '#FCF3F2', 100: '#F8E1DF', 200: '#F0C0BC', 300: '#E3978F', 400: '#D26B60', 500: '#C44A3E', 600: '#B42318', 700: '#921C13', 800: '#74170F', 900: '#5A120C' },
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        primary: {
          DEFAULT: '#27476E', // accent
          foreground: '#FFFFFF',
          50: '#EEF2F7', 100: '#DCE5EF', 200: '#BCCCDF', 300: '#93AAC7', 400: '#5F80A8', 500: '#3E6490', 600: '#27476E', 700: '#1F3A5B', 800: '#182D47', 900: '#112035', 950: '#0A1523',
        },
        success: {
          DEFAULT: '#16A34A', // green-600
          foreground: '#FFFFFF',
          50: '#f0fdf4',
          100: '#dcfce7',
          500: '#22c55e',
          600: '#16A34A',
          700: '#15803d',
        },
        danger: {
          DEFAULT: '#DC2626', // red-600
          foreground: '#FFFFFF',
          50: '#fef2f2',
          100: '#fee2e2',
          500: '#ef4444',
          600: '#DC2626',
          700: '#b91c1c',
        },
        warning: {
          DEFAULT: '#D97706', // amber-600
          foreground: '#FFFFFF',
          50: '#fffbeb',
          100: '#fef3c7',
          500: '#f59e0b',
          600: '#D97706',
          700: '#b45309',
        },
        sidebar: {
          DEFAULT: '#FFFFFF',
          bg: '#FFFFFF',
          text: '#FFFFFF',
          foreground: '#FFFFFF',
          hover: '#2A4D7A',
          active: '#162C48',
          border: '#2A4D7A',
          muted: '#94A3B8',
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))',
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))',
        },
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))',
        },
        popover: {
          DEFAULT: 'hsl(var(--popover))',
          foreground: 'hsl(var(--popover-foreground))',
        },
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))',
        },
      },
      // One radius everywhere. rounded-full stays for status dots only.
      borderRadius: {
        none: '0',
        sm: '6px',
        DEFAULT: '6px',
        md: '6px',
        lg: '6px',
        xl: '6px',
        '2xl': '6px',
        '3xl': '6px',
        full: '9999px',
      },
      // Borders, not shadows. One soft shadow for dialogs and menus.
      boxShadow: {
        '2xs': 'none',
        xs: 'none',
        sm: 'none',
        DEFAULT: 'none',
        md: 'none',
        lg: '0 8px 24px rgba(28, 28, 26, 0.12)',
        xl: '0 8px 24px rgba(28, 28, 26, 0.12)',
        '2xl': '0 8px 24px rgba(28, 28, 26, 0.12)',
        none: 'none',
      },
      fontFamily: {
        sans: ['"IBM Plex Sans"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        // font-mono now means "figures": Plex Sans with tabular numbers (set on body). Use font-id for real mono.
        mono: ['"IBM Plex Sans"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        id: ['"IBM Plex Mono"', 'ui-monospace', 'monospace'],
      },
      keyframes: {
        'accordion-down': {
          from: { height: '0' },
          to: { height: 'var(--radix-accordion-content-height)' },
        },
        'accordion-up': {
          from: { height: 'var(--radix-accordion-content-height)' },
          to: { height: '0' },
        },
      },
      animation: {
        'accordion-down': 'accordion-down 0.2s ease-out',
        'accordion-up': 'accordion-up 0.2s ease-out',
      },
    },
  },
  plugins: [tailwindcssAnimate],
}

export default config
