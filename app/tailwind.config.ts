import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        'v-void': '#06080C',
        'v-surface': '#0D1117',
        'v-surface-raised': '#161B22',
        'v-border': '#21262D',
        'v-border-active': '#30363D',
        'v-text-primary': '#E6EDF3',
        'v-text-secondary': '#8B949E',
        'v-text-tertiary': '#484F58',
        'v-accent': '#00E5FF',
        'v-accent-dim': 'rgba(0, 229, 255, 0.15)',
        'v-accent-hot': '#00FFC8',
        'v-accent-warn': '#FFB800',
        'v-accent-danger': '#FF3D57',
        'v-bin-active': '#00E5FF',
        'v-bin-adjacent': 'rgba(0, 229, 255, 0.5)',
        'v-bin-distant': 'rgba(0, 229, 255, 0.125)',
        'v-bin-empty': '#161B22',
        // Legacy aliases for existing Tailwind classes
        'bg-primary': '#06080C',
        'bg-card': '#0D1117',
        'border-subtle': '#21262D',
        accent: '#00E5FF',
      },
      fontFamily: {
        sans: ['var(--font-body)', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['var(--font-mono)', 'JetBrains Mono', 'monospace'],
        heading: ['var(--font-heading)', 'Outfit', 'sans-serif'],
      },
      transitionTimingFunction: {
        snap: 'cubic-bezier(0.2, 0, 0, 1)',
        flow: 'cubic-bezier(0.4, 0, 0.2, 1)',
        bounce: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
      },
      transitionDuration: {
        snap: '100ms',
        flow: '350ms',
        'bounce-dur': '200ms',
      },
      animation: {
        'fade-in': 'fadeIn 0.6s ease-out forwards',
        'slide-up': 'slideUp 0.6s ease-out forwards',
        'pulse-glow': 'pulse-glow 2s ease-in-out infinite',
        shimmer: 'shimmer 1.8s ease-in-out infinite',
        float: 'float 3s ease-in-out infinite',
        'gradient-shift': 'gradient-shift 8s ease infinite',
      },
      keyframes: {
        fadeIn: {
          from: { opacity: '0' },
          to: { opacity: '1' },
        },
        slideUp: {
          from: { opacity: '0', transform: 'translateY(20px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        'pulse-glow': {
          '0%, 100%': { boxShadow: '0 0 8px rgba(0, 229, 255, 0.3)' },
          '50%': { boxShadow: '0 0 20px rgba(0, 229, 255, 0.6)' },
        },
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
        float: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-6px)' },
        },
        'gradient-shift': {
          '0%': { backgroundPosition: '0% 50%' },
          '50%': { backgroundPosition: '100% 50%' },
          '100%': { backgroundPosition: '0% 50%' },
        },
      },
      backgroundImage: {
        'gradient-radial': 'radial-gradient(var(--tw-gradient-stops))',
        'hero-glow':
          'radial-gradient(ellipse 60% 50% at 50% 0%, rgba(0, 229, 255, 0.08), transparent), radial-gradient(ellipse 50% 40% at 60% 100%, rgba(0, 255, 200, 0.05), transparent)',
      },
    },
  },
  plugins: [],
};

export default config;
