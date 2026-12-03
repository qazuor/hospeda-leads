/**
 * «Responsable» shown by the user script (owner privacy rule, spec 111): an admin reads the responsible's name; a seller reads her own
 * name for her businesses and only neutral labels for anybody else's. A seller never receives another seller's or an admin's name.
 * Null means «Sin responsable» (the script renders it so).
 */
export function scriptOwnerName({viewer,assignedUserEmail,ownerName,ownerRole}:{viewer:{email:string;role:'admin'|'user'};assignedUserEmail:string|null;ownerName:string|null;ownerRole:string|null}):string|null {
 if(!assignedUserEmail)return null;
 if(viewer.role==='admin'||assignedUserEmail===viewer.email)return ownerName;
 return ownerRole==='admin'?'El admin':'Otro vendedor';
}
