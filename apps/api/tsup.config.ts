import { defineConfig } from "tsup";

// Bundle only our workspace packages (they ship TypeScript source).
// Every npm package stays a normal runtime import from node_modules.
export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  target: "node20",
  platform: "node",
  sourcemap: true,
  clean: true,
  splitting: false,
  skipNodeModulesBundle: true,
  noExternal: [/^@tokenflow\//],
});
