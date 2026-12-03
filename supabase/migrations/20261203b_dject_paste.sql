-- 붙여넣기 저장: GPT에 저장 도구가 없어도, 작가가 ChatGPT 결과를 디젝트에 붙여 넣어 저장한다.
-- results.save(집필 결과 → '새 글 확인')와 data.set(분석 결과 → 작품 data의 허용된 키 하나)을 참여자에게 연다.
do $m$
declare d text;
begin
  d := pg_get_functiondef('public.dject_app(uuid,text,jsonb)'::regprocedure);
  d := replace(d, $a$elsif p_op in ('jobs.get','results.apply','results.apply_edited','results.discard') then$a$,
                  $b$elsif p_op in ('jobs.get','results.save','results.apply','results.apply_edited','results.discard') then$b$);
  d := replace(d, $a$elsif p_op in ('novels.save','chapters.create','chapters.get','chapters.save','jobs.get','results.apply','results.apply_edited','results.discard') then$a$,
                  $b$elsif p_op in ('novels.save','chapters.create','chapters.get','chapters.save','jobs.get','results.save','results.apply','results.apply_edited','results.discard') then$b$);
  d := replace(d, $a$elsif p_op in ('invites.create','invites.revoke_all','members.list','members.remove','members.leave','keys.issue') then$a$,
                  $b$elsif p_op in ('invites.create','invites.revoke_all','members.list','members.remove','members.leave','keys.issue','data.set') then$b$);
  d := replace(d, $a$  elsif p_op = 'keys.issue' then$a$,
                  $b$  elsif p_op = 'data.set' then
    if not (p_data->>'data_key' = any(data_keys)) then raise exception 'invalid_data_key' using errcode = '22023'; end if;
    if jsonb_typeof(p_data->'value') is distinct from 'object' then raise exception 'value_must_be_object' using errcode = '22023'; end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('dject:' || n.owner_id::text, 0));
    update public.dject_novels set data = jsonb_set(data, array[p_data->>'data_key'], p_data->'value', true),
      version = version + 1, updated_at = now() where id = nid returning * into n;
    return to_jsonb(n);

  elsif p_op = 'keys.issue' then$b$);
  if position('data.set' in d) = 0 or position($c$'jobs.get','results.save','results.apply'$c$ in d) = 0 then raise exception 'patch_failed'; end if;
  execute d;
end
$m$;
