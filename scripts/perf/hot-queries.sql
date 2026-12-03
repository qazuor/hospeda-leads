-- SQL snapshots for representative hot paths (spec 111: businesses only, no managements). Real SQL captured with log_statement=all on the
-- synthetic DB (npm run db:seed:perf) while npm run perf:api ran as seller1@example.test; parameters inlined as literals. Dates are the capture
-- day (2026-12-02). Refresh from local synthetic query logs when the schema or the queries change.
-- query: mis negocios page (chip all, urgent sort)
WITH base AS (
	  SELECT a.id,a.nombre,a.ciudad,a.tipo,a.status,a.verified_at,a.do_not_contact,a.no_answer_streak,a.created_at,a.whatsapp,a.telefono,a.perfil_instagram,a.email,
	   (SELECT c.phone FROM crm_contacts c WHERE c.account_id=a.id AND c.deleted_at IS NULL AND c.phone IS NOT NULL ORDER BY c.is_primary DESC,c.id LIMIT 1) AS person_phone,
	   lc.kind AS lc_kind,lc.at AS lc_at,lc.channel AS lc_channel,lc.how AS lc_how,lc.outcome AS lc_outcome,
	   nt.id AS nt_id,nt.title AS nt_title,nt.due_date AS nt_due,
	   coalesce(un.unread,0) AS unread,un.last_unread_at,
	   EXISTS(SELECT 1 FROM crm_tasks t WHERE t.account_id=a.id AND t.status='pending' AND t.deleted_at IS NULL AND t.due_date<='2026-12-02'::date AND t.assigned_user_email='seller1@example.test') AS has_today,
	   EXISTS(SELECT 1 FROM crm_tasks t WHERE t.account_id=a.id AND t.status='pending' AND t.deleted_at IS NULL AND t.kind='retake' AND t.due_date<='2026-12-02'::date) AS has_retake,
	   EXISTS(SELECT 1 FROM crm_tasks t WHERE t.account_id=a.id AND t.status='pending' AND t.deleted_at IS NULL) AS has_pending
	  FROM crm_accounts a
	  LEFT JOIN LATERAL (
	  SELECT x.kind,x.at,x.channel,x.how,x.outcome FROM (
	   (SELECT 'communication'::text AS kind,act.occurred_at AS at,NULL::text AS channel,act.how,act.outcome FROM crm_activities act
	     WHERE act.account_id=a.id AND act.deleted_at IS NULL AND act.how IS NOT NULL ORDER BY act.occurred_at DESC LIMIT 1)
	   UNION ALL
	   (SELECT 'outbound',coalesce(m.completed_at,m.created_at),
	     CASE WHEN m.channel='social' AND m.destination_detail='instagram' THEN 'instagram' WHEN m.channel IN ('whatsapp','email','call') THEN m.channel ELSE 'other' END,NULL,NULL
	     FROM crm_messages m WHERE m.account_id=a.id AND m.status IN ('manual_sent', 'accepted', 'delivery_confirmed', 'replied') ORDER BY coalesce(m.completed_at,m.created_at) DESC LIMIT 1)
	   UNION ALL
	   (SELECT CASE WHEN i.is_outgoing THEN 'outbound' ELSE 'inbound' END,i.received_at,CASE WHEN i.channel='social' THEN 'instagram' ELSE i.channel END,NULL,NULL
	     FROM crm_inbound_messages i WHERE i.account_id=a.id AND i.status NOT IN ('dismissed','voided') ORDER BY i.received_at DESC LIMIT 1)
	  ) x ORDER BY x.at DESC LIMIT 1
	 ) lc ON true
	  LEFT JOIN LATERAL (
	  SELECT t.id,t.title,t.due_date,t.due_at,t.kind,t.origin,count(*) OVER() AS pending_count FROM crm_tasks t
	  WHERE t.account_id=a.id AND t.status='pending' AND t.deleted_at IS NULL AND t.assigned_user_email='seller1@example.test'
	  ORDER BY t.due_date,t.due_at NULLS LAST,t.id LIMIT 1
	 ) nt ON true
	  LEFT JOIN LATERAL (
	 SELECT count(*)::int AS unread,max(i.received_at) AS last_unread_at FROM crm_inbound_messages i
	 LEFT JOIN crm_communication_reads r ON r.user_id='4' AND r.account_id=i.account_id
	 WHERE i.account_id=a.id AND NOT i.is_outgoing AND NOT i.is_automatic AND i.status IN ('pending_review','registered') AND (r.last_seen_at IS NULL OR i.received_at>r.last_seen_at)
	) un ON true
	  WHERE a.deleted_at IS NULL AND a.merged_into_id IS NULL AND a.archived_at IS NULL AND (a.assigned_user_email='seller1@example.test' OR (a.referred_to_leandro AND a.referred_original_owner_email='seller1@example.test'))
	  
	 ) SELECT *,count(*) OVER() AS total FROM base WHERE true ORDER BY CASE WHEN unread>0 THEN 1 WHEN nt_due<'2026-12-02'::date THEN 2 WHEN nt_due='2026-12-02'::date THEN 3 WHEN status='interested' AND NOT has_pending THEN 4 WHEN status='new' AND lc_kind IS NULL THEN 5 ELSE 6 END,CASE WHEN unread>0 THEN last_unread_at END DESC NULLS LAST,CASE WHEN CASE WHEN unread>0 THEN 1 WHEN nt_due<'2026-12-02'::date THEN 2 WHEN nt_due='2026-12-02'::date THEN 3 WHEN status='interested' AND NOT has_pending THEN 4 WHEN status='new' AND lc_kind IS NULL THEN 5 ELSE 6 END IN (2,3,6) THEN nt_due END ASC NULLS LAST,CASE WHEN CASE WHEN unread>0 THEN 1 WHEN nt_due<'2026-12-02'::date THEN 2 WHEN nt_due='2026-12-02'::date THEN 3 WHEN status='interested' AND NOT has_pending THEN 4 WHEN status='new' AND lc_kind IS NULL THEN 5 ELSE 6 END=5 THEN created_at END ASC NULLS LAST,lower(nombre),id LIMIT '50' OFFSET '0';
