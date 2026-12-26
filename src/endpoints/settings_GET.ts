import superjson from "superjson";
import { globalAutoRegisterEnabled } from "../helpers/autoRegistration";
import { db } from "../helpers/db";
import { getServerUserSession } from "../helpers/getServerUserSession";
import type { SettingsOutput } from "./settings_GET.schema";
import {sql} from 'kysely';
import { withDefaultMessageVariables } from "../helpers/messageVariables";
import {errorResponse} from '../helpers/errorResponse';
import {templateMaterialRefs} from '../helpers/templateMaterialService';
import {loadSellerVerticals,sellerVerticalAllows} from '../helpers/sellerVerticals';
import {loadUserDeleteBlockers} from '../helpers/userDeletionBlockers';

type StoredInvitation={userId:number;email:string;expiresAt:string};

export async function handle(request:Request){
  try{
    const {user}=await getServerUserSession(request);
    const admin=user.role==="admin";
    const [cities,subtypes,authorizedEmails,users,passwordRows,allTemplates,typesRows,emailSettings,invitationSettings,templateVersions,variableSettings,sellerVerticals]=await Promise.all([
      db.selectFrom("crmCities").select(["id","name"]).where("active","=",true).orderBy("name").execute(),
      db.selectFrom("crmSubtypes").select(["id","typeName","name"]).where("active","=",true).orderBy("name").execute(),
      admin?db.selectFrom("authorizedEmails").select(["id","email","displayName"]).where("active","=",true).orderBy("email").execute():Promise.resolve([]),
      admin?sql<{id:number;email:string;fullName:string|null;displayName:string;phone:string|null;whatsappPhones:string[];salesVerticals:string[];deactivatedAt:Date|null;sex:string|null;senderEmail:string|null;role:"admin"|"user";businessCount:number;taskCount:number;sellerGroupWarnings:string[]}>`SELECT u.id,u.email,u.full_name AS "fullName",u.display_name AS "displayName",u.phone,u.whatsapp_phones AS "whatsappPhones",u.sales_verticals AS "salesVerticals",u.deactivated_at AS "deactivatedAt",u.sex,u.sender_email AS "senderEmail",u.role,
      (SELECT count(*)::int FROM crm_accounts a WHERE a.assigned_user_email=u.email AND a.deleted_at IS NULL AND a.archived_at IS NULL AND a.merged_into_id IS NULL) AS "businessCount",
      (SELECT count(*)::int FROM crm_tasks t WHERE t.assigned_user_email=u.email AND t.deleted_at IS NULL AND t.status='pending') AS "taskCount",
      COALESCE((SELECT array_agg(w.warning ORDER BY w.account_id) FROM (SELECT a.id account_id,CASE WHEN a.archived_at IS NOT NULL THEN 'H'||a.id||' está archivado y queda con '||u.display_name ELSE 'El grupo de H'||a.id||' · '||a.nombre||' tiene vendedores distintos' END warning FROM crm_account_seller_group_members m JOIN crm_account_seller_group_members peer ON peer.group_id=m.group_id JOIN crm_accounts a ON a.id=m.account_id JOIN crm_accounts p ON p.id=peer.account_id WHERE a.assigned_user_email=u.email AND ((a.archived_at IS NOT NULL AND a.deleted_at IS NULL AND a.merged_into_id IS NULL) OR (a.deleted_at IS NULL AND a.archived_at IS NULL AND a.merged_into_id IS NULL AND p.deleted_at IS NULL AND p.archived_at IS NULL AND p.merged_into_id IS NULL AND (SELECT count(DISTINCT COALESCE(x.assigned_user_email,'<none>')) FROM crm_account_seller_group_members xm JOIN crm_accounts x ON x.id=xm.account_id WHERE xm.group_id=m.group_id AND x.deleted_at IS NULL AND x.archived_at IS NULL AND x.merged_into_id IS NULL AND NOT (x.referred_to_leandro AND x.referral_mode IS NOT DISTINCT FROM 'handover'))>1)) GROUP BY a.id,a.nombre,a.archived_at) w),ARRAY[]::text[]) AS "sellerGroupWarnings"
      FROM users u ORDER BY CASE WHEN u.deactivated_at IS NULL THEN 0 ELSE 1 END,u.display_name`.execute(db).then(r=>r.rows):db.selectFrom("users").select(["id","email","displayName","role","deactivatedAt"]).orderBy("displayName").execute(),
      db.selectFrom("userPasswords").select("userId").execute(),
      admin?db.selectFrom("messageTemplates").select(["id","channel","name","subject","body","vertical","commercialProfile","purpose","active"]).orderBy("vertical").orderBy("commercialProfile").orderBy("purpose").orderBy("channel").orderBy("name").execute():db.selectFrom("messageTemplates").select(["id","channel","name","subject","body","vertical","commercialProfile","purpose","active"]).where("active","=",true).orderBy("vertical").orderBy("commercialProfile").orderBy("purpose").orderBy("channel").orderBy("name").execute(),
      db.selectFrom("crmVerticals").select("name").where("active","=",true).orderBy("sortOrder").orderBy("name").execute(),
      db.selectFrom("appSettings").select(["key","value"]).where("key","in",[
        ...(admin?["brevo_sender_name","brevo_sender_email","brevo_reply_to_email","crm_userscript_auto_register","crm_userscript_attach_files"]:[]),"crm_contact_positions","crm_contact_channels"
      ]).execute(),
      admin?db.selectFrom("appSettings").select(["key","value"]).where("key","like","user_invitation:%").execute():Promise.resolve([]),
      admin?sql<any>`SELECT template_id::text AS "templateId",version,snapshot,actor_email AS "actorEmail",created_at AS "createdAt" FROM crm_message_template_versions ORDER BY template_id,version DESC`.execute(db).then(r=>r.rows):Promise.resolve([]),
      admin?db.selectFrom("appSettings").select("value").where("key","=","crm_message_variables").executeTakeFirst():Promise.resolve(undefined),
      loadSellerVerticals(db,user)
    ]);
    // A seller only gets the general models and those of the verticals an admin assigned.
    const templates=allTemplates.filter(t=>sellerVerticalAllows({sellerVerticals,itemVerticals:[t.vertical]}));

    const emailConfig=Object.fromEntries(emailSettings.map(row=>[row.key,row.value]));
    const passwordUserIds=new Set(passwordRows.map(row=>row.userId));
    const pendingInvitationUserIds=new Set<number>();
    const now=Date.now();
    for(const row of invitationSettings){
      try{
        const invitation=JSON.parse(row.value) as StoredInvitation;
        if(invitation.userId&&new Date(invitation.expiresAt).getTime()>now)pendingInvitationUserIds.add(invitation.userId);
      }catch{}
    }

    const deleteBlockers=admin?await loadUserDeleteBlockers(db,users.filter(u=>u.deactivatedAt).map(u=>u.id)):new Map();

    // Sales material references of each template, with title and availability, so no uuid reaches the user (spec 89 §9).
    const materialRefs=await templateMaterialRefs(db,{templates:templates.map(t=>({id:String(t.id),body:t.body}))});
    const out:SettingsOutput={
      cities:cities.map(x=>({...x,id:String(x.id)})),
      subtypes:subtypes.map(x=>({...x,id:String(x.id)})),
      authorizedEmails:authorizedEmails.map(x=>({...x,id:String(x.id)})),
      // Sellers never learn who has a pending invitation (no credential state): those users are left out of their list.
      users:users.filter(user=>admin||!!user.deactivatedAt||passwordUserIds.has(user.id)).map(user=>admin?({
        ...user,
        hasPassword:passwordUserIds.has(user.id),
        invitationPending:pendingInvitationUserIds.has(user.id),
        ...(deleteBlockers.has(user.id)?{deleteBlockers:deleteBlockers.get(user.id)}:{})
      }):({id:user.id,email:user.email,displayName:user.displayName,role:user.role,deactivatedAt:user.deactivatedAt})),
      templates:templates.map(x=>({...x,id:String(x.id),materialRefs:materialRefs[String(x.id)]??[]})),
      ...(admin?{templateVersions}:{}),
      ...(admin?{messageVariables:withDefaultMessageVariables(variableSettings?.value?JSON.parse(variableSettings.value):null)}:{}),
      ...(admin?{emailDelivery:{
        senderName:emailConfig.brevo_sender_name||"Hospeda",
        senderEmail:emailConfig.brevo_sender_email||"notificaciones@hospeda.com.ar",
        replyToEmail:emailConfig.brevo_reply_to_email||"contacto@hospeda.com.ar",
        brevoConnected:!!(process.env as Record<string,string|undefined>).BREVO_API_KEY
      }}:{}),
      ...(admin?{userscriptAutoRegister:{enabled:globalAutoRegisterEnabled({value:emailConfig.crm_userscript_auto_register})}}:{}),
      ...(admin?{userscriptAttachFiles:{enabled:emailConfig.crm_userscript_attach_files?JSON.parse(emailConfig.crm_userscript_attach_files).enabled!==false:true}}:{}),
      contactPositions:JSON.parse(emailConfig.crm_contact_positions||"[]"),
      contactChannels:JSON.parse(emailConfig.crm_contact_channels||"[]"),
      types:typesRows.map(x=>x.name)
    };
    return new Response(superjson.stringify(out),{headers:{"Content-Type":"application/json"}});
  }catch(error){
    return errorResponse(error);
  }
}
