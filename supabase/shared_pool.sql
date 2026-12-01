-- ============================================================================
-- MAISON 365 — 공용 테마·주차 AI 캐시 테이블 (Shared Curriculum Pool)
-- Supabase Dashboard > SQL Editor에 붙여넣고 Run 클릭
-- ============================================================================

create table if not exists public.shared_curriculum_pool (
  pool_key text primary key, -- 예: 'W02::마케팅 · 브랜딩 & 오피스 실무'
  week_code text not null,
  theme text not null,
  items jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_shared_pool_week_theme
  on public.shared_curriculum_pool(week_code, theme);

alter table public.shared_curriculum_pool enable row level security;

drop policy if exists "allow_read_shared_pool" on public.shared_curriculum_pool;
create policy "allow_read_shared_pool"
  on public.shared_curriculum_pool
  for select
  to anon, authenticated
  using (true);
