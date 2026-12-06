import type { MaterialsResponse, ScriptMaterial } from "./api";
import { materialPicker, type MaterialListing } from "./materials";
import type { ChatMessage } from "./selectors";

/** The material the seller picked for a media message in the preview (sent as `mediaInfo.materialId`, spec 114 §6.4). */
export type MaterialChoice = { id: string; title: string };
export const MEDIA_UNCHOSEN = "Sin material elegido. Si coincide con uno, el CRM lo asocia al registrar.";

/** Audio is transcribed (phase 3), not matched to a material; albums and stickers carry no `media`. */
export const hasMaterialLine = (message: ChatMessage): boolean => message.media === "document" || message.media === "image" || message.media === "video";

/**
 * Extra line of a media row in the register preview (spec 114 §5.1, §6.4). It lives OUTSIDE the row's `<label>`, so touching «Elegir material»
 * or «Cambiar» never toggles the checkbox. The CRM has no preview-time match endpoint yet, so the automatic match is only known after
 * registering; here the seller can pre-empt it with a manual choice through the panel's material search. `shared` keeps the last search result
 * across rows. `setDisabled` blocks the controls while the batch registers.
 */
export function previewMediaLine({ search, shared, onChange }: { search: ((term: string) => Promise<MaterialsResponse>) | null; shared: { listing: MaterialListing }; onChange: (choice: MaterialChoice | null) => void }): { node: HTMLElement; setDisabled: (disabled: boolean) => void } {
  const node = document.createElement("div"); node.className = "medialine";
  let choice: MaterialChoice | null = null, picking = false, disabled = false;
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => { const item = document.createElement(tag); if (className) item.className = className; if (text) item.textContent = text; return item; };
  const button = (text: string, onClick: () => void) => { const item = make("button", "btn small", text); item.type = "button"; item.disabled = disabled; item.addEventListener("click", onClick); return item; };
  const paint = () => {
    const line = make("div", "mediachoice"), actions = make("span", "actions");
    line.append(make("span", "muted", choice ? `Material: ${choice.title} · elegido` : MEDIA_UNCHOSEN));
    if (search) {
      actions.append(button(choice ? "Cambiar" : "Elegir material", () => { picking = true; paint(); }));
      if (choice) actions.append(button("Quitar", () => { choice = null; picking = false; onChange(null); paint(); }));
    }
    line.append(actions);
    const parts: HTMLElement[] = [line];
    if (picking && search) parts.push(materialPicker({
      listing: shared.listing, refresh: true, busy: disabled, added: choice ? [choice.id] : [], search, heading: "ELEGÍ EL MATERIAL", closeLabel: "Cancelar",
      onListing: listing => { shared.listing = listing; },
      onAdd: (material: ScriptMaterial) => { choice = { id: material.id, title: material.title }; picking = false; onChange(choice); paint(); },
      onClose: () => { picking = false; paint(); },
    }));
    node.replaceChildren(...parts);
  };
  paint();
  return { node, setDisabled: value => { disabled = value; paint(); } };
}
