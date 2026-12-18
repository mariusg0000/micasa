/*
WHAT:    Register the TypeScript test loader for the Node test runner.
WHY:     The npm test command needs one stable entry point that enables .ts test modules.
HOW:     Use the Node module registration API to install the sibling loader.
*/
import { register } from "node:module";

register("./ts-test-loader.mjs", import.meta.url);
