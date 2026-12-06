import type { MaterialsResponse, ScriptMaterial } from "./api";
import { materialPicker, type MaterialListing } from "./materials";
import type { ChatMessage } from "./selectors";
import { pickMaterial, type MediaCandidate, type MediaKind } from "../../src/helpers/messageMediaMatch";

/** The material the seller picked for a media message in the preview (sent as `mediaInfo.materialId`, spec 114 §6.4). */
export type MaterialChoice = { id: string; title: string };
export const MEDIA_NONE = "Sin material asociado";

/** The panel's deliverable materials as `pickMaterial` candidates (all are active, not deleted and not internal). */
const candidatesOf = (materials: readonly ScriptMaterial[]): MediaCandidate[] => materials.map(item => ({ materialId: item.id, version: item.version ?? 1, fileName: item.fileName ?? null, title: item.title, dhash: item.dhash ?? null, kind: "deliverable", status: "active", deleted: false }));
/**
 * The automatic match of a message, with the CRM's own rules (`pickMaterial`). `shares` are empty: material sends are only known to the CRM, which
 * may still find one at register time. Null when nothing matches or the catalog is not loaded.
 */
export function previewMatch({ message, materials }: { message: ChatMessage; materials: readonly ScriptMaterial[] | null }): MaterialChoice | null {
  if (!materials || !message.media || message.media === "audio") return null;
  const { match } = pickMaterial({ kind: message.media as MediaKind, shares: [], fileName: message.mediaInfo?.fileName ?? null, dhash: message.mediaInfo?.dhash ?? null, candidates: candidatesOf(materials) });
  const found = match && materials.find(item => item.id === match.materialId);
  return found ? { id: found.id, title: found.title } : null;
}

/** Audio is transcribed (phase 3), not matched to a material; albums and stickers carry no `media`. */
export const hasMaterialLine = (message: ChatMessage): boolean => message.media === "document" || message.media === "image" || message.media === "video";

/** What the preview shares between its media rows: the last picker answer and the unfiltered catalog used to match locally (null while loading or failed). */
export type PreviewMaterials = { listing: MaterialListing; catalog: readonly ScriptMaterial[] | null };

/**
 * Extra line of a media row in the register preview (spec 114 §5.1, §6.4). It lives OUTSIDE the row's `<label>`, so touching «Elegir material»
 * or «Cambiar» never toggles the checkbox. It shows the automatic match computed locally ({@link previewMatch}) or the seller's manual choice,
 * which wins. Only the manual choice goes to the CRM (`mediaInfo.materialId`, via `onChange`): the automatic one is never sent, or it would be
 * recorded as manual. «Quitar» exists only for a manual choice: the contract has no way to say «no material», so removing an automatic match
 * is not offered. `update` repaints after the catalog loads; `setDisabled` blocks the controls while the batch registers.
 */
export function previewMediaLine({ message, search, shared, onChange }: { message: ChatMessage; search: ((term: string) => Promise<MaterialsResponse>) | null; shared: PreviewMaterials; onChange: (choice: MaterialChoice | null) => void }): { node: HTMLElement; setDisabled: (disabled: boolean) => void; update: () => void } {
  const node = document.createElement("div"); node.className = "medialine";
  let choice: MaterialChoice | null = null, picking = false, disabled = false;
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => { const item = document.createElement(tag); if (className) item.className = className; if (text) item.textContent = text; return item; };
  const button = (text: string, onClick: () => void) => { const item = make("button", "btn small", text); item.type = "button"; item.disabled = disabled; item.addEventListener("click", onClick); return item; };
  const paint = () => {
    const automatic = choice ? null : previewMatch({ message, materials: shared.catalog }), shown = choice ?? automatic;
    const line = make("div", "mediachoice"), actions = make("span", "actions");
    line.append(make("span", "muted", shown ? `📄 ${shown.title} · material${choice ? " (elegido)" : ""}` : MEDIA_NONE));
    if (search) {
      actions.append(button(shown ? "Cambiar" : "Elegir material", () => { picking = true; paint(); }));
      if (choice) actions.append(button("Quitar", () => { choice = null; picking = false; onChange(null); paint(); }));
    }
    line.append(actions);
    const parts: HTMLElement[] = [line];
    if (picking && search) parts.push(materialPicker({
      listing: shared.listing, refresh: !shared.listing.materials, busy: disabled, added: shown ? [shown.id] : [], search, heading: "ELEGÍ EL MATERIAL", closeLabel: "Cancelar",
      onListing: listing => { shared.listing = listing; },
      onAdd: (material: ScriptMaterial) => { choice = { id: material.id, title: material.title }; picking = false; onChange(choice); paint(); },
      onClose: () => { picking = false; paint(); },
    }));
    node.replaceChildren(...parts);
  };
  paint();
  return { node, setDisabled: value => { disabled = value; paint(); }, update: paint };
}
