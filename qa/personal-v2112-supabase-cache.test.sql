-- Disposable local PostgreSQL regression only, never hosted/production.
\set ON_ERROR_STOP on
BEGIN;
\ir personal-v2112-supabase-cache.sql
SET LOCAL plpgsql.check_asserts = on;
DO $$
DECLARE n bigint:=1800000000000; t bigint; q jsonb; cq jsonb; b jsonb; i integer; before_state jsonb;
BEGIN
 -- Default gates, exact board, independent source policy.
 ASSERT mmh_board_v2112_qa.board(n)='{"version":1,"fx":null,"crypto":null,"gold":null}'::jsonb;
 ASSERT mmh_board_v2112_qa.reserve('gold',n) IS NULL;
 ASSERT mmh_board_v2112_qa.reserve('crypto',n) IS NULL;
 ASSERT mmh_board_v2112_qa.reserve('fx',n) IS NULL;
 PERFORM mmh_board_v2112_qa.set_policy('gold',true,2);
 t:=mmh_board_v2112_qa.reserve('gold',n);
 ASSERT t=1;
 ASSERT mmh_board_v2112_qa.reserve('gold',n) IS NULL;
 ASSERT mmh_board_v2112_qa.reserve('gold',n-1) IS NULL;
 ASSERT mmh_board_v2112_qa.reserve('crypto',n) IS NULL;
 q:=jsonb_build_object('source','Gold API','at',n,'price',1234.5);
 ASSERT NOT mmh_board_v2112_qa.finish('gold',t+1,n,q);
 ASSERT mmh_board_v2112_qa.finish('gold',t,n,q);
 ASSERT NOT mmh_board_v2112_qa.finish('gold',t,n,q);
 ASSERT mmh_board_v2112_qa.board(n)->'gold'=q;
 ASSERT mmh_board_v2112_qa.board(n-1)->'gold'='null'::jsonb;
 ASSERT mmh_board_v2112_qa.board(n+899999)->'gold'=q;
 ASSERT mmh_board_v2112_qa.board(n+900000)->'gold'='null'::jsonb;
 ASSERT mmh_board_v2112_qa.reserve('gold',n+599999) IS NULL;
 t:=mmh_board_v2112_qa.reserve('gold',n+600000);
 ASSERT t=2;
 ASSERT NOT mmh_board_v2112_qa.finish('gold',t,n+600000,q);
 ASSERT NOT mmh_board_v2112_qa.finish('gold',t,n+600001,jsonb_set(q,'{at}',to_jsonb(n+600001)));
 ASSERT mmh_board_v2112_qa.reserve('gold',n+1200000) IS NULL;
 -- Revocation cannot reset count/high-water; policy and timing cannot be bypassed.
 PERFORM mmh_board_v2112_qa.set_policy('gold',false,0);
 ASSERT mmh_board_v2112_qa.board(n+600000)->'gold'='null'::jsonb;
 PERFORM mmh_board_v2112_qa.set_policy('gold',true,2);
 ASSERT mmh_board_v2112_qa.reserve('gold',n+1200000) IS NULL;
 n:=(n/86400000+1)*86400000;
 t:=mmh_board_v2112_qa.reserve('gold',n);
 ASSERT t=3;
 ASSERT NOT mmh_board_v2112_qa.finish('gold',t,n+600000,jsonb_set(q,'{at}',to_jsonb(n+600000)));
 ASSERT mmh_board_v2112_qa.reserve('gold',n-86400000) IS NULL;
 t:=mmh_board_v2112_qa.reserve('gold',n+600000);
 ASSERT t=4;
 PERFORM mmh_board_v2112_qa.set_policy('gold',false,0);
 PERFORM mmh_board_v2112_qa.set_policy('gold',true,2);
 ASSERT NOT mmh_board_v2112_qa.finish('gold',t,n+600000,jsonb_set(q,'{at}',to_jsonb(n+600000)));
 ASSERT mmh_board_v2112_qa.board(n+600000)->'gold'='null'::jsonb;
 -- Strict payload allowlist (no private fields, unknown coins, invalid values).
 n:=n+600000;
 q:=jsonb_build_object('source','Gold API','at',n,'price',1234.5);
 ASSERT mmh_board_v2112_qa.valid_quote('gold',q,n);
 ASSERT NOT mmh_board_v2112_qa.valid_quote('gold',q||'{"secret":"synthetic"}',n);
 ASSERT NOT mmh_board_v2112_qa.valid_quote('gold',jsonb_set(q,'{price}','"123"'),n);
 ASSERT NOT mmh_board_v2112_qa.valid_quote('gold',jsonb_set(q,'{price}','-1'),n);
 ASSERT NOT mmh_board_v2112_qa.valid_quote('gold',jsonb_set(q,'{at}',to_jsonb(n+1)),n);
 ASSERT NOT mmh_board_v2112_qa.valid_quote('gold',jsonb_set(q,'{at}',to_jsonb(n::numeric+0.5)),n);
 ASSERT NOT mmh_board_v2112_qa.valid_quote('gold',q,n+900000);
 ASSERT NOT mmh_board_v2112_qa.valid_quote('gold',NULL,n);
 ASSERT NOT mmh_board_v2112_qa.valid_quote('gold','[]',n);
 SELECT jsonb_build_object('source','CoinXview','at',n,'quotes',jsonb_object_agg(k,jsonb_build_object('price',10,'change24h',NULL))) INTO cq FROM unnest(ARRAY['BTC','ETH','BNB','SOL','XRP','DOGE']) k;
 ASSERT mmh_board_v2112_qa.valid_quote('crypto',cq,n);
 ASSERT NOT mmh_board_v2112_qa.valid_quote('crypto',cq#-'{quotes,BTC}',n);
 ASSERT NOT mmh_board_v2112_qa.valid_quote('crypto',jsonb_set(cq,'{quotes,BTC,change24h}','-101'),n);
 ASSERT NOT mmh_board_v2112_qa.valid_quote('crypto',jsonb_set(cq,'{quotes,BTC,price}','0'),n);
 ASSERT NOT mmh_board_v2112_qa.valid_quote('crypto',jsonb_set(cq,'{quotes,BTC,price}','1000000000000'),n);
 ASSERT NOT mmh_board_v2112_qa.valid_quote('crypto',jsonb_set(cq,'{quotes,BTC,change24h}','"1"'),n);
 ASSERT NOT mmh_board_v2112_qa.valid_quote('crypto',jsonb_set(cq,'{quotes,BTC,extra}','1'),n);
 PERFORM mmh_board_v2112_qa.set_policy('crypto',true,1);
 t:=mmh_board_v2112_qa.reserve('crypto',n);
 ASSERT t=1;
 ASSERT mmh_board_v2112_qa.finish('crypto',t,n,cq);
 b:=mmh_board_v2112_qa.board(n);
 ASSERT b->'crypto'=cq;
 ASSERT b->'gold'='null'::jsonb;
 ASSERT b->'fx'='null'::jsonb;
 ASSERT mmh_board_v2112_qa.reserve('crypto',n+300000) IS NULL;
 -- Invalid completion is consumed; no early retry/refund.
 n:=(n/86400000+1)*86400000;
 t:=mmh_board_v2112_qa.reserve('crypto',n);
 ASSERT t=2;
 ASSERT NOT mmh_board_v2112_qa.finish('crypto',t,n,NULL);
 ASSERT NOT mmh_board_v2112_qa.finish('crypto',t,n,jsonb_set(cq,'{at}',to_jsonb(n)));
 ASSERT mmh_board_v2112_qa.reserve('crypto',n+300000) IS NULL;
 -- Invalid limits and rollback of a reservation subtransaction.
 BEGIN PERFORM mmh_board_v2112_qa.set_policy('crypto',true,289); RAISE EXCEPTION 'accepted invalid cap' USING ERRCODE='P0002';
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='invalid policy'; END;
 BEGIN PERFORM mmh_board_v2112_qa.set_policy('gold',false,1); RAISE EXCEPTION 'accepted invalid gate' USING ERRCODE='P0002';
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='invalid policy'; END;
 n:=(n/86400000+1)*86400000;
 SELECT to_jsonb(s) INTO before_state FROM mmh_board_v2112_qa.slot s WHERE kind='crypto';
 BEGIN
   ASSERT mmh_board_v2112_qa.reserve('crypto',n)=3;
   RAISE EXCEPTION 'rollback probe';
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='rollback probe'; END;
 ASSERT (SELECT to_jsonb(s) FROM mmh_board_v2112_qa.slot s WHERE kind='crypto')=before_state;
 ASSERT mmh_board_v2112_qa.reserve('crypto',n)=3;
 ASSERT mmh_board_v2112_qa.reserve('crypto',NULL) IS NULL;
 ASSERT mmh_board_v2112_qa.reserve('crypto',9007199254740991) IS NULL;
 -- Physical namespace/table/function permissions: no grant to PUBLIC.
 ASSERT NOT EXISTS (SELECT 1 FROM pg_namespace nsp CROSS JOIN LATERAL aclexplode(nsp.nspacl) a WHERE nsp.nspname='mmh_board_v2112_qa' AND a.grantee=0);
 ASSERT NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace nsp ON nsp.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(c.relacl) a WHERE nsp.nspname='mmh_board_v2112_qa' AND a.grantee=0);
 ASSERT NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace nsp ON nsp.oid=p.pronamespace CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE nsp.nspname='mmh_board_v2112_qa' AND (a.grantee=0 OR p.prosecdef));
 RAISE NOTICE 'all in-transaction assertions passed';
END $$;
ROLLBACK;
DO $$ BEGIN
 ASSERT to_regnamespace('mmh_board_v2112_qa') IS NULL;
 RAISE NOTICE 'rollback cleanup verified';
END $$;
