-- R55 REVIEW CANDIDATE ONLY. Not a migration; not installed.
-- Preserve R50 functions and the existing session_access_ok() gate.
-- Install in Auth-Staging only after approval, first inside a rollback test.
BEGIN;
CREATE FUNCTION mmh_r36_devices.list_own_sessions_with_ip_r55()
RETURNS TABLE(current_device boolean,device_os text,browser text,signed_in_at timestamptz,last_refresh_at timestamptz,session_ip text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF NOT COALESCE(mmh_m004_r3_security.session_access_ok(),false) THEN
    RAISE EXCEPTION 'session_not_authorized' USING errcode='42501';
  END IF;
  RETURN QUERY
  SELECT s.id::text=auth.jwt()->>'session_id',
    CASE
      WHEN s.user_agent ILIKE '%iphone%' THEN 'iPhone'
      WHEN s.user_agent ILIKE '%ipad%' THEN 'iPad'
      WHEN s.user_agent ILIKE '%android%' THEN 'Android'
      WHEN s.user_agent ILIKE '%windows%' THEN 'Windows'
      WHEN s.user_agent ILIKE '%macintosh%' OR s.user_agent ILIKE '%mac os%' THEN 'macOS'
      WHEN s.user_agent ILIKE '%linux%' THEN 'Linux'
      ELSE 'Unknown' END,
    CASE
      WHEN s.user_agent ILIKE '%edg/%' OR s.user_agent ILIKE '%edga/%' OR s.user_agent ILIKE '%edgios/%' THEN 'Edge'
      WHEN s.user_agent ILIKE '%opr/%' OR s.user_agent ILIKE '%opera%' THEN 'Opera'
      WHEN s.user_agent ILIKE '%samsungbrowser/%' THEN 'Samsung Internet'
      WHEN s.user_agent ILIKE '%firefox/%' OR s.user_agent ILIKE '%fxios/%' THEN 'Firefox'
      WHEN s.user_agent ILIKE '%chrome/%' OR s.user_agent ILIKE '%crios/%' THEN 'Chrome'
      WHEN s.user_agent ILIKE '%safari/%' THEN 'Safari'
      ELSE 'Unknown' END,
    s.created_at,s.refreshed_at AT TIME ZONE 'UTC',
    pg_catalog.host(s.ip)
  FROM auth.sessions s
  WHERE s.user_id=auth.uid()
    AND (s.not_after IS NULL OR s.not_after>pg_catalog.now())
  ORDER BY (s.id::text=auth.jwt()->>'session_id') DESC,
    COALESCE(s.refreshed_at AT TIME ZONE 'UTC',s.created_at) DESC,s.id;
END;
$function$;
REVOKE ALL ON FUNCTION mmh_r36_devices.list_own_sessions_with_ip_r55() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION mmh_r36_devices.list_own_sessions_with_ip_r55() TO authenticated;
CREATE FUNCTION public.mmh_r55_list_login_devices()
RETURNS TABLE(current_device boolean,device_os text,browser text,signed_in_at timestamptz,last_refresh_at timestamptz,session_ip text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO ''
AS $function$
  SELECT * FROM mmh_r36_devices.list_own_sessions_with_ip_r55();
$function$;
REVOKE ALL ON FUNCTION public.mmh_r55_list_login_devices() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.mmh_r55_list_login_devices() TO authenticated;
-- Fail closed if invoked as a standalone review script.
ROLLBACK;
