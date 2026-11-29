# MAISON 365 — 호텔 바 · 세일즈&마케팅 365일 영어 학습 PWA

아이폰(iOS Safari / Chrome) 모바일 퍼스트 환경에 맞춰 설계된 365일 실무 영어 학습 웹 애플리케이션입니다.

## 주요 기능
- **화이트 기반 럭셔리 호텔 3포인트 컬러 UI**: 순백 배경(`#FFFFFF`) + Deep Navy(`#1B2A4A`) · Champagne Gold(`#B8965A`) · Bordeaux Rose(`#9E3B4F`)
- **비밀번호 없는 이메일 로그인 + 30일 기기 자동 기억**: UUID 기반 `device_token`을 브라우저(`localStorage` + 30일 쿠키)와 Supabase `device_sessions` 테이블에 이중 저장해 30일간 자동 로그인 유지 및 재방문 시 자동 연장
- **5탭 모바일 학습 루틴**:
  1. **홈**: 내 목표 대시보드(목표일·주기별 목표·테마·이메일), 오늘의 진도율, 설정 맞춤 바로 공부, 4주 전 장기 복습 알림, 365일 스케줄
  2. **학습**: Day별 단어·예문·슬랭 리스트/플래시카드(가리기) 모드, 원어민 TTS 음성(US/UK, 0.8x/1.0x), 원터치 암기 상태 변경, 신규 항목 직접 추가
  3. **테스트**: 일요일 3파트 하이브리드 시험(단어 영↔한 + 예문 빈칸 + 슬랭 상황), 자동 채점·저장, `X` 오답 월요일 자동 연동
  4. **오답·영작**: 일요일 오답 2차 재시험, 오답 칩 원터치 삽입 3줄 영작 노트, 누적 `재암기` 장기 복습 및 밀린 진도 버퍼
  5. **슬랭**: 42자 기준 1개 집중/2개 배정 자동 슬랭 룰렛 + 안전 태그 필터 뱅크
- **설정 모달**: 테마, 목표일, 주기별(일/주/월) 목표 개수, 이메일 변경, 음성 설정, JSON 백업/복원

---

## 1. Supabase 무료 버전 DB 설정
1. [Supabase](https://supabase.com)에서 새 프로젝트(Free Tier)를 생성합니다.
2. 좌측 메뉴 **SQL Editor**로 이동해 [`supabase/schema.sql`](./supabase/schema.sql) 파일 전체 내용을 붙여넣고 **Run**을 실행합니다.
3. **Project Settings → API**에서 아래 두 값을 확인합니다.
   - `Project URL` → `VITE_SUPABASE_URL`
   - `anon public key` → `VITE_SUPABASE_ANON_KEY`

> 참고: 환경변수를 아직 연결하지 않은 상태에서도 브라우저 `localStorage` 기반으로 모든 기능을 바로 테스트할 수 있습니다.

---

## 2. 로컬 실행 (Node.js 설치 환경)
```bash
cp .env.example .env.local
# .env.local 파일에 Supabase URL과 ANON KEY 입력

npm install
npm run dev
```

---

## 3. Git 연동 및 배포 (Vercel / Netlify)
```bash
git add .
git commit -m "Initial commit: MAISON 365 mobile PWA"
git branch -M main
git remote add origin <YOUR_GITHUB_REPO_URL>
git push -u origin main
```
1. [Vercel](https://vercel.com) 또는 [Netlify](https://www.netlify.com)에서 GitHub 저장소를 연결합니다.
2. 환경변수(Environment Variables)에 `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`를 추가하고 배포합니다.
3. 배포된 URL을 아이폰 Safari에서 열어 **공유 버튼 → 홈 화면에 추가**를 누르면 앱처럼 바로 실행할 수 있습니다.
