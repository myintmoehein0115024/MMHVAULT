-- REVIEW ONLY. Not executed. Run only after separate approval.
-- Assemble corrected pure helpers and invoker candidate in one rollback
-- subtransaction. This DO body assumes that schema already exists in the
-- same transaction; never execute against a persistent deployed table.
DO $qa$
DECLARE a uuid:='00000000-0000-4000-8000-000000000101'; b uuid:='00000000-0000-4000-8000-000000000102';
 sa uuid:='00000000-0000-4000-8000-000000000201'; sb uuid:='00000000-0000-4000-8000-000000000202';
 ca jsonb; cb jsonb; cmd jsonb; first_cmd jsonb; j jsonb; cfg jsonb; n int; checks int:=0; denied boolean; expires timestamptz:=clock_timestamp()+interval '5 min';
 root_ids jsonb:='{"type":"expense","transaction":"spend","category":"dining"}';
BEGIN
 IF current_user<>'postgres' OR to_regnamespace('m004_staging_candidate') IS NULL THEN RAISE EXCEPTION 'fixture missing';END IF;
 INSERT INTO m004_staging_candidate.invoker_workspace(user_id,session_id,allowed,expires_at,config,graph)
 SELECT i,s,true,expires,jsonb_build_object('version',1,'owner','synthetic-'||i::text,'revision',0,'roots','[]'::jsonb,'links','[]'::jsonb),
 jsonb_build_object('version',1,'ownerId','synthetic-'||i::text,'types','[{"id":"expense","ledgerType":"Expense","archived":false}]'::jsonb,'transactions','[{"id":"spend","parentId":"expense","kindId":"Expense|Expense","archived":false}]'::jsonb,'categories','[{"id":"dining","parentId":"spend","ledgerGroup":"Expense","archived":false}]'::jsonb)
 FROM (VALUES(a,sa),(b,sb)) x(i,s);
 ca:=jsonb_build_object('sub',a,'session_id',sa,'exp',extract(epoch from expires)::bigint,'role','authenticated','aud','authenticated','iss','https://fixture.invalid/auth/v1','aal','aal2','is_anonymous',false);
 cb:=ca||jsonb_build_object('sub',b,'session_id',sb);
 first_cmd:=jsonb_build_object('operationId','00000000-0000-4000-8000-000000000301','expectedRevision','0','ids',root_ids,'action','{"kind":"add","id":"breakfast","parent":null,"name":"早餐"}'::jsonb);
 PERFORM set_config('request.jwt.claim.sub','',true);PERFORM set_config('request.jwt.claims',ca::text,true);
 EXECUTE 'SET LOCAL ROLE anon';
 denied:=false;BEGIN PERFORM user_id FROM m004_staging_candidate.invoker_workspace;EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'anon read';END IF;checks:=checks+1;
 EXECUTE 'RESET ROLE';EXECUTE 'SET LOCAL ROLE authenticated';
 SELECT count(user_id) INTO n FROM m004_staging_candidate.invoker_workspace;
 IF n<>1 THEN RAISE EXCEPTION 'owner RLS read';END IF;checks:=checks+1;
 denied:=false;BEGIN UPDATE m004_staging_candidate.invoker_workspace SET config='{}'::jsonb WHERE user_id=a;EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'direct config mutation';END IF;checks:=checks+1;
 denied:=false;BEGIN UPDATE m004_staging_candidate.invoker_workspace SET revision=4 WHERE user_id=a;EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'direct revision mutation';END IF;checks:=checks+1;
 denied:=false;BEGIN UPDATE m004_staging_candidate.invoker_workspace SET receipts='{}'::jsonb WHERE user_id=a;EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'receipt mutation';END IF;checks:=checks+1;
 denied:=false;BEGIN PERFORM requests FROM m004_staging_candidate.invoker_workspace;EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'request payload disclosure';END IF;checks:=checks+1;
 denied:=false;BEGIN UPDATE m004_staging_candidate.invoker_workspace SET allowed=true WHERE user_id=a;EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'allowlist change';END IF;checks:=checks+1;
 denied:=false;BEGIN DELETE FROM m004_staging_candidate.invoker_workspace WHERE user_id=a;EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'delete';END IF;checks:=checks+1;
 UPDATE m004_staging_candidate.invoker_workspace SET command=first_cmd WHERE user_id=b;
 GET DIAGNOSTICS n=ROW_COUNT;IF n<>0 THEN RAISE EXCEPTION 'foreign owner update';END IF;checks:=checks+1;
 UPDATE m004_staging_candidate.invoker_workspace SET command=first_cmd WHERE user_id=a RETURNING last_response INTO j;
 IF j#>>'{receipt,revision}' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'direct command add %',j;END IF;checks:=checks+1;
 UPDATE m004_staging_candidate.invoker_workspace SET command=first_cmd WHERE user_id=a RETURNING last_response INTO j;
 IF j#>>'{receipt,revision}' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'replay';END IF;checks:=checks+1;
 UPDATE m004_staging_candidate.invoker_workspace SET command=jsonb_set(first_cmd,'{action,name}','"Other"'::jsonb) WHERE user_id=a RETURNING last_response INTO j;
 IF j->>'status' IS DISTINCT FROM 'operation-conflict' THEN RAISE EXCEPTION 'op conflict';END IF;checks:=checks+1;
 cmd:=jsonb_build_object('operationId','00000000-0000-4000-8000-000000000302','expectedRevision','0','ids',root_ids,'action','{"kind":"add","id":"child","parent":"breakfast","name":"မုန့်"}'::jsonb);
 UPDATE m004_staging_candidate.invoker_workspace SET command=cmd WHERE user_id=a RETURNING last_response INTO j;
 IF j->>'status' IS DISTINCT FROM 'revision-conflict' THEN RAISE EXCEPTION 'CAS';END IF;checks:=checks+1;
 cmd:=jsonb_set(cmd,'{expectedRevision}','"1"'::jsonb);
 UPDATE m004_staging_candidate.invoker_workspace SET command=cmd WHERE user_id=a RETURNING last_response INTO j;
 IF j#>>'{receipt,revision}' IS DISTINCT FROM '2' THEN RAISE EXCEPTION 'nested';END IF;checks:=checks+1;
 cmd:=jsonb_build_object('operationId','00000000-0000-4000-8000-000000000303','expectedRevision','2','ids',root_ids,'action','{"kind":"archive","id":"breakfast"}'::jsonb);
 BEGIN
 UPDATE m004_staging_candidate.invoker_workspace SET command=cmd WHERE user_id=a RETURNING last_response INTO j;
 IF j#>>'{receipt,revision}' IS DISTINCT FROM '3' THEN RAISE EXCEPTION 'rollback fixture write';END IF;
 RAISE EXCEPTION USING ERRCODE='M0042';EXCEPTION WHEN SQLSTATE 'M0042' THEN NULL;END;
 SELECT revision,config INTO n,cfg FROM m004_staging_candidate.invoker_workspace WHERE user_id=a;
 IF n<>2 OR cfg#>>'{roots,0,tree,nodes,0,archived}' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'atomic rollback';END IF;checks:=checks+1;
 UPDATE m004_staging_candidate.invoker_workspace SET command=cmd WHERE user_id=a RETURNING last_response INTO j;
 IF j#>>'{receipt,revision}' IS DISTINCT FROM '3' THEN RAISE EXCEPTION 'archive';END IF;checks:=checks+1;
 cmd:=jsonb_build_object('operationId','00000000-0000-4000-8000-000000000304','expectedRevision','3','ids',root_ids,'action','{"kind":"restore","id":"breakfast"}'::jsonb);
 UPDATE m004_staging_candidate.invoker_workspace SET command=cmd WHERE user_id=a RETURNING last_response INTO j;
 IF j#>>'{receipt,revision}' IS DISTINCT FROM '4' THEN RAISE EXCEPTION 'restore';END IF;checks:=checks+1;
 cmd:=jsonb_build_object('operationId','00000000-0000-4000-8000-000000000305','expectedRevision','4','ids',root_ids,'action','{"kind":"rename","id":"breakfast","name":"New"}'::jsonb);
 UPDATE m004_staging_candidate.invoker_workspace SET command=cmd WHERE user_id=a RETURNING last_response INTO j;
 IF j->>'status' IS DISTINCT FROM 'mutation-limit' THEN RAISE EXCEPTION 'per-owner cap';END IF;checks:=checks+1;
 PERFORM set_config('request.jwt.claims',cb::text,true);
 UPDATE m004_staging_candidate.invoker_workspace SET command=first_cmd WHERE user_id=b RETURNING last_response INTO j;
 IF j#>>'{receipt,revision}' IS DISTINCT FROM '1' OR j->>'subject' IS DISTINCT FROM b::text THEN RAISE EXCEPTION 'second owner';END IF;checks:=checks+1;
 PERFORM set_config('request.jwt.claims',(ca||'{"aal":"aal1"}'::jsonb)::text,true);
 SELECT count(user_id) INTO n FROM m004_staging_candidate.invoker_workspace;
 IF n<>0 THEN RAISE EXCEPTION 'aal1';END IF;checks:=checks+1;
 PERFORM set_config('request.jwt.claims',(ca||jsonb_build_object('session_id',sb))::text,true);
 SELECT count(user_id) INTO n FROM m004_staging_candidate.invoker_workspace;
 IF n<>0 THEN RAISE EXCEPTION 'wrong session';END IF;checks:=checks+1;
 EXECUTE 'RESET ROLE';
 IF EXISTS(SELECT 1 FROM m004_staging_candidate.invoker_workspace WHERE command IS NOT NULL OR config->'links'<>'[]'::jsonb) THEN RAISE EXCEPTION 'command retention or ledger links';END IF;checks:=checks+1;
 -- The outer test harness MUST deliberately roll back all DDL and fixtures.
 PERFORM set_config('m004.invoker_qa_result',jsonb_build_object('passed',checks,'global_read_cap_proven',false,'real_session_proven',false)::text,true);
END $qa$;
