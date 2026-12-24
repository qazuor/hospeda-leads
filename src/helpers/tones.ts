import {businessStatusLabels} from './businessStatus';
/** Named visual tone used by badges and semantic status labels. */
export type ToneName = 'blue' | 'green' | 'orange' | 'red' | 'violet' | 'sky' | 'pink' | 'slate';
/** HSL hue and saturation pair for stable tone generation. */
export type ToneHue = readonly [hue: number, saturation: number];
const tones: Record<ToneName, ToneHue> = { blue:[217,91],green:[142,71],orange:[38,92],red:[0,84],violet:[258,90],sky:[199,89],pink:[330,81],slate:[215,20] };
/** Returns the HSL pair associated with a named tone. */
export const toneHue = (tone: ToneName): ToneHue => tones[tone];
/** CSS token suffix for the tone, suitable for --tone-<name>-soft and -ink. */
export const toneToken = (tone: ToneName): string => tone;
/** Tone of each business status label (spec 111 D3); «No contactar» and «Verificado» are marks with their own chips. */
const statusTones:Readonly<Record<string,ToneName>>={[businessStatusLabels.new]:'slate',[businessStatusLabels.contacted]:'sky',[businessStatusLabels.in_conversation]:'pink',[businessStatusLabels.interested]:'blue',[businessStatusLabels.sold_pending]:'violet',[businessStatusLabels.trial]:'green',[businessStatusLabels.client]:'green',[businessStatusLabels.not_interested]:'orange','Archivado':'slate'};
/** Resolves a business status label to its named tone; unknown labels are slate. */
export const toneOfStatus = (value: string): ToneName => Object.hasOwn(statusTones,value)?statusTones[value]:'slate';
/** Resolves status and priority values to a named tone. */
export const toneOfValue = (category: string, value: string): ToneName => {
 if(category==='status') return toneOfStatus(value);
 if(category==='priority') return value.toLocaleLowerCase('es-AR')==='alta'?'red':value.toLocaleLowerCase('es-AR')==='media'?'orange':value.toLocaleLowerCase('es-AR')==='baja'?'green':'slate';
 return 'slate';
};
