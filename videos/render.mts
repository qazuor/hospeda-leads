import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { assetPaths } from './config/asset-paths.js';
import { videoById } from './config/videos.js';

/**
 * Renders one video of the catalog from the take written by its recorder: `npm run render -- V01 [--preview] [--frames=0-300]`.
 * `--preview` writes `<id>-preview.mp4`; other args pass through to Remotion.
 */
const [id, ...rest] = process.argv.slice(2);
if (!id) throw new Error('Pass the video id, e.g. V01.');
const spec = videoById({ id });
const take = spec.id.toLowerCase();
const paths = assetPaths();
const props = resolve(paths.publicDir, `crm/${take}/remotion-props.json`);
if (!existsSync(props)) throw new Error(`Missing ${take} take. Record it first.`);
const preview = rest.includes('--preview');
const output = resolve(paths.outDir, preview ? `${take}-preview.mp4` : `${take}.mp4`);
execFileSync('npx', ['remotion', 'render', 'src/index.ts', spec.id, output, `--props=${props}`, '--concurrency=4', ...rest.filter((arg) => arg !== '--preview')], { stdio: 'inherit' });
