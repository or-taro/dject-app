-- Dject 공동 집필: 계정(구글 로그인)·작품 참여자·초대 링크·GPT 작업 열쇠
-- 기존 표와 public.dject_dispatch는 바꾸지 않는다. 새 표·새 함수만 추가한다.

create table if not exists public.dject_profiles(
  user_id uuid primary key references auth.users(id) on delete cascade,
  workspace_id uuid not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.dject_members(
  novel_id uuid not null references public.dject_novels(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','writer')),
  created_at timestamptz not null default now(),
  primary key (novel_id, user_id)
);
create index if not exists dject_members_user_idx on public.dject_members(user_id);

create table if not exists public.dject_invites(
  token_hash text primary key check (length(token_hash) = 64),
  novel_id uuid not null references public.dject_novels(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  uses integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.dject_task_keys(
  key_hash text primary key check (length(key_hash) = 64),
  novel_id uuid not null references public.dject_novels(id) on delete cascade,
  job_id uuid references public.dject_gpt_jobs(id) on delete cascade,
  data_key text,
  created_by uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now(),
  check ((job_id is null) <> (data_key is null))
);

-- 전체 관리자(주인님): 모든 작가의 모든 작품을 볼 수 있다
create table if not exists public.dject_admins(
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.dject_admins enable row level security;
revoke all on public.dject_admins from anon, authenticated;

alter table public.dject_profiles enable row level security;
alter table public.dject_members enable row level security;
alter table public.dject_invites enable row level security;
alter table public.dject_task_keys enable row level security;
revoke all on public.dject_profiles, public.dject_members, public.dject_invites, public.dject_task_keys from anon, authenticated;

-- 로그인한 사용자 요청 (서버 함수 dject-app에서만 호출)
create or replace function public.dject_app(p_user uuid, p_op text, p_data jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
set search_path to ''
as $fn$
declare
  ws uuid; nid uuid; cid uuid; my_role text; res jsonb;
  n public.dject_novels; c public.dject_chapters; j public.dject_gpt_jobs; r public.dject_gpt_responses;
  inv public.dject_invites;
  data_keys constant text[] := array['ai_concept_suggestion','platform_analysis','platform_comparison','ai_revision_suggestion','latest_chapter_review','debut_package','prelaunch_check','latest_result_proofread'];
begin
  if p_user is null then raise exception 'unauthorized' using errcode = '28000'; end if;
  insert into public.dject_profiles(user_id, workspace_id) values (p_user, p_user) on conflict (user_id) do nothing;
  select workspace_id into ws from public.dject_profiles where user_id = p_user;

  if p_op = 'me' then
    return jsonb_build_object('user_id', p_user, 'admin', exists (select 1 from public.dject_admins where user_id = p_user));

  elsif p_op = 'novels.list' then
    if exists (select 1 from public.dject_admins where user_id = p_user) then
      return coalesce((
        select jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title, 'version', x.version, 'updated_at', x.updated_at,
                 'role', coalesce((select m.role from public.dject_members m where m.novel_id = x.id and m.user_id = p_user), 'admin'),
                 'members', (select count(*) from public.dject_members m2 where m2.novel_id = x.id),
                 'owner_name', (select coalesce(u.raw_user_meta_data->>'full_name', split_part(u.email, '@', 1))
                                from public.dject_members m3 join auth.users u on u.id = m3.user_id
                                where m3.novel_id = x.id and m3.role = 'owner' limit 1))
               order by x.updated_at desc)
        from public.dject_novels x), '[]'::jsonb);
    end if;
    return coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title, 'version', x.version, 'updated_at', x.updated_at,
               'role', m.role, 'members', (select count(*) from public.dject_members m2 where m2.novel_id = x.id))
             order by x.updated_at desc)
      from public.dject_members m join public.dject_novels x on x.id = m.novel_id
      where m.user_id = p_user), '[]'::jsonb);

  elsif p_op = 'novels.create' then
    res := public.dject_dispatch(ws, 'novels.create', p_data);
    insert into public.dject_members(novel_id, user_id, role) values ((res->'novel'->>'id')::uuid, p_user, 'owner');
    return res;

  elsif p_op = 'invites.accept' then
    select * into inv from public.dject_invites where token_hash = p_data->>'token_hash';
    if not found or inv.revoked_at is not null or inv.expires_at < now() then
      raise exception 'invite_invalid' using errcode = 'P0002';
    end if;
    insert into public.dject_members(novel_id, user_id, role) values (inv.novel_id, p_user, 'writer') on conflict do nothing;
    update public.dject_invites set uses = uses + 1 where token_hash = inv.token_hash;
    return jsonb_build_object('novel_id', inv.novel_id);
  end if;

  -- 대상 작품 찾기
  if p_op in ('novels.get','novels.save','novels.delete','chapters.create') then
    nid := (p_data->>'id')::uuid;
  elsif p_op in ('invites.create','invites.revoke_all','members.list','members.remove','members.leave','keys.issue') then
    nid := (p_data->>'novel_id')::uuid;
  elsif p_op in ('chapters.get','chapters.save','jobs.create') then
    cid := (p_data->>'id')::uuid;
    select novel_id into nid from public.dject_chapters where id = cid;
  elsif p_op = 'jobs.current' then
    if p_data ? 'chapter_id' and nullif(p_data->>'chapter_id','') is not null then
      cid := (p_data->>'chapter_id')::uuid;
      select novel_id into nid from public.dject_chapters where id = cid;
    else
      nid := (p_data->>'novel_id')::uuid;
    end if;
  elsif p_op in ('jobs.get','results.apply','results.apply_edited','results.discard') then
    select * into j from public.dject_gpt_jobs where id = (p_data->>'id')::uuid;
    select novel_id into nid from public.dject_chapters where id = j.chapter_id;
  else
    raise exception 'invalid_operation' using errcode = '22023';
  end if;

  if nid is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  select role into my_role from public.dject_members where novel_id = nid and user_id = p_user;
  if my_role is null and exists (select 1 from public.dject_admins where user_id = p_user) then my_role := 'admin'; end if;
  if my_role is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into n from public.dject_novels where id = nid;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;

  if p_op = 'novels.get' then
    res := public.dject_dispatch(n.owner_id, 'novels.get', p_data);
    return res || jsonb_build_object('my_role', my_role,
      'member_count', (select count(*) from public.dject_members where novel_id = nid));

  elsif p_op = 'novels.delete' then
    if my_role <> 'owner' then raise exception 'forbidden' using errcode = '42501'; end if;
    return public.dject_dispatch(n.owner_id, 'novels.delete', p_data);

  elsif p_op in ('novels.save','chapters.create','chapters.get','chapters.save','jobs.get','results.apply','results.apply_edited','results.discard') then
    return public.dject_dispatch(n.owner_id, p_op, p_data);

  elsif p_op = 'jobs.create' then
    -- 같은 회차의 이전 요청만 교체한다 (공동 작가가 다른 회차를 동시에 요청해도 서로 취소되지 않게)
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('dject:' || n.owner_id::text, 0));
    select * into c from public.dject_chapters where id = cid;
    update public.dject_gpt_jobs set status = 'superseded'
      where chapter_id = c.id and status in ('pending','ready','conflict');
    insert into public.dject_gpt_jobs(owner_id, chapter_id, base_version, snapshot)
      values (n.owner_id, c.id, c.version, jsonb_build_object('novel', to_jsonb(n), 'chapter', to_jsonb(c)))
      returning * into j;
    insert into public.dject_settings(owner_id, current_job_id) values (n.owner_id, j.id)
      on conflict (owner_id) do update set current_job_id = excluded.current_job_id;
    return to_jsonb(j);

  elsif p_op = 'jobs.current' then
    if cid is not null then
      select * into j from public.dject_gpt_jobs where chapter_id = cid order by created_at desc limit 1;
    else
      select g.* into j from public.dject_gpt_jobs g join public.dject_chapters x on x.id = g.chapter_id
        where x.novel_id = nid order by g.created_at desc limit 1;
    end if;
    if j.id is null then return 'null'::jsonb; end if;
    select * into r from public.dject_gpt_responses where job_id = j.id;
    return jsonb_build_object('job', to_jsonb(j), 'response', case when r.id is null then 'null'::jsonb else to_jsonb(r) end);

  elsif p_op = 'members.list' then
    return coalesce((
      select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'role', m.role, 'me', m.user_id = p_user,
               'name', coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', split_part(u.email, '@', 1)),
               'email', u.email) order by (m.role = 'owner') desc, m.created_at)
      from public.dject_members m join auth.users u on u.id = m.user_id where m.novel_id = nid), '[]'::jsonb);

  elsif p_op = 'members.remove' then
    if my_role <> 'owner' then raise exception 'forbidden' using errcode = '42501'; end if;
    delete from public.dject_members where novel_id = nid and user_id = (p_data->>'user_id')::uuid and role = 'writer';
    return jsonb_build_object('removed', found);

  elsif p_op = 'members.leave' then
    if my_role <> 'writer' then raise exception 'owner_cannot_leave' using errcode = '42501'; end if;
    delete from public.dject_members where novel_id = nid and user_id = p_user;
    return jsonb_build_object('left', true);

  elsif p_op = 'invites.create' then
    if my_role <> 'owner' then raise exception 'forbidden' using errcode = '42501'; end if;
    if length(coalesce(p_data->>'token_hash','')) <> 64 then raise exception 'invalid_token' using errcode = '22023'; end if;
    insert into public.dject_invites(token_hash, novel_id, created_by, expires_at)
      values (p_data->>'token_hash', nid, p_user, now() + interval '7 days');
    return jsonb_build_object('expires_at', now() + interval '7 days');

  elsif p_op = 'invites.revoke_all' then
    if my_role <> 'owner' then raise exception 'forbidden' using errcode = '42501'; end if;
    update public.dject_invites set revoked_at = now() where novel_id = nid and revoked_at is null;
    return jsonb_build_object('revoked', true);

  elsif p_op = 'keys.issue' then
    if length(coalesce(p_data->>'key_hash','')) <> 64 then raise exception 'invalid_token' using errcode = '22023'; end if;
    if nullif(p_data->>'job_id','') is not null then
      select g.* into j from public.dject_gpt_jobs g join public.dject_chapters x on x.id = g.chapter_id
        where g.id = (p_data->>'job_id')::uuid and x.novel_id = nid;
      if j.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
      if j.status <> 'pending' then raise exception 'job_not_pending' using errcode = '40001'; end if;
      insert into public.dject_task_keys(key_hash, novel_id, job_id, created_by, expires_at)
        values (p_data->>'key_hash', nid, j.id, p_user, now() + interval '24 hours');
    else
      if not (p_data->>'data_key' = any(data_keys)) then raise exception 'invalid_data_key' using errcode = '22023'; end if;
      insert into public.dject_task_keys(key_hash, novel_id, data_key, created_by, expires_at)
        values (p_data->>'key_hash', nid, p_data->>'data_key', p_user, now() + interval '24 hours');
    end if;
    return jsonb_build_object('expires_at', now() + interval '24 hours');
  end if;

  raise exception 'invalid_operation' using errcode = '22023';
