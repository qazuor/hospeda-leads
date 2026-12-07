/** Lists per-frame camera and finger jumps of a take: `npm run check:motion -- <remotion-props.json>`. Empty list = smooth. */
import { readFileSync } from 'node:fs';
import { cameraAt, fingerAt, planShots, type EditEvent } from './src/edit/timeline.js';

const props = JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as { events: EditEvent[] };
const shots = planShots({ events: props.events });
const fps = 30;
let prev = cameraAt({ shots, time: 0 });
let prevF = fingerAt({ events: props.events, time: 0 });
const jumps: string[] = [];
const end = Math.max(...props.events.map((e) => ('end' in e ? e.end : e.t)));
for (let f = 1; f < end * fps; f++) {
  const time = f / fps;
  const cam = cameraAt({ shots, time });
  const fin = fingerAt({ events: props.events, time });
  const dPos = Math.hypot(cam.cx - prev.cx, cam.cy - prev.cy), dZ = Math.abs(cam.z - prev.z);
  const dFin = fin.opacity > 0 && prevF.opacity > 0 ? Math.hypot(fin.x - prevF.x, fin.y - prevF.y) : 0;
  if (dPos > 25 || dZ > 0.05 || dFin > 40) jumps.push(`${time.toFixed(2)}s cam Δpos=${dPos.toFixed(1)} Δz=${dZ.toFixed(3)} fingerΔ=${dFin.toFixed(1)}`);
  prev = cam; prevF = fin;
}
console.log(`shots=${shots.length} frames=${Math.round(end * fps)} jumps=${jumps.length}`);
console.log(jumps.slice(0, 40).join('\n'));
