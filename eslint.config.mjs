/*
WHAT:    ESLint flat configuration for the MiCasa codebase.
WHY:     Linting enforces the existing framework and TypeScript quality rules.
HOW:     Reuse Next.js recommended presets through FlatCompat for ESLint v9.
PARAMS:  none
RETURNS: array - ESLint flat config entries.
*/
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { FlatCompat } from "@eslint/eslintrc";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const compat = new FlatCompat({ baseDirectory: __dirname });
const config = [
  {
    ignores: [".next/**", "next-env.d.ts", "node_modules/**"]
  },
  ...compat.extends("next/core-web-vitals", "next/typescript")
];

export default config;
