/**
 * Video 9's simulated WhatsApp Web: a plain chat page with only the structure the real user script reads (chat list rows with
 * `data-id`, the open chat under `#main`, messages with `data-id`, a tail icon, `data-pre-plain-text` and `.selectable-text`, and
 * the left bar's `navbar-footer-section` the Hospeda button sits on). No real numbers or chats: every name is demo data.
 */

/** One message of the simulated chat. */
export type DemoMessage = { readonly id: string; readonly out: boolean; readonly at: Date; readonly author: string; readonly text: string };
/** One row of the chat list. Only `open` rows show a conversation when clicked. */
export type DemoChat = { readonly id: string; readonly title: string; readonly preview: string; readonly time: string; readonly unread?: number; readonly open?: boolean };

const AR = 'America/Argentina/Buenos_Aires';
const escape = (value: string): string => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const clock = (at: Date): string => new Intl.DateTimeFormat('es-AR', { timeZone: AR, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);
const day = (at: Date): string => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: AR, day: 'numeric', month: 'numeric', year: 'numeric' }).formatToParts(at).map((p) => [p.type, p.value]));
  return `${parts.day}/${parts.month}/${parts.year}`;
};

/** WhatsApp's own markup for one message, trimmed to what the script parses (see userscript/fixtures/current-saved-name.html). */
function bubble(message: DemoMessage): string {
  const side = message.out ? 'out' : 'in';
  const text = escape(message.text).replaceAll('\n', '<br>');
  const ticks = message.out ? '<span data-icon="msg-dblcheck" class="ticks">✓✓</span>' : '';
  return `<div role="row" class="row ${side}"><div data-id="${message.id}" class="message-${side}"><div data-testid="msg-container" class="bubble">`
    + `<span data-icon="tail-${side}" aria-hidden="true" class="tail"></span><span aria-label="${escape(message.author)}:"></span>`
    + `<div class="copyable-text" data-pre-plain-text="[${clock(message.at)}, ${day(message.at)}] ${escape(message.author)}: ">`
    + `<span data-testid="selectable-text" class="selectable-text" dir="ltr"><span>${text}</span></span></div>`
    + `<div data-testid="msg-meta" class="meta"><span>${clock(message.at)}</span>${ticks}</div></div></div></div>`;
}

