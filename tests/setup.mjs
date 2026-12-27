// Lets Node run the app's TypeScript: "@/x" and extensionless imports, as Next resolves them.
import { registerHooks } from "node:module";
import { existsSync, statSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const src = new URL("../src/", import.meta.url);

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "next/server") return next("next/server.js", context);
    const local = specifier.startsWith("@/") || (specifier.startsWith(".") && context.parentURL?.startsWith(src.href));
    if (!local) return next(specifier, context);
    const base = fileURLToPath(specifier.startsWith("@/") ? new URL(specifier.slice(2), src) : new URL(specifier, context.parentURL));
    const file = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((f) => existsSync(f) && statSync(f).isFile());
    return next(file ? pathToFileURL(file).href : specifier, context);
  },
});
