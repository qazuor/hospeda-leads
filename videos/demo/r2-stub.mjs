// Local stand-in for Cloudflare R2 while recording: the demo CRM runs with fake R2_* credentials and R2_ENDPOINT pointing here, so
// sales material files open and download without a real bucket. Objects are plain files under CRM_VIDEO_R2_DIR, named by their key
// (the seed writes them). Like the stub in tests/browser/material-share.e2e.ts it only answers signed requests. Run:
//   CRM_VIDEO_R2_DIR=<dir> node videos/demo/r2-stub.mjs   (port CRM_VIDEO_R2_PORT, default 3109)
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, extname, join, resolve, sep } from 'node:path';

const env = process['env'];
const root = resolve(env.CRM_VIDEO_R2_DIR ?? '');
if (!env.CRM_VIDEO_R2_DIR) throw new Error('Set CRM_VIDEO_R2_DIR to the folder that holds the demo objects.');
const port = Number(env.CRM_VIDEO_R2_PORT ?? 3109);
const types = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4' };

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://r2.local');
  const signed = url.searchParams.has('X-Amz-Signature') || String(req.headers.authorization ?? '').startsWith('AWS4-HMAC-SHA256');
  if (!signed) { res.writeHead(403).end(); return; }
  // Path-style URL: /<bucket>/<key>.
  const key = url.pathname.split('/').slice(2).map(decodeURIComponent).join('/');
  const file = resolve(join(root, key));
  if (!key || !file.startsWith(root + sep)) { res.writeHead(400).end(); return; }
  if (req.method === 'PUT') {
    await mkdir(dirname(file), { recursive: true });
    req.pipe(createWriteStream(file)).on('finish', () => res.writeHead(200, { ETag: '"video-demo"' }).end());
    return;
  }
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) { res.writeHead(404).end(); return; }
  const disposition = url.searchParams.get('response-content-disposition');
  res.writeHead(200, {
    'Content-Type': url.searchParams.get('response-content-type') ?? types[extname(file).toLowerCase()] ?? 'application/octet-stream',
    'Content-Length': info.size,
    ...(disposition ? { 'Content-Disposition': disposition } : {}),
  });
  if (req.method === 'HEAD') res.end(); else createReadStream(file).pipe(res);
}).listen(port, '127.0.0.1', () => process.stdout.write(`R2 stub on http://127.0.0.1:${port}, objects in ${root}\n`));
