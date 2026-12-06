import albumVoice from "../fixtures/current-album-voice.html?raw";
import { inheritDays, readChat } from "./selectors";

const at = (y: number, m: number, d: number, h: number, min: number) => new Date(y, m - 1, d, h, min).toISOString();
const rect = (left: number, right: number) => ({ left, right, width: right - left, top: 0, bottom: 10, height: 10, x: left, y: 0, toJSON: () => ({}) }) as DOMRect;

describe("inheritDays (time-only rows take a dated neighbour's day)", () => {
  it("uses the previous dated row's day when the time does not go backwards", () => {
    const rows = inheritDays([{ sentAt: at(2026, 11, 27, 11, 21) }, { sentAt: "x", clock: "11:22" }]);
    expect(rows[1].sentAt).toBe(at(2026, 11, 27, 11, 22));
  });
  it("uses the next dated row's day when the time goes backwards (the chat crossed a day)", () => {
    const rows = inheritDays([{ sentAt: at(2026, 11, 27, 23, 50) }, { sentAt: "x", clock: "08:10" }, { sentAt: at(2026, 11, 28, 9, 0) }]);
    expect(rows[1].sentAt).toBe(at(2026, 11, 28, 8, 10));
  });
  it("uses the next dated row when there is no previous one", () => {
    expect(inheritDays([{ sentAt: "x", clock: "10:00" }, { sentAt: at(2026, 11, 2, 14, 2) }])[0].sentAt).toBe(at(2026, 11, 2, 10, 0));
  });
  it("keeps the row as read when nothing around it is dated", () => {
    expect(inheritDays([{ sentAt: "today", clock: "10:00" }])[0].sentAt).toBe("today");
  });
});

describe("albums and voice notes in the current DOM (captured 06/12/2026)", () => {
  it("keeps an album the account sent (`album-…` id, no tail) as outgoing, with the day of its neighbours", () => {
    const result = readChat(new DOMParser().parseFromString(albumVoice, "text/html"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const voice = result.messages.find(message => message.externalId === "3EB0D1D2D3D4D5D60002");
    expect(voice).toMatchObject({ direction: "in", media: "audio" });
    expect(voice?.sentAt).toBe(at(2026, 11, 27, 11, 22));
    const own = result.messages.find(message => message.externalId.startsWith("album-3EB0D1D2D3D4D5D6AAAA"));
    expect(own).toMatchObject({ direction: "out", author: "Tú", text: "[álbum: 9 fotos]" });
    expect(own?.sentAt).toBe(at(2026, 11, 27, 20, 5));
  });
  it("places a received album by the side of its photo grid when the label does not say «Tú»", () => {
    const doc = new DOMParser().parseFromString(albumVoice, "text/html");
    const before = readChat(doc);
    expect(before.ok && before.messages.some(message => message.externalId.startsWith("album-3EB0D1D2D3D4D5D6CCCC"))).toBe(false);
    doc.querySelector<HTMLElement>("#main")!.getBoundingClientRect = () => rect(0, 1000);
    for (const cell of doc.querySelectorAll<HTMLElement>("[aria-label^='Cristina'] [data-testid='media-album-grid-cell']")) cell.getBoundingClientRect = () => rect(20, 300);
    const after = readChat(doc);
    expect(after.ok && after.messages.find(message => message.externalId.startsWith("album-3EB0D1D2D3D4D5D6CCCC"))).toMatchObject({ direction: "in", text: "[álbum: 3 fotos]" });
  });
});

describe("album marked on the row itself (D7)", () => {
  it("is not an image: no media, no mediaInfo, so it is never hashed nor copied", () => {
    const result = readChat(new DOMParser().parseFromString(albumVoice, "text/html"));
    const own = result.ok ? result.messages.find(message => message.externalId.startsWith("album-3EB0D1D2D3D4D5D6AAAA")) : undefined;
    expect(own).toBeDefined();
    expect(own?.media).toBeUndefined();
    expect(own?.mediaInfo).toBeUndefined();
  });
});

describe("album direction cannot be spoofed by a contact name", () => {
  it("trusts the grid's side over a «Tú …» label (a contact saved as «Tú Casa»)", () => {
    const doc = new DOMParser().parseFromString(albumVoice, "text/html");
    doc.querySelector<HTMLElement>("#main")!.getBoundingClientRect = () => rect(0, 1000);
    for (const cell of doc.querySelectorAll<HTMLElement>("[aria-label^='Tú'] [data-testid='media-album-grid-cell']")) cell.getBoundingClientRect = () => rect(20, 300);
    const result = readChat(doc);
    expect(result.ok && result.messages.find(message => message.externalId.startsWith("album-3EB0D1D2D3D4D5D6AAAA"))).toMatchObject({ direction: "in" });
  });
});

describe("deleted messages", () => {
  it("skips a row with no text nor media, such as «Eliminaste este mensaje»", () => {
    const html = albumVoice.replace('<div tabindex="-1" role="row"><div tabindex="-1" data-id="3EB0D1D2D3D4D5D60005"', '<div tabindex="-1" role="row"><div tabindex="-1" data-id="3EB0D1D2D3D4D5D6DEL1" data-testid="conv-msg-3EB0D1D2D3D4D5D6DEL1"><div data-testid="msg-container"><span data-testid="tail-out" aria-hidden="true" data-icon="tail-out"></span><div><span>Eliminaste este mensaje.</span></div><div data-testid="msg-meta" role="button"><span dir="auto"><span>14:01</span></span></div></div></div></div><div tabindex="-1" role="row"><div tabindex="-1" data-id="3EB0D1D2D3D4D5D60005"');
    expect(html).toContain("DEL1");
    const result = readChat(new DOMParser().parseFromString(html, "text/html"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.messages.some(message => message.externalId.includes("DEL1"))).toBe(false);
    expect(result.messages.find(message => message.externalId === "3EB0D1D2D3D4D5D60005")?.text).toBe("Muchas gracias");
  });
});
