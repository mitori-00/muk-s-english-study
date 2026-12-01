-- ============================================================================
-- MAISON 365 — 호텔 바 · 세일즈 영어 학습 PWA
-- Supabase (무료 버전) PostgreSQL 스키마 및 RLS 정책
-- Supabase Dashboard > SQL Editor에 전체 복사 후 Run 클릭
-- ============================================================================

create extension if not exists "pgcrypto";

-- 1. 사용자 프로필 (비밀번호 없이 이메일 기반 식별)
create table if not exists public.user_profiles (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  selected_themes text[] not null default array[
    '세일즈 · 협상 & 클라이언트 영업',
    '호텔 · 호스피탈리티 & VIP 응대',
    '마케팅 · 브랜딩 & 오피스 실무',
    '럭셔리 F&B · 테이스팅 & 스토리텔링 (고급)',
    '바 스몰톡 · 라이프스타일 & 원어민 구동사'
  ],
  target_date date not null default '2026-12-01',
  end_date date not null default '2027-02-28',
  goal_period text not null default 'daily' check (goal_period in ('daily', 'weekly', 'monthly')),
  goal_word_count integer not null default 12,
  goal_sentence_count integer not null default 3,
  tts_accent text not null default 'en-US' check (tts_accent in ('en-US', 'en-GB')),
  tts_rate numeric(3, 2) not null default 1.00,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. 기기 기반 30일 자동 로그인 세션 (UUID device_token)
create table if not exists public.device_sessions (
  device_token uuid primary key,
  user_id uuid not null references public.user_profiles(id) on delete cascade,
  user_agent text,
  expires_at timestamptz not null default (now() + interval '30 days'),
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists idx_device_sessions_user_id on public.device_sessions(user_id);
create index if not exists idx_device_sessions_expires_at on public.device_sessions(expires_at);

-- 3. 학습 항목별 암기 상태 (단어/예문/슬랭)
create table if not exists public.study_progress (
  user_id uuid not null references public.user_profiles(id) on delete cascade,
  item_id text not null,
  status text not null default 'unstudied' check (status in ('unstudied', 'learning', 'mastered', 'review')),
  updated_at timestamptz not null default now(),
  primary key (user_id, item_id)
);

-- 4. 365일 일자별 완료 상태 및 메모
create table if not exists public.day_progress (
  user_id uuid not null references public.user_profiles(id) on delete cascade,
  day_number integer not null check (day_number between 1 and 365),
  status text not null default 'pending' check (status in ('pending', 'completed', 'needs_makeup')),
  memo text default '',
  updated_at timestamptz not null default now(),
  primary key (user_id, day_number)
);

-- 5. 52주 일요일 주간 테스트 기록
create table if not exists public.weekly_test_records (
  user_id uuid not null references public.user_profiles(id) on delete cascade,
  week text not null,
  word_direction text not null default 'en_to_ko' check (word_direction in ('en_to_ko', 'ko_to_en')),
  answers jsonb not null default '[]'::jsonb,
  score_percent integer not null default 0,
  completed_at timestamptz,
  monday_completed boolean not null default false,
  weekly_note text default '',
  updated_at timestamptz not null default now(),
  primary key (user_id, week)
);

-- 6. 월요일 내 문장 3줄 영작 노트
create table if not exists public.monday_outputs (
  user_id uuid not null references public.user_profiles(id) on delete cascade,
  week text not null,
  line_no integer not null check (line_no between 1 and 3),
  used_words text default '',
  english_sentence text default '',
  korean_meaning text default '',
  completed boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, week, line_no)
);

-- 7. 사용자 추가 커스텀 학습 항목 (2~12개월차 확장용)
create table if not exists public.custom_study_items (
  id text primary key,
  user_id uuid not null references public.user_profiles(id) on delete cascade,
  item_data jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_custom_study_items_user_id on public.custom_study_items(user_id);

-- ============================================================================
-- Row Level Security (RLS)
-- 비밀번호 없는 개인용 이메일+기기토큰 기반 접근을 위해 anon 클라이언트 허용 정책 적용
-- ============================================================================
alter table public.user_profiles enable row level security;
alter table public.device_sessions enable row level security;
alter table public.study_progress enable row level security;
alter table public.day_progress enable row level security;
alter table public.weekly_test_records enable row level security;
alter table public.monday_outputs enable row level security;
alter table public.custom_study_items enable row level security;

drop policy if exists "allow_all_user_profiles" on public.user_profiles;
create policy "allow_all_user_profiles" on public.user_profiles for all to anon, authenticated using (true) with check (true);

drop policy if exists "allow_all_device_sessions" on public.device_sessions;
create policy "allow_all_device_sessions" on public.device_sessions for all to anon, authenticated using (true) with check (true);

drop policy if exists "allow_all_study_progress" on public.study_progress;
create policy "allow_all_study_progress" on public.study_progress for all to anon, authenticated using (true) with check (true);

drop policy if exists "allow_all_day_progress" on public.day_progress;
create policy "allow_all_day_progress" on public.day_progress for all to anon, authenticated using (true) with check (true);

drop policy if exists "allow_all_weekly_test_records" on public.weekly_test_records;
create policy "allow_all_weekly_test_records" on public.weekly_test_records for all to anon, authenticated using (true) with check (true);

drop policy if exists "allow_all_monday_outputs" on public.monday_outputs;
create policy "allow_all_monday_outputs" on public.monday_outputs for all to anon, authenticated using (true) with check (true);

drop policy if exists "allow_all_custom_study_items" on public.custom_study_items;
create policy "allow_all_custom_study_items" on public.custom_study_items for all to anon, authenticated using (true) with check (true);
