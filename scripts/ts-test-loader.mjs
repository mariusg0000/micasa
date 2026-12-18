/*
WHAT:    Node module loader that transpiles TypeScript test sources before evaluation.
WHY:     The project test runner is configured for TypeScript, but the pinned Node runtime cannot load .ts files directly.
HOW:     Transpile .ts and .tsx modules with the existing TypeScript dependency and return them as ESM.
*/
import { readFile } from "node:fs/promises";
import ts from "typescript";

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("@/")) {
    return nextResolve(new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href, context);
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (!url.endsWith(".ts") && !url.endsWith(".tsx")) {
    return nextLoad(url, context);
  }

  const source = await readFile(new URL(url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022
    },
    fileName: url
  });

  return { format: "module", source: outputText, shortCircuit: true };
}
