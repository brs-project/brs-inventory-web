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
        // Design tokens: a cool neutral scale and one deep forest emerald accent.
        // Legacy class names (slate, gray, zinc, indigo, blue...) map onto them.
        slate: { 50: '#F7FAF9', 100: '#F1F6F4', 200: '#DCE6E2', 300: '#C3D2CC', 400: '#94A3B8', 500: '#64748B', 600: '#475569', 700: '#334155', 800: '#1E293B', 900: '#0F172A', 950: '#020617' },
        gray: { 50: '#F7FAF9', 100: '#F1F6F4', 200: '#DCE6E2', 300: '#C3D2CC', 400: '#94A3B8', 500: '#64748B', 600: '#475569', 700: '#334155', 800: '#1E293B', 900: '#0F172A', 950: '#020617' },
        zinc: { 50: '#F7FAF9', 100: '#F1F6F4', 200: '#DCE6E2', 300: '#C3D2CC', 400: '#94A3B8', 500: '#64748B', 600: '#475569', 700: '#334155', 800: '#1E293B', 900: '#0F172A', 950: '#020617' },
        neutral: { 50: '#F7FAF9', 100: '#F1F6F4', 200: '#DCE6E2', 300: '#C3D2CC', 400: '#94A3B8', 500: '#64748B', 600: '#475569', 700: '#334155', 800: '#1E293B', 900: '#0F172A', 950: '#020617' },
        stone: { 50: '#F7FAF9', 100: '#F1F6F4', 200: '#DCE6E2', 300: '#C3D2CC', 400: '#94A3B8', 500: '#64748B', 600: '#475569', 700: '#334155', 800: '#1E293B', 900: '#0F172A', 950: '#020617' },
        indigo: { 50: '#ECF6F1', 100: '#D5EBDF', 200: '#AAD6BF', 300: '#78BA9A', 400: '#3E9A72', 500: '#1F7A52', 600: '#0F5132', 700: '#0B3D26', 800: '#082E1D', 900: '#062217', 950: '#03150E' },
        blue: { 50: '#ECF6F1', 100: '#D5EBDF', 200: '#AAD6BF', 300: '#78BA9A', 400: '#3E9A72', 500: '#1F7A52', 600: '#0F5132', 700: '#0B3D26', 800: '#082E1D', 900: '#062217', 950: '#03150E' },
        violet: { 50: '#ECF6F1', 100: '#D5EBDF', 200: '#AAD6BF', 300: '#78BA9A', 400: '#3E9A72', 500: '#1F7A52', 600: '#0F5132', 700: '#0B3D26', 800: '#082E1D', 900: '#062217', 950: '#03150E' },
        purple: { 50: '#ECF6F1', 100: '#D5EBDF', 200: '#AAD6BF', 300: '#78BA9A', 400: '#3E9A72', 500: '#1F7A52', 600: '#0F5132', 700: '#0B3D26', 800: '#082E1D', 900: '#062217', 950: '#03150E' },
        sky: { 50: '#ECF6F1', 100: '#D5EBDF', 200: '#AAD6BF', 300: '#78BA9A', 400: '#3E9A72', 500: '#1F7A52', 600: '#0F5132', 700: '#0B3D26', 800: '#082E1D', 900: '#062217', 950: '#03150E' },
        cyan: { 50: '#ECF6F1', 100: '#D5EBDF', 200: '#AAD6BF', 300: '#78BA9A', 400: '#3E9A72', 500: '#1F7A52', 600: '#0F5132', 700: '#0B3D26', 800: '#082E1D', 900: '#062217', 950: '#03150E' },
        lime: { 50: '#F7FEE7', 100: '#ECFCCB', 200: '#D9F99D', 300: '#BEF264', 400: '#A3E635', 500: '#84CC16', 600: '#65A30D', 700: '#4D7C0F', 800: '#3F6212', 900: '#365314' },
        emerald: { 50: '#ECFDF5', 100: '#D1FAE5', 200: '#A7F3D0', 300: '#6EE7B7', 400: '#34D399', 500: '#10B981', 600: '#059669', 700: '#047857', 800: '#065F46', 900: '#064E3B' },
        green: { 50: '#F0FDF4', 100: '#DCFCE7', 200: '#BBF7D0', 300: '#86EFAC', 400: '#4ADE80', 500: '#22C55E', 600: '#16A34A', 700: '#15803D', 800: '#166534', 900: '#14532D' },
        amber: { 50: '#FBF6EC', 100: '#F5EAD0', 200: '#EBD5A2', 300: '#DDBB6E', 400: '#CDA044', 500: '#C28D2B', 600: '#B7791F', 700: '#935F18', 800: '#744A14', 900: '#5A3A10' },
        red: { 50: '#FCF3F2', 100: '#F8E1DF', 200: '#F0C0BC', 300: '#E3978F', 400: '#D26B60', 500: '#C44A3E', 600: '#B42318', 700: '#921C13', 800: '#74170F', 900: '#5A120C' },
        rose: { 50: '#FCF3F2', 100: '#F8E1DF', 200: '#F0C0BC', 300: '#E3978F', 400: '#D26B60', 500: '#C44A3E', 600: '#B42318', 700: '#921C13', 800: '#74170F', 900: '#5A120C' },
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        primary: {
          DEFAULT: '#0F5132', // deep forest emerald
          foreground: '#FFFFFF',
          50: '#ECF6F1', 100: '#D5EBDF', 200: '#AAD6BF', 300: '#78BA9A', 400: '#3E9A72', 500: '#1F7A52', 600: '#0F5132', 700: '#0B3D26', 800: '#082E1D', 900: '#062217', 950: '#03150E',
        },
        success: {
          DEFAULT: '#15803D',
          foreground: '#FFFFFF',
          50: '#f0fdf4',
          100: '#dcfce7',
          500: '#22c55e',
          600: '#15803D',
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
          DEFAULT: '#07271E',
          bg: '#07271E',
          text: '#E6F2ED',
          foreground: '#E6F2ED',
          hover: '#0D3B2E',
          active: '#135E46',
          border: '#0D3B2E',
          muted: '#8FB5A6',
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
      // Inputs and buttons 8px, cards and dialogs 12px. rounded-full stays for status dots.
      borderRadius: {
        none: '0',
        sm: '6px',
        DEFAULT: '8px',
        md: '8px',
        lg: '8px',
        xl: '12px',
        '2xl': '12px',
        '3xl': '12px',
        full: '9999px',
      },
      // Borders, not shadows. One soft shadow for dialogs and menus.
      boxShadow: {
        '2xs': 'none',
        xs: '0 1px 2px rgba(7, 39, 30, 0.04)',
        sm: '0 1px 2px rgba(7, 39, 30, 0.04)',
        DEFAULT: 'none',
        md: 'none',
        lg: '0 8px 24px rgba(7, 39, 30, 0.14)',
        xl: '0 8px 24px rgba(7, 39, 30, 0.14)',
        '2xl': '0 8px 24px rgba(7, 39, 30, 0.14)',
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
