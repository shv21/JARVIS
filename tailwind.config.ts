/** @type {import('tailwindcss').Config} */
export default {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        display: ['"Space Grotesk"', 'Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        ink: {
          950: '#05080f',
          900: '#070b14',
          850: '#0a101c',
          800: '#0d1524',
          700: '#132033',
          600: '#1b2c45',
        },
        neon: {
          400: '#38e0ff',
          500: '#22d3ee',
          600: '#0891b2',
        },
        arc: {
          400: '#6ea8ff',
          500: '#4f8dff',
          600: '#2f6bdb',
        },
      },
      boxShadow: {
        glow: '0 0 40px -12px rgba(34, 211, 238, 0.45)',
        'glow-sm': '0 0 24px -10px rgba(34, 211, 238, 0.5)',
        panel: '0 1px 2px rgba(0, 0, 0, 0.4), 0 24px 60px -32px rgba(0, 0, 0, 0.8)',
      },
      keyframes: {
        'fade-in-up': {
          '0%': { opacity: '0', transform: 'translateY(10px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        'fade-in': {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        'pulse-ring': {
          '0%': { transform: 'scale(0.85)', opacity: '0.7' },
          '80%, 100%': { transform: 'scale(1.6)', opacity: '0' },
        },
        'bar-bounce': {
          '0%, 100%': { transform: 'scaleY(0.35)' },
          '50%': { transform: 'scaleY(1)' },
        },
        'spin-slow': {
          to: { transform: 'rotate(360deg)' },
        },
        scanline: {
          '0%': { transform: 'translateY(-100%)' },
          '100%': { transform: 'translateY(400%)' },
        },
      },
      animation: {
        'fade-in-up': 'fade-in-up 0.45s cubic-bezier(0.16, 1, 0.3, 1) both',
        'fade-in': 'fade-in 0.35s ease both',
        'pulse-ring': 'pulse-ring 1.8s cubic-bezier(0.2, 0.6, 0.4, 1) infinite',
        'bar-bounce': 'bar-bounce 1s ease-in-out infinite',
        'spin-slow': 'spin-slow 14s linear infinite',
        scanline: 'scanline 4.5s linear infinite',
      },
    },
  },
  plugins: [],
};
