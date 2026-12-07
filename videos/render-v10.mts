import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { assetPaths } from './config/asset-paths.js';

/** Renders video 10 from the props written by `record:v10`. `--preview` writes v10-preview.mp4; other args (e.g. --frames=0-300) pass through. */
const paths = assetPaths();
const props = resolve(paths.publicDir, 'crm/v10/remotion-props.json');
if (!existsSync(props)) throw new Error('Missing v10 take. Run record:v10 first.');
const preview = process.argv.includes('--preview');
const output = resolve(paths.outDir, preview ? 'v10-preview.mp4' : 'v10.mp4');
const extra = process.argv.slice(2).filter((arg) => arg !== '--preview');
execFileSync('npx', ['remotion', 'render', 'src/index.ts', 'V10', output, `--props=${props}`, '--concurrency=4', ...extra], { stdio: 'inherit' });