/** The whole page. Clicking an `open` chat renders its conversation into `#main`, the way WhatsApp swaps the open chat. */
export function whatsappWebPage({ chats, title, subtitle, messages }: { chats: readonly DemoChat[]; title: string; subtitle: string; messages: readonly DemoMessage[] }): string {
  const rows = chats.map((chat) => `<div role="listitem" data-id="${chat.id}" class="chat${chat.open ? ' openable' : ''}"><span class="avatar">${escape(chat.title.slice(0, 1))}</span>`
    + `<div class="cell"><div class="line"><span data-testid="cell-frame-title"><span title="${escape(chat.title)}">${escape(chat.title)}</span></span><span class="time${chat.unread ? ' fresh' : ''}">${chat.time}</span></div>`
    + `<div class="line"><span class="preview">${escape(chat.preview)}</span>${chat.unread ? `<span class="unread">${chat.unread}</span>` : ''}</div></div></div>`).join('');
  const conversation = `<header data-testid="conversation-header"><span class="avatar">${escape(title.slice(0, 1))}</span><div data-testid="conversation-info-header">`
    + `<span data-testid="conversation-info-header-chat-title" dir="auto">${escape(title)}</span><span class="subtitle">${escape(subtitle)}</span></div></header>`
    + `<div class="messages"><div class="day"><span>HOY</span></div>${messages.map(bubble).join('')}</div>`
    + '<footer class="composer"><span class="field">Escribí un mensaje</span></footer>';
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>WhatsApp</title><style>
  *{box-sizing:border-box} body{margin:0;font:14px/1.4 system-ui,'Segoe UI',sans-serif;color:#111b21;background:#eae6df;height:100vh;overflow:hidden}
  #app{display:flex;height:100vh}
  .rail{width:64px;background:#f0f2f5;border-right:1px solid #d1d7db;display:flex;flex-direction:column;align-items:center;padding-top:14px;gap:18px}
  .rail i{width:26px;height:26px;border-radius:7px;background:#c4ccd1;display:block}
  [data-testid="navbar-footer-section"]{position:fixed;left:0;bottom:0;width:64px;height:120px;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:16px;padding-bottom:18px}
  [data-testid="navbar-footer-section"] i{width:30px;height:30px;border-radius:50%;background:#c4ccd1;display:block}
  #side{width:410px;background:#fff;border-right:1px solid #d1d7db;display:flex;flex-direction:column}
  .side-head{padding:16px 18px 10px;font-size:22px;font-weight:700}
  .search{margin:0 14px 10px;padding:8px 14px;border-radius:9px;background:#f0f2f5;color:#667781}
  #pane-side{overflow:hidden;flex:1}
  .chat{display:flex;gap:12px;padding:10px 14px;cursor:pointer;align-items:center}
  .chat:hover,.chat.active{background:#f0f2f5}
  .avatar{width:46px;height:46px;border-radius:50%;background:#dfe5e7;display:grid;place-items:center;font-weight:700;color:#54656f;flex:none}
  .cell{flex:1;min-width:0;border-bottom:1px solid #e9edef;padding-bottom:10px}
  .line{display:flex;justify-content:space-between;gap:8px} .line span[title]{font-size:16px}
  .time{font-size:12px;color:#667781} .time.fresh{color:#1fa855;font-weight:600}
  .preview{color:#667781;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .unread{background:#25d366;color:#fff;border-radius:10px;font-size:12px;font-weight:700;padding:1px 7px}
  #main{flex:1;display:flex;flex-direction:column;background:#efeae2}
  #main.empty{display:grid;place-items:center;color:#667781;font-size:15px;background:#f0f2f5}
  #main header{display:flex;gap:12px;align-items:center;padding:10px 16px;background:#f0f2f5;border-bottom:1px solid #d1d7db}
  #main header .avatar{width:40px;height:40px}
  [data-testid="conversation-info-header"]{display:flex;flex-direction:column} [data-testid="conversation-info-header-chat-title"]{font-size:16px;font-weight:600}
  .subtitle{font-size:13px;color:#667781}
  .messages{flex:1;overflow:auto;padding:18px 7%;display:flex;flex-direction:column;gap:6px}
  .day{align-self:center;background:#fff;border-radius:8px;padding:4px 12px;font-size:12px;color:#54656f;margin-bottom:6px}
  .row{display:flex} .row.out{justify-content:flex-end}
  .bubble{position:relative;max-width:520px;padding:7px 10px 20px;border-radius:8px;background:#fff;box-shadow:0 1px .5px rgba(11,20,26,.13);min-width:110px}
  .out .bubble{background:#d9fdd3} .tail{display:none}
  .meta{position:absolute;right:8px;bottom:4px;font-size:11px;color:#667781;display:flex;gap:4px} .ticks{color:#53bdeb}
  .composer{padding:10px 16px;background:#f0f2f5} .field{display:block;background:#fff;border-radius:9px;padding:10px 14px;color:#8696a0}
</style></head><body><div id="app">
  <nav class="rail"><i></i><i></i><i></i><div data-testid="navbar-footer-section"><i></i><i></i></div></nav>
  <section id="side"><div class="side-head">Chats</div><div class="search">Buscar un chat</div><div id="pane-side">${rows}</div></section>
  <main id="main" class="empty"><span>Elegí un chat para empezar.</span></main>
</div><template id="conversation">${conversation}</template><script>
  document.querySelectorAll('.chat.openable').forEach((row) => row.addEventListener('click', () => {
    document.querySelectorAll('.chat').forEach((other) => other.classList.toggle('active', other === row));
    row.querySelector('.unread')?.remove(); row.querySelector('.time')?.classList.remove('fresh');
    const main = document.getElementById('main'); main.className = ''; main.replaceChildren(document.getElementById('conversation').content.cloneNode(true));
  }));
</script></body></html>`;
}
