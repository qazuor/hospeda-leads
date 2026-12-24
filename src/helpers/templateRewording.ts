import {renderMessageTemplate,type TemplateContext} from './renderMessageTemplate';
import type {MessageVariableDefinition} from './messageVariables';

/** The part of a draft's `templateSnapshot` this needs; older snapshots may lack any of it. */
export type RewordableSnapshot={body?:string|null;subject?:string|null;context?:TemplateContext|null;variables?:MessageVariableDefinition[]|null;variantPicks?:Record<string,string>|null};

/**
 * Whether «Otra redacción» would change the text of a draft. `variantPicks` covers every active variable, used by the template or not, so
 * it cannot answer this alone: the template is rendered again without the phrases already picked (what the server does) and compared.
 */
export function canRewordTemplate({snapshot}:{snapshot:RewordableSnapshot|null|undefined}):boolean{
 if(!snapshot?.context||!snapshot.variantPicks)return false;
 const {context,variantPicks,variables}=snapshot,source=[snapshot.subject??'',snapshot.body??''].join('\n');
 // Fresh `__chosenPicks`: the renderer writes on it, and the snapshot must stay as it is.
 const render=(previous:Record<string,string>|undefined)=>renderMessageTemplate(source,{...context,__previousPicks:previous,__chosenPicks:{}},variables??undefined);
 return render(context.__previousPicks)!==render(variantPicks);
}