-- query: mis negocios chip counts
WITH base AS (
	  SELECT a.id,a.nombre,a.ciudad,a.tipo,a.status,a.verified_at,a.do_not_contact,a.no_answer_streak,a.created_at,a.whatsapp,a.telefono,a.perfil_instagram,a.email,
	   (SELECT c.phone FROM crm_contacts c WHERE c.account_id=a.id AND c.deleted_at IS NULL AND c.phone IS NOT NULL ORDER BY c.is_primary DESC,c.id LIMIT 1) AS person_phone,
	   lc.kind AS lc_kind,lc.at AS lc_at,lc.channel AS lc_channel,lc.how AS lc_how,lc.outcome AS lc_outcome,
	   nt.id AS nt_id,nt.title AS nt_title,nt.due_date AS nt_due,
	   coalesce(un.unread,0) AS unread,un.last_unread_at,
	   EXISTS(SELECT 1 FROM crm_tasks t WHERE t.account_id=a.id AND t.status='pending' AND t.deleted_at IS NULL AND t.due_date<='2026-12-02'::date AND t.assigned_user_email='seller1@example.test') AS has_today,
	   EXISTS(SELECT 1 FROM crm_tasks t WHERE t.account_id=a.id AND t.status='pending' AND t.deleted_at IS NULL AND t.kind='retake' AND t.due_date<='2026-12-02'::date) AS has_retake,
	   EXISTS(SELECT 1 FROM crm_tasks t WHERE t.account_id=a.id AND t.status='pending' AND t.deleted_at IS NULL) AS has_pending
	  FROM crm_accounts a
	  LEFT JOIN LATERAL (
	  SELECT x.kind,x.at,x.channel,x.how,x.outcome FROM (
	   (SELECT 'communication'::text AS kind,act.occurred_at AS at,NULL::text AS channel,act.how,act.outcome FROM crm_activities act
	     WHERE act.account_id=a.id AND act.deleted_at IS NULL AND act.how IS NOT NULL ORDER BY act.occurred_at DESC LIMIT 1)
	   UNION ALL
	   (SELECT 'outbound',coalesce(m.completed_at,m.created_at),
	     CASE WHEN m.channel='social' AND m.destination_detail='instagram' THEN 'instagram' WHEN m.channel IN ('whatsapp','email','call') THEN m.channel ELSE 'other' END,NULL,NULL
	     FROM crm_messages m WHERE m.account_id=a.id AND m.status IN ('manual_sent', 'accepted', 'delivery_confirmed', 'replied') ORDER BY coalesce(m.completed_at,m.created_at) DESC LIMIT 1)
	   UNION ALL
	   (SELECT CASE WHEN i.is_outgoing THEN 'outbound' ELSE 'inbound' END,i.received_at,CASE WHEN i.channel='social' THEN 'instagram' ELSE i.channel END,NULL,NULL
	     FROM crm_inbound_messages i WHERE i.account_id=a.id AND i.status NOT IN ('dismissed','voided') ORDER BY i.received_at DESC LIMIT 1)
	  ) x ORDER BY x.at DESC LIMIT 1
	 ) lc ON true
	  LEFT JOIN LATERAL (
	  SELECT t.id,t.title,t.due_date,t.due_at,t.kind,t.origin,count(*) OVER() AS pending_count FROM crm_tasks t
	  WHERE t.account_id=a.id AND t.status='pending' AND t.deleted_at IS NULL AND t.assigned_user_email='seller1@example.test'
	  ORDER BY t.due_date,t.due_at NULLS LAST,t.id LIMIT 1
	 ) nt ON true
	  LEFT JOIN LATERAL (
	 SELECT count(*)::int AS unread,max(i.received_at) AS last_unread_at FROM crm_inbound_messages i
	 LEFT JOIN crm_communication_reads r ON r.user_id='4' AND r.account_id=i.account_id
	 WHERE i.account_id=a.id AND NOT i.is_outgoing AND NOT i.is_automatic AND i.status IN ('pending_review','registered') AND (r.last_seen_at IS NULL OR i.received_at>r.last_seen_at)
	) un ON true
	  WHERE a.deleted_at IS NULL AND a.merged_into_id IS NULL AND a.archived_at IS NULL AND (a.assigned_user_email='seller1@example.test' OR (a.referred_to_leandro AND a.referred_original_owner_email='seller1@example.test'))
	  
	 ) SELECT count(*) FILTER (WHERE true)::int AS c0, count(*) FILTER (WHERE unread>0)::int AS c1, count(*) FILTER (WHERE has_today)::int AS c2, count(*) FILTER (WHERE status='new' AND lc_kind IS NULL)::int AS c3, count(*) FILTER (WHERE status='contacted')::int AS c4, count(*) FILTER (WHERE status='interested')::int AS c5, count(*) FILTER (WHERE status='not_interested' AND has_retake)::int AS c6, count(*) FILTER (WHERE status IN ('client','sold_pending'))::int AS c7, count(*) FILTER (WHERE status='not_interested')::int AS c8, count(*) FILTER (WHERE verified_at IS NULL)::int AS c9 FROM base;
