/*
WHAT:    Tailwind CSS content scanning and theme extension settings.
WHY:     Tailwind needs to know where utility classes live in the app source.
HOW:     Scan all source files and extend the theme with a dashboard-friendly shadow.
PARAMS:  none
RETURNS: Config - Tailwind framework configuration.
*/
import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      boxShadow: {
        panel: "0 22px 60px rgba(8, 15, 30, 0.28)",
        glow: "0 0 26px -4px var(--tile-glow-color, rgba(124, 58, 237, 0.45))"
      }
    }
  },
  plugins: []
};

export default config;
