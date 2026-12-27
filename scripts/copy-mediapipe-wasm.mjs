import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const VISION_WASM_PATTERN = /^vision_wasm_.*\.(wasm|js)$/;

/**
 * Copy only MediaPipe vision_wasm_* assets (excluding mask_tracker*) from srcDir to destDir.
 * @param {string} srcDir
 * @param {string} destDir
 * @returns {string[]} Copied filenames
 */
export function copyMediaPipeWasm(srcDir, destDir) {
  if (!fs.existsSync(srcDir)) {
    throw new Error(`MediaPipe WASM source directory not found: ${srcDir}`);
  }

  fs.mkdirSync(destDir, { recursive: true });

  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  /** @type {string[]} */
  const copied = [];

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (!VISION_WASM_PATTERN.test(entry.name)) continue;

    fs.copyFileSync(path.join(srcDir, entry.name), path.join(destDir, entry.name));
    copied.push(entry.name);
  }

  return copied;
}

const isDirectExecution =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const defaultSrc = path.join(projectRoot, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
  const defaultDest = path.join(projectRoot, 'public', 'mediapipe', 'wasm');

  if (fs.existsSync(defaultSrc)) {
    const copied = copyMediaPipeWasm(defaultSrc, defaultDest);
    console.log(`[copy-mediapipe-wasm] Copied ${copied.length} files to ${defaultDest}`);
  } else {
    console.warn(`[copy-mediapipe-wasm] Source not found yet, skipping: ${defaultSrc}`);
  }
}
