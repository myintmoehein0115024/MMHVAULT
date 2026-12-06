-- Auth-Staging synthetic-only fixture. Never execute on production.
DO $qa$
DECLARE a uuid:='00000000-0000-4000-8000-0000000004a1'; b uuid:='00000000-0000-4000-8000-0000000004b1';
 op uuid:='00000000-0000-4000-8000-000000004001'; checks text[]:='{}'; passed boolean:=false; t text; priv text; role_name text; v numeric; old_count bigint; saved jsonb; id_text text; k1 bigint; k2 bigint;
BEGIN
 IF current_user<>'postgres' OR current_setting('server_version_num')::int/10000<>17 OR to_regnamespace('m004_balance_qa') IS NOT NULL OR to_regnamespace('m004_nested_private') IS NOT NULL OR to_regnamespace('m004_atomic_qa') IS NOT NULL OR to_regnamespace('m004_numeric_qa') IS NOT NULL OR to_regnamespace('m004_nested_qa') IS NOT NULL THEN RAISE EXCEPTION 'unexpected environment or collision'; END IF;
 PERFORM set_config('lock_timeout','2s',true);
 BEGIN
 CREATE SCHEMA m004_balance_qa;
 REVOKE ALL ON SCHEMA m004_balance_qa FROM PUBLIC,anon,authenticated,service_role;
 GRANT USAGE ON SCHEMA m004_balance_qa TO authenticated;
 CREATE TABLE m004_balance_qa.ledger(id bigint GENERATED ALWAYS AS IDENTITY (START WITH 9007199254740993) PRIMARY KEY,user_id uuid NOT NULL,category text NOT NULL,note text,from_account text,from_amount numeric(20,6) NOT NULL DEFAULT 0,to_account text,to_amount numeric(20,6) NOT NULL DEFAULT 0,UNIQUE(user_id,id));
 CREATE TABLE m004_balance_qa.investments(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,user_id uuid NOT NULL,source_account text,asset text NOT NULL,amount numeric(20,6),fee numeric(20,6),other_cost numeric(20,6));
 CREATE TABLE m004_balance_qa.custom_investments(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,user_id uuid NOT NULL,source_account text,amount numeric,fee numeric,other_cost numeric);
 CREATE TABLE m004_balance_qa.paths(user_id uuid NOT NULL,tx_id bigint NOT NULL,path jsonb NOT NULL,PRIMARY KEY(user_id,tx_id),FOREIGN KEY(user_id,tx_id) REFERENCES m004_balance_qa.ledger(user_id,id));
 CREATE TABLE m004_balance_qa.receipts(user_id uuid NOT NULL,op_id uuid NOT NULL,tx_id bigint NOT NULL,request jsonb NOT NULL,result jsonb NOT NULL,PRIMARY KEY(user_id,op_id),UNIQUE(user_id,tx_id),FOREIGN KEY(user_id,tx_id) REFERENCES m004_balance_qa.paths(user_id,tx_id));
 CREATE FUNCTION m004_balance_qa.norm(v text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $norm$ SELECT lower(btrim(coalesce(v,''))) $norm$;
 CREATE FUNCTION m004_balance_qa.aal_ok() RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $aal$ SELECT coalesce(auth.jwt()->>'aal'='aal2',false) $aal$;
 CREATE FUNCTION m004_balance_qa.balance(v_owner uuid,v_account text,v_app boolean DEFAULT false,v_ex_tx bigint DEFAULT NULL,v_ex_inv bigint DEFAULT NULL) RETURNS numeric LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $bal$
 SELECT coalesce((SELECT sum((CASE WHEN m004_balance_qa.norm(t.to_account)=m004_balance_qa.norm(v_account) THEN t.to_amount ELSE 0 END)-(CASE WHEN m004_balance_qa.norm(t.from_account)=m004_balance_qa.norm(v_account) THEN t.from_amount ELSE 0 END)) FROM m004_balance_qa.ledger t WHERE t.user_id=v_owner AND t.id IS DISTINCT FROM v_ex_tx AND NOT(v_app AND t.category='Investment' AND coalesce(t.note,'') LIKE 'Investment:%')),0)
 -coalesce((SELECT sum(coalesce(i.amount,0)+coalesce(i.fee,0)+coalesce(i.other_cost,0)) FROM m004_balance_qa.investments i WHERE i.user_id=v_owner AND i.id IS DISTINCT FROM v_ex_inv AND m004_balance_qa.norm(CASE WHEN v_app AND coalesce(i.source_account,'')='' THEN CASE WHEN i.asset='Gold' THEN 'KPay' ELSE 'OKX' END ELSE i.source_account END)=m004_balance_qa.norm(v_account)),0)
 -coalesce((SELECT sum(coalesce(i.amount,0)+coalesce(i.fee,0)+coalesce(i.other_cost,0)) FROM m004_balance_qa.custom_investments i WHERE i.user_id=v_owner AND m004_balance_qa.norm(i.source_account)=m004_balance_qa.norm(v_account)),0)
 $bal$;
 CREATE FUNCTION m004_balance_qa.guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $guard$
 DECLARE account text; needed numeric; available numeric; ex_tx bigint; ex_inv bigint;
 BEGIN
 IF NEW.user_id IS NULL THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='fixture owner required'; END IF;
 IF TG_TABLE_NAME='ledger' THEN
  account:=nullif(btrim(coalesce(NEW.from_account,'')),'');needed:=greatest(0,coalesce(NEW.from_amount,0));
  IF TG_OP='UPDATE' THEN ex_tx:=OLD.id; END IF;
 ELSIF TG_TABLE_NAME='investments' THEN
  account:=nullif(btrim(coalesce(NEW.source_account,'')),'');needed:=greatest(0,coalesce(NEW.amount,0)+coalesce(NEW.fee,0)+coalesce(NEW.other_cost,0));
  IF coalesce(NEW.amount,0)<0 THEN RETURN NEW;END IF;
  IF TG_OP='UPDATE' THEN ex_inv:=OLD.id; END IF;
 ELSE
  account:=nullif(btrim(coalesce(NEW.source_account,'')),'');
  IF account IS NULL OR NEW.amount IS NULL OR NEW.amount<=0 OR coalesce(NEW.fee,0)<0 OR coalesce(NEW.other_cost,0)<0 OR NEW.amount::text IN ('NaN','Infinity','-Infinity') OR coalesce(NEW.fee,0)::text IN ('NaN','Infinity','-Infinity') OR coalesce(NEW.other_cost,0)::text IN ('NaN','Infinity','-Infinity') THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='fixture invalid custom cost';END IF;
  needed:=NEW.amount+coalesce(NEW.fee,0)+coalesce(NEW.other_cost,0);
 END IF;
 IF account IS NULL OR needed<=0 THEN RETURN NEW; END IF;
 PERFORM pg_advisory_xact_lock(hashtext(NEW.user_id::text),hashtext(lower(account)));
 available:=m004_balance_qa.balance(NEW.user_id,account,false,ex_tx,ex_inv);
 IF TG_TABLE_NAME='custom_investments' AND TG_OP='UPDATE' THEN
  IF OLD.user_id=NEW.user_id AND m004_balance_qa.norm(OLD.source_account)=m004_balance_qa.norm(account) THEN available:=available+coalesce(OLD.amount,0)+coalesce(OLD.fee,0)+coalesce(OLD.other_cost,0);END IF;
 END IF;
 IF needed>available+0.0000005 THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='fixture insufficient balance';END IF;
 RETURN NEW;
 END $guard$;
 CREATE FUNCTION m004_balance_qa.save(v_op uuid,v_account text,v_amount text,v_path jsonb,v_fail boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $save$
 DECLARE who uuid:=auth.uid(); account text:=nullif(btrim(v_account),''); amount numeric; old m004_balance_qa.receipts%ROWTYPE; req jsonb; result jsonb; tid bigint; db numeric; app numeric;
 BEGIN
  IF who IS NULL OR NOT m004_balance_qa.aal_ok() THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='fixture MFA required';END IF;
  IF v_op IS NULL OR account IS NULL OR v_amount IS NULL OR v_amount !~ '^(0|[1-9][0-9]{0,13})(\.[0-9]{1,6})?$' OR v_path IS NULL OR jsonb_typeof(v_path)<>'array' OR jsonb_array_length(v_path) NOT BETWEEN 1 AND 64 OR EXISTS(SELECT 1 FROM jsonb_array_elements(v_path) e WHERE jsonb_typeof(e)<>'string') THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='fixture invalid request';END IF;
  amount:=v_amount::numeric(20,6);IF amount<=0 THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='fixture positive amount'; END IF;
  req:=jsonb_build_object('account',account,'amount',amount::text,'path',v_path);
  -- Owner-level operation lock is distinct from the shared two-int account lock.
  -- Both are temporary synthetic locks; no live user identity involved.
  PERFORM pg_advisory_xact_lock(hashtextextended('m004_balance_qa:op:'||who::text,0));
  SELECT * INTO old FROM m004_balance_qa.receipts WHERE user_id=who AND op_id=v_op;
  IF FOUND THEN IF old.request<>req THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='fixture operation collision';END IF;RETURN old.result;END IF;
  PERFORM pg_advisory_xact_lock(hashtext(who::text),hashtext(lower(account)));
  db:=m004_balance_qa.balance(who,account,false);app:=m004_balance_qa.balance(who,account,true);
  IF db<>app OR EXISTS(SELECT 1 FROM m004_balance_qa.ledger l WHERE l.user_id=who AND l.category='Investment' AND coalesce(l.note,'') LIKE 'Investment:%' AND (CASE WHEN m004_balance_qa.norm(l.to_account)=m004_balance_qa.norm(account) THEN l.to_amount ELSE 0 END)<>(CASE WHEN m004_balance_qa.norm(l.from_account)=m004_balance_qa.norm(account) THEN l.from_amount ELSE 0 END)) OR EXISTS(SELECT 1 FROM m004_balance_qa.investments i WHERE i.user_id=who AND coalesce(i.source_account,'')='' AND m004_balance_qa.norm(CASE WHEN i.asset='Gold' THEN 'KPay' ELSE 'OKX' END)=m004_balance_qa.norm(account) AND coalesce(i.amount,0)+coalesce(i.fee,0)+coalesce(i.other_cost,0)<>0) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='fixture balance review required';END IF;
  IF amount>db THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='fixture strict balance required'; END IF;
  INSERT INTO m004_balance_qa.ledger(user_id,category,from_account,from_amount) VALUES(who,'Dining',account,amount) RETURNING id INTO tid;
  INSERT INTO m004_balance_qa.paths VALUES(who,tid,v_path);
  result:=jsonb_build_object('owner',who,'operation',v_op,'recordId',tid::text,'amount',amount::text,'path',v_path);
  INSERT INTO m004_balance_qa.receipts VALUES(who,v_op,tid,req,result);
  IF v_fail THEN RAISE EXCEPTION USING ERRCODE='ZX101',MESSAGE='fixture injected failure';END IF;
  RETURN result;
 END $save$;
 REVOKE ALL ON ALL FUNCTIONS IN SCHEMA m004_balance_qa FROM PUBLIC,anon,authenticated,service_role;
 GRANT EXECUTE ON FUNCTION m004_balance_qa.norm(text),m004_balance_qa.aal_ok(),m004_balance_qa.balance(uuid,text,boolean,bigint,bigint),m004_balance_qa.save(uuid,text,text,jsonb,boolean) TO authenticated;
 REVOKE ALL ON ALL TABLES IN SCHEMA m004_balance_qa FROM PUBLIC,anon,authenticated,service_role;
 REVOKE ALL ON ALL SEQUENCES IN SCHEMA m004_balance_qa FROM PUBLIC,anon,authenticated,service_role;
 FOREACH t IN ARRAY ARRAY['ledger','investments','custom_investments','paths','receipts'] LOOP
  EXECUTE format('ALTER TABLE m004_balance_qa.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('GRANT SELECT ON m004_balance_qa.%I TO authenticated',t);
  EXECUTE format('CREATE POLICY own_select ON m004_balance_qa.%I FOR SELECT TO authenticated USING (user_id=(SELECT auth.uid()))',t);
  EXECUTE format('CREATE POLICY mfa ON m004_balance_qa.%I AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT m004_balance_qa.aal_ok())) WITH CHECK ((SELECT m004_balance_qa.aal_ok()))',t);
  IF t IN ('ledger','investments','custom_investments') THEN
   EXECUTE format('GRANT INSERT,UPDATE ON m004_balance_qa.%I TO authenticated',t);
   EXECUTE format('CREATE POLICY own_insert ON m004_balance_qa.%I FOR INSERT TO authenticated WITH CHECK (user_id=(SELECT auth.uid()))',t);
   EXECUTE format('CREATE POLICY own_update ON m004_balance_qa.%I FOR UPDATE TO authenticated USING (user_id=(SELECT auth.uid())) WITH CHECK (user_id=(SELECT auth.uid()))',t);
   EXECUTE format('GRANT USAGE ON SEQUENCE m004_balance_qa.%I TO authenticated',t||'_id_seq');
  END IF;
 END LOOP;
 -- Seed edge cases before enabling synthetic guards, representing historical rows.
 INSERT INTO m004_balance_qa.ledger(user_id,category,note,from_account,from_amount,to_account,to_amount) VALUES
 (a,'Salary',NULL,NULL,0,'Wallet',100),(a,'Dining',NULL,'Wallet',10,NULL,0),
 (a,'Salary',NULL,NULL,0,'Linked',90),(a,'Investment','Investment: fixture','Linked',20,NULL,0),
 (a,'Salary',NULL,NULL,0,'KPay',100),(a,'Salary',NULL,NULL,0,'Tolerance',10.25),
 (a,'Salary',NULL,NULL,0,'Sale',100),(b,'Salary',NULL,NULL,0,'Wallet',1000),
 (a,'Salary',NULL,NULL,0,'OKX',100),(a,'Investment','Investment: fixture','OKX',23,NULL,0);
 INSERT INTO m004_balance_qa.investments(user_id,source_account,asset,amount,fee,other_cost) VALUES
 (a,'Wallet','Gold',20,1,2),(a,'Linked','Gold',20,1,2),(a,NULL,'Gold',20,1,2),(a,'Sale','Gold',-20,1,2),(a,NULL,'Crypto',20,1,2);
 INSERT INTO m004_balance_qa.custom_investments(user_id,source_account,amount,fee,other_cost) VALUES(a,'Wallet',5.000000000001,0,0),(a,'Tolerance',0.0000004,0,0);
 CREATE TRIGGER guard BEFORE INSERT OR UPDATE ON m004_balance_qa.ledger FOR EACH ROW EXECUTE FUNCTION m004_balance_qa.guard();
 CREATE TRIGGER guard BEFORE INSERT OR UPDATE ON m004_balance_qa.investments FOR EACH ROW EXECUTE FUNCTION m004_balance_qa.guard();
 CREATE TRIGGER guard BEFORE INSERT OR UPDATE ON m004_balance_qa.custom_investments FOR EACH ROW EXECUTE FUNCTION m004_balance_qa.guard();
 -- Catalog assertions only on fixture.
 FOREACH t IN ARRAY ARRAY['ledger','investments','custom_investments','paths','receipts'] LOOP
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid=format('m004_balance_qa.%I',t)::regclass) THEN RAISE EXCEPTION 'fixture RLS';END IF;
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   FOREACH priv IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'] LOOP
    IF has_table_privilege(role_name,format('m004_balance_qa.%I',t),priv) IS DISTINCT FROM (role_name='authenticated' AND (priv='SELECT' OR (t IN ('ledger','investments','custom_investments') AND priv IN ('INSERT','UPDATE')))) THEN RAISE EXCEPTION 'fixture ACL % % %',t,role_name,priv;END IF;
   END LOOP;
  END LOOP;
 END LOOP;
 IF has_schema_privilege('anon','m004_balance_qa','USAGE') OR has_schema_privilege('service_role','m004_balance_qa','USAGE') OR has_function_privilege('anon','m004_balance_qa.save(uuid,text,text,jsonb,boolean)','EXECUTE') OR has_function_privilege('service_role','m004_balance_qa.save(uuid,text,text,jsonb,boolean)','EXECUTE') THEN RAISE EXCEPTION 'fixture function ACL';END IF;
 checks:=array_append(checks,'private schema / RLS / eight table privileges');
 PERFORM set_config('request.jwt.claim.sub',a::text,true);PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated','aal','aal1')::text,true);
 SET LOCAL ROLE authenticated;
 IF EXISTS(SELECT 1 FROM m004_balance_qa.ledger) THEN RAISE EXCEPTION 'AAL1 read';END IF;
 BEGIN PERFORM m004_balance_qa.save(op,'Wallet','1','["Breakfast"]');RAISE EXCEPTION 'AAL1 save';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 checks:=array_append(checks,'simulated MFA read and save rejection');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated','aal','aal2')::text,true);
 IF EXISTS(SELECT 1 FROM m004_balance_qa.ledger WHERE user_id=b) OR m004_balance_qa.balance(b,'Wallet')<>0 THEN RAISE EXCEPTION 'owner isolation';END IF;
 BEGIN INSERT INTO m004_balance_qa.ledger(user_id,category,to_account,to_amount) VALUES(b,'Salary','Wallet',1);RAISE EXCEPTION 'foreign write';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 checks:=array_append(checks,'owner read / foreign balance / insert isolation');
 BEGIN INSERT INTO m004_balance_qa.paths VALUES(a,9007199254740993,'["bad"]');RAISE EXCEPTION 'direct path write';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN TRUNCATE m004_balance_qa.receipts;RAISE EXCEPTION 'direct receipt truncate';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 checks:=array_append(checks,'no direct path or receipt mutation');
 IF m004_balance_qa.balance(a,' wallet ',true)<>61.999999999999 OR m004_balance_qa.balance(a,'Wallet')<>61.999999999999 THEN RAISE EXCEPTION 'ordinary balance';END IF;
 checks:=array_append(checks,'ordinary ledger and both investment cost deductions');
 IF m004_balance_qa.balance(a,'Sale')<>117 OR m004_balance_qa.balance(a,'Sale',true)<>117 THEN RAISE EXCEPTION 'sale proceeds';END IF;
 checks:=array_append(checks,'signed legacy sale less fees and costs');
 IF m004_balance_qa.balance(a,'Linked',true)<>67 OR m004_balance_qa.balance(a,'Linked')<>47 THEN RAISE EXCEPTION 'linked rule';END IF;
 checks:=array_append(checks,'linked investment APP/DB discrepancy reproduced');
 IF m004_balance_qa.balance(a,'KPay',true)<>77 OR m004_balance_qa.balance(a,'KPay')<>100 THEN RAISE EXCEPTION 'fallback rule';END IF;
 checks:=array_append(checks,'missing legacy source account discrepancy reproduced');
 IF m004_balance_qa.balance(a,'OKX',true)<>77 OR m004_balance_qa.balance(a,'OKX')<>77 THEN RAISE EXCEPTION 'cancel fixture';END IF;
 BEGIN PERFORM m004_balance_qa.save(gen_random_uuid(),'OKX','1','["test"]');RAISE EXCEPTION 'canceling discrepancy allowed';EXCEPTION WHEN check_violation THEN NULL;END;
 checks:=array_append(checks,'canceling differences still block nested save');
 BEGIN PERFORM m004_balance_qa.save(gen_random_uuid(),'Linked','1','["test"]');RAISE EXCEPTION 'linked discrepancy allowed';EXCEPTION WHEN check_violation THEN NULL;END;
 BEGIN PERFORM m004_balance_qa.save(gen_random_uuid(),'KPay','1','["test"]');RAISE EXCEPTION 'fallback discrepancy allowed';EXCEPTION WHEN check_violation THEN NULL;END;
 checks:=array_append(checks,'both discrepancy types block new save');
 IF m004_balance_qa.balance(a,'Tolerance')<>10.2499996 THEN RAISE EXCEPTION 'custom precision';END IF;
 BEGIN PERFORM m004_balance_qa.save(gen_random_uuid(),'Tolerance','10.25','["test"]');RAISE EXCEPTION 'strict tolerance accepted';EXCEPTION WHEN check_violation THEN NULL;END;
 INSERT INTO m004_balance_qa.ledger(user_id,category,from_account,from_amount) VALUES(a,'Dining','Tolerance',10.25);
 IF m004_balance_qa.balance(a,'Tolerance')<>-0.0000004 THEN RAISE EXCEPTION 'legacy tolerance';END IF;
 checks:=array_append(checks,'legacy tolerance preserved, new candidate strict');
 INSERT INTO m004_balance_qa.ledger(user_id,category,from_account,from_amount) VALUES(a,'Dining',' Wallet ',10);
 k1:=hashtext(a::text)::bigint & 4294967295;k2:=hashtext('wallet')::bigint & 4294967295;
 IF NOT EXISTS(SELECT 1 FROM pg_locks WHERE pid=pg_backend_pid() AND locktype='advisory' AND granted AND classid::bigint=k1 AND objid::bigint=k2 AND objsubid=2) THEN RAISE EXCEPTION 'transaction lock missing';END IF;
 checks:=array_append(checks,'legacy transaction holds normalized owner/account advisory lock');
 INSERT INTO m004_balance_qa.investments(user_id,source_account,asset,amount,fee,other_cost) VALUES(a,'WALLET','Gold',5,1,0);
 IF m004_balance_qa.balance(a,'Wallet')<>45.999999999999 OR NOT EXISTS(SELECT 1 FROM pg_locks WHERE pid=pg_backend_pid() AND locktype='advisory' AND granted AND classid::bigint=k1 AND objid::bigint=k2 AND objsubid=2) THEN RAISE EXCEPTION 'investment guard lock or balance';END IF;
 checks:=array_append(checks,'legacy investment uses same account key and correct deduction');
 INSERT INTO m004_balance_qa.custom_investments(user_id,source_account,amount,fee,other_cost) VALUES(a,'wallet',2,0,0);
 IF m004_balance_qa.balance(a,'Wallet')<>43.999999999999 THEN RAISE EXCEPTION 'custom deduction';END IF;
 checks:=array_append(checks,'custom investment integrates with shared balance');
 BEGIN INSERT INTO m004_balance_qa.investments(user_id,source_account,asset,amount,fee,other_cost) VALUES(a,'Wallet','Gold',100,0,0);RAISE EXCEPTION 'overspend investment';EXCEPTION WHEN check_violation THEN NULL;END;
 BEGIN INSERT INTO m004_balance_qa.custom_investments(user_id,source_account,amount,fee,other_cost) VALUES(a,'Wallet',100,0,0);RAISE EXCEPTION 'overspend custom';EXCEPTION WHEN check_violation THEN NULL;END;
 BEGIN INSERT INTO m004_balance_qa.ledger(user_id,category,from_account,from_amount) VALUES(a,'Dining','Wallet',100);RAISE EXCEPTION 'overspend transaction';EXCEPTION WHEN check_violation THEN NULL;END;
 checks:=array_append(checks,'all three synthetic guards reject insufficient funds');
 UPDATE m004_balance_qa.ledger SET from_amount=11 WHERE user_id=a AND category='Dining' AND from_account='Wallet' AND from_amount=10;
 IF m004_balance_qa.balance(a,'Wallet')<>42.999999999999 THEN RAISE EXCEPTION 'ledger update';END IF;
 UPDATE m004_balance_qa.investments SET amount=21 WHERE user_id=a AND source_account='Wallet' AND amount=20;
 IF m004_balance_qa.balance(a,'Wallet')<>41.999999999999 THEN RAISE EXCEPTION 'legacy investment update';END IF;
 UPDATE m004_balance_qa.custom_investments SET amount=3 WHERE user_id=a AND source_account='wallet' AND amount=2;
 IF m004_balance_qa.balance(a,'Wallet')<>40.999999999999 THEN RAISE EXCEPTION 'custom update';END IF;
 checks:=array_append(checks,'legacy edit exclusions and custom same-account credit');
 SELECT count(*) INTO old_count FROM m004_balance_qa.ledger;
 BEGIN PERFORM m004_balance_qa.save(op,'Wallet','10','["Breakfast","Coffee"]',true);RAISE EXCEPTION 'fault not raised';EXCEPTION WHEN SQLSTATE 'ZX101' THEN NULL;END;
 IF (SELECT count(*) FROM m004_balance_qa.ledger)<>old_count OR EXISTS(SELECT 1 FROM m004_balance_qa.paths) OR EXISTS(SELECT 1 FROM m004_balance_qa.receipts) OR m004_balance_qa.balance(a,'Wallet')<>40.999999999999 THEN RAISE EXCEPTION 'partial atomic write';END IF;
 checks:=array_append(checks,'atomic rollback restores ledger, path, receipt and balance');
 saved:=m004_balance_qa.save(op,'Wallet','10','["Breakfast","Coffee"]');id_text:=saved->>'recordId';
 IF jsonb_typeof(saved->'recordId')<>'string' OR id_text::bigint<=9007199254740992 OR m004_balance_qa.balance(a,'Wallet')<>30.999999999999 OR NOT EXISTS(SELECT 1 FROM m004_balance_qa.paths WHERE tx_id=id_text::bigint AND path='["Breakfast","Coffee"]') THEN RAISE EXCEPTION 'new save';END IF;
 checks:=array_append(checks,'new atomic save shares balance guard and preserves exact ID');
 IF m004_balance_qa.save(op,'Wallet','10.000000','["Breakfast","Coffee"]')<>saved OR (SELECT count(*) FROM m004_balance_qa.ledger)<>old_count+1 THEN RAISE EXCEPTION 'duplicate ledger';END IF;
 BEGIN PERFORM m004_balance_qa.save(op,'Wallet','11','["Breakfast","Coffee"]');RAISE EXCEPTION 'collision accepted';EXCEPTION WHEN check_violation THEN NULL;END;
 checks:=array_append(checks,'idempotent replay and payload collision rejection');
 IF NOT EXISTS(SELECT 1 FROM m004_balance_qa.receipts WHERE op_id=op AND result=saved) THEN RAISE EXCEPTION 'receipt readback';END IF;
 checks:=array_append(checks,'owner-scoped receipt readback');
 PERFORM set_config('request.jwt.claim.sub',b::text,true);PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated','aal','aal2')::text,true);
 IF EXISTS(SELECT 1 FROM m004_balance_qa.receipts) OR EXISTS(SELECT 1 FROM m004_balance_qa.paths) OR m004_balance_qa.balance(a,'Wallet')<>0 OR m004_balance_qa.balance(b,'Wallet')<>1000 THEN RAISE EXCEPTION 'foreign receipt or balance';END IF;
 saved:=m004_balance_qa.save(op,'Wallet','1','["Other"]');
 IF saved->>'owner'<>b::text OR saved->>'recordId'=id_text OR m004_balance_qa.balance(b,'Wallet')<>999 THEN RAISE EXCEPTION 'second owner save';END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_locks WHERE pid=pg_backend_pid() AND locktype='advisory' AND granted AND classid::bigint=(hashtext(b::text)::bigint & 4294967295) AND objid::bigint=k2 AND objsubid=2) THEN RAISE EXCEPTION 'second owner lock';END IF;
 checks:=array_append(checks,'independent owner operation and account lock key');
 RESET ROLE;
 IF (SELECT count(*) FROM m004_balance_qa.receipts)<>2 OR (SELECT count(*) FROM m004_balance_qa.paths)<>2 THEN RAISE EXCEPTION 'receipt cardinality';END IF;
 checks:=array_append(checks,'final atomic association cardinality');
 passed:=true;RAISE EXCEPTION USING ERRCODE='ZX999',MESSAGE='intentional full rollback';
 EXCEPTION WHEN SQLSTATE 'ZX999' THEN IF NOT passed THEN RAISE;END IF;
 END;
 IF to_regnamespace('m004_balance_qa') IS NOT NULL THEN RAISE EXCEPTION 'cleanup failed';END IF;
 PERFORM set_config('m004balance.results',jsonb_build_object('passed',cardinality(checks),'checks',checks,'schema_removed',true)::text,true);
END $qa$;
SELECT current_setting('m004balance.results')::jsonb AS result;