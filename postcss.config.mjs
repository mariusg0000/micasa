/*
WHAT:    PostCSS configuration for Tailwind CSS processing.
WHY:     Next.js uses PostCSS to compile Tailwind utility classes into CSS.
HOW:     Register Tailwind CSS and Autoprefixer as the active PostCSS plugins.
PARAMS:  none
RETURNS: object - PostCSS plugin configuration.
*/
const config = {
  plugins: {
    tailwindcss: {},
    autoprefixer: {}
  }
};

export default config;