end
$fn$;

-- 작업 열쇠로 들어오는 GPT 요청 (서버 함수 dject-job에서만 호출)
create or replace function public.dject_task(p_key_hash text, p_op text, p_data jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
set search_path to ''
as $fn$
declare
  k public.dject_task_keys; n public.dject_novels; j public.dject_gpt_jobs; c public.dject_chapters; prev public.dject_chapters;
  res jsonb; d jsonb; num integer; off integer; v integer;
  ai_keys constant text[] := array['ai_concept_suggestion','platform_analysis','platform_comparison','ai_revision_suggestion','latest_chapter_review','debut_package','prelaunch_check','latest_result_proofread'];
begin
  select * into k from public.dject_task_keys where key_hash = p_key_hash;
  if not found or k.expires_at < now() then raise exception 'invalid_or_expired_key' using errcode = '28000'; end if;
  select * into n from public.dject_novels where id = k.novel_id;
  if not found then raise exception 'invalid_or_expired_key' using errcode = '28000'; end if;

  if p_op = 'task.get' then
    d := n.data;
    if k.job_id is not null then d := d - ai_keys; end if;
    res := jsonb_build_object(
      'kind', case when k.job_id is not null then 'write' else 'data' end,
      'already_saved', k.used_at is not null,
      'expires_at', k.expires_at,
      'novel', jsonb_build_object('title', n.title, 'data', d),
      'chapters', coalesce((select jsonb_agg(jsonb_build_object('number', x.number, 'title', x.title, 'goal', x.goal,
                    'summary', x.summary, 'status', x.status, 'chars', char_length(x.body)) order by x.number)
                  from public.dject_chapters x where x.novel_id = n.id), '[]'::jsonb));
    if k.job_id is not null then
      select * into j from public.dject_gpt_jobs where id = k.job_id;
      select * into c from public.dject_chapters where id = j.chapter_id;
      select * into prev from public.dject_chapters where novel_id = n.id and number = c.number - 1;
      res := res || jsonb_build_object('job', jsonb_build_object(
        'status', j.status,
        'chapter_number', c.number,
        'chapter_title', j.snapshot->'chapter'->>'title',
        'chapter_goal', j.snapshot->'chapter'->>'goal',
        'previous_chapter_tail', case when prev.id is null then '' else right(prev.body, 4000) end));
    else
      res := res || jsonb_build_object('save_key', k.data_key);
    end if;
    return res;

  elsif p_op = 'chapter.get' then
    num := (p_data->>'number')::integer;
    off := greatest(coalesce((p_data->>'offset')::integer, 0), 0);
    select * into c from public.dject_chapters where novel_id = n.id and number = num;
    if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
    return jsonb_build_object('number', c.number, 'title', c.title, 'goal', c.goal, 'summary', c.summary,
      'total_chars', char_length(c.body), 'offset', off, 'body', substr(c.body, off + 1, 30000),
      'next_offset', case when char_length(c.body) > off + 30000 then off + 30000 else null end);

  elsif p_op = 'result.save' then
    if k.job_id is null then raise exception 'wrong_key_kind' using errcode = '22023'; end if;
    res := public.dject_dispatch(n.owner_id, 'results.save',
      jsonb_build_object('id', k.job_id, 'title', coalesce(p_data->>'title', ''), 'body', p_data->>'body'));
    update public.dject_task_keys set used_at = coalesce(used_at, now()) where key_hash = k.key_hash;
    return jsonb_build_object('saved', true, 'duplicate', coalesce((res->>'duplicate')::boolean, false),
      'status', res->'job'->>'status', 'chars', char_length(res->'response'->>'body'));

  elsif p_op = 'data.save' then
    if k.data_key is null then raise exception 'wrong_key_kind' using errcode = '22023'; end if;
    if k.used_at is not null then raise exception 'key_already_used' using errcode = '40001'; end if;
    if jsonb_typeof(p_data->'value') is distinct from 'object' then raise exception 'value_must_be_object' using errcode = '22023'; end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('dject:' || n.owner_id::text, 0));
    update public.dject_novels set data = jsonb_set(data, array[k.data_key], p_data->'value', true),
      version = version + 1, updated_at = now() where id = n.id returning version into v;
    update public.dject_task_keys set used_at = now() where key_hash = k.key_hash;
    return jsonb_build_object('saved', true, 'save_key', k.data_key, 'version', v);
  end if;

  raise exception 'invalid_operation' using errcode = '22023';
end
$fn$;

revoke all on function public.dject_app(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.dject_task(text, text, jsonb) from public, anon, authenticated;
