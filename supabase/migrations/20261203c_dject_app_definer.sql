-- 이름·이메일 표시를 위해 auth.users를 읽어야 해서 함수 소유자 권한으로 실행한다.
-- 실행 권한은 service_role(서버 함수)에만 있다.
alter function public.dject_app(uuid, text, jsonb) security definer;
revoke all on function public.dject_app(uuid, text, jsonb) from public, anon, authenticated;
