import {test,expect} from "@playwright/test";
import {login} from "./support/spec111";
import {useAdvancedList} from "./support/businessList";

// Spec 111: «Mis negocios» basic mode keeps the current rows (busy) while a new search loads; the advanced list shows its loading state.
test("basic list keeps its rows while a search loads",async({page})=>{
 await login({page});await page.goto("/accounts");
 const section=page.getByRole("region",{name:"Negocios",exact:true});await expect(section).toHaveAttribute("aria-busy","false");
 const rows=await section.locator("tbody tr[data-business-id]").count();expect(rows).toBeGreaterThan(1);
 let release!:()=>void;const gate=new Promise<void>(resolve=>release=resolve);let started!:()=>void;const requested=new Promise<void>(resolve=>started=resolve);
 await page.route("**/_api/my_businesses?**",async route=>{if(new URL(route.request().url()).searchParams.get("q")){started();await gate;}await route.continue();});
 try{await page.getByRole("textbox",{name:"Buscar por nombre, código, teléfono o calle",exact:true}).fill("no-matching-record-for-loading-test");await requested;await expect(section).toHaveAttribute("aria-busy","true");await expect(section.locator("tbody tr[data-business-id]")).toHaveCount(rows);}
 finally{release();}
 await expect(page.getByRole("heading",{name:"Sin resultados con estos filtros",exact:true})).toBeVisible();await expect(page.locator("tbody tr[data-business-id]")).toHaveCount(0);
});
test("advanced list shows loading feedback while filtering",async({page})=>{
 await useAdvancedList({page});await login({page});await page.goto("/accounts");
 const busy=page.getByRole("region",{name:"Resultados de negocios",exact:true});await expect(busy).toHaveAttribute("aria-busy","false");expect(await page.getByRole("row").count()).toBeGreaterThan(1);
 let release!:()=>void;const gate=new Promise<void>(resolve=>release=resolve);let started!:()=>void;const requested=new Promise<void>(resolve=>started=resolve);
 await page.route("**/_api/leads?**",async route=>{started();await gate;await route.continue();});
 try{await page.getByRole("textbox",{name:"Buscar negocios",exact:true}).fill("no-matching-record-for-loading-test");await requested;await expect(page.getByRole("status").filter({hasText:"Cargando negocios…"})).toBeVisible();await expect(busy).toHaveAttribute("aria-busy","true");await expect(page.locator("tbody [data-business-id]")).toHaveCount(0);}
 finally{release();}
 await expect(busy).toHaveAttribute("aria-busy","false");await expect(page.getByText("Actualizando resultados…",{exact:true})).toHaveCount(0);await expect(page.getByRole("row")).toHaveCount(1);
});
