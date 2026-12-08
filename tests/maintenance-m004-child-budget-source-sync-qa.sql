-- REVIEW ONLY: execute inside one outer rollback scope after separate approval.
-- Requires exact previous invoker_scope + child-save DDL + source-sync DDL.
DO $qa$
DECLARE
 a uuid:='00000000-0000-4000-8000-000000000101'; b uuid:='00000000-0000-4000-8000-000000000102';
 sa uuid:='00000000-0000-4000-8000-000000000201'; sb uuid:='00000000-0000-4000-8000-000000000202';
 t1 uuid:='00000000-0000-4000-8000-000000000401'; t2 uuid:='00000000-0000-4000-8000-000000000402';
 mo date:='2026-12-01'; exp_at timestamptz:=clock_timestamp()+interval '5 min';
 rk text:='["expense","spend","dining"]'; nk text:='["expense","spend","dining","breakfast"]';
 ck text:='["expense","spend","dining","coffee"]'; dk text:='["expense","spend","dining","dinner"]';
 pk text:='["expense","personal","shopping"]'; pn text:='["expense","personal","shopping","breakfast"]';
 catalog_fixture jsonb; caps_fixture jsonb; ca jsonb; cb jsonb; first_cmd jsonb; cmd jsonb; j jsonb;
 n int; checks int:=0; denied boolean;
