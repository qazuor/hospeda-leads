import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** Resolves video pipeline assets outside the source repository. */
export function assetPaths(env: NodeJS.ProcessEnv = process.env): { root: string; publicDir: string; recordingsDir: string; outDir: string } {
  const root = resolve(env.HOSPEDA_MARKETING_ASSETS_DIR ?? '/home/qazuor/projects/WEBS/marketing', 'video-lab');
  const publicDir = join(root, 'public');
  const crmDir = join(root, 'crm');
  const recordingsDir = join(crmDir, 'recordings');
  const outDir = join(crmDir, 'out');
  for (const dir of [publicDir, recordingsDir, outDir]) {
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  }
  return { root, publicDir, recordingsDir, outDir };
}
