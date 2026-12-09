/** Lists per-frame camera and finger jumps of a take: `npm run check:motion -- <remotion-props.json>`. Empty list = smooth. */
import { readFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { DEVICES } from './config/device.js';
import { videoById } from './config/videos.js';
import { cameraAt, fingerAt, planShots, type EditEvent } from './src/edit/timeline.js';

const props = JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as { events: EditEvent[] };
// The take folder is named after the video (…/crm/v01/remotion-props.json), which tells the device.
const viewport = DEVICES[videoById({ id: basename(dirname(process.argv[2]!)) }).device].viewport;
const shots = planShots({ events: props.events, viewport });
const fps = 30;
let prev = cameraAt({ shots, time: 0, viewport });
let prevF = fingerAt({ events: props.events, time: 0, viewport });
const jumps: string[] = [];
const end = Math.max(...props.events.map((e) => ('end' in e ? e.end : e.t)));
for (let f = 1; f < end * fps; f++) {
  const time = f / fps;
  const cam = cameraAt({ shots, time, viewport });
  const fin = fingerAt({ events: props.events, time, viewport });
  const dPos = Math.hypot(cam.cx - prev.cx, cam.cy - prev.cy), dZ = Math.abs(cam.z - prev.z);
  const dFin = fin.opacity > 0 && prevF.opacity > 0 ? Math.hypot(fin.x - prevF.x, fin.y - prevF.y) : 0;
  // Thresholds were tuned on the 412-px phone; a wider page tolerates proportionally more pixels per frame.
  const scale = viewport.width / 412;
  if (dPos > 25 * scale || dZ > 0.05 || dFin > 40 * scale) jumps.push(`${time.toFixed(2)}s cam Δpos=${dPos.toFixed(1)} Δz=${dZ.toFixed(3)} fingerΔ=${dFin.toFixed(1)}`);
  prev = cam; prevF = fin;
}
console.log(`shots=${shots.length} frames=${Math.round(end * fps)} jumps=${jumps.length}`);
console.log(jumps.slice(0, 40).join('\n'));
