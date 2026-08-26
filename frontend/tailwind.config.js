/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './src/pages/**/*.{js,jsx}',
    './src/components/**/*.{js,jsx}',
  ],
  theme: {
    extend: {
      colors: {
        // Signal violet theme — this block is the ONLY place brand colors
        // are defined. Every component references these names (e.g.
        // bg-primary-500), never a raw hex code, so switching themes later
        // means editing the hex values below and nothing else.
        primary: {
          // Main brand color — buttons, links, active states
          50: '#F1F0FD',
          100: '#E2E0FB',
          400: '#8B80EF',
          500: '#5B4FE5',
          600: '#4A3FD1',
          700: '#3B32A6',
        },
        secondary: {
          // Deeper shade of the brand color — reserved for future use
          // (secondary buttons, dark-surface accents, etc.)
          500: '#3B32A6',
        },
        accent: {
          // Warm highlight color — sparingly, for things that should pop
          // against the primary color (e.g. a badge or a metric callout)
          400: '#F5BC81',
          500: '#F2A65A',
          600: '#E08F3D',
        },
        success: {
          50: '#ECFDF3',
          500: '#16A34A',
          700: '#15803D',
        },
        danger: {
          50: '#FEF2F2',
          500: '#DC2626',
          700: '#B91C1C',
        },
        ink: {
          900: '#14121F',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        display: ['Sora', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
