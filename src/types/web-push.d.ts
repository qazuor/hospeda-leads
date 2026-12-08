/** Minimal types for the parts of `web-push` (CommonJS, no bundled types) that spec 115 uses. */
declare module 'web-push' {
  export type PushSubscription = {endpoint: string; keys: {p256dh: string; auth: string}};
  export type RequestOptions = {TTL?: number; urgency?: 'very-low' | 'low' | 'normal' | 'high'; topic?: string; timeout?: number};
  export type SendResult = {statusCode: number; body: string; headers: Record<string, string>};
  export function setVapidDetails(subject: string, publicKey: string, privateKey: string): void;
  export function sendNotification(subscription: PushSubscription, payload?: string | null, options?: RequestOptions): Promise<SendResult>;
  const webpush: {setVapidDetails: typeof setVapidDetails; sendNotification: typeof sendNotification};
  export default webpush;
}
