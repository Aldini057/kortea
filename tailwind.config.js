/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        obsidian: '#141210',
        charcoal: '#1F1C18',
        ivory: '#FAF8F5',
        sand: '#F2EDE4',
        brass: '#D97706',
        terracotta: '#C26D53',
        espresso: '#261F1D',
        roseclay: '#FBF0EC'
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', 'sans-serif']
      },
      keyframes: {
        'sheet-up': {
          '0%': { transform: 'translateY(100%)', opacity: '0.85' },
          '100%': { transform: 'translateY(0)', opacity: '1' }
        },
        'goal-shine': {
          '0%': { transform: 'translateX(-100%)' },
          '100%': { transform: 'translateX(200%)' }
        }
      },
      animation: {
        'sheet-up': 'sheet-up 240ms cubic-bezier(0.16, 1, 0.3, 1)',
        'goal-shine': 'goal-shine 2.4s ease-in-out infinite'
      }
    }
  },
  plugins: []
};