-- query: mis negocios page (chip today)
WITH base AS (
	  SELECT a.id,a.nombre,a.ciudad,a.tipo,a.status,a.verified_at,a.do_not_contact,a.no_answer_streak,a.created_at,a.whatsapp,a.telefono,a.perfil_instagram,a.email,
	   (SELECT c.phone FROM crm_contacts c WHERE c.account_id=a.id AND c.deleted_at IS NULL AND c.phone IS NOT NULL ORDER BY c.is_primary DESC,c.id LIMIT 1) AS person_phone,
	   lc.kind AS lc_kind,lc.at AS lc_at,lc.channel AS lc_channel,lc.how AS lc_how,lc.outcome AS lc_outcome,
	   nt.id AS nt_id,nt.title AS nt_title,nt.due_date AS nt_due,
	   coalesce(un.unread,0) AS unread,un.last_unread_at,
	   EXISTS(SELECT 1 FROM crm_tasks t WHERE t.account_id=a.id AND t.status='pending' AND t.deleted_at IS NULL AND t.due_date<='2026-12-02'::date AND t.assigned_user_email='seller1@example.test') AS has_today,
	   EXISTS(SELECT 1 FROM crm_tasks t WHERE t.account_id=a.id AND t.status='pending' AND t.deleted_at IS NULL AND t.kind='retake' AND t.due_date<='2026-12-02'::date) AS has_retake,
	   EXISTS(SELECT 1 FROM crm_tasks t WHERE t.account_id=a.id AND t.status='pending' AND t.deleted_at IS NULL) AS has_pending
	  FROM crm_accounts a
	  LEFT JOIN LATERAL (
	  SELECT x.kind,x.at,x.channel,x.how,x.outcome FROM (
	   (SELECT 'communication'::text AS kind,act.occurred_at AS at,NULL::text AS channel,act.how,act.outcome FROM crm_activities act
	     WHERE act.account_id=a.id AND act.deleted_at IS NULL AND act.how IS NOT NULL ORDER BY act.occurred_at DESC LIMIT 1)
	   UNION ALL
	   (SELECT 'outbound',coalesce(m.completed_at,m.created_at),
	     CASE WHEN m.channel='social' AND m.destination_detail='instagram' THEN 'instagram' WHEN m.channel IN ('whatsapp','email','call') THEN m.channel ELSE 'other' END,NULL,NULL
	     FROM crm_messages m WHERE m.account_id=a.id AND m.status IN ('manual_sent', 'accepted', 'delivery_confirmed', 'replied') ORDER BY coalesce(m.completed_at,m.created_at) DESC LIMIT 1)
	   UNION ALL
	   (SELECT CASE WHEN i.is_outgoing THEN 'outbound' ELSE 'inbound' END,i.received_at,CASE WHEN i.channel='social' THEN 'instagram' ELSE i.channel END,NULL,NULL
	     FROM crm_inbound_messages i WHERE i.account_id=a.id AND i.status NOT IN ('dismissed','voided') ORDER BY i.received_at DESC LIMIT 1)
	  ) x ORDER BY x.at DESC LIMIT 1
	 ) lc ON true
	  LEFT JOIN LATERAL (
	  SELECT t.id,t.title,t.due_date,t.due_at,t.kind,t.origin,count(*) OVER() AS pending_count FROM crm_tasks t
	  WHERE t.account_id=a.id AND t.status='pending' AND t.deleted_at IS NULL AND t.assigned_user_email='seller1@example.test'
	  ORDER BY t.due_date,t.due_at NULLS LAST,t.id LIMIT 1
	 ) nt ON true
	  LEFT JOIN LATERAL (
	 SELECT count(*)::int AS unread,max(i.received_at) AS last_unread_at FROM crm_inbound_messages i
	 LEFT JOIN crm_communication_reads r ON r.user_id='4' AND r.account_id=i.account_id
	 WHERE i.account_id=a.id AND NOT i.is_outgoing AND NOT i.is_automatic AND i.status IN ('pending_review','registered') AND (r.last_seen_at IS NULL OR i.received_at>r.last_seen_at)
	) un ON true
	  WHERE a.deleted_at IS NULL AND a.merged_into_id IS NULL AND a.archived_at IS NULL AND (a.assigned_user_email='seller1@example.test' OR (a.referred_to_leandro AND a.referred_original_owner_email='seller1@example.test'))
	  
	 ) SELECT *,count(*) OVER() AS total FROM base WHERE has_today ORDER BY CASE WHEN unread>0 THEN 1 WHEN nt_due<'2026-12-02'::date THEN 2 WHEN nt_due='2026-12-02'::date THEN 3 WHEN status='interested' AND NOT has_pending THEN 4 WHEN status='new' AND lc_kind IS NULL THEN 5 ELSE 6 END,CASE WHEN unread>0 THEN last_unread_at END DESC NULLS LAST,CASE WHEN CASE WHEN unread>0 THEN 1 WHEN nt_due<'2026-12-02'::date THEN 2 WHEN nt_due='2026-12-02'::date THEN 3 WHEN status='interested' AND NOT has_pending THEN 4 WHEN status='new' AND lc_kind IS NULL THEN 5 ELSE 6 END IN (2,3,6) THEN nt_due END ASC NULLS LAST,CASE WHEN CASE WHEN unread>0 THEN 1 WHEN nt_due<'2026-12-02'::date THEN 2 WHEN nt_due='2026-12-02'::date THEN 3 WHEN status='interested' AND NOT has_pending THEN 4 WHEN status='new' AND lc_kind IS NULL THEN 5 ELSE 6 END=5 THEN created_at END ASC NULLS LAST,lower(nombre),id LIMIT '50' OFFSET '0';
