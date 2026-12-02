/** A person who has the channel's value. */
type Candidate={id:string|number;isPrimary?:boolean|null};

/**
 * Default recipient of the business composer (spec 111 smoke N17): the person the caller asked for; otherwise the business's own value
 * (WhatsApp, then phone, or email: `businessValue`, `recipientId` ''); otherwise the primary person; otherwise the only person with the
 * channel. Only several people and no business value nor primary make the seller choose.
 */
export function generalRecipientChoice({candidates,requestedId,businessValue}:{candidates:readonly Candidate[];requestedId?:string|null;businessValue:string}):{recipientId:string;mustChoose:boolean}{
 if(requestedId&&candidates.some(c=>String(c.id)===requestedId))return {recipientId:requestedId,mustChoose:false};
 if(businessValue.trim())return {recipientId:'',mustChoose:false};
 const primary=candidates.find(c=>c.isPrimary)??(candidates.length===1?candidates[0]:undefined);
 if(primary)return {recipientId:String(primary.id),mustChoose:false};
 return {recipientId:'',mustChoose:candidates.length>1};
}
