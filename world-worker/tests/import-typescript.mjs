import { build } from "esbuild";
import { fileURLToPath } from "node:url";

/** Bundle the real dependency graph before importing TypeScript in Node tests. */
export async function importTypeScript(entry) {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(entry)], bundle: true, write: false, format: "esm", platform: "node",
  });
  return import("data:text/javascript;base64," + Buffer.from(outputFiles[0].text).toString("base64"));
}
