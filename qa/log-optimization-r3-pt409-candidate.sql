-- R3 candidate only; not applied to production. Requires separate approval.
BEGIN;
DO $guard$
BEGIN
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure('mmh_admin.update_feedback(uuid,text,text,integer)')) IS DISTINCT FROM 'ceca118a96785e5cbd8cd52821f1f3a2' THEN RAISE EXCEPTION 'R3 baseline mismatch'; END IF;
END
$guard$;
CREATE OR REPLACE FUNCTION mmh_admin.update_feedback(p_id uuid, p_status text, p_reply text, p_revision integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  old_row mmh_admin.feedback;
  new_reply text := trim(coalesce(p_reply,''));
  notify_body text;
  notify_title text;
  is_support boolean := false;
  payload jsonb;
  messages jsonb;
  last_message jsonb;
  support_text text;
  support_files jsonb;
  support_file_count integer := 0;
  support_has_image boolean := false;
begin
  if not mmh_admin.is_admin() then
    raise insufficient_privilege using message='Administrator access required';
  end if;
  if p_status is null or p_status not in ('new','working','resolved')
     or p_reply is null or length(new_reply)>4000 or p_revision is null then
    raise exception 'Invalid update';
  end if;

  select * into old_row from mmh_admin.feedback where id=p_id;
  if not found or old_row.revision<>p_revision then
    raise exception using errcode='PT409',message='Feedback changed; refresh and retry';
  end if;

  is_support := left(old_row.title,9)='[SUPPORT]';

  update mmh_admin.feedback
     set status=p_status, reply=new_reply, updated_at=now(), revision=revision+1
   where id=p_id and revision=p_revision;
  if not found then
    raise exception using errcode='PT409',message='Feedback changed; refresh and retry';
  end if;

  if old_row.status is distinct from p_status or old_row.reply is distinct from new_reply then
    if is_support then
      notify_title := 'Customer support reply';
      support_text := '';
      support_files := '[]'::jsonb;

      if left(new_reply,10)='[MMHCHAT1]' then
        begin
          payload := substring(new_reply from 11)::jsonb;
          messages := coalesce(payload->'messages','[]'::jsonb);
          if jsonb_typeof(messages)='array' and jsonb_array_length(messages)>0 then
            last_message := messages->(jsonb_array_length(messages)-1);
            support_text := trim(coalesce(last_message->>'text',''));
            support_files := coalesce(last_message->'files','[]'::jsonb);
          end if;
        exception when others then
          support_text := '';
          support_files := '[]'::jsonb;
        end;
      elsif new_reply<>'' then
        support_text := new_reply;
      end if;

      if jsonb_typeof(support_files)='array' then
        support_file_count := jsonb_array_length(support_files);
        select exists(
          select 1
          from jsonb_array_elements(support_files) f
          where lower(coalesce(f->>'kind',''))='image'
             or lower(coalesce(f->>'type','')) like 'image/%'
        ) into support_has_image;
      end if;

      if support_text<>'' then
        notify_body := support_text;
      elsif support_file_count>0 and support_has_image then
        notify_body := 'Support agent sent you a photo.';
      elsif support_file_count>0 then
        notify_body := 'Support agent sent you a file.';
      else
        notify_body :=
          case p_status
            when 'new' then 'Your support request is pending.'
            when 'working' then 'Your support request is being handled.'
            when 'resolved' then 'Your support request was resolved.'
            else 'Your support conversation was updated.'
          end;
      end if;
    else
      notify_title := 'Feedback update · '||left(old_row.title,80);
      notify_body :=
        case p_status
          when 'new' then 'Status: Pending'
          when 'working' then 'Status: In progress'
          when 'resolved' then 'Status: Resolved'
          else 'Status updated'
        end
        || case when new_reply<>'' then E'\n\nAdministrator reply:\n'||new_reply else '' end;
    end if;

    insert into mmh_admin.notices(recipient,title,body)
    values(old_row.user_id,notify_title,notify_body);
  end if;
end
$function$;
COMMIT;