BEGIN
 IF current_user<>'postgres' OR to_regclass('m004_staging_candidate.child_parent_source') IS NULL OR to_regclass('m004_staging_candidate.child_category_source') IS NULL THEN RAISE EXCEPTION 'fixture missing';END IF;
 IF m004_staging_candidate.child_wire_key(ARRAY['expense','spend','dining','breakfast']) IS DISTINCT FROM nk THEN RAISE EXCEPTION 'stable key parity';END IF;checks:=checks+1;
 IF m004_staging_candidate.child_wire_key(ARRAY['Expense','早餐','ကော်ဖီ','a"b']) IS DISTINCT FROM '["Expense","早餐","ကော်ဖီ","a\"b"]' THEN RAISE EXCEPTION 'Unicode key parity';END IF;checks:=checks+1;
 catalog_fixture:=jsonb_build_object(nk,jsonb_build_object('root',rk,'parent',NULL,'archived',false),ck,jsonb_build_object('root',rk,'parent',nk,'archived',false),dk,jsonb_build_object('root',rk,'parent',NULL,'archived',false),pn,jsonb_build_object('root',pk,'parent',NULL,'archived',false));
 caps_fixture:=jsonb_build_object(rk,1500000,pk,300000);
 INSERT INTO m004_staging_candidate.child_parent_source(user_id,month,session_id,allowed,expires_at,parent_token,currency,caps)
 SELECT u,mo,s,true,exp_at,t1,'THB',caps_fixture FROM (VALUES(a,sa),(b,sb)) x(u,s);
 INSERT INTO m004_staging_candidate.child_category_source(user_id,session_id,allowed,expires_at,category_revision,catalog)
 SELECT u,s,true,exp_at,5,catalog_fixture FROM (VALUES(a,sa),(b,sb)) x(u,s);
 INSERT INTO m004_staging_candidate.child_budget_workspace(user_id,month,session_id,allowed,expires_at,currency,parent_token,category_revision,catalog,caps,bound_token,bound_category_revision,bound_currency,bound_catalog)
 SELECT u,mo,s,true,exp_at,'THB',t1,5,catalog_fixture,caps_fixture,t1,5,'THB',catalog_fixture FROM (VALUES(a,sa),(b,sb)) x(u,s);
 ca:=jsonb_build_object('sub',a,'session_id',sa,'exp',extract(epoch from exp_at)::bigint,'role','authenticated','aud','authenticated','iss','https://fixture.invalid/auth/v1','aal','aal2','is_anonymous',false);
 cb:=ca||jsonb_build_object('sub',b,'session_id',sb);
 first_cmd:=jsonb_build_object('operationId','00000000-0000-4000-8000-000000000301','expectedRevision','0','parentToken',t1,'categoryRevision','5','kind','edit','nodeKey',nk,'amountMinor',500000);
 PERFORM set_config('request.jwt.claim.sub','',true);PERFORM set_config('request.jwt.claims',ca::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 SELECT count(user_id) INTO n FROM m004_staging_candidate.child_parent_source;IF n<>1 THEN RAISE EXCEPTION 'parent owner RLS';END IF;checks:=checks+1;
 SELECT count(user_id) INTO n FROM m004_staging_candidate.child_category_source;IF n<>1 THEN RAISE EXCEPTION 'category owner RLS';END IF;checks:=checks+1;
 denied:=false;BEGIN UPDATE m004_staging_candidate.child_parent_source SET caps='{}'::jsonb WHERE user_id=a;EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'parent cap write';END IF;checks:=checks+1;
 denied:=false;BEGIN UPDATE m004_staging_candidate.child_category_source SET catalog='{}'::jsonb WHERE user_id=a;EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'catalog write';END IF;checks:=checks+1;
 denied:=false;BEGIN UPDATE m004_staging_candidate.child_parent_source SET lock_marker=NULL WHERE user_id=a;EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'parent lock marker write';END IF;checks:=checks+1;
 denied:=false;BEGIN UPDATE m004_staging_candidate.child_category_source SET lock_marker=NULL WHERE user_id=a;EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'category lock marker write';END IF;checks:=checks+1;
 UPDATE m004_staging_candidate.child_budget_workspace SET command=first_cmd WHERE user_id=a RETURNING last_response INTO j;
 IF j#>>'{receipt,revision}' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'source-locked initial save %',j;END IF;checks:=checks+1;
 cmd:=first_cmd||jsonb_build_object('operationId','00000000-0000-4000-8000-000000000302','expectedRevision','1','nodeKey',ck,'amountMinor',150000);
 UPDATE m004_staging_candidate.child_budget_workspace SET command=cmd WHERE user_id=a RETURNING last_response INTO j;
 IF j#>>'{receipt,revision}' IS DISTINCT FROM '2' THEN RAISE EXCEPTION 'nested save';END IF;checks:=checks+1;
 EXECUTE 'RESET ROLE';
 -- Change authoritative parent source ONLY, leaving cached child row stale.
 UPDATE m004_staging_candidate.child_parent_source SET parent_token=t2,caps=jsonb_build_object(rk,400000,pk,300000) WHERE user_id=a;
 EXECUTE 'SET LOCAL ROLE authenticated';
 cmd:=cmd||jsonb_build_object('operationId','00000000-0000-4000-8000-000000000303','expectedRevision','2','nodeKey',dk,'amountMinor',1);
 UPDATE m004_staging_candidate.child_budget_workspace SET command=cmd WHERE user_id=a RETURNING last_response INTO j;
 IF j->>'status' IS DISTINCT FROM 'context-conflict' THEN RAISE EXCEPTION 'stale authoritative parent';END IF;checks:=checks+1;
 cmd:=cmd||jsonb_build_object('parentToken',t2);
 UPDATE m004_staging_candidate.child_budget_workspace SET command=cmd WHERE user_id=a RETURNING last_response INTO j;
 IF j->>'status' IS DISTINCT FROM 'rebase-required' THEN RAISE EXCEPTION 'explicit rebase required';END IF;checks:=checks+1;
 cmd:=(cmd-'nodeKey'-'amountMinor')||'{"kind":"rebase"}'::jsonb;
 UPDATE m004_staging_candidate.child_budget_workspace SET command=cmd WHERE user_id=a RETURNING last_response INTO j;
 IF j->>'status' IS DISTINCT FROM 'review-required' THEN RAISE EXCEPTION 'reduced source cap';END IF;checks:=checks+1;
 EXECUTE 'RESET ROLE';
 -- Source changes must advance token/revision; reuse of version fails closed.
 BEGIN
 UPDATE m004_staging_candidate.child_parent_source SET caps=caps_fixture WHERE user_id=a;
 EXECUTE 'SET LOCAL ROLE authenticated';
 denied:=false;BEGIN UPDATE m004_staging_candidate.child_budget_workspace SET command=cmd WHERE user_id=a;EXCEPTION WHEN check_violation THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'same token changed cap';END IF;checks:=checks+1;
 EXECUTE 'RESET ROLE';RAISE EXCEPTION USING ERRCODE='M0042';
 EXCEPTION WHEN SQLSTATE 'M0042' THEN NULL;END;
 t2:='00000000-0000-4000-8000-000000000403';
 UPDATE m004_staging_candidate.child_parent_source SET parent_token=t2,caps=caps_fixture WHERE user_id=a;
 UPDATE m004_staging_candidate.child_category_source SET category_revision=6,catalog=jsonb_set(catalog_fixture,ARRAY[ck,'parent'],to_jsonb(dk)) WHERE user_id=a;
 EXECUTE 'SET LOCAL ROLE authenticated';
 cmd:=cmd||jsonb_build_object('parentToken',t2);
 UPDATE m004_staging_candidate.child_budget_workspace SET command=cmd WHERE user_id=a RETURNING last_response INTO j;
 IF j->>'status' IS DISTINCT FROM 'context-conflict' THEN RAISE EXCEPTION 'stale authoritative category';END IF;checks:=checks+1;
 cmd:=cmd||'{"categoryRevision":"6"}'::jsonb;
 UPDATE m004_staging_candidate.child_budget_workspace SET command=cmd WHERE user_id=a RETURNING last_response INTO j;
 IF j->>'status' IS DISTINCT FROM 'review-required' THEN RAISE EXCEPTION 'changed ancestry';END IF;checks:=checks+1;
 EXECUTE 'RESET ROLE';
 UPDATE m004_staging_candidate.child_category_source SET category_revision=7,catalog=catalog_fixture WHERE user_id=a;
 EXECUTE 'SET LOCAL ROLE authenticated';
 cmd:=cmd||'{"categoryRevision":"7"}'::jsonb;
 BEGIN
 UPDATE m004_staging_candidate.child_budget_workspace SET command=cmd WHERE user_id=a RETURNING last_response INTO j;
 IF j#>>'{receipt,revision}' IS DISTINCT FROM '3' THEN RAISE EXCEPTION 'valid rebase before rollback';END IF;
 RAISE EXCEPTION USING ERRCODE='M0042';EXCEPTION WHEN SQLSTATE 'M0042' THEN NULL;END;
 IF NOT EXISTS(SELECT 1 FROM m004_staging_candidate.child_budget_workspace WHERE user_id=a AND revision=2 AND bound_token=t1 AND bound_category_revision=5) THEN RAISE EXCEPTION 'atomic rebase rollback';END IF;checks:=checks+1;
 UPDATE m004_staging_candidate.child_budget_workspace SET command=cmd WHERE user_id=a RETURNING last_response INTO j;
 IF j#>>'{receipt,revision}' IS DISTINCT FROM '3' OR j#>>'{receipt,categoryRevision}' IS DISTINCT FROM '7' THEN RAISE EXCEPTION 'valid rebase';END IF;checks:=checks+1;
 IF NOT EXISTS(SELECT 1 FROM m004_staging_candidate.child_budget_workspace WHERE user_id=a AND allocations=jsonb_build_object(nk,500000,ck,150000) AND bound_token=t2 AND bound_category_revision=7) THEN RAISE EXCEPTION 'preserved amounts';END IF;checks:=checks+1;
 PERFORM set_config('request.jwt.claims',cb::text,true);
 UPDATE m004_staging_candidate.child_budget_workspace SET command=first_cmd WHERE user_id=b RETURNING last_response INTO j;
 IF j#>>'{receipt,revision}' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'independent owner';END IF;checks:=checks+1;
 EXECUTE 'RESET ROLE';
 UPDATE m004_staging_candidate.child_parent_source SET valid=false WHERE user_id=a;
 PERFORM set_config('request.jwt.claims',ca::text,true);EXECUTE 'SET LOCAL ROLE authenticated';
 denied:=false;BEGIN UPDATE m004_staging_candidate.child_budget_workspace SET command=cmd WHERE user_id=a;EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'invalid source not denied';END IF;checks:=checks+1;
 EXECUTE 'RESET ROLE';
 IF EXISTS(SELECT 1 FROM m004_staging_candidate.child_budget_workspace WHERE command IS NOT NULL) THEN RAISE EXCEPTION 'persisted command';END IF;checks:=checks+1;
 PERFORM set_config('m004.source_sync_qa_result',jsonb_build_object('passed',checks,'synthetic_only',true,'simultaneous_sessions_proven',false,'real_parent_sync_proven',false)::text,true);
END $qa$;