-- query: business list count (advanced, seller)
select count(*) as "count" from (
	  select a.id,a.id as account_id,a.nombre,a.ciudad,a.provincia,a.direccion,a.tipo,a.subtipo,a.email,a.telefono,a.whatsapp,a.sitio_web,a.url_gmap,a.perfil_instagram,a.perfil_facebook,
	   a.perfil_airbnb,a.perfil_booking,a.perfil_turismo_entre_rios,a.origin as origen,a.source_reference as fuente_referencia,a.subscription_label as suscripcion,
	   a.assigned_user_email,a.referred_original_owner_email,a.status as business_status,(a.verified_at is not null) as verified,a.do_not_contact,a.referred_to_leandro,a.no_answer_streak,
	   pc.name as contact_name,pc.phone as contact_phone,pc.email as contact_email,coalesce(ac.tipos,array[]::text[]) as account_tipos,coalesce(ac.subtipos,array[]::text[]) as account_subtipos,
	   a.created_at as fecha_creacion,lc.at as fecha_ultimo_contacto,lc.kind as last_contact_kind,lc.channel as last_contact_channel,lc.how as last_contact_how,lc.outcome as last_contact_outcome,
	   nt.due_date as fecha_proxima_accion,nt.id as next_task_id,nt.title as next_task_title,a.created_at,a.updated_at,a.deleted_at,a.archived_at
	  from crm_accounts a
	  left join (select distinct on (c.account_id) c.account_id,c.name,c.phone,c.email from crm_contacts c where c.deleted_at is null order by c.account_id,c.is_primary desc,c.id) pc on pc.account_id=a.id
	  left join (select c.account_id,array_agg(distinct c.tipo) tipos,array_agg(distinct c.subtipo) filter (where c.subtipo is not null) subtipos from crm_account_classifications c group by c.account_id) ac on ac.account_id=a.id
	  LEFT JOIN LATERAL (
	  SELECT x.kind,x.at,x.channel,x.how,x.outcome FROM (
	   (SELECT 'communication'::text AS kind,act.occurred_at AS at,NULL::text AS channel,act.how,act.outcome FROM crm_activities act
	     WHERE act.account_id=a.id AND act.deleted_at IS NULL AND act.how IS NOT NULL ORDER BY act.occurred_at DESC LIMIT 1)
	   UNION ALL
	   (SELECT 'outbound',coalesce(m.completed_at,m.created_at),
	     CASE WHEN m.channel='social' AND m.destination_detail='instagram' THEN 'instagram' WHEN m.channel IN ('whatsapp','email','call') THEN m.channel ELSE 'other' END,NULL,NULL
	     FROM crm_messages m WHERE m.account_id=a.id AND m.status IN ('manual_sent', 'accepted', 'delivery_confirmed', 'replied') ORDER BY coalesce(m.completed_at,m.created_at) DESC LIMIT 1)
	   UNION ALL
	   (SELECT CASE WHEN i.is_outgoing THEN 'outbound' ELSE 'inbound' END,i.received_at,CASE WHEN i.channel='social' THEN 'instagram' ELSE i.channel END,NULL,NULL
	     FROM crm_inbound_messages i WHERE i.account_id=a.id AND i.status NOT IN ('dismissed','voided') ORDER BY i.received_at DESC LIMIT 1)
	  ) x ORDER BY x.at DESC LIMIT 1
	 ) lc ON true
	  LEFT JOIN LATERAL (
	  SELECT t.id,t.title,t.due_date,t.due_at,t.kind,t.origin,count(*) OVER() AS pending_count FROM crm_tasks t
	  WHERE t.account_id=a.id AND t.status='pending' AND t.deleted_at IS NULL AND t.assigned_user_email='seller1@example.test'
	  ORDER BY t.due_date,t.due_at NULLS LAST,t.id LIMIT 1
	 ) nt ON true
	  where a.merged_into_id is null and a.archived_at is null and ('f' or a.deleted_at is null)
	) as "b" where "deleted_at" is null and (b.assigned_user_email='seller1@example.test' or (b.referred_to_leandro and b.referred_original_owner_email='seller1@example.test'));
-- query: business list page (advanced, seller)
select * from (
	  select a.id,a.id as account_id,a.nombre,a.ciudad,a.provincia,a.direccion,a.tipo,a.subtipo,a.email,a.telefono,a.whatsapp,a.sitio_web,a.url_gmap,a.perfil_instagram,a.perfil_facebook,
	   a.perfil_airbnb,a.perfil_booking,a.perfil_turismo_entre_rios,a.origin as origen,a.source_reference as fuente_referencia,a.subscription_label as suscripcion,
	   a.assigned_user_email,a.referred_original_owner_email,a.status as business_status,(a.verified_at is not null) as verified,a.do_not_contact,a.referred_to_leandro,a.no_answer_streak,
	   pc.name as contact_name,pc.phone as contact_phone,pc.email as contact_email,coalesce(ac.tipos,array[]::text[]) as account_tipos,coalesce(ac.subtipos,array[]::text[]) as account_subtipos,
	   a.created_at as fecha_creacion,lc.at as fecha_ultimo_contacto,lc.kind as last_contact_kind,lc.channel as last_contact_channel,lc.how as last_contact_how,lc.outcome as last_contact_outcome,
	   nt.due_date as fecha_proxima_accion,nt.id as next_task_id,nt.title as next_task_title,a.created_at,a.updated_at,a.deleted_at,a.archived_at
	  from crm_accounts a
	  left join (select distinct on (c.account_id) c.account_id,c.name,c.phone,c.email from crm_contacts c where c.deleted_at is null order by c.account_id,c.is_primary desc,c.id) pc on pc.account_id=a.id
	  left join (select c.account_id,array_agg(distinct c.tipo) tipos,array_agg(distinct c.subtipo) filter (where c.subtipo is not null) subtipos from crm_account_classifications c group by c.account_id) ac on ac.account_id=a.id
	  LEFT JOIN LATERAL (
	  SELECT x.kind,x.at,x.channel,x.how,x.outcome FROM (
	   (SELECT 'communication'::text AS kind,act.occurred_at AS at,NULL::text AS channel,act.how,act.outcome FROM crm_activities act
	     WHERE act.account_id=a.id AND act.deleted_at IS NULL AND act.how IS NOT NULL ORDER BY act.occurred_at DESC LIMIT 1)
	   UNION ALL
	   (SELECT 'outbound',coalesce(m.completed_at,m.created_at),
	     CASE WHEN m.channel='social' AND m.destination_detail='instagram' THEN 'instagram' WHEN m.channel IN ('whatsapp','email','call') THEN m.channel ELSE 'other' END,NULL,NULL
	     FROM crm_messages m WHERE m.account_id=a.id AND m.status IN ('manual_sent', 'accepted', 'delivery_confirmed', 'replied') ORDER BY coalesce(m.completed_at,m.created_at) DESC LIMIT 1)
	   UNION ALL
	   (SELECT CASE WHEN i.is_outgoing THEN 'outbound' ELSE 'inbound' END,i.received_at,CASE WHEN i.channel='social' THEN 'instagram' ELSE i.channel END,NULL,NULL
	     FROM crm_inbound_messages i WHERE i.account_id=a.id AND i.status NOT IN ('dismissed','voided') ORDER BY i.received_at DESC LIMIT 1)
	  ) x ORDER BY x.at DESC LIMIT 1
	 ) lc ON true
	  LEFT JOIN LATERAL (
	  SELECT t.id,t.title,t.due_date,t.due_at,t.kind,t.origin,count(*) OVER() AS pending_count FROM crm_tasks t
	  WHERE t.account_id=a.id AND t.status='pending' AND t.deleted_at IS NULL AND t.assigned_user_email='seller1@example.test'
	  ORDER BY t.due_date,t.due_at NULLS LAST,t.id LIMIT 1
	 ) nt ON true
	  where a.merged_into_id is null and a.archived_at is null and ('f' or a.deleted_at is null)
	) as "b" where "deleted_at" is null and (b.assigned_user_email='seller1@example.test' or (b.referred_to_leandro and b.referred_original_owner_email='seller1@example.test')) order by "b"."nombre" asc, "id" desc limit '50' offset '0';
