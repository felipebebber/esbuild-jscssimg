import chokidar from "chokidar";
import sharp from "sharp";
import fs from "node:fs/promises";
import path from "node:path";

const imageSrcDir = "assets/src/img";
const imageDistDir = "assets/dist/img";
const imageExtensions = [
  "jpg",
  "jpeg",
  "png",
  "webp",
  // "svg",
  "gif",
  "avif",
  "tiff",
  "bmp",
];

export async function startImg({ watch = true } = {}) {
  await ensureDirectory(imageDistDir);
  await processExistingImages();
  await pruneStaleImageOutputs();

  if (!watch) {
    return;
  }

  const watcher = chokidar.watch(imageSrcDir, {
    ignoreInitial: true,
    persistent: true,
    awaitWriteFinish: {
      stabilityThreshold: 250,
      pollInterval: 100,
    },
    depth: 10,
  });

  watcher.on("add", convertImage);
  watcher.on("change", convertImage);
  watcher.on("unlink", removeImageOutput);
  watcher.on("unlinkDir", removeDirectoryOutput);
  watcher.on("ready", () =>
    console.log(`🔍 Watching image folder ${imageSrcDir}`),
  );
  watcher.on("error", (error) => console.error("Watcher error:", error));
}

async function ensureDirectory(dir) {
  await fs.mkdir(dir, { recursive: true });
}

function isImageFile(file) {
  const ext = path.extname(file).slice(1).toLowerCase();
  return imageExtensions.includes(ext);
}

function getImageOutputPath(srcFile) {
  const relativePath = path.relative(
    path.resolve(imageSrcDir),
    path.resolve(srcFile),
  );
  const parsed = path.parse(relativePath);
  return path.join(imageDistDir, parsed.dir, `${parsed.name}.webp`);
}

async function processExistingImages() {
  const entries = await fs.readdir(imageSrcDir, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const entryPath = path.join(imageSrcDir, entry.name);

    if (entry.isDirectory()) {
      await processImageDirectory(entryPath);
    } else if (entry.isFile() && isImageFile(entry.name)) {
      files.push(entryPath);
    }
  }

  await mapLimit(files, 4, convertImage);
}

async function processImageDirectory(directory) {
  const entries = await fs.readdir(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const entryPath = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      await processImageDirectory(entryPath);
    } else if (entry.isFile() && isImageFile(entry.name)) {
      files.push(entryPath);
    }
  }

  await mapLimit(files, 4, convertImage);
}

async function mapLimit(items, limit, iterator) {
  let i = 0;
  const workers = new Array(Math.min(limit, items.length))
    .fill(null)
    .map(async () => {
      while (i < items.length) {
        const idx = i++;
        try {
          await iterator(items[idx]);
        } catch (e) {
          console.error("⚠️ Erro ao processar imagem:", items[idx], e);
        }
      }
    });

  await Promise.all(workers);
}

async function convertImage(srcFile) {
  if (!isImageFile(srcFile)) {
    return;
  }

  const outputFile = getImageOutputPath(srcFile);
  await ensureDirectory(path.dirname(outputFile));

  try {
    await sharp(srcFile).webp({ quality: 80 }).toFile(outputFile);
    console.log(`✅ Converted ${srcFile} → ${outputFile}`);
  } catch (error) {
    console.error(`⚠️ Falha ao converter imagem: ${srcFile}`, error);
  }
}

async function removeImageOutput(srcFile) {
  const outputFile = getImageOutputPath(srcFile);

  try {
    await fs.rm(outputFile, { force: true });
    console.log(`🗑️ Removido ${outputFile}`);
    await cleanupEmptyDirectories(path.dirname(outputFile));
  } catch (error) {
    console.error(`⚠️ Falha ao remover saída de imagem: ${outputFile}`, error);
  }
}

async function pruneStaleImageOutputs() {
  const existingSrcFiles = new Set();
  await collectSrcImages(imageSrcDir, existingSrcFiles);

  const distEntries = await fs.readdir(imageDistDir, { withFileTypes: true });
  await pruneDistEntries(imageDistDir, distEntries, existingSrcFiles);
}

async function cleanupEmptyDirectories(directory) {
  if (!directory.startsWith(path.resolve(imageDistDir))) {
    return;
  }

  let current = directory;
  while (current !== path.resolve(imageDistDir)) {
    const entries = await fs.readdir(current);
    if (entries.length > 0) break;
    await fs.rm(current, { recursive: true, force: true });
    console.log(`🗑️ Removido diretório vazio ${current}`);
    current = path.dirname(current);
  }
}

async function collectSrcImages(directory, set) {
  const entries = await fs.readdir(directory, { withFileTypes: true });

  for (const entry of entries) {
    const entryPath = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      await collectSrcImages(entryPath, set);
    } else if (entry.isFile() && isImageFile(entry.name)) {
      set.add(entryPath);
    }
  }
}

async function pruneDistEntries(directory, entries, existingSrcFiles) {
  for (const entry of entries) {
    const entryPath = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      const nestedEntries = await fs.readdir(entryPath, {
        withFileTypes: true,
      });
      await pruneDistEntries(entryPath, nestedEntries, existingSrcFiles);
      const remaining = await fs.readdir(entryPath);
      if (remaining.length === 0) {
        await fs.rm(entryPath, { recursive: true, force: true });
        console.log(`🗑️ Removido diretório vazio ${entryPath}`);
      }
      continue;
    }

    if (!entry.isFile()) continue;
    const srcExists = await hasSourceForOutput(entryPath);
    if (!srcExists) {
      await fs.rm(entryPath, { force: true });
      console.log(`🗑️ Removido stale output ${entryPath}`);
    }
  }
}

async function hasSourceForOutput(distFile) {
  const relative = path.relative(imageDistDir, distFile);
  const parsed = path.parse(relative);
  const base = path.join(imageSrcDir, parsed.dir, parsed.name);

  for (const ext of imageExtensions) {
    const candidate = `${base}.${ext}`;
    try {
      await fs.access(candidate);
      return true;
    } catch {
      continue;
    }
  }

  return false;
}

async function removeDirectoryOutput(srcDirPath) {
  const relative = path.relative(imageSrcDir, srcDirPath);
  const outputDir = path.join(imageDistDir, relative);

  try {
    await fs.rm(outputDir, { recursive: true, force: true });
    console.log(`🗑️ Removido diretório ${outputDir}`);
  } catch (error) {
    console.error(
      `⚠️ Falha ao remover diretório de saída: ${outputDir}`,
      error,
    );
  }
}
