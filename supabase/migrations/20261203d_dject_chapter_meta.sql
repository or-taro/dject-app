-- 회차 담당자(dject_chapter_meta)와 회차 상태(chapters.status: 담당·최근 집필 요청·누가 요청했는지)
-- 적용은 Supabase 마이그레이션 dject_chapter_meta, dject_chapter_status_alias로 했다(함수 본문 부분 교체).
create table if not exists public.dject_chapter_meta(
  chapter_id uuid primary key references public.dject_chapters(id) on delete cascade,
  assignee uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.dject_chapter_meta enable row level security;
revoke all on public.dject_chapter_meta from anon, authenticated;
-- dject_app에 추가된 op: chapters.status {novel_id}, chapters.assign {id: chapter_id, assignee: user_id|''}