-- query: business list filtered count (status OR group + search)
select count(*) as "count" from (
	  select a.id,a.id as account_id,a.nombre,a.ciudad,a.provincia,a.direccion,a.tipo,a.subtipo,a.email,a.telefono,a.whatsapp,a.sitio_web,a.url_gmap,a.perfil_instagram,a.perfil_facebook,
	   a.perfil_airbnb,a.perfil_booking,a.perfil_turismo_entre_rios,a.origin as origen,a.source_reference as fuente_referencia,a.subscription_label as suscripcion,
	   a.assigned_user_email,a.referred_original_owner_email,a.status as business_status,(a.verified_at is not null) as verified,a.do_not_contact,a.referred_to_leandro,a.no_answer_streak,
	   pc.name as contact_name,pc.phone as contact_phone,pc.email as contact_email,coalesce(ac.tipos,array[]::text[]) as account_tipos,coalesce(ac.subtipos,array[]::text[]) as account_subtipos,
	   a.created_at as fecha_creacion,lc.at as fecha_ultimo_contacto,lc.kind as last_contact_kind,lc.channel as last_contact_channel,lc.how as last_contact_how,lc.outcome as last_contact_outcome,
	   nt.due_date as fecha_proxima_accion,nt.id as next_task_id,nt.title as next_task_title,a.created_at,a.updated_at,a.deleted_at,a.archived_at
	  from crm_accounts a
	  left join (select distinct on (c.account_id) c.account_id,c.name,c.phone,c.email from crm_contacts c where c.deleted_at is null order by c.account_id,c.is_primary desc,c.id) pc on pc.account_id=a.id
	  left join (select c.account_id,array_agg(distinct c.tipo) tipos,array_agg(distinct c.subtipo) filter (where c.subtipo is not null) subtipos from crm_account_classifications c group by c.account_id) ac on ac.account_id=a.id
	  LEFT JOIN LATERAL (
	  SELECT x.kind,x.at,x.channel,x.how,x.outcome FROM (
	   (SELECT 'communication'::text AS kind,act.occurred_at AS at,NULL::text AS channel,act.how,act.outcome FROM crm_activities act
	     WHERE act.account_id=a.id AND act.deleted_at IS NULL AND act.how IS NOT NULL ORDER BY act.occurred_at DESC LIMIT 1)
	   UNION ALL
	   (SELECT 'outbound',coalesce(m.completed_at,m.created_at),
	     CASE WHEN m.channel='social' AND m.destination_detail='instagram' THEN 'instagram' WHEN m.channel IN ('whatsapp','email','call') THEN m.channel ELSE 'other' END,NULL,NULL
	     FROM crm_messages m WHERE m.account_id=a.id AND m.status IN ('manual_sent', 'accepted', 'delivery_confirmed', 'replied') ORDER BY coalesce(m.completed_at,m.created_at) DESC LIMIT 1)
	   UNION ALL
	   (SELECT CASE WHEN i.is_outgoing THEN 'outbound' ELSE 'inbound' END,i.received_at,CASE WHEN i.channel='social' THEN 'instagram' ELSE i.channel END,NULL,NULL
	     FROM crm_inbound_messages i WHERE i.account_id=a.id AND i.status NOT IN ('dismissed','voided') ORDER BY i.received_at DESC LIMIT 1)
	  ) x ORDER BY x.at DESC LIMIT 1
	 ) lc ON true
	  LEFT JOIN LATERAL (
	  SELECT t.id,t.title,t.due_date,t.due_at,t.kind,t.origin,count(*) OVER() AS pending_count FROM crm_tasks t
	  WHERE t.account_id=a.id AND t.status='pending' AND t.deleted_at IS NULL AND t.assigned_user_email='seller1@example.test'
	  ORDER BY t.due_date,t.due_at NULLS LAST,t.id LIMIT 1
	 ) nt ON true
	  where a.merged_into_id is null and a.archived_at is null and ('f' or a.deleted_at is null)
	) as "b" where "deleted_at" is null and (b.assigned_user_email='seller1@example.test' or (b.referred_to_leandro and b.referred_original_owner_email='seller1@example.test')) and (("b"."id" in (with ids as materialized (select "s"."id" as id from crm_accounts s where (normalize(regexp_replace(normalize(lower(coalesce("s"."nombre", '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) like normalize(regexp_replace(normalize(lower(coalesce('%perf%', '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) or normalize(regexp_replace(normalize(lower(coalesce("s"."email", '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) like normalize(regexp_replace(normalize(lower(coalesce('%perf%', '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) or normalize(regexp_replace(normalize(lower(coalesce("s"."telefono", '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) like normalize(regexp_replace(normalize(lower(coalesce('%perf%', '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) or normalize(regexp_replace(normalize(lower(coalesce("s"."whatsapp", '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) like normalize(regexp_replace(normalize(lower(coalesce('%perf%', '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) or normalize(regexp_replace(normalize(lower(coalesce("s"."ciudad", '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) like normalize(regexp_replace(normalize(lower(coalesce('%perf%', '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) or normalize(regexp_replace(normalize(lower(coalesce("s"."direccion", '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) like normalize(regexp_replace(normalize(lower(coalesce('%perf%', '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) or normalize(regexp_replace(normalize(lower(coalesce("s"."origin", '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) like normalize(regexp_replace(normalize(lower(coalesce('%perf%', '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC))) select id from ids) or "b"."id" in (with ids as materialized (select "s"."id" as id from crm_accounts s where (coalesce("s"."perfil_instagram", '') ~* '^\s*(?:@?perf/?|(?:https?://)?(?:[^/?#@\s]*\.)?instagram\.com(?::[0-9]+)?/perf(?:[/?#][^\s]*)?)\s*$')) select id from ids) or "b"."id" in (with ids as materialized (select "s"."account_id" as id from crm_contacts s where s.deleted_at is null and (normalize(regexp_replace(normalize(lower(coalesce("s"."name", '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) like normalize(regexp_replace(normalize(lower(coalesce('%perf%', '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC))) select id from ids) or "b"."id" in (with ids as materialized (select "s"."account_id" as id from crm_account_notes s where s.deleted_at is null and (normalize(regexp_replace(normalize(lower(coalesce("s"."body", '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) like normalize(regexp_replace(normalize(lower(coalesce('%perf%', '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC))) select id from ids))) and ("assigned_user_email" in ('seller1@example.test') and ("business_status" in ('interested') or "business_status" in ('contacted')));
-- query: business list filtered page (status OR group + search)
select * from (
	  select a.id,a.id as account_id,a.nombre,a.ciudad,a.provincia,a.direccion,a.tipo,a.subtipo,a.email,a.telefono,a.whatsapp,a.sitio_web,a.url_gmap,a.perfil_instagram,a.perfil_facebook,
	   a.perfil_airbnb,a.perfil_booking,a.perfil_turismo_entre_rios,a.origin as origen,a.source_reference as fuente_referencia,a.subscription_label as suscripcion,
	   a.assigned_user_email,a.referred_original_owner_email,a.status as business_status,(a.verified_at is not null) as verified,a.do_not_contact,a.referred_to_leandro,a.no_answer_streak,
	   pc.name as contact_name,pc.phone as contact_phone,pc.email as contact_email,coalesce(ac.tipos,array[]::text[]) as account_tipos,coalesce(ac.subtipos,array[]::text[]) as account_subtipos,
	   a.created_at as fecha_creacion,lc.at as fecha_ultimo_contacto,lc.kind as last_contact_kind,lc.channel as last_contact_channel,lc.how as last_contact_how,lc.outcome as last_contact_outcome,
	   nt.due_date as fecha_proxima_accion,nt.id as next_task_id,nt.title as next_task_title,a.created_at,a.updated_at,a.deleted_at,a.archived_at
	  from crm_accounts a
	  left join (select distinct on (c.account_id) c.account_id,c.name,c.phone,c.email from crm_contacts c where c.deleted_at is null order by c.account_id,c.is_primary desc,c.id) pc on pc.account_id=a.id
	  left join (select c.account_id,array_agg(distinct c.tipo) tipos,array_agg(distinct c.subtipo) filter (where c.subtipo is not null) subtipos from crm_account_classifications c group by c.account_id) ac on ac.account_id=a.id
	  LEFT JOIN LATERAL (
	  SELECT x.kind,x.at,x.channel,x.how,x.outcome FROM (
	   (SELECT 'communication'::text AS kind,act.occurred_at AS at,NULL::text AS channel,act.how,act.outcome FROM crm_activities act
	     WHERE act.account_id=a.id AND act.deleted_at IS NULL AND act.how IS NOT NULL ORDER BY act.occurred_at DESC LIMIT 1)
	   UNION ALL
	   (SELECT 'outbound',coalesce(m.completed_at,m.created_at),
	     CASE WHEN m.channel='social' AND m.destination_detail='instagram' THEN 'instagram' WHEN m.channel IN ('whatsapp','email','call') THEN m.channel ELSE 'other' END,NULL,NULL
	     FROM crm_messages m WHERE m.account_id=a.id AND m.status IN ('manual_sent', 'accepted', 'delivery_confirmed', 'replied') ORDER BY coalesce(m.completed_at,m.created_at) DESC LIMIT 1)
	   UNION ALL
	   (SELECT CASE WHEN i.is_outgoing THEN 'outbound' ELSE 'inbound' END,i.received_at,CASE WHEN i.channel='social' THEN 'instagram' ELSE i.channel END,NULL,NULL
	     FROM crm_inbound_messages i WHERE i.account_id=a.id AND i.status NOT IN ('dismissed','voided') ORDER BY i.received_at DESC LIMIT 1)
	  ) x ORDER BY x.at DESC LIMIT 1
	 ) lc ON true
	  LEFT JOIN LATERAL (
	  SELECT t.id,t.title,t.due_date,t.due_at,t.kind,t.origin,count(*) OVER() AS pending_count FROM crm_tasks t
	  WHERE t.account_id=a.id AND t.status='pending' AND t.deleted_at IS NULL AND t.assigned_user_email='seller1@example.test'
	  ORDER BY t.due_date,t.due_at NULLS LAST,t.id LIMIT 1
	 ) nt ON true
	  where a.merged_into_id is null and a.archived_at is null and ('f' or a.deleted_at is null)
	) as "b" where "deleted_at" is null and (b.assigned_user_email='seller1@example.test' or (b.referred_to_leandro and b.referred_original_owner_email='seller1@example.test')) and (("b"."id" in (with ids as materialized (select "s"."id" as id from crm_accounts s where (normalize(regexp_replace(normalize(lower(coalesce("s"."nombre", '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) like normalize(regexp_replace(normalize(lower(coalesce('%perf%', '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) or normalize(regexp_replace(normalize(lower(coalesce("s"."email", '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) like normalize(regexp_replace(normalize(lower(coalesce('%perf%', '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) or normalize(regexp_replace(normalize(lower(coalesce("s"."telefono", '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) like normalize(regexp_replace(normalize(lower(coalesce('%perf%', '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) or normalize(regexp_replace(normalize(lower(coalesce("s"."whatsapp", '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) like normalize(regexp_replace(normalize(lower(coalesce('%perf%', '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) or normalize(regexp_replace(normalize(lower(coalesce("s"."ciudad", '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) like normalize(regexp_replace(normalize(lower(coalesce('%perf%', '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) or normalize(regexp_replace(normalize(lower(coalesce("s"."direccion", '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) like normalize(regexp_replace(normalize(lower(coalesce('%perf%', '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) or normalize(regexp_replace(normalize(lower(coalesce("s"."origin", '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) like normalize(regexp_replace(normalize(lower(coalesce('%perf%', '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC))) select id from ids) or "b"."id" in (with ids as materialized (select "s"."id" as id from crm_accounts s where (coalesce("s"."perfil_instagram", '') ~* '^\s*(?:@?perf/?|(?:https?://)?(?:[^/?#@\s]*\.)?instagram\.com(?::[0-9]+)?/perf(?:[/?#][^\s]*)?)\s*$')) select id from ids) or "b"."id" in (with ids as materialized (select "s"."account_id" as id from crm_contacts s where s.deleted_at is null and (normalize(regexp_replace(normalize(lower(coalesce("s"."name", '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) like normalize(regexp_replace(normalize(lower(coalesce('%perf%', '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC))) select id from ids) or "b"."id" in (with ids as materialized (select "s"."account_id" as id from crm_account_notes s where s.deleted_at is null and (normalize(regexp_replace(normalize(lower(coalesce("s"."body", '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) like normalize(regexp_replace(normalize(lower(coalesce('%perf%', '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC))) select id from ids))) and ("assigned_user_email" in ('seller1@example.test') and ("business_status" in ('interested') or "business_status" in ('contacted'))) order by "b"."nombre" asc, "id" desc limit '50' offset '100';
-- query: distinct cities
SELECT DISTINCT a.ciudad FROM crm_accounts a WHERE a.deleted_at IS NULL AND a.merged_into_id IS NULL AND a.archived_at IS NULL AND a.ciudad IS NOT NULL AND btrim(a.ciudad)<>'' AND (a.assigned_user_email='seller1@example.test' OR (a.referred_to_leandro AND a.referred_original_owner_email='seller1@example.test')) ORDER BY a.ciudad;
-- query: home task counts
SELECT count(*) FILTER (WHERE due_date='2026-12-02'::date) AS today,count(*) FILTER (WHERE due_date<'2026-12-02'::date) AS overdue
	  FROM crm_tasks WHERE assigned_user_email='seller1@example.test' AND status='pending' AND deleted_at IS NULL;
-- query: home status counts
SELECT count(*) FILTER (WHERE status='interested')::int AS interested,count(*) FILTER (WHERE status='client')::int AS clients,count(*) FILTER (WHERE status='sold_pending')::int AS pending
	    FROM crm_accounts a WHERE a.deleted_at IS NULL AND a.merged_into_id IS NULL AND a.archived_at IS NULL AND (a.assigned_user_email='seller1@example.test' OR (a.referred_to_leandro AND a.referred_original_owner_email='seller1@example.test'));
-- query: home tasks
select "t"."id", "t"."title", "t"."due_date", "t"."due_at", "t"."kind", "t"."origin", "t"."account_id", "a"."nombre", "a"."ciudad" from "crm_tasks" as "t" left join "crm_accounts" as "a" on "a"."id" = "t"."account_id" where "t"."assigned_user_email" = 'seller1@example.test' and "t"."status" = 'pending' and "t"."deleted_at" is null and t.due_date<='2026-12-03'::date order by "t"."due_date", t.due_at NULLS LAST, "t"."id" limit '6';
-- query: home inbox
SELECT last.account_id,a.nombre,last.received_at,last.text_body,last.is_outgoing,last.channel,
	     (SELECT count(*)::int FROM crm_inbound_messages i LEFT JOIN crm_communication_reads r ON r.user_id='4' AND r.account_id=i.account_id
	      WHERE i.account_id=a.id AND NOT i.is_outgoing AND NOT i.is_automatic AND i.status IN ('pending_review','registered') AND (r.last_seen_at IS NULL OR i.received_at>r.last_seen_at)) AS unread
	    FROM crm_accounts a
	    JOIN LATERAL (SELECT i.account_id,i.received_at,i.text_body,i.is_outgoing,CASE WHEN i.channel='social' THEN 'instagram' ELSE i.channel END AS channel FROM crm_inbound_messages i
	     WHERE i.account_id=a.id AND NOT i.is_automatic AND i.status IN ('pending_review','registered') ORDER BY i.received_at DESC LIMIT 1) last ON true
	    WHERE a.deleted_at IS NULL AND a.merged_into_id IS NULL AND (a.assigned_user_email='seller1@example.test' OR (a.referred_to_leandro AND a.referred_original_owner_email='seller1@example.test')) ORDER BY last.received_at DESC LIMIT 5;
-- query: tasks pending counts
select count(*) as "pending", count(*) FILTER (WHERE (t.due_date<'2026-12-02'::date OR (t.due_date='2026-12-02'::date AND t.due_at IS NOT NULL AND t.due_at<'2026-12-02 18:55:31.116+00'))) as "overdue", count(*) FILTER (WHERE NOT (t.due_date<'2026-12-02'::date OR (t.due_date='2026-12-02'::date AND t.due_at IS NOT NULL AND t.due_at<'2026-12-02 18:55:31.116+00')) AND t.due_date='2026-12-02'::date) as "today", count(*) FILTER (WHERE t.due_date>'2026-12-02'::date AND t.due_date<='2026-12-06'::date) as "this_week", count(*) FILTER (WHERE t.due_date>'2026-12-06'::date) as "later", count(*) FILTER (WHERE t.account_id IS NULL) as "general", count(*) FILTER (WHERE t.account_id IS NOT NULL) as "with_business" from "crm_tasks" as "t" left join "crm_accounts" as "a" on "a"."id" = "t"."account_id" where "t"."deleted_at" is null and ("t"."account_id" is null or ("a"."deleted_at" is null and "a"."merged_into_id" is null)) and ("t"."account_id" is null or "a"."archived_at" is null) and "t"."assigned_user_email" = 'seller1@example.test' and "t"."status" = 'pending';
-- query: tasks pending total
select count(*) as "n" from "crm_tasks" as "t" left join "crm_accounts" as "a" on "a"."id" = "t"."account_id" where "t"."deleted_at" is null and ("t"."account_id" is null or ("a"."deleted_at" is null and "a"."merged_into_id" is null)) and ("t"."account_id" is null or "a"."archived_at" is null) and "t"."assigned_user_email" = 'seller1@example.test' and "t"."status" = 'pending';
-- query: tasks pending page
select "t".*, "a"."nombre" as "account_name", "a"."ciudad" as "city", "a"."no_answer_streak", "u"."display_name" as "assignee_name", (t.created_at AT TIME ZONE 'America/Argentina/Buenos_Aires')::date::text as "created_day", (SELECT count(*) FROM crm_task_postponements p WHERE p.task_id=t.id) as "postponed_count" from "crm_tasks" as "t" left join "crm_accounts" as "a" on "a"."id" = "t"."account_id" left join "users" as "u" on "u"."email" = "t"."assigned_user_email" where "t"."deleted_at" is null and ("t"."account_id" is null or ("a"."deleted_at" is null and "a"."merged_into_id" is null)) and ("t"."account_id" is null or "a"."archived_at" is null) and "t"."assigned_user_email" = 'seller1@example.test' and "t"."status" = 'pending' order by "t"."due_date", t.due_at NULLS LAST, "t"."id" limit '100' offset '0';
-- query: my stats contacts by week
WITH ev AS (SELECT 'message'::text kind,m.account_id,coalesce(m.completed_at,m.created_at) at FROM crm_messages m JOIN crm_accounts a ON a.id=m.account_id WHERE "m"."owner_email"='seller1@example.test' AND m.status=ANY('{manual_sent,accepted,delivery_confirmed,replied,rejected}'::text[]) AND coalesce(m.completed_at,m.created_at)>='2026-12-01 03:00:00+00' AND coalesce(m.completed_at,m.created_at)<'2026-12-03 03:00:00+00' AND a.deleted_at IS NULL
	 UNION ALL SELECT 'communication',x.account_id,x.occurred_at FROM crm_activities x JOIN crm_accounts a ON a.id=x.account_id WHERE "x"."actor_email"='seller1@example.test' AND x.how IS NOT NULL AND x.deleted_at IS NULL AND x.occurred_at>='2026-12-01 03:00:00+00' AND x.occurred_at<'2026-12-03 03:00:00+00' AND a.deleted_at IS NULL
	 UNION ALL SELECT 'inbound',i.account_id,i.received_at FROM crm_inbound_messages i JOIN crm_accounts a ON a.id=i.account_id WHERE "i"."captured_by_email"='seller1@example.test' AND i.status IN('pending_review','registered') AND i.is_automatic=false AND i.received_at>='2026-12-01 03:00:00+00' AND i.received_at<'2026-12-03 03:00:00+00' AND a.deleted_at IS NULL), wins AS (SELECT (s.sold_at AT TIME ZONE 'America/Argentina/Buenos_Aires')::date d,count(*) n FROM crm_account_sales s JOIN crm_accounts a ON a.id=s.account_id WHERE s.seller_email='seller1@example.test' AND s.status='confirmed' AND s.sold_at>='2026-12-01 03:00:00+00' AND s.sold_at<'2026-12-03 03:00:00+00' AND a.deleted_at IS NULL GROUP BY 1), days AS (SELECT (at AT TIME ZONE 'America/Argentina/Buenos_Aires')::date d,count(*) n FROM ev GROUP BY 1) SELECT coalesce(days.d,wins.d)::text period,coalesce(days.n,0)::text contacts,coalesce(wins.n,0)::text won FROM days FULL JOIN wins USING(d) ORDER BY 1;
-- query: search businesses and people
SELECT a.id::text AS id,a.nombre AS name,a.ciudad AS city,a.tipo AS rubro,a.status,a.archived_at IS NOT NULL AS archived,a.do_not_contact AS "doNotContact",
	    coalesce(t.pending,0)::int AS "pendingTasks",t.next_due::text AS "nextTaskDate"
	   FROM crm_accounts a
	   LEFT JOIN LATERAL (SELECT count(*) AS pending,min(due_date) AS next_due FROM crm_tasks WHERE account_id=a.id AND status='pending' AND deleted_at IS NULL) t ON true
	   WHERE a.deleted_at IS NULL AND a.merged_into_id IS NULL AND (a.assigned_user_email='seller1@example.test' OR (a.referred_to_leandro AND a.referred_original_owner_email='seller1@example.test')) AND (("a"."id" in (with ids as materialized (select "s"."id" as id from crm_accounts s where (normalize(regexp_replace(normalize(lower(coalesce("s"."nombre", '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) like normalize(regexp_replace(normalize(lower(coalesce('%perf%', '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) or normalize(regexp_replace(normalize(lower(coalesce("s"."ciudad", '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) like normalize(regexp_replace(normalize(lower(coalesce('%perf%', '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) or normalize(regexp_replace(normalize(lower(coalesce("s"."email", '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) like normalize(regexp_replace(normalize(lower(coalesce('%perf%', '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) or coalesce("s"."perfil_instagram", '') ~* '^\s*(?:@?perf/?|(?:https?://)?(?:[^/?#@\s]*\.)?instagram\.com(?::[0-9]+)?/perf(?:[/?#][^\s]*)?)\s*$')) select id from ids) or "a"."id" in (with ids as materialized (select "s"."account_id" as id from crm_contacts s where s.deleted_at IS NULL and (normalize(regexp_replace(normalize(lower(coalesce("s"."name", '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) like normalize(regexp_replace(normalize(lower(coalesce('%perf%', '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) or normalize(regexp_replace(normalize(lower(coalesce("s"."email", '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) like normalize(regexp_replace(normalize(lower(coalesce('%perf%', '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC))) select id from ids) or "a"."id" in (with ids as materialized (select "s"."account_id" as id from crm_account_notes s where s.deleted_at IS NULL and (normalize(regexp_replace(normalize(lower(coalesce("s"."body", '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC) like normalize(regexp_replace(normalize(lower(coalesce('%perf%', '')), NFD), '[̀-̂̄-ͯ]', '', 'g'), NFC))) select id from ids)))
	   ORDER BY (a.archived_at IS NOT NULL),a.nombre,a.id LIMIT '8';
-- query: server user session lookup
select "sessions"."id" as "session_id", "sessions"."created_at" as "session_created_at", "sessions"."last_accessed" as "session_last_accessed", "users"."id", "users"."email", "users"."display_name", "users"."full_name", "users"."role", "users"."deactivated_at", "users"."avatar_url" from "sessions" inner join "users" on "sessions"."user_id" = "users"."id" where "sessions"."id" = 'e8d5745bdba6e0b273be9ef030595e00686cb53cfed4e80d1d88515ce519a5b8' and "sessions"."expires_at" > '2026-12-02 18:55:30.737+00' and "users"."deactivated_at" is null limit '1';
-- query: app settings live version contention observation
SELECT * FROM pg_stat_user_tables WHERE relname = 'app_settings';
