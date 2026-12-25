import { cp, mkdir, copyFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
const root = process.cwd();
const out = resolve(root, 'www');
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
for (const file of ['index.html', 'manifest.webmanifest', 'service-worker.js']) {
  await copyFile(resolve(root, file), resolve(out, file));
}
await cp(resolve(root, 'assets'), resolve(out, 'assets'), { recursive: true });
console.log('Prepared Finora web assets in ./www for Capacitor.');
