import {z} from 'zod';
/** GET /_api/message_media/view (spec 114 §7.4): `id` is the `MessageMediaView.id` of an image with a copy. */
export const messageMediaViewQuery=z.object({id:z.string().uuid()}).strict();
/** URL of the signed-redirect route: usable as an `<img src>` or a link (the server answers 302 to a 5-minute R2 URL). */
export const messageMediaViewUrl=({id}:{id:string}):string=>`/_api/message_media/view?${new URLSearchParams({id})}`;
