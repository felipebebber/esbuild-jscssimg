import esbuild from "esbuild";
import { glob } from "glob";
import chokidar from "chokidar";
import fs from "node:fs/promises";
import path from "node:path";

export async function startJs({ watch = true, minify = false, format } = {}) {
  const srcGlob = "assets/src/js/*.js";
  const srcBase = "assets/src/js";
  const resolvedSrcBase = path.resolve(srcBase);
  let entryPoints = await glob(srcGlob);
  const outFormat = "esm";

  function isRootEntry(srcFile) {
    const rel = path.relative(resolvedSrcBase, path.resolve(srcFile));
    return rel && !rel.includes(path.sep);
  }

  async function buildEntries(entries) {
    return esbuild.build({
      entryPoints: entries,
      bundle: true,
      format: outFormat,
      outdir: "assets/dist/js",
      outbase: srcBase,
      entryNames: "[dir]/[name]",
      minify,
      sourcemap: watch,
    });
  }

  if (!watch && entryPoints.length === 0) {
    console.log("⚠️ No JS files found");
    return;
  }

  let ctx = null;
  if (entryPoints.length > 0) {
    try {
      ctx = await esbuild.context({
        entryPoints,
        bundle: true,
        format: outFormat,
        outdir: "assets/dist/js",
        outbase: srcBase,
        entryNames: "[dir]/[name]",
        minify,
      });
      await ctx.watch();
      await ctx.rebuild();
      console.log("✅ JS initial watch build complete");
    } catch (e) {
      console.error("⚠️ Erro ao iniciar watch JS:", e);
    }
  } else {
    console.log("⏳ Watching JS for new root-entry files...");
  }

  if (!watch) {
    await buildEntries(entryPoints);
    console.log("✅ JS build complete");
    return;
  }

  const watcher = chokidar.watch(srcBase, {
    ignoreInitial: true,
    persistent: true,
    ignorePermissionErrors: true,
    awaitWriteFinish: {
      stabilityThreshold: 200,
      pollInterval: 100,
    },
  });

  watcher.on("ready", () => console.log("⚡ JS watcher ready"));
  watcher.on("error", (err) => console.error("⚠️ JS watcher error:", err));

  async function refreshEntries() {
    entryPoints = await glob(srcGlob);
  }

  async function rebuildContext() {
    await refreshEntries();

    if (entryPoints.length === 0) {
      if (ctx) {
        await ctx.dispose();
        ctx = null;
      }
      console.log("⏳ Watching JS for new root-entry files...");
      return;
    }

    if (ctx) {
      await ctx.dispose();
    }

    ctx = await esbuild.context({
      entryPoints,
      bundle: true,
      format: outFormat,
      outdir: "assets/dist/js",
      outbase: srcBase,
      entryNames: "[dir]/[name]",
      minify,
    });
    await ctx.watch();
    await ctx.rebuild();
    console.log("🔁 JS context rebuilt");
  }

  watcher.on("add", async (srcFile) => {
    const isRoot = isRootEntry(srcFile);
    if (isRoot || !ctx) {
      await rebuildContext();
      return;
    }

    try {
      await ctx.rebuild();
      console.log("🔁 JS rebuild complete");
    } catch (err) {
      console.error("⚠️ JS rebuild failed:", err);
    }
  });

  watcher.on("change", async (srcFile) => {
    if (!ctx) {
      if (isRootEntry(srcFile)) {
        await rebuildContext();
      }
      return;
    }

    try {
      await ctx.rebuild();
      console.log("🔁 JS rebuild complete");
    } catch (err) {
      console.error("⚠️ JS rebuild failed:", err);
    }
  });

  watcher.on("unlink", async (srcFile) => {
    const rel = path.relative(srcBase, srcFile);
    const outFile = path.join("assets/dist/js", rel);
    await fs.rm(outFile, { force: true });

    if (isRootEntry(srcFile)) {
      await rebuildContext();
    } else if (ctx) {
      try {
        await ctx.rebuild();
        console.log("🔁 JS rebuild complete");
      } catch (err) {
        console.error("⚠️ JS rebuild failed:", err);
      }
    }
  });
}
