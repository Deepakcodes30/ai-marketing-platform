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
          200: '#CAC6F8',
          300: '#ABA4F3',
          400: '#8B80EF',
          500: '#5B4FE5',
          600: '#4A3FD1',
          700: '#3B32A6',
          800: '#2F2884',
          900: '#231E63',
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
          // The darkest brand tone, and the steps above it. 900 is the text
          // color and the sidebar; the lighter steps are the surfaces,
          // hovers and hairlines that sit on the sidebar.
          900: '#14121F',
          800: '#1C1A2E',
          700: '#292640',
          600: '#3A3659',
          500: '#4D4973',
        },
        // Neutrals, tinted toward the brand ink so text, borders and surfaces
        // read as one family instead of a separate cold grey. 400 and up pass
        // WCAG AA for text on white AND on the page background (the default
        // gray-400 did not: 2.5:1). 50 is the page; white cards sit on it.
        // 400 is the lightest tone to use for text; use 300 and lighter only
        // for borders, dividers and fills.
        gray: {
          50: '#F6F6FA',
          100: '#EEEEF5',
          200: '#E3E3ED',
          300: '#CBCBDA',
          400: '#6C6C88',
          500: '#54546E',
          600: '#40405A',
          700: '#2F2F47',
          800: '#201F35',
          900: '#14121F',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        display: ['Sora', 'system-ui', 'sans-serif'],
      },
      // One step softer than the Tailwind defaults on the corners people see
      // most, so cards and controls read as modern rather than boxy.
      borderRadius: {
        lg: '0.625rem',
        xl: '0.875rem',
        '2xl': '1.125rem',
      },
      // Layered, brand-tinted shadows: a tight contact shadow plus a soft
      // ambient one. Cards that already have a border keep it; the shadow
      // only adds lift.
      boxShadow: {
        sm: '0 1px 2px 0 rgb(20 18 31 / 0.05), 0 1px 1px 0 rgb(20 18 31 / 0.03)',
        DEFAULT: '0 1px 3px 0 rgb(20 18 31 / 0.07), 0 1px 2px -1px rgb(20 18 31 / 0.05)',
        md: '0 6px 14px -4px rgb(20 18 31 / 0.10), 0 2px 5px -2px rgb(20 18 31 / 0.05)',
        lg: '0 14px 30px -8px rgb(20 18 31 / 0.16), 0 4px 10px -4px rgb(20 18 31 / 0.07)',
        xl: '0 28px 60px -14px rgb(20 18 31 / 0.30), 0 8px 18px -8px rgb(20 18 31 / 0.10)',
      },
    },
  },
  plugins: [],
};
