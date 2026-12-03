import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: { DEFAULT: '#090B10', 2: '#10141C', 3: '#0C0F15' },
        card: { DEFAULT: '#151B26', hover: '#1A2130' },
        line: { DEFAULT: '#252D3A', soft: '#1C2330', strong: '#323C4D' },
        fg: { DEFAULT: '#F3F4F6', muted: '#929BAA', faint: '#5E6878' },
        accent: { DEFAULT: '#5488FF', soft: '#5488FF1F', strong: '#3F74F0' },
        violet: { DEFAULT: '#9274FF', soft: '#9274FF1F' },
        success: { DEFAULT: '#3DBE8B', soft: '#3DBE8B1F' },
        warning: { DEFAULT: '#E8B04B', soft: '#E8B04B1F' },
        danger: { DEFAULT: '#F0616D', soft: '#F0616D1F' },
        stem: {
          original: '#C9D1DD',
          vocals: '#9274FF',
          drums: '#E8B04B',
          bass: '#3DBE8B',
          other: '#5488FF',
        },
      },
      fontFamily: {
        sans: ['"Inter Variable"', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono Variable"', 'ui-monospace', 'monospace'],
      },
      fontSize: { '2xs': ['0.6875rem', { lineHeight: '1rem' }] },
      borderRadius: { xl: '0.875rem', '2xl': '1.125rem' },
      boxShadow: {
        card: '0 1px 0 0 rgba(255,255,255,0.03) inset, 0 8px 24px -12px rgba(0,0,0,0.6)',
        pop: '0 16px 48px -12px rgba(0,0,0,0.7), 0 0 0 1px #252D3A',
      },
      keyframes: {
        'fade-in': { from: { opacity: '0', transform: 'translateY(4px)' }, to: { opacity: '1', transform: 'none' } },
        'slide-up': { from: { opacity: '0', transform: 'translateY(12px)' }, to: { opacity: '1', transform: 'none' } },
        shimmer: { from: { backgroundPosition: '-200% 0' }, to: { backgroundPosition: '200% 0' } },
        pulse2: { '0%,100%': { opacity: '1' }, '50%': { opacity: '0.45' } },
      },
      animation: {
        'fade-in': 'fade-in 180ms ease-out both',
        'slide-up': 'slide-up 240ms cubic-bezier(.2,.8,.2,1) both',
        shimmer: 'shimmer 1.6s linear infinite',
        pulse2: 'pulse2 1.6s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};

export default config;
