\set ON_ERROR_STOP on
BEGIN;
\ir personal-v2112-supabase-cache.sql
\ir personal-v2112-supabase-runtime-roles-r1.sql
SET LOCAL plpgsql.check_asserts=on;
DO $$
DECLARE r text;
BEGIN
 ASSERT NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user);
 FOREACH r IN ARRAY ARRAY['mmh_board_v2112_owner','mmh_board_v2112_refresh','mmh_board_v2112_read','mmh_board_v2112_outsider'] LOOP
  ASSERT EXISTS (SELECT FROM pg_roles WHERE rolname=r AND NOT (rolcanlogin OR rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls OR rolinherit));
  ASSERT pg_has_role(current_user,r,'SET');
  ASSERT NOT pg_has_role(current_user,r,'USAGE');
  ASSERT NOT EXISTS (SELECT FROM pg_auth_members m JOIN pg_roles p ON p.oid=m.member OR p.oid=m.roleid WHERE p.rolname=r AND NOT (m.roleid=p.oid AND m.member=current_user::regrole AND NOT m.inherit_option));
  ASSERT NOT has_database_privilege(r,current_database(),'CREATE');
 END LOOP;
 ASSERT (SELECT nspowner=current_user::regrole FROM pg_namespace WHERE nspname='mmh_board_v2112_qa');
 ASSERT (SELECT relowner='mmh_board_v2112_owner'::regrole FROM pg_class WHERE oid='mmh_board_v2112_qa.slot'::regclass);
 ASSERT (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='mmh_board_v2112_qa' AND p.prosecdef AND p.proowner='mmh_board_v2112_owner'::regrole AND p.proconfig=ARRAY['search_path=pg_catalog'])=3;
 ASSERT NOT EXISTS (SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE n.nspname='mmh_board_v2112_qa' AND a.grantee=0);
 ASSERT NOT has_schema_privilege('mmh_board_v2112_outsider','mmh_board_v2112_qa','USAGE');
 ASSERT NOT has_schema_privilege('mmh_board_v2112_refresh','mmh_board_v2112_qa','CREATE');
 ASSERT NOT has_schema_privilege('mmh_board_v2112_read','mmh_board_v2112_qa','CREATE');
 ASSERT NOT has_table_privilege('mmh_board_v2112_refresh','mmh_board_v2112_qa.slot','SELECT,INSERT,UPDATE,DELETE');
 ASSERT NOT has_table_privilege('mmh_board_v2112_read','mmh_board_v2112_qa.slot','SELECT,INSERT,UPDATE,DELETE');
 ASSERT NOT has_function_privilege('mmh_board_v2112_refresh','mmh_board_v2112_qa.reserve(text,bigint)','EXECUTE');
 ASSERT NOT has_function_privilege('mmh_board_v2112_refresh','mmh_board_v2112_qa.finish(text,bigint,bigint,jsonb)','EXECUTE');
 ASSERT NOT has_function_privilege('mmh_board_v2112_refresh','mmh_board_v2112_qa.set_policy(text,boolean,integer)','EXECUTE');
 ASSERT NOT has_function_privilege('mmh_board_v2112_refresh','mmh_board_v2112_qa.read_board()','EXECUTE');
 ASSERT NOT has_function_privilege('mmh_board_v2112_read','mmh_board_v2112_qa.claim_source(text)','EXECUTE');
 ASSERT NOT has_function_privilege('mmh_board_v2112_read','mmh_board_v2112_qa.complete_source(text,bigint,jsonb)','EXECUTE');
 ASSERT NOT has_function_privilege('mmh_board_v2112_read','mmh_board_v2112_qa.board(bigint)','EXECUTE');
END $$;
SET LOCAL ROLE mmh_board_v2112_refresh;
DO $$ BEGIN
 ASSERT mmh_board_v2112_qa.claim_source('gold') IS NULL;
 ASSERT mmh_board_v2112_qa.claim_source('fx') IS NULL;
 BEGIN PERFORM mmh_board_v2112_qa.reserve('gold',1); RAISE EXCEPTION 'unexpected grant'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM mmh_board_v2112_qa.set_policy('gold',true,1); RAISE EXCEPTION 'unexpected grant'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET LOCAL ROLE mmh_board_v2112_owner;
SELECT mmh_board_v2112_qa.set_policy('gold',true,1);
RESET ROLE;
SET LOCAL ROLE mmh_board_v2112_refresh;
DO $$
DECLARE t bigint; q jsonb;
BEGIN
 t:=mmh_board_v2112_qa.claim_source('gold');
 ASSERT t=1;
 ASSERT mmh_board_v2112_qa.claim_source('gold') IS NULL;
 q:=jsonb_build_object('source','Gold API','at',floor(extract(epoch FROM clock_timestamp())*1000)::bigint,'price',1234.5);
 ASSERT NOT mmh_board_v2112_qa.complete_source('gold',t+1,q);
 ASSERT mmh_board_v2112_qa.complete_source('gold',t,q);
 ASSERT NOT mmh_board_v2112_qa.complete_source('gold',t,q);
 BEGIN PERFORM mmh_board_v2112_qa.read_board(); RAISE EXCEPTION 'unexpected grant'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE mmh_board_v2112_qa.slot SET used=0; RAISE EXCEPTION 'unexpected grant'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET LOCAL ROLE mmh_board_v2112_read;
DO $$
DECLARE b jsonb;
BEGIN
 b:=mmh_board_v2112_qa.read_board();
 ASSERT b->>'version'='1';
 ASSERT b->'gold'->>'price'='1234.5';
 ASSERT b->'crypto'='null'::jsonb;
 ASSERT b->'fx'='null'::jsonb;
 BEGIN PERFORM mmh_board_v2112_qa.claim_source('gold'); RAISE EXCEPTION 'unexpected grant'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM quote FROM mmh_board_v2112_qa.slot; RAISE EXCEPTION 'unexpected grant'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET LOCAL ROLE mmh_board_v2112_outsider;
DO $$ BEGIN
 BEGIN PERFORM mmh_board_v2112_qa.read_board(); RAISE EXCEPTION 'unexpected grant'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM mmh_board_v2112_qa.claim_source('gold'); RAISE EXCEPTION 'unexpected grant'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET LOCAL ROLE mmh_board_v2112_owner;
SELECT mmh_board_v2112_qa.set_policy('gold',false,0);
RESET ROLE;
SET LOCAL ROLE mmh_board_v2112_read;
DO $$ BEGIN
 ASSERT mmh_board_v2112_qa.read_board()->'gold'='null'::jsonb;
END $$;
RESET ROLE;
ROLLBACK;
DO $$ BEGIN
 ASSERT to_regnamespace('mmh_board_v2112_qa') IS NULL;
 ASSERT NOT EXISTS (SELECT FROM pg_roles WHERE rolname IN ('mmh_board_v2112_owner','mmh_board_v2112_refresh','mmh_board_v2112_read','mmh_board_v2112_outsider'));
 RAISE NOTICE 'R1 non-superuser role isolation, trusted DB clock, source withdrawal and rollback verified';
END $$;
