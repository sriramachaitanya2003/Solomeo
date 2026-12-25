import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const scultaCli = path.resolve(root, '..', 'sculta', 'sculta', 'bin', 'sculta.mjs');
const srcDir = path.join(root, 'sculta_src');
const outDir = path.join(root, 'public', 'models');

fs.mkdirSync(outDir, { recursive: true });

const files = fs.readdirSync(srcDir).filter((f) => f.endsWith('.sculta'));
for (const file of files) {
  const name = path.basename(file, '.sculta');
  const inputPath = path.join(srcDir, file);
  const outputPath = path.join(outDir, `${name}.glb`);
  console.log(`[sculta] Compiling ${name}.sculta -> public/models/${name}.glb`);
  execFileSync(
    process.execPath,
    [scultaCli, 'eval', '--strict', '--scene', '--out', outputPath, inputPath],
    { stdio: 'inherit' }
  );
}
console.log(`[sculta] Built ${files.length} watertight GLB assets.`);
