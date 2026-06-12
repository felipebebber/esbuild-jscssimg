import { glob } from "glob";
import chokidar from "chokidar";
import fs from "node:fs/promises";
import path from "node:path";
import sass from "sass";

const srcPattern = "assets/src/scss/*.scss";
const srcDir = "assets/src/scss";
const outDir = "assets/dist/css";

function isRootEntry(srcFile) {
  const rel = path.relative(path.resolve(srcDir), path.resolve(srcFile));
  return rel && !rel.includes(path.sep);
}

export async function startScss({ watch = true, minify = false } = {}) {
  const entryPoints = await glob(srcPattern);

  if (!watch && entryPoints.length === 0) {
    console.log("⚠️ No scss files found");
    return;
  }

  // One-time build (used by `build`)
  if (!watch) {
    await ensureDir(outDir);
    await Promise.all(
      entryPoints.map((entry) =>
        compileAndWrite(entry, { compressed: !!minify }),
      ),
    );
    return;
  }

  // Watch mode: compile on add/change, remove on unlink
  await ensureDir(outDir);
  // initial compile
  if (entryPoints.length > 0) {
    await Promise.all(
      entryPoints.map((entry) => compileAndWrite(entry, { compressed: false })),
    );
  } else {
    console.log("⏳ Watching SCSS for new root-entry files...");
  }

  const watcher = chokidar.watch(srcDir, {
    ignoreInitial: true,
    persistent: true,
    ignorePermissionErrors: true,
    awaitWriteFinish: {
      stabilityThreshold: 200,
      pollInterval: 100,
    },
  });

  watcher.on("ready", () => console.log("⚡ SCSS watcher ready"));

  const refreshEntryPoints = async () => {
    entryPoints.length = 0;
    entryPoints.push(...(await glob(srcPattern)));
  };

  const compileRootEntries = async () => {
    await Promise.all(
      entryPoints.map((entry) => compileAndWrite(entry, { compressed: false })),
    );
  };

  watcher.on("add", async (file) => {
    await refreshEntryPoints();
    if (isRootEntry(file)) {
      await compileAndWrite(file, { compressed: false });
    } else {
      await compileRootEntries();
    }
  });
  watcher.on("change", async (file) => {
    if (isRootEntry(file)) {
      await compileAndWrite(file, { compressed: false });
    } else {
      await compileRootEntries();
    }
  });
  watcher.on("unlink", async (file) => {
    const rel = path.relative(srcDir, file);
    const outFile = path.join(outDir, rel.replace(/\.scss$/, ".css"));
    try {
      await fs.rm(outFile, { force: true });
      console.log(`🗑️ Removido ${outFile}`);
    } catch (e) {
      console.error(`⚠️ Falha ao remover ${outFile}`, e);
    }

    if (!isRootEntry(file)) {
      await compileRootEntries();
    } else {
      await refreshEntryPoints();
    }
  });
}

async function ensureDir(dir) {
  await fs.mkdir(dir, { recursive: true });
}

async function compileAndWrite(srcFile, options = { compressed: false }) {
  try {
    const result = sass.compile(srcFile, {
      style: options.compressed ? "compressed" : "expanded",
    });
    const rel = path.relative(srcDir, srcFile);
    const outFile = path.join(outDir, rel.replace(/\.scss$/, ".css"));
    await fs.writeFile(outFile, result.css, "utf8");
    console.log(`✅ Compiled ${srcFile} → ${outFile}`);
  } catch (err) {
    console.error(
      `⚠️ Falha ao compilar SCSS ${srcFile}:`,
      err.formatted || err,
    );
  }
}
