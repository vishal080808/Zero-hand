/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: '#F8F8F7',
        surface: '#FFFFFF',
        inset: '#F1F1EF',
        hairline: '#E4E4E2',
        ink: '#141413',
        muted: '#5C5C58',
        critical: '#C81E1E',
        'critical-fill': '#FDECEC',
        'critical-line': '#F8B4B4',
        urgent: '#9C4221',
        'urgent-fill': '#FEF3C7',
        'urgent-line': '#FCD34D',
        success: '#166534',
        'success-fill': '#ECFDF5',
        'success-line': '#A7F3D0',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      borderRadius: {
        md: '6px',
      },
    },
  },
  plugins: [],
}
