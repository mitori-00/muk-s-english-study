(function () {
  'use strict';

  const DEVICE_TOKEN_KEY = 'maison365_device_token';
  const LOCAL_BUNDLE_KEY = 'maison365_local_bundle_v1';
  const THIRTY_DAYS_SEC = 60 * 60 * 24 * 30;
  const THIRTY_DAYS_MS = THIRTY_DAYS_SEC * 1000;
  const WEEKDAYS_KO = ['일', '월', '화', '수', '목', '금', '토'];
  const THEMES = window.THEME_OPTIONS || [];

  // ---------------------------------------------------------------------------
  // Supabase Client Initialization
  // ---------------------------------------------------------------------------
  const cfg = window.APP_CONFIG || {};
  const cleanSupabaseUrl = (cfg.SUPABASE_URL || '')
    .trim()
    .replace(/\/rest\/v1\/?$/i, '')
    .replace(/\/+$/, '');
  const cleanSupabaseKey = (cfg.SUPABASE_ANON_KEY || '').trim();
  const isSupabaseConfigured = Boolean(
    cleanSupabaseUrl &&
      cleanSupabaseKey &&
      window.supabase &&
      typeof window.supabase.createClient === 'function'
  );
  const sb = isSupabaseConfigured
    ? window.supabase.createClient(cleanSupabaseUrl, cleanSupabaseKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
    : null;

  // ---------------------------------------------------------------------------
  // Utilities
  // ---------------------------------------------------------------------------
  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function uuid() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function readCookie(name) {
    const match = document.cookie
      .split('; ')
      .find((row) => row.startsWith(name + '='));
    return match ? decodeURIComponent(match.split('=')[1]) : null;
  }

  function writeCookie(name, value, maxAgeSec) {
    document.cookie = `${name}=${encodeURIComponent(value)}; max-age=${maxAgeSec}; path=/; SameSite=Lax`;
  }

  function getOrCreateDeviceToken() {
    let token = null;
    try {
      token = localStorage.getItem(DEVICE_TOKEN_KEY) || readCookie(DEVICE_TOKEN_KEY);
    } catch {
      token = readCookie(DEVICE_TOKEN_KEY);
    }
    if (!token) token = uuid();
    try {
      localStorage.setItem(DEVICE_TOKEN_KEY, token);
    } catch {}
    writeCookie(DEVICE_TOKEN_KEY, token, THIRTY_DAYS_SEC);
    return token;
  }

  function clearDeviceToken() {
    try {
      localStorage.removeItem(DEVICE_TOKEN_KEY);
    } catch {}
    writeCookie(DEVICE_TOKEN_KEY, '', 0);
  }

  function getNewExpiryISO() {
    return new Date(Date.now() + THIRTY_DAYS_MS).toISOString();
  }

  function parseISODate(dateStr) {
    const parts = (dateStr || '2026-12-01').split('-').map(Number);
    return new Date(parts[0] || 2026, (parts[1] || 1) - 1, parts[2] || 1);
  }

  function formatISODate(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function formatDisplayDate(dateStr) {
    const d = parseISODate(dateStr);
    return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')} (${WEEKDAYS_KO[d.getDay()]})`;
  }

  function getCurrentDayNumber(startDate) {
    const start = parseISODate(startDate);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const diff = Math.floor((today - start) / 86400000) + 1;
    return Math.min(365, Math.max(1, diff));
  }

  function getThemeForDay(day) {
    if (day === 365) {
      return { week: 'FINAL', role: 'final', theme: '연간 파이널 리뷰 (365일 총정리)' };
    }
    const weekNum = Math.floor((day - 1) / 7) + 1;
    const week = 'W' + String(weekNum).padStart(2, '0');
    const offset = (day - 1) % 7;
    if (offset === 0) return { week, role: 'study', theme: THEMES[0] };
    if (offset === 1) return { week, role: 'study', theme: THEMES[1] };
    if (offset === 2) return { week, role: 'study', theme: THEMES[2] };
    if (offset === 3) return { week, role: 'study', theme: THEMES[3] };
    if (offset === 4) {
      return {
        week,
        role: 'study',
        theme:
          weekNum % 2 === 1
            ? '바 스몰톡 · 라이프스타일 & 여행 (홀수주)'
            : '원어민 구동사 · 뉘앙스 (짝수주)',
      };
    }
    if (offset === 5) return { week, role: 'sunday_test', theme: `${week} 일요일 주간 테스트` };
    return { week, role: 'monday_review', theme: `${week} 월요일 오답 · 3줄 영작` };
  }

  function generate365Schedule(startDate, dayStatusMap) {
    const base = parseISODate(startDate);
    const arr = [];
    for (let day = 1; day <= 365; day++) {
      const dt = new Date(base);
      dt.setDate(base.getDate() + (day - 1));
      const meta = getThemeForDay(day);
      const saved = dayStatusMap[day];
      arr.push({
        day,
        date: formatISODate(dt),
        weekdayLabel: WEEKDAYS_KO[dt.getDay()],
        week: meta.week,
        role: meta.role,
        theme: meta.theme,
        status: saved ? saved.status : 'pending',
        memo: saved ? saved.memo : '',
      });
    }
    return arr;
  }

  function speakEnglish(text) {
    if (!('speechSynthesis' in window)) return;
    const p = state.bundle.profile || {};
    const accent = p.ttsAccent || 'en-US';
    const rate = p.ttsRate || 1.0;
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(String(text).replace(/_{2,}/g, 'blank'));
    u.lang = accent;
    u.rate = rate;
    const voices = synth.getVoices();
    const match =
      voices.find((v) => v.lang === accent && v.name.includes('Samantha')) ||
      voices.find((v) => v.lang === accent) ||
      voices.find((v) => v.lang.startsWith('en'));
    if (match) u.voice = match;
    synth.speak(u);
  }

  // ---------------------------------------------------------------------------
  // Local + Supabase Persistence
  // ---------------------------------------------------------------------------
  function emptyBundle() {
    return {
      profile: null,
      studyStatusMap: {},
      dayStatusMap: {},
      weeklyTests: {},
      mondayOutputs: {},
      customItems: [],
    };
  }

  function loadLocalBundle() {
    try {
      const raw = localStorage.getItem(LOCAL_BUNDLE_KEY);
      if (!raw) return emptyBundle();
      const parsed = JSON.parse(raw);
      if (parsed.profile && parsed.profile.sessionExpiresAt) {
        if (Date.now() > new Date(parsed.profile.sessionExpiresAt).getTime()) {
          return Object.assign(emptyBundle(), parsed, { profile: null });
        }
      }
      return Object.assign(emptyBundle(), parsed);
    } catch {
      return emptyBundle();
    }
  }

  function saveLocalBundle(bundle) {
    try {
      localStorage.setItem(LOCAL_BUNDLE_KEY, JSON.stringify(bundle));
    } catch {}
  }

  function mapDbProfile(row, expiresAt) {
    return {
      id: String(row.id),
      email: String(row.email),
      selectedThemes: Array.isArray(row.selected_themes) ? row.selected_themes : [...THEMES],
      targetDate: String(row.target_date || '2026-12-01'),
      goalPeriod: row.goal_period || 'daily',
      goalWordCount: Number(row.goal_word_count || 12),
      goalSentenceCount: Number(row.goal_sentence_count || 3),
      ttsAccent: row.tts_accent || 'en-US',
      ttsRate: Number(row.tts_rate || 1.0),
      sessionExpiresAt: expiresAt,
    };
  }

  async function fetchUserBundleFromDB(userId, profile) {
    if (!sb) return Object.assign(loadLocalBundle(), { profile });
    const [studyRes, dayRes, testRes, outRes, custRes] = await Promise.all([
      sb.from('study_progress').select('*').eq('user_id', userId),
      sb.from('day_progress').select('*').eq('user_id', userId),
      sb.from('weekly_test_records').select('*').eq('user_id', userId),
      sb.from('monday_outputs').select('*').eq('user_id', userId),
      sb.from('custom_study_items').select('*').eq('user_id', userId),
    ]);
    const studyStatusMap = {};
    (studyRes.data || []).forEach((r) => (studyStatusMap[r.item_id] = r.status));
    const dayStatusMap = {};
    (dayRes.data || []).forEach((r) => (dayStatusMap[r.day_number] = { status: r.status, memo: r.memo || '' }));
    const weeklyTests = {};
    (testRes.data || []).forEach((r) => {
      weeklyTests[r.week] = {
        week: r.week,
        wordDirection: r.word_direction || 'en_to_ko',
        answers: Array.isArray(r.answers) ? r.answers : [],
        scorePercent: Number(r.score_percent || 0),
        completedAt: r.completed_at,
        mondayCompleted: Boolean(r.monday_completed),
        weeklyNote: r.weekly_note || '',
      };
    });
    const mondayOutputs = {};
    (outRes.data || []).forEach((r) => {
      if (!mondayOutputs[r.week]) mondayOutputs[r.week] = [];
      mondayOutputs[r.week].push({
        id: `${r.week}-L${r.line_no}`,
        week: r.week,
        lineNo: r.line_no,
        usedWords: r.used_words || '',
        englishSentence: r.english_sentence || '',
        koreanMeaning: r.korean_meaning || '',
        completed: Boolean(r.completed),
      });
    });
    const customItems = (custRes.data || []).map((r) => r.item_data).filter(Boolean);
    const b = { profile, studyStatusMap, dayStatusMap, weeklyTests, mondayOutputs, customItems };
    saveLocalBundle(b);
    return b;
  }

  async function restoreAutoSession() {
    const local = loadLocalBundle();
    if (!sb) {
      if (local.profile) {
        getOrCreateDeviceToken();
        local.profile.sessionExpiresAt = getNewExpiryISO();
        saveLocalBundle(local);
      }
      return local;
    }
    let token = null;
    try {
      token = localStorage.getItem(DEVICE_TOKEN_KEY) || readCookie(DEVICE_TOKEN_KEY);
    } catch {
      token = readCookie(DEVICE_TOKEN_KEY);
    }
    if (!token) return local;
    try {
      const { data: sessionRow } = await sb
        .from('device_sessions')
        .select('device_token, user_id, expires_at')
        .eq('device_token', token)
        .maybeSingle();
      if (!sessionRow) return local;
      if (new Date(sessionRow.expires_at).getTime() < Date.now()) {
        await sb.from('device_sessions').delete().eq('device_token', token);
        return Object.assign(local, { profile: null });
      }
      const newExp = getNewExpiryISO();
      await sb
        .from('device_sessions')
        .update({ expires_at: newExp, last_seen_at: new Date().toISOString() })
        .eq('device_token', token);
      writeCookie(DEVICE_TOKEN_KEY, token, THIRTY_DAYS_SEC);
      const { data: pRow } = await sb
        .from('user_profiles')
        .select('*')
        .eq('id', sessionRow.user_id)
        .maybeSingle();
      if (!pRow) return local;
      return await fetchUserBundleFromDB(pRow.id, mapDbProfile(pRow, newExp));
    } catch {
      return local;
    }
  }

  async function loginWithEmail(params) {
    const email = params.email.trim().toLowerCase();
    const deviceToken = getOrCreateDeviceToken();
    const expiresAt = getNewExpiryISO();

    if (!sb) {
      const local = loadLocalBundle();
      const profile = {
        id: (local.profile && local.profile.id) || uuid(),
        email,
        selectedThemes: params.selectedThemes,
        targetDate: params.targetDate,
        goalPeriod: params.goalPeriod,
        goalWordCount: params.goalWordCount,
        goalSentenceCount: params.goalSentenceCount,
        ttsAccent: (local.profile && local.profile.ttsAccent) || 'en-US',
        ttsRate: (local.profile && local.profile.ttsRate) || 1.0,
        sessionExpiresAt: expiresAt,
      };
      const next = Object.assign(local, { profile });
      saveLocalBundle(next);
      return next;
    }

    const { data: existing } = await sb
      .from('user_profiles')
      .select('*')
      .eq('email', email)
      .maybeSingle();

    let pRow = existing;
    if (!pRow) {
      const { data: inserted, error } = await sb
        .from('user_profiles')
        .insert({
          email,
          selected_themes: params.selectedThemes,
          target_date: params.targetDate,
          goal_period: params.goalPeriod,
          goal_word_count: params.goalWordCount,
          goal_sentence_count: params.goalSentenceCount,
        })
        .select('*')
        .single();
      if (error) throw error;
      pRow = inserted;
    } else {
      const { data: updated } = await sb
        .from('user_profiles')
        .update({
          selected_themes: params.selectedThemes,
          target_date: params.targetDate,
          goal_period: params.goalPeriod,
          goal_word_count: params.goalWordCount,
          goal_sentence_count: params.goalSentenceCount,
          updated_at: new Date().toISOString(),
        })
        .eq('id', existing.id)
        .select('*')
        .single();
      if (updated) pRow = updated;
    }

    await sb.from('device_sessions').upsert({
      device_token: deviceToken,
      user_id: pRow.id,
      user_agent: navigator.userAgent || '',
      expires_at: expiresAt,
      last_seen_at: new Date().toISOString(),
    });

    return await fetchUserBundleFromDB(pRow.id, mapDbProfile(pRow, expiresAt));
  }

  async function syncProfile(p) {
    if (!sb) return;
    await sb
      .from('user_profiles')
      .update({
        email: p.email.trim().toLowerCase(),
        selected_themes: p.selectedThemes,
        target_date: p.targetDate,
        goal_period: p.goalPeriod,
        goal_word_count: p.goalWordCount,
        goal_sentence_count: p.goalSentenceCount,
        tts_accent: p.ttsAccent,
        tts_rate: p.ttsRate,
        updated_at: new Date().toISOString(),
      })
      .eq('id', p.id);
  }

  // ---------------------------------------------------------------------------
  // Global App State
  // ---------------------------------------------------------------------------
  async function checkCloudConnection() {
    if (!sb) {
      state.dbStatus = 'local';
      state.dbError = 'config.js 미설정';
      return 'local';
    }
    try {
      const { error } = await sb.from('user_profiles').select('id').limit(1);
      if (error) {
        state.dbStatus = 'local';
        state.dbError = error.message || 'DB 응답 오류';
      } else {
        state.dbStatus = 'cloud';
        state.dbError = '';
      }
    } catch (err) {
      state.dbStatus = 'local';
      state.dbError = err && err.message ? err.message : '네트워크 오류';
    }
    return state.dbStatus;
  }

  const state = {
    loading: true,
    dbStatus: isSupabaseConfigured ? 'checking' : 'local',
    dbError: '',
    bundle: emptyBundle(),
    activeTab: 'home',
    selectedDay: 1,
    showSettings: false,
    showScheduleModal: false,
    scheduleWeek: 'W01',
    // Onboarding form state
    obThemes: [...THEMES],
    obTargetDate: '2026-12-01',
    obPeriod: 'daily',
    obWords: 12,
    obSentences: 3,
    obEmail: '',
    obError: '',
    // Study tab state
    studyMode: 'list', // 'list' | 'flashcard'
    studyType: 'all',
    studyStatus: 'all',
    studySearch: '',
    studyExpandedId: null,
    fcHide: 'korean',
    fcIndex: 0,
    fcRevealed: false,
    showAddModal: false,
    // Test tab state
    testWeek: 'W01',
    testRevealAll: false,
    testRevealedMap: {},
    testDirection: 'en_to_ko',
    testAnswers: {},
    testNotice: '',
    // Review tab state
    reviewWeek: 'W01',
    reviewHideEn: true,
    reviewActiveLine: 1,
    // Slang tab state
    slangPicked: [],
    slangModeLabel: '',
    slangFilter: '전체',
    slangSearch: '',
    // Settings draft
    stDraft: null,
  };

  function getAllItems() {
    const merged = [...(window.SEED_STUDY_ITEMS || []), ...(state.bundle.customItems || [])];
    return merged.map((it) =>
      Object.assign({}, it, {
        status: state.bundle.studyStatusMap[it.id] || it.status || 'unstudied',
      })
    );
  }

  function loadTestWeekAnswers(week) {
    const rec = state.bundle.weeklyTests[week];
    state.testAnswers = {};
    if (rec) {
      state.testDirection = rec.wordDirection || 'en_to_ko';
      (rec.answers || []).forEach((a) => {
        state.testAnswers[a.itemId] = Object.assign({}, a);
      });
    }
    state.testRevealAll = false;
    state.testRevealedMap = {};
    state.testNotice = '';
  }

  function getMondayOutputsForWeek(week) {
    const saved = state.bundle.mondayOutputs[week] || [];
    return [1, 2, 3].map((no) => {
      const found = saved.find((l) => l.lineNo === no);
      if (found) return found;
      return {
        id: `${week}-L${no}`,
        week,
        lineNo: no,
        usedWords: week === 'W01' && no === 1 ? 'bespoke, complimentary' : '',
        englishSentence:
          week === 'W01' && no === 1
            ? 'Allow me to prepare a bespoke cocktail and a complimentary welcome bite for your VIP guests.'
            : '',
        koreanMeaning:
          week === 'W01' && no === 1
            ? 'VIP 고객분들을 위해 맞춤형 칵테일과 서비스 웰컴 바이트를 준비해 드리겠습니다.'
            : '',
        completed: false,
      };
    });
  }

  function updateItemStatus(itemId, status) {
    state.bundle.studyStatusMap[itemId] = status;
    saveLocalBundle(state.bundle);
    if (sb && state.bundle.profile) {
      sb.from('study_progress')
        .upsert({
          user_id: state.bundle.profile.id,
          item_id: itemId,
          status,
          updated_at: new Date().toISOString(),
        })
        .then(() => {});
    }
    render();
  }

  function toggleDayStatus(day) {
    const cur = state.bundle.dayStatusMap[day]?.status || 'pending';
    const next = cur === 'completed' ? 'pending' : 'completed';
    state.bundle.dayStatusMap[day] = { status: next, memo: '' };
    saveLocalBundle(state.bundle);
    if (sb && state.bundle.profile) {
      sb.from('day_progress')
        .upsert({
          user_id: state.bundle.profile.id,
          day_number: day,
          status: next,
          updated_at: new Date().toISOString(),
        })
        .then(() => {});
    }
    render();
  }

  function saveWeeklyTestRecord(record) {
    state.bundle.weeklyTests[record.week] = record;
    saveLocalBundle(state.bundle);
    if (sb && state.bundle.profile) {
      sb.from('weekly_test_records')
        .upsert({
          user_id: state.bundle.profile.id,
          week: record.week,
          word_direction: record.wordDirection,
          answers: record.answers,
          score_percent: record.scorePercent,
          completed_at: record.completedAt || new Date().toISOString(),
          monday_completed: record.mondayCompleted,
          weekly_note: record.weeklyNote || '',
          updated_at: new Date().toISOString(),
        })
        .then(() => {});
    }
  }

  function saveMondayLine(line) {
    const existing = state.bundle.mondayOutputs[line.week] || [];
    const next = existing.filter((l) => l.lineNo !== line.lineNo).concat([line]);
    next.sort((a, b) => a.lineNo - b.lineNo);
    state.bundle.mondayOutputs[line.week] = next;
    saveLocalBundle(state.bundle);
    if (sb && state.bundle.profile) {
      sb.from('monday_outputs')
        .upsert({
          user_id: state.bundle.profile.id,
          week: line.week,
          line_no: line.lineNo,
          used_words: line.usedWords,
          english_sentence: line.englishSentence,
          korean_meaning: line.koreanMeaning,
          completed: line.completed,
          updated_at: new Date().toISOString(),
        })
        .then(() => {});
    }
  }

  // ---------------------------------------------------------------------------
  // Renderers
  // ---------------------------------------------------------------------------
  function renderOnboarding() {
    const periods = [
      { v: 'daily', l: '일', w: 12, s: 3 },
      { v: 'weekly', l: '주', w: 60, s: 15 },
      { v: 'monthly', l: '월', w: 240, s: 60 },
    ];
    return `
      <div class="min-h-[100dvh] bg-white safe-top safe-bottom">
        <div class="mx-auto max-w-[430px] px-5 pt-6 pb-12">
          <div class="mb-8 text-center">
            <div class="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-hotel-gold/40 bg-hotel-gold-soft">
              <i data-lucide="wine" class="h-5 w-5 text-hotel-gold"></i>
            </div>
            <p class="font-serif-brand text-2xl font-semibold tracking-[0.18em] text-hotel-navy">MAISON 365</p>
            <p class="mt-1 text-xs font-medium text-hotel-muted">호텔 바 · 세일즈&amp;마케팅 365일 실무 영어</p>
          </div>

          <form id="ob-form" class="space-y-7">
            <section>
              <div class="mb-3 flex items-center justify-between">
                <h2 class="text-sm font-semibold text-hotel-navy">테마 설정</h2>
                <span class="text-xs font-medium text-hotel-gold">${state.obThemes.length}개 선택됨</span>
              </div>
              <div class="space-y-2">
                ${THEMES.map((t) => {
                  const active = state.obThemes.includes(t);
                  return `
                    <button type="button" data-ob-theme="${esc(t)}"
                      class="flex w-full items-center justify-between rounded-2xl border px-4 py-3.5 text-left transition ${
                        active
                          ? 'border-hotel-gold bg-hotel-gold-soft/70 text-hotel-navy shadow-soft'
                          : 'border-hotel-line bg-white text-hotel-muted'
                      }">
                      <span class="text-[13.5px] font-medium pr-3">${esc(t)}</span>
                      <span class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                        active ? 'border-hotel-navy bg-hotel-navy text-white' : 'border-hotel-line bg-white'
                      }">${active ? '<i data-lucide="check" class="h-3 w-3"></i>' : ''}</span>
                    </button>`;
                }).join('')}
              </div>
            </section>

            <section>
              <label class="mb-2.5 flex items-center gap-1.5 text-sm font-semibold text-hotel-navy">
                <i data-lucide="calendar" class="h-4 w-4 text-hotel-gold"></i>
                목표일 설정 (365일 시작 기준일)
              </label>
              <input id="ob-date" type="date" value="${esc(state.obTargetDate)}"
                class="w-full rounded-2xl border border-hotel-line bg-hotel-surface px-4 py-3.5 text-sm font-medium text-hotel-navy outline-none focus:border-hotel-gold focus:bg-white" />
            </section>

            <section>
              <div class="mb-2.5 flex items-center justify-between">
                <h2 class="text-sm font-semibold text-hotel-navy">주기별 목표 단어 · 문장</h2>
                <div class="inline-flex rounded-xl border border-hotel-line bg-hotel-surface p-0.5">
                  ${periods
                    .map(
                      (p) => `
                    <button type="button" data-ob-period="${p.v}" data-w="${p.w}" data-s="${p.s}"
                      class="rounded-lg px-3 py-1 text-xs font-semibold ${
                        state.obPeriod === p.v ? 'bg-hotel-navy text-white' : 'text-hotel-muted'
                      }">${p.l}</button>`
                    )
                    .join('')}
                </div>
              </div>
              <div class="grid grid-cols-2 gap-3">
                <div class="rounded-2xl border border-hotel-line bg-white p-3.5">
                  <p class="text-[11px] font-medium text-hotel-muted">목표 단어</p>
                  <div class="mt-2 flex items-center justify-between">
                    <button type="button" data-ob-step="w-dec" class="flex h-8 w-8 items-center justify-center rounded-full border border-hotel-line text-hotel-navy"><i data-lucide="minus" class="h-3.5 w-3.5"></i></button>
                    <span class="font-serif-brand text-xl font-semibold text-hotel-navy">${state.obWords}<span class="ml-0.5 font-sans text-xs font-normal text-hotel-muted">개</span></span>
                    <button type="button" data-ob-step="w-inc" class="flex h-8 w-8 items-center justify-center rounded-full border border-hotel-line text-hotel-navy"><i data-lucide="plus" class="h-3.5 w-3.5"></i></button>
                  </div>
                </div>
                <div class="rounded-2xl border border-hotel-line bg-white p-3.5">
                  <p class="text-[11px] font-medium text-hotel-muted">목표 문장</p>
                  <div class="mt-2 flex items-center justify-between">
                    <button type="button" data-ob-step="s-dec" class="flex h-8 w-8 items-center justify-center rounded-full border border-hotel-line text-hotel-navy"><i data-lucide="minus" class="h-3.5 w-3.5"></i></button>
                    <span class="font-serif-brand text-xl font-semibold text-hotel-gold">${state.obSentences}<span class="ml-0.5 font-sans text-xs font-normal text-hotel-muted">개</span></span>
                    <button type="button" data-ob-step="s-inc" class="flex h-8 w-8 items-center justify-center rounded-full border border-hotel-line text-hotel-navy"><i data-lucide="plus" class="h-3.5 w-3.5"></i></button>
                  </div>
                </div>
              </div>
            </section>

            <section>
              <label class="mb-2 flex items-center gap-1.5 text-sm font-semibold text-hotel-navy">
                <i data-lucide="mail" class="h-4 w-4 text-hotel-gold"></i>
                이메일 입력 (DB 저장 · 비밀번호 없음)
              </label>
              <input id="ob-email" type="email" inputmode="email" placeholder="name@hotel.com" value="${esc(state.obEmail)}"
                class="w-full rounded-2xl border border-hotel-line bg-hotel-surface px-4 py-3.5 text-sm text-hotel-navy outline-none focus:border-hotel-gold focus:bg-white" />
              <div class="mt-2.5 flex items-center gap-1.5 text-xs text-hotel-muted">
                <i data-lucide="shield-check" class="h-3.5 w-3.5 shrink-0 text-hotel-gold"></i>
                <span>현재 기기를 자동 기억해 <strong>30일간 로그인 상태가 유지</strong>됩니다.${isSupabaseConfigured ? '' : ' (로컬 저장 모드)'}</span>
              </div>
              ${state.obError ? `<p class="mt-2 text-xs font-medium text-hotel-rose">${esc(state.obError)}</p>` : ''}
            </section>

            <button type="submit" class="flex w-full items-center justify-center gap-2 rounded-2xl bg-hotel-navy py-4 text-sm font-semibold text-white shadow-card active:scale-[0.99]">
              <i data-lucide="sparkles" class="h-4 w-4 text-hotel-gold"></i>
              내 맞춤 학습 시작하기
            </button>
          </form>
        </div>
      </div>`;
  }

  function renderHome(profile, currentDay, schedule, items) {
    const today = schedule[currentDay - 1] || schedule[0];
    const dayItems = items.filter((i) => i.day === currentDay);
    const previewItems = (dayItems.length > 0 ? dayItems : items).slice(0, 5);
    const completedToday = (dayItems.length > 0 ? dayItems : items.slice(0, 15)).filter((i) => i.status === 'mastered').length;
    const targetToday =
      profile.goalPeriod === 'daily'
        ? Math.max(1, profile.goalWordCount + profile.goalSentenceCount)
        : Math.max(1, dayItems.length || 15);
    const pct = Math.min(100, Math.round((completedToday / targetToday) * 100));
    const reviewCount = items.filter((i) => i.status === 'review').length;
    const completedDays = schedule.filter((d) => d.status === 'completed').length;
    const periodLabel = profile.goalPeriod === 'daily' ? '일' : profile.goalPeriod === 'weekly' ? '주' : '월';
    const calcRate = (t) => {
      const arr = items.filter((i) => i.type === t);
      return arr.length ? Math.round((arr.filter((i) => i.status === 'mastered').length / arr.length) * 100) : 0;
    };
    const ctaTab = today.role === 'sunday_test' ? 'test' : today.role === 'monday_review' ? 'review' : 'study';
    const ctaText =
      today.role === 'sunday_test'
        ? `${today.week} 일요일 주간 테스트 시작`
        : today.role === 'monday_review'
          ? `${today.week} 월요일 오답 · 3줄 영작 시작`
          : `Day ${currentDay} 오늘의 학습 시작하기`;

    const testedWeeks = Object.values(state.bundle.weeklyTests).sort((a, b) => a.week.localeCompare(b.week));

    return `
      <div class="space-y-5 pb-4">
        <header class="flex items-center justify-between pt-1">
          <div>
            <p class="font-serif-brand text-xl font-semibold tracking-[0.14em] text-hotel-navy">MAISON 365</p>
            <p class="text-[11px] font-medium text-hotel-muted">${formatDisplayDate(today.date)} · ${today.week}</p>
          </div>
          <button type="button" data-action="open-settings"
            class="inline-flex items-center gap-1.5 rounded-full border border-hotel-line bg-white px-3.5 py-2 text-xs font-semibold text-hotel-navy shadow-soft">
            <i data-lucide="settings-2" class="h-3.5 w-3.5 text-hotel-gold"></i>
            정보 수정
          </button>
        </header>

        <section class="rounded-3xl border border-hotel-line bg-white p-5 shadow-card">
          <div class="flex items-center justify-between">
            <span class="text-[11px] font-semibold uppercase tracking-[0.12em] text-hotel-gold">My Goal Dashboard</span>
            <span class="rounded-full bg-hotel-navy-soft px-2.5 py-0.5 text-[11px] font-semibold text-hotel-navy">Day ${currentDay} / 365</span>
          </div>
          <h1 class="mt-1.5 text-base font-bold text-hotel-navy">현재 내 목표 대시보드</h1>
          <dl class="mt-4 divide-y divide-hotel-line/70 text-[13px]">
            <div class="flex items-center justify-between py-2.5">
              <dt class="text-hotel-muted">목표일 (시작일)</dt>
              <dd class="font-semibold text-hotel-navy">${formatDisplayDate(profile.targetDate)}</dd>
            </div>
            <div class="flex items-center justify-between py-2.5">
              <dt class="text-hotel-muted">주기별 목표</dt>
              <dd class="font-semibold text-hotel-navy">${periodLabel} · 단어 ${profile.goalWordCount}개 / 문장 ${profile.goalSentenceCount}개</dd>
            </div>
            <div class="flex items-start justify-between gap-3 py-2.5">
              <dt class="shrink-0 text-hotel-muted">설정 테마</dt>
              <dd class="flex flex-wrap justify-end gap-1">
                ${(profile.selectedThemes || []).slice(0, 2).map((t) => `<span class="rounded-md bg-hotel-gold-soft px-2 py-0.5 text-[11px] font-medium text-hotel-navy">${esc(t.split(' · ')[0])}</span>`).join('')}
                ${profile.selectedThemes.length > 2 ? `<span class="rounded-md bg-hotel-surface px-2 py-0.5 text-[11px] text-hotel-muted">+${profile.selectedThemes.length - 2}</span>` : ''}
              </dd>
            </div>
            <div class="flex items-center justify-between pt-2.5">
              <dt class="text-hotel-muted">이메일</dt>
              <dd class="truncate max-w-[210px] font-medium text-hotel-navy">${esc(profile.email)}</dd>
            </div>
          </dl>
        </section>

        <section class="rounded-3xl border border-hotel-gold/35 bg-hotel-gold-soft/45 p-5">
          <div class="flex items-end justify-between">
            <div>
              <p class="text-xs font-semibold text-hotel-gold">오늘의 진도율</p>
              <p class="mt-0.5 text-[13px] font-medium text-hotel-navy">${esc(today.theme)}</p>
            </div>
            <p class="font-serif-brand text-3xl font-bold leading-none text-hotel-navy">${pct}<span class="ml-0.5 font-sans text-sm font-semibold text-hotel-gold">%</span></p>
          </div>
          <div class="mt-3.5 h-2 w-full overflow-hidden rounded-full bg-white">
            <div class="h-full rounded-full bg-hotel-gold transition-all" style="width:${pct}%"></div>
          </div>
          <div class="mt-2 flex items-center justify-between text-[11px] text-hotel-muted">
            <span>완료 <strong class="text-hotel-navy">${completedToday}</strong> / 목표 ${targetToday}항목</span>
            <span>재암기 대기 ${reviewCount}개</span>
          </div>
          <button type="button" data-nav="${ctaTab}" data-day="${currentDay}"
            class="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-hotel-navy py-3.5 text-sm font-semibold text-white shadow-soft">
            ${esc(ctaText)}
            <i data-lucide="arrow-right" class="h-4 w-4 text-hotel-gold"></i>
          </button>
        </section>

        ${
          currentDay > 28
            ? `<button type="button" data-nav="study" data-day="${currentDay - 28}"
                class="flex w-full items-center justify-between rounded-2xl border border-hotel-rose/25 bg-hotel-rose-soft px-4 py-3 text-left">
                <div class="flex items-center gap-2.5">
                  <i data-lucide="rotate-ccw" class="h-4 w-4 text-hotel-rose"></i>
                  <div>
                    <p class="text-xs font-semibold text-hotel-rose">4주 전 장기 복습 알림 (Day ${currentDay - 28})</p>
                    <p class="text-[11px] text-hotel-muted">탭해서 4주 전 학습을 빠르게 복습하세요.</p>
                  </div>
                </div>
                <i data-lucide="chevron-right" class="h-4 w-4 text-hotel-rose"></i>
              </button>`
            : ''
        }

        <section>
          <div class="mb-3 flex items-center justify-between">
            <div>
              <h2 class="text-sm font-bold text-hotel-navy">설정에 맞춘 오늘의 영어 공부</h2>
              <p class="text-[11px] text-hotel-muted">발음을 듣고 원터치로 암기 상태를 체크하세요</p>
            </div>
            <button type="button" data-nav="study" data-day="${currentDay}" class="text-xs font-semibold text-hotel-gold">전체 보기</button>
          </div>
          <div class="space-y-2.5">
            ${previewItems
              .map((item) => {
                const tb = item.type === 'word' ? 'bg-hotel-navy-soft text-hotel-navy' : item.type === 'sentence' ? 'bg-hotel-gold-soft text-hotel-gold' : 'bg-hotel-rose-soft text-hotel-rose';
                const tl = item.type === 'word' ? '단어' : item.type === 'sentence' ? '예문' : '슬랭';
                const sl = item.status === 'mastered' ? '완료' : item.status === 'learning' ? '암기중' : item.status === 'review' ? '재암기' : '미암기';
                const sc = item.status === 'mastered' ? 'bg-hotel-navy text-white' : item.status === 'learning' ? 'bg-hotel-gold-soft text-hotel-gold border border-hotel-gold/40' : item.status === 'review' ? 'bg-hotel-rose-soft text-hotel-rose border border-hotel-rose/30' : 'bg-hotel-surface text-hotel-muted border border-hotel-line';
                return `
                  <div class="rounded-2xl border border-hotel-line bg-white p-4 shadow-soft">
                    <div class="flex items-start justify-between gap-2">
                      <div class="min-w-0 flex-1">
                        <div class="flex items-center gap-2">
                          <span class="rounded-md px-2 py-0.5 text-[10px] font-semibold ${tb}">${tl}</span>
                          <button type="button" data-speak="${esc(item.english)}" class="inline-flex items-center gap-1 text-[11px] font-medium text-hotel-muted">
                            <i data-lucide="volume-2" class="h-3.5 w-3.5 text-hotel-gold"></i> 듣기
                          </button>
                        </div>
                        <p class="mt-1.5 text-[15px] font-semibold text-hotel-navy">${esc(item.english)}</p>
                        <p class="mt-0.5 text-xs text-hotel-muted">${esc(item.korean)}</p>
                      </div>
                      <button type="button" data-cycle-status="${esc(item.id)}" class="shrink-0 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold ${sc}">${sl}</button>
                    </div>
                  </div>`;
              })
              .join('')}
          </div>
        </section>

        <section class="rounded-3xl border border-hotel-line bg-white p-5 shadow-soft">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-bold text-hotel-navy">전체 진도율 KPI</h2>
            <button type="button" data-action="open-schedule" class="inline-flex items-center gap-1 text-xs font-semibold text-hotel-gold">
              <i data-lucide="calendar-days" class="h-3.5 w-3.5"></i> 365일 스케줄
            </button>
          </div>
          <div class="mt-4 grid grid-cols-4 gap-2 text-center">
            <div class="rounded-2xl bg-hotel-surface p-2.5"><p class="text-[10px] text-hotel-muted">365일</p><p class="mt-1 font-serif-brand text-lg font-bold text-hotel-navy">${Math.round((completedDays / 365) * 100)}%</p></div>
            <div class="rounded-2xl bg-hotel-navy-soft p-2.5"><p class="text-[10px] text-hotel-navy/70">단어</p><p class="mt-1 font-serif-brand text-lg font-bold text-hotel-navy">${calcRate('word')}%</p></div>
            <div class="rounded-2xl bg-hotel-gold-soft p-2.5"><p class="text-[10px] text-hotel-gold">예문</p><p class="mt-1 font-serif-brand text-lg font-bold text-hotel-gold">${calcRate('sentence')}%</p></div>
            <div class="rounded-2xl bg-hotel-rose-soft p-2.5"><p class="text-[10px] text-hotel-rose">슬랭</p><p class="mt-1 font-serif-brand text-lg font-bold text-hotel-rose">${calcRate('slang')}%</p></div>
          </div>
          ${
            testedWeeks.length
              ? `<div class="mt-4 border-t border-hotel-line pt-4">
                  <p class="mb-2 text-xs font-semibold text-hotel-navy">주간 테스트 기록</p>
                  <div class="space-y-1.5">
                    ${testedWeeks
                      .map(
                        (r) => `<div class="flex items-center justify-between rounded-xl bg-hotel-surface px-3 py-2 text-xs">
                          <span class="font-semibold text-hotel-navy">${esc(r.week)}</span>
                          <div class="flex items-center gap-3">
                            <span class="font-bold text-hotel-gold">${r.scorePercent}%</span>
                            <span class="text-[11px] ${r.mondayCompleted ? 'text-hotel-navy font-medium' : 'text-hotel-muted'}">${r.mondayCompleted ? '월요일 완료' : '오답 대기'}</span>
                          </div>
                        </div>`
                      )
                      .join('')}
                  </div>
                </div>`
              : ''
          }
        </section>
      </div>`;
  }

  function renderStudy(profile, schedule, items) {
    const dayMeta = schedule[state.selectedDay - 1] || schedule[0];
    const q = state.studySearch.trim().toLowerCase();
    const dayAll = items.filter((i) => i.day === state.selectedDay);
    const filtered = items.filter((i) => {
      if (!q && i.day !== state.selectedDay) return false;
      if (state.studyType !== 'all' && i.type !== state.studyType) return false;
      if (state.studyStatus !== 'all' && i.status !== state.studyStatus) return false;
      if (q) return i.english.toLowerCase().includes(q) || i.korean.toLowerCase().includes(q) || i.tip.toLowerCase().includes(q);
      return true;
    });
    const statusBtns = [
      { v: 'unstudied', l: '미암기' },
      { v: 'learning', l: '암기중' },
      { v: 'mastered', l: '완료' },
      { v: 'review', l: '재암기' },
    ];
    const stBtnClass = (v, active) => {
      if (!active) return 'border-hotel-line bg-white text-hotel-muted';
      if (v === 'mastered') return 'border-hotel-navy bg-hotel-navy text-white';
      if (v === 'learning') return 'border-hotel-gold bg-hotel-gold text-white';
      if (v === 'review') return 'border-hotel-rose bg-hotel-rose text-white';
      return 'border-hotel-navy/40 bg-hotel-navy-soft text-hotel-navy';
    };
    const tbClass = (t) => (t === 'word' ? 'bg-hotel-navy-soft text-hotel-navy' : t === 'sentence' ? 'bg-hotel-gold-soft text-hotel-gold' : 'bg-hotel-rose-soft text-hotel-rose');

    let bodyHtml = '';
    if (filtered.length === 0) {
      bodyHtml = `
        <div class="rounded-3xl border border-dashed border-hotel-line bg-white p-8 text-center">
          <p class="text-sm font-semibold text-hotel-navy">Day ${state.selectedDay}에 표시할 항목이 없습니다.</p>
          <p class="mt-1 text-xs text-hotel-muted">Day 1~5(W01) 및 Day 8(W02) 시드를 보거나 우측 [+ 추가] 버튼으로 직접 등록해 보세요.</p>
          <button type="button" data-study-day="1" class="mt-4 rounded-xl bg-hotel-navy px-4 py-2 text-xs font-semibold text-white">Day 1로 이동</button>
        </div>`;
    } else if (state.studyMode === 'list') {
      bodyHtml = `<div class="space-y-2.5">
        ${filtered
          .map((item) => {
            const isOpen = state.studyExpandedId === item.id;
            return `
              <div class="rounded-2xl border border-hotel-line bg-white p-4 shadow-soft">
                <div class="flex items-start justify-between gap-2">
                  <button type="button" data-expand="${esc(item.id)}" class="min-w-0 flex-1 text-left">
                    <div class="flex items-center gap-1.5">
                      <span class="rounded-md px-2 py-0.5 text-[10px] font-bold ${tbClass(item.type)}">${item.type === 'word' ? '단어' : item.type === 'sentence' ? '예문' : '슬랭'}</span>
                      ${item.safetyTag ? `<span class="rounded-md bg-hotel-surface px-2 py-0.5 text-[10px] text-hotel-muted">${esc(item.safetyTag)}</span>` : ''}
                    </div>
                    <p class="mt-1.5 text-[15px] font-semibold text-hotel-navy">${esc(item.english)}</p>
                    <p class="mt-0.5 text-xs text-hotel-muted">${esc(item.korean)}</p>
                  </button>
                  <div class="flex shrink-0 items-center gap-1">
                    <button type="button" data-speak="${esc(item.english)}" class="flex h-8 w-8 items-center justify-center rounded-full border border-hotel-line bg-hotel-surface text-hotel-gold"><i data-lucide="volume-2" class="h-4 w-4"></i></button>
                    <button type="button" data-expand="${esc(item.id)}" class="flex h-8 w-8 items-center justify-center text-hotel-muted"><i data-lucide="${isOpen ? 'chevron-up' : 'chevron-down'}" class="h-4 w-4"></i></button>
                  </div>
                </div>
                ${isOpen ? `<div class="mt-3 rounded-xl bg-hotel-surface p-3 text-xs leading-relaxed"><p class="font-semibold text-hotel-navy">${esc(item.meta)}</p><p class="mt-1 text-hotel-muted">${esc(item.tip)}</p></div>` : ''}
                <div class="mt-3 grid grid-cols-4 gap-1.5 border-t border-hotel-line/60 pt-3">
                  ${statusBtns.map((b) => `<button type="button" data-set-status="${esc(item.id)}" data-val="${b.v}" class="rounded-xl border py-1.5 text-[11px] font-semibold ${stBtnClass(b.v, item.status === b.v)}">${b.l}</button>`).join('')}
                </div>
              </div>`;
          })
          .join('')}
      </div>`;
    } else {
      const idx = Math.min(state.fcIndex, filtered.length - 1);
      const card = filtered[idx];
      bodyHtml = `
        <div class="space-y-4">
          <div class="flex items-center justify-between text-xs">
            <span class="font-semibold text-hotel-navy">${idx + 1} / ${filtered.length}</span>
            <button type="button" data-action="fc-toggle-hide" class="inline-flex items-center gap-1 rounded-full border border-hotel-line bg-white px-3 py-1 text-[11px] font-semibold text-hotel-navy">
              <i data-lucide="${state.fcHide === 'korean' ? 'eye-off' : 'eye'}" class="h-3 w-3 text-hotel-gold"></i>
              ${state.fcHide === 'korean' ? '뜻 가리기' : '영어 가리기'}
            </button>
          </div>
          <div data-action="fc-flip" class="flex min-h-[280px] cursor-pointer flex-col justify-between rounded-3xl border border-hotel-gold/40 bg-white p-6 shadow-card">
            <div class="flex items-center justify-between">
              <span class="rounded-full px-3 py-1 text-[11px] font-bold ${tbClass(card.type)}">${card.type === 'word' ? '단어' : card.type === 'sentence' ? '예문' : '슬랭'}</span>
              <button type="button" data-speak="${esc(card.english)}" class="inline-flex items-center gap-1 rounded-full bg-hotel-gold-soft px-3 py-1.5 text-xs font-semibold text-hotel-navy">
                <i data-lucide="volume-2" class="h-3.5 w-3.5 text-hotel-gold"></i> ${profile.ttsAccent === 'en-US' ? 'US' : 'UK'} ${Number(profile.ttsRate).toFixed(1)}x
              </button>
            </div>
            <div class="my-6 text-center">
              ${
                state.fcHide === 'korean'
                  ? `<p class="text-xl font-bold text-hotel-navy">${esc(card.english)}</p>
                     <p class="mt-1.5 text-xs text-hotel-muted">${esc(card.meta)}</p>
                     ${state.fcRevealed ? `<div class="mt-5 rounded-2xl bg-hotel-surface p-4 text-left"><p class="text-sm font-semibold text-hotel-navy">${esc(card.korean)}</p><p class="mt-1 text-xs text-hotel-muted">${esc(card.tip)}</p></div>` : `<p class="mt-6 text-xs font-medium text-hotel-gold">카드를 탭해 뜻과 실전 팁 확인</p>`}`
                  : `<p class="text-lg font-bold text-hotel-navy">${esc(card.korean)}</p>
                     ${state.fcRevealed ? `<div class="mt-5 rounded-2xl bg-hotel-surface p-4 text-left"><p class="text-base font-bold text-hotel-navy">${esc(card.english)}</p><p class="mt-1 text-xs text-hotel-muted">${esc(card.meta)} · ${esc(card.tip)}</p></div>` : `<p class="mt-6 text-xs font-medium text-hotel-gold">카드를 탭해 영어 정답 확인</p>`}`
              }
            </div>
            <div class="grid grid-cols-4 gap-1.5">
              ${statusBtns.map((b) => `<button type="button" data-set-status="${esc(card.id)}" data-val="${b.v}" class="rounded-xl border py-2 text-[11px] font-semibold ${stBtnClass(b.v, card.status === b.v)}">${b.l}</button>`).join('')}
            </div>
          </div>
          <div class="flex gap-3">
            <button type="button" data-action="fc-prev" ${idx === 0 ? 'disabled' : ''} class="flex-1 rounded-2xl border border-hotel-line bg-white py-3 text-xs font-semibold text-hotel-navy disabled:opacity-40">이전 카드</button>
            <button type="button" data-action="fc-next" ${idx >= filtered.length - 1 ? 'disabled' : ''} class="flex-1 rounded-2xl bg-hotel-navy py-3 text-xs font-semibold text-white disabled:opacity-40">다음 카드</button>
          </div>
        </div>`;
    }

    return `
      <div class="space-y-4 pb-4">
        <header class="rounded-3xl border border-hotel-line bg-white p-4 shadow-soft">
          <div class="flex items-center justify-between">
            <button type="button" data-study-day="${Math.max(1, state.selectedDay - 1)}" class="flex h-9 w-9 items-center justify-center rounded-full border border-hotel-line text-hotel-navy"><i data-lucide="chevron-left" class="h-4 w-4"></i></button>
            <div class="text-center">
              <div class="flex items-center justify-center gap-1.5">
                <span class="font-serif-brand text-lg font-bold text-hotel-navy">Day ${state.selectedDay}</span>
                <span class="rounded-full bg-hotel-gold-soft px-2 py-0.5 text-[10px] font-bold text-hotel-gold">${dayMeta.week}</span>
              </div>
              <p class="text-[11px] text-hotel-muted">${formatDisplayDate(dayMeta.date)}</p>
            </div>
            <button type="button" data-study-day="${Math.min(365, state.selectedDay + 1)}" class="flex h-9 w-9 items-center justify-center rounded-full border border-hotel-line text-hotel-navy"><i data-lucide="chevron-right" class="h-4 w-4"></i></button>
          </div>
          <div class="mt-3 flex items-center justify-between gap-2 border-t border-hotel-line/70 pt-3">
            <p class="truncate text-xs font-semibold text-hotel-navy">${esc(dayMeta.theme)}</p>
            <div class="inline-flex shrink-0 rounded-xl border border-hotel-line bg-hotel-surface p-0.5">
              <button type="button" data-study-mode="list" class="rounded-lg px-2.5 py-1 text-[11px] font-semibold ${state.studyMode === 'list' ? 'bg-hotel-navy text-white' : 'text-hotel-muted'}">리스트</button>
              <button type="button" data-study-mode="flashcard" class="rounded-lg px-2.5 py-1 text-[11px] font-semibold ${state.studyMode === 'flashcard' ? 'bg-hotel-navy text-white' : 'text-hotel-muted'}">카드</button>
            </div>
          </div>
        </header>

        <div class="flex items-center gap-2">
          <div class="relative flex-1">
            <i data-lucide="search" class="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-hotel-muted"></i>
            <input id="study-search" type="text" value="${esc(state.studySearch)}" placeholder="전체 단어·예문·슬랭 검색..."
              class="w-full rounded-2xl border border-hotel-line bg-white py-2.5 pl-9 pr-3 text-xs text-hotel-navy outline-none focus:border-hotel-gold" />
          </div>
          <button type="button" data-action="open-add-item" class="flex h-10 shrink-0 items-center gap-1 rounded-2xl border border-hotel-gold/40 bg-hotel-gold-soft px-3 text-xs font-semibold text-hotel-navy">
            <i data-lucide="plus" class="h-3.5 w-3.5 text-hotel-gold"></i> 추가
          </button>
        </div>

        <div class="space-y-2">
          <div class="no-scrollbar flex gap-1.5 overflow-x-auto">
            ${[
              { id: 'all', l: `전체 ${dayAll.length}` },
              { id: 'word', l: `단어 ${dayAll.filter((i) => i.type === 'word').length}` },
              { id: 'sentence', l: `예문 ${dayAll.filter((i) => i.type === 'sentence').length}` },
              { id: 'slang', l: `슬랭 ${dayAll.filter((i) => i.type === 'slang').length}` },
            ]
              .map((f) => `<button type="button" data-study-type="${f.id}" class="shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${state.studyType === f.id ? 'bg-hotel-navy text-white' : 'border border-hotel-line bg-white text-hotel-muted'}">${f.l}</button>`)
              .join('')}
          </div>
          <div class="no-scrollbar flex gap-1.5 overflow-x-auto">
            ${[
              { id: 'all', l: '상태 전체' },
              { id: 'unstudied', l: '미암기' },
              { id: 'learning', l: '암기중' },
              { id: 'mastered', l: '완료' },
              { id: 'review', l: '재암기' },
            ]
              .map((st) => `<button type="button" data-study-status="${st.id}" class="shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium ${state.studyStatus === st.id ? 'border border-hotel-gold bg-hotel-gold-soft text-hotel-navy' : 'bg-hotel-surface text-hotel-muted'}">${st.l}</button>`)
              .join('')}
          </div>
        </div>

        ${bodyHtml}
      </div>`;
  }

  function renderTest(items) {
    const wkItems = items.filter((i) => i.week === state.testWeek);
    const words = wkItems.filter((i) => i.type === 'word');
    const sents = wkItems.filter((i) => i.type === 'sentence');
    const slangs = wkItems.filter((i) => i.type === 'slang');
    let ok = 0;
    let ng = 0;
    wkItems.forEach((i) => {
      const r = state.testAnswers[i.id]?.result;
      if (r === 'O') ok++;
      if (r === 'X') ng++;
    });
    const score = wkItems.length ? Math.round((ok / wkItems.length) * 100) : 0;
    const grade = score >= 90 ? '최우수' : score >= 75 ? '양호' : '복습 필요';

    const oxBtns = (item) => {
      const r = state.testAnswers[item.id]?.result;
      return `
        <div class="mt-2.5 grid grid-cols-2 gap-2">
          <button type="button" data-test-ox="${esc(item.id)}" data-type="${item.type}" data-res="O" class="rounded-xl border py-2 text-xs font-bold ${r === 'O' ? 'border-hotel-navy bg-hotel-navy text-white' : 'border-hotel-line bg-white text-hotel-muted'}">맞음 (O)</button>
          <button type="button" data-test-ox="${esc(item.id)}" data-type="${item.type}" data-res="X" class="rounded-xl border py-2 text-xs font-bold ${r === 'X' ? 'border-hotel-rose bg-hotel-rose text-white' : 'border-hotel-line bg-white text-hotel-muted'}">틀림 (X)</button>
        </div>`;
    };

    return `
      <div class="space-y-5 pb-4">
        <header class="rounded-3xl border border-hotel-line bg-white p-5 shadow-card">
          <div class="flex items-center justify-between">
            <div>
              <p class="text-[11px] font-semibold uppercase tracking-[0.12em] text-hotel-gold">Sunday Hybrid Test</p>
              <h1 class="mt-0.5 text-base font-bold text-hotel-navy">일요일 주간 테스트</h1>
            </div>
            <select id="test-week-select" class="rounded-xl border border-hotel-line bg-hotel-surface px-3 py-1.5 text-xs font-bold text-hotel-navy">
              ${['W01', 'W02'].map((w) => `<option value="${w}" ${state.testWeek === w ? 'selected' : ''}>${w} 주차</option>`).join('')}
            </select>
          </div>
          <div class="mt-4 grid grid-cols-4 gap-2 rounded-2xl bg-hotel-surface p-3 text-center">
            <div><p class="text-[10px] text-hotel-muted">총 문항</p><p class="font-serif-brand text-lg font-bold text-hotel-navy">${wkItems.length}</p></div>
            <div><p class="text-[10px] text-hotel-navy">정답 O</p><p class="font-serif-brand text-lg font-bold text-hotel-navy">${ok}</p></div>
            <div><p class="text-[10px] text-hotel-rose">오답 X</p><p class="font-serif-brand text-lg font-bold text-hotel-rose">${ng}</p></div>
            <div><p class="text-[10px] text-hotel-gold">종합 점수</p><p class="font-serif-brand text-lg font-bold text-hotel-gold">${score}%</p></div>
          </div>
          <div class="mt-3 flex items-center justify-between gap-2">
            <button type="button" data-action="test-reveal-all" class="rounded-xl border px-3 py-2 text-xs font-semibold ${state.testRevealAll ? 'border-hotel-gold bg-hotel-gold-soft text-hotel-navy' : 'border-hotel-line bg-white text-hotel-muted'}">${state.testRevealAll ? '정답 공개 중' : '전체 정답 보기'}</button>
            <button type="button" data-action="test-toggle-dir" class="rounded-xl border border-hotel-line bg-white px-3 py-2 text-xs font-semibold text-hotel-navy">Part 1: ${state.testDirection === 'en_to_ko' ? '영 → 한' : '한 → 영'}</button>
          </div>
          <div class="mt-3 flex items-center justify-between rounded-xl bg-hotel-gold-soft/60 px-3 py-2 text-xs">
            <span class="font-semibold text-hotel-navy">현재 등급: ${grade}</span>
            <span class="text-[11px] text-hotel-muted">90%↑ 최우수 · 75%↑ 양호</span>
          </div>
        </header>

        <section class="space-y-2.5">
          <h2 class="text-sm font-bold text-hotel-navy">Part 1. 단어 테스트 (${words.length}문항)</h2>
          ${words
            .map((item, idx) => {
              const shown = state.testRevealAll || state.testRevealedMap[item.id];
              const qText = state.testDirection === 'en_to_ko' ? item.english : item.korean;
              const aText = state.testDirection === 'en_to_ko' ? item.korean : item.english;
              return `
                <div class="rounded-2xl border border-hotel-line bg-white p-4 shadow-soft">
                  <div class="flex items-start justify-between gap-2">
                    <div><span class="text-[10px] font-bold text-hotel-muted">Q${idx + 1} · Day ${item.day}</span><p class="mt-0.5 text-[15px] font-semibold text-hotel-navy">${esc(qText)}</p></div>
                    <div class="flex gap-1">
                      <button type="button" data-speak="${esc(item.english)}" class="flex h-8 w-8 items-center justify-center rounded-full bg-hotel-surface text-hotel-gold"><i data-lucide="volume-2" class="h-3.5 w-3.5"></i></button>
                      <button type="button" data-test-reveal="${esc(item.id)}" class="rounded-lg border border-hotel-line px-2 py-1 text-[11px] text-hotel-muted">${shown ? '숨김' : '정답'}</button>
                    </div>
                  </div>
                  ${shown ? `<div class="mt-2 rounded-xl bg-hotel-gold-soft/60 px-3 py-2 text-xs font-semibold text-hotel-navy">정답: ${esc(aText)}</div>` : ''}
                  ${oxBtns(item)}
                </div>`;
            })
            .join('')}
        </section>

        <section class="space-y-2.5">
          <h2 class="text-sm font-bold text-hotel-navy">Part 2. 핵심 예문 빈칸 뚫기 (${sents.length}문항)</h2>
          ${sents
            .map((item, idx) => {
              const shown = state.testRevealAll || state.testRevealedMap[item.id];
              return `
                <div class="rounded-2xl border border-hotel-line bg-white p-4 shadow-soft">
                  <div class="flex items-center justify-between">
                    <span class="text-[10px] font-bold text-hotel-gold">S${idx + 1} · Day ${item.day}</span>
                    <button type="button" data-test-reveal="${esc(item.id)}" class="rounded-lg border border-hotel-line px-2 py-1 text-[11px] text-hotel-muted">${shown ? '숨김' : '원문 보기'}</button>
                  </div>
                  <p class="mt-1.5 text-sm font-semibold text-hotel-navy">${esc(item.blankEnglish || item.english)}</p>
                  <p class="mt-1 text-xs text-hotel-muted">${esc(item.korean)}</p>
                  ${shown ? `<div class="mt-2.5 rounded-xl bg-hotel-gold-soft/65 p-3 text-xs"><p class="font-semibold text-hotel-navy">${esc(item.english)}</p><p class="mt-1 text-[11px] font-medium text-hotel-gold">${esc(item.meta)}</p></div>` : ''}
                  ${oxBtns(item)}
                </div>`;
            })
            .join('')}
        </section>

        <section class="space-y-2.5">
          <h2 class="text-sm font-bold text-hotel-navy">Part 3. 원어민 슬랭 상황 테스트 (${slangs.length}문항)</h2>
          ${slangs
            .map((item, idx) => {
              const shown = state.testRevealAll || state.testRevealedMap[item.id];
              return `
                <div class="rounded-2xl border border-hotel-line bg-white p-4 shadow-soft">
                  <div class="flex items-center justify-between">
                    <span class="rounded-md bg-hotel-rose-soft px-2 py-0.5 text-[10px] font-semibold text-hotel-rose">SL${idx + 1} · ${esc(item.safetyTag || item.meta)}</span>
                    <button type="button" data-test-reveal="${esc(item.id)}" class="rounded-lg border border-hotel-line px-2 py-1 text-[11px] text-hotel-muted">${shown ? '숨김' : '정답'}</button>
                  </div>
                  <p class="mt-2 text-sm font-semibold text-hotel-navy">${esc(item.korean)}</p>
                  ${shown ? `<div class="mt-2.5 flex items-center justify-between rounded-xl bg-hotel-rose-soft/60 p-3 text-xs"><span class="font-bold text-hotel-navy">${esc(item.english)}</span><button type="button" data-speak="${esc(item.english)}" class="text-hotel-rose"><i data-lucide="volume-2" class="h-4 w-4"></i></button></div>` : ''}
                  ${oxBtns(item)}
                </div>`;
            })
            .join('')}
        </section>

        ${state.testNotice ? `<div class="rounded-2xl border border-hotel-gold/40 bg-hotel-gold-soft px-4 py-3 text-xs font-medium text-hotel-navy">${esc(state.testNotice)}</div>` : ''}
        <button type="button" data-action="save-weekly-test" class="flex w-full items-center justify-center gap-2 rounded-2xl bg-hotel-navy py-4 text-sm font-semibold text-white shadow-card">
          <i data-lucide="save" class="h-4 w-4 text-hotel-gold"></i>
          ${state.testWeek} 테스트 완료 및 저장 (오답 월요일 전송)
        </button>
      </div>`;
  }

  function renderReview(currentDay, schedule, items) {
    const rec = state.bundle.weeklyTests[state.reviewWeek];
    const itemMap = {};
    items.forEach((i) => (itemMap[i.id] = i));
    const wrong = rec ? (rec.answers || []).filter((a) => a.result === 'X') : [];
    const lines = getMondayOutputsForWeek(state.reviewWeek);
    const reviewList = items.filter((i) => i.status === 'review');
    const missedDays = schedule.filter((d) => d.day < currentDay && d.role === 'study' && d.status !== 'completed');

    return `
      <div class="space-y-5 pb-4">
        <header class="rounded-3xl border border-hotel-line bg-white p-5 shadow-card">
          <div class="flex items-center justify-between">
            <div>
              <p class="text-[11px] font-semibold uppercase tracking-[0.12em] text-hotel-gold">Monday Review &amp; Output</p>
              <h1 class="mt-0.5 text-base font-bold text-hotel-navy">월요일 오답 · 3줄 영작</h1>
            </div>
            <select id="review-week-select" class="rounded-xl border border-hotel-line bg-hotel-surface px-3 py-1.5 text-xs font-bold text-hotel-navy">
              ${['W01', 'W02', 'W03', 'W04'].map((w) => `<option value="${w}" ${state.reviewWeek === w ? 'selected' : ''}>${w} 주차</option>`).join('')}
            </select>
          </div>
          ${
            missedDays.length
              ? `<div class="mt-3.5 flex items-center justify-between rounded-2xl border border-hotel-gold/40 bg-hotel-gold-soft/70 p-3">
                  <span class="text-xs font-semibold text-hotel-navy">밀린 Day ${missedDays[0].day} 보충하기 (${missedDays.length}일)</span>
                  <button type="button" data-nav="study" data-day="${missedDays[0].day}" class="rounded-lg bg-hotel-navy px-2.5 py-1 text-[11px] font-semibold text-white">바로 보충</button>
                </div>`
              : ''
          }
        </header>

        <section class="space-y-3">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-bold text-hotel-navy">① 일요일 오답 2차 재시험 (${wrong.length}개)</h2>
            <button type="button" data-action="review-toggle-en" class="rounded-full border border-hotel-line bg-white px-2.5 py-1 text-[11px] font-semibold text-hotel-navy">${state.reviewHideEn ? '영어 가림' : '정답 공개'}</button>
          </div>
          ${
            wrong.length === 0
              ? `<div class="rounded-2xl border border-dashed border-hotel-line bg-white p-5 text-center text-xs text-hotel-muted">${state.reviewWeek} 일요일 테스트에서 X로 체크된 오답이 없습니다.</div>`
              : wrong
                  .map((a) => {
                    const it = itemMap[a.itemId];
                    if (!it) return '';
                    return `
                      <div class="rounded-2xl border border-hotel-line bg-white p-4 shadow-soft">
                        <div class="flex items-start justify-between gap-2">
                          <div>
                            <p class="text-sm font-semibold text-hotel-navy">${esc(it.korean)}</p>
                            ${!state.reviewHideEn ? `<p class="mt-1 text-sm font-bold text-hotel-gold">${esc(it.english)}</p>` : ''}
                          </div>
                          <button type="button" data-speak="${esc(it.english)}" class="rounded-full bg-hotel-surface p-2 text-hotel-gold"><i data-lucide="volume-2" class="h-3.5 w-3.5"></i></button>
                        </div>
                        <div class="mt-3 grid grid-cols-2 gap-2">
                          <button type="button" data-retry-res="${esc(a.itemId)}" data-val="resolved" class="rounded-xl border py-2 text-xs font-semibold ${a.mondayRetryResult === 'resolved' ? 'border-hotel-navy bg-hotel-navy text-white' : 'border-hotel-line bg-white text-hotel-muted'}">해결 (완료)</button>
                          <button type="button" data-retry-res="${esc(a.itemId)}" data-val="re_review" class="rounded-xl border py-2 text-xs font-semibold ${a.mondayRetryResult === 're_review' ? 'border-hotel-rose bg-hotel-rose text-white' : 'border-hotel-line bg-white text-hotel-muted'}">재복습 (재암기 연동)</button>
                        </div>
                      </div>`;
                  })
                  .join('')
          }
        </section>

        <section class="space-y-3">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-bold text-hotel-navy">② 내 문장 3줄 영작 노트</h2>
            <span class="text-[11px] text-hotel-muted">자동 저장</span>
          </div>
          ${
            wrong.length
              ? `<div class="rounded-2xl border border-hotel-line bg-hotel-surface p-3">
                  <p class="mb-2 text-[11px] text-hotel-muted">오답 칩을 탭하면 Line 0${state.reviewActiveLine} 활용 단어에 추가됩니다:</p>
                  <div class="flex flex-wrap gap-1.5">
                    ${wrong.slice(0, 10).map((a) => (itemMap[a.itemId] ? `<button type="button" data-chip-word="${esc(itemMap[a.itemId].english)}" class="rounded-full border border-hotel-gold/40 bg-white px-2.5 py-1 text-[11px] font-semibold text-hotel-navy">+ ${esc(itemMap[a.itemId].english)}</button>` : '')).join('')}
                  </div>
                </div>`
              : ''
          }
          <div class="space-y-3">
            ${lines
              .map(
                (line) => `
              <div class="rounded-2xl border ${state.reviewActiveLine === line.lineNo ? 'border-hotel-gold' : 'border-hotel-line'} bg-white p-4 shadow-soft">
                <div class="mb-2.5 flex items-center justify-between">
                  <span class="font-serif-brand text-sm font-bold text-hotel-navy">Line 0${line.lineNo}</span>
                  <button type="button" data-line-done="${line.lineNo}" class="rounded-full px-2.5 py-1 text-[11px] font-semibold ${line.completed ? 'bg-hotel-navy text-white' : 'bg-hotel-surface text-hotel-muted'}">${line.completed ? '완료됨' : '완료 체크'}</button>
                </div>
                <div class="space-y-2">
                  <input data-line-field="usedWords" data-line-no="${line.lineNo}" type="text" placeholder="활용한 오답/핵심 단어" value="${esc(line.usedWords)}" class="w-full rounded-xl border border-hotel-line bg-hotel-surface px-3 py-2 text-xs outline-none focus:border-hotel-gold focus:bg-white" />
                  <textarea data-line-field="englishSentence" data-line-no="${line.lineNo}" rows="2" placeholder="내가 쓴 바 · 세일즈 영어 문장" class="w-full rounded-xl border border-hotel-line bg-hotel-surface px-3 py-2 text-xs font-medium text-hotel-navy outline-none focus:border-hotel-gold focus:bg-white">${esc(line.englishSentence)}</textarea>
                  <input data-line-field="koreanMeaning" data-line-no="${line.lineNo}" type="text" placeholder="한글 의미 · 사용 상황" value="${esc(line.koreanMeaning)}" class="w-full rounded-xl border border-hotel-line bg-hotel-surface px-3 py-2 text-xs outline-none focus:border-hotel-gold focus:bg-white" />
                </div>
              </div>`
              )
              .join('')}
          </div>
        </section>

        <section class="space-y-2.5">
          <h2 class="text-sm font-bold text-hotel-navy">③ 장기 복습 (재암기 ${reviewList.length}개)</h2>
          ${
            reviewList.length === 0
              ? `<div class="rounded-2xl border border-dashed border-hotel-line bg-white p-5 text-center text-xs text-hotel-muted">재암기 대기 항목이 없습니다.</div>`
              : reviewList
                  .map(
                    (it) => `<div class="flex items-center justify-between gap-3 rounded-2xl border border-hotel-rose/25 bg-white p-4 shadow-soft">
                      <div class="min-w-0 flex-1">
                        <span class="text-[10px] font-bold text-hotel-rose">${it.week} · Day ${it.day}</span>
                        <p class="mt-0.5 text-sm font-semibold text-hotel-navy">${esc(it.english)}</p>
                        <p class="text-xs text-hotel-muted">${esc(it.korean)}</p>
                      </div>
                      <button type="button" data-set-status="${esc(it.id)}" data-val="mastered" class="shrink-0 rounded-xl bg-hotel-navy px-3 py-2 text-xs font-semibold text-white">완료 졸업</button>
                    </div>`
                  )
                  .join('')
          }
        </section>
      </div>`;
  }

  function renderSlang(items) {
    const all = items.filter((i) => i.type === 'slang');
    if (state.slangPicked.length === 0 && all.length > 0) {
      state.slangPicked = [all[0]];
    }
    const q = state.slangSearch.trim().toLowerCase();
    const bank = all.filter((s) => {
      if (state.slangFilter !== '전체' && s.safetyTag !== state.slangFilter) return false;
      if (q) return s.english.toLowerCase().includes(q) || s.korean.toLowerCase().includes(q) || s.tip.toLowerCase().includes(q);
      return true;
    });
    const tagCls = (t) =>
      t === '[손님/비즈니스 OK]'
        ? 'bg-hotel-navy-soft text-hotel-navy'
        : t === '[친한 단골·스몰톡]'
          ? 'bg-hotel-gold-soft text-hotel-gold'
          : 'bg-hotel-rose-soft text-hotel-rose';

    return `
      <div class="space-y-5 pb-4">
        <section class="rounded-3xl border border-hotel-gold/40 bg-white p-5 shadow-card">
          <div class="flex items-center justify-between">
            <div>
              <p class="text-[11px] font-semibold uppercase tracking-[0.12em] text-hotel-gold">Slang Roulette</p>
              <h1 class="mt-0.5 text-base font-bold text-hotel-navy">오늘의 슬랭 룰렛</h1>
            </div>
            <i data-lucide="sparkles" class="h-5 w-5 text-hotel-gold"></i>
          </div>
          ${state.slangModeLabel ? `<p class="mt-2 inline-block rounded-full bg-hotel-gold-soft px-3 py-1 text-[11px] font-semibold text-hotel-navy">${esc(state.slangModeLabel)}</p>` : ''}
          <div class="mt-4 space-y-3">
            ${state.slangPicked
              .map(
                (s, idx) => `
              <div class="rounded-2xl border border-hotel-line bg-hotel-surface p-4">
                <div class="flex items-center justify-between gap-2">
                  <span class="rounded-md px-2 py-0.5 text-[10px] font-bold ${tagCls(s.safetyTag)}">#${idx + 1} ${esc(s.safetyTag || s.meta)}</span>
                  <button type="button" data-speak="${esc(s.english)}" class="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-hotel-navy shadow-sm">
                    <i data-lucide="volume-2" class="h-3.5 w-3.5 text-hotel-gold"></i> 듣기
                  </button>
                </div>
                <p class="mt-2 text-base font-bold text-hotel-navy">${esc(s.english)}</p>
                <p class="mt-0.5 text-xs font-medium text-hotel-ink">${esc(s.korean)}</p>
                <p class="mt-2 text-[11px] text-hotel-muted">${esc(s.tip)}</p>
              </div>`
              )
              .join('')}
          </div>
          <button type="button" data-action="spin-slang" class="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-hotel-navy py-3.5 text-sm font-semibold text-white shadow-soft">
            <i data-lucide="dices" class="h-4 w-4 text-hotel-gold"></i> 오늘의 슬랭 뽑기
          </button>
        </section>

        <section class="space-y-3">
          <h2 class="text-sm font-bold text-hotel-navy">전체 슬랭 뱅크 (${bank.length})</h2>
          <div class="relative">
            <i data-lucide="search" class="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-hotel-muted"></i>
            <input id="slang-search" type="text" value="${esc(state.slangSearch)}" placeholder="슬랭 표현·뜻 검색..."
              class="w-full rounded-2xl border border-hotel-line bg-white py-2.5 pl-9 pr-3 text-xs outline-none focus:border-hotel-gold" />
          </div>
          <div class="no-scrollbar flex gap-1.5 overflow-x-auto">
            ${['전체', '[손님/비즈니스 OK]', '[친한 단골·스몰톡]', '[친구·동료 전용]']
              .map((t) => `<button type="button" data-slang-filter="${esc(t)}" class="shrink-0 rounded-full px-3 py-1.5 text-[11px] font-semibold ${state.slangFilter === t ? 'bg-hotel-navy text-white' : 'border border-hotel-line bg-white text-hotel-muted'}">${esc(t)}</button>`)
              .join('')}
          </div>
          <div class="space-y-2.5">
            ${bank
              .map(
                (s) => `
              <div class="rounded-2xl border border-hotel-line bg-white p-4 shadow-soft">
                <div class="flex items-start justify-between gap-2">
                  <div>
                    <span class="inline-block rounded-md px-2 py-0.5 text-[10px] font-bold ${tagCls(s.safetyTag)}">${esc(s.safetyTag || s.meta)}</span>
                    <p class="mt-1.5 text-[15px] font-bold text-hotel-navy">${esc(s.english)}</p>
                    <p class="mt-0.5 text-xs text-hotel-ink">${esc(s.korean)}</p>
                  </div>
                  <button type="button" data-speak="${esc(s.english)}" class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-hotel-surface text-hotel-gold"><i data-lucide="volume-2" class="h-4 w-4"></i></button>
                </div>
                <p class="mt-2 border-t border-hotel-line/60 pt-2 text-[11px] text-hotel-muted">${esc(s.tip)}</p>
              </div>`
              )
              .join('')}
          </div>
        </section>
      </div>`;
  }

  function renderModals(schedule, currentDay) {
    let html = '';

    // 1. Settings Modal
    if (state.showSettings && state.stDraft) {
      const d = state.stDraft;
      const expText = d.sessionExpiresAt
        ? new Date(d.sessionExpiresAt).toLocaleDateString('ko-KR')
        : '30일 자동 연장';
      html += `
        <div class="fixed inset-0 z-50 flex items-end justify-center bg-hotel-navy/35 backdrop-blur-[2px]">
          <div class="flex max-h-[92dvh] w-full max-w-[430px] flex-col rounded-t-3xl bg-white shadow-floating">
            <div class="flex items-center justify-between border-b border-hotel-line px-5 py-4">
              <div>
                <h2 class="text-base font-bold text-hotel-navy">설정 및 정보 수정</h2>
                <p class="text-[11px] text-hotel-muted">변경한 설정은 DB에 즉시 저장됩니다</p>
              </div>
              <button type="button" data-action="close-settings" class="rounded-full p-2 text-hotel-muted"><i data-lucide="x" class="h-5 w-5"></i></button>
            </div>
            <form id="settings-form" class="flex-1 space-y-6 overflow-y-auto px-5 py-5 safe-bottom">
              <section class="flex items-center justify-between rounded-2xl border border-hotel-line bg-hotel-surface px-4 py-3">
                <div>
                  <p class="text-[11px] font-semibold uppercase tracking-wider text-hotel-muted">데이터 연결 상태</p>
                  <p class="mt-0.5 text-xs text-hotel-navy">${state.dbStatus === 'cloud' ? 'Supabase 클라우드 DB 연결됨' : state.dbStatus === 'checking' ? '연결 상태 확인 중...' : '브라우저 로컬 저장 (DB 미연결)'}</p>
                </div>
                <span class="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wide ${state.dbStatus === 'cloud' ? 'bg-hotel-navy text-white' : 'border border-hotel-rose/30 bg-hotel-rose-soft text-hotel-rose'}">
                  <span class="h-2 w-2 rounded-full ${state.dbStatus === 'cloud' ? 'bg-hotel-gold' : 'bg-hotel-rose'}"></span>
                  ${state.dbStatus === 'cloud' ? 'cloud' : 'local'}
                </span>
              </section>
              <section>
                <h3 class="mb-2.5 text-xs font-bold uppercase tracking-wider text-hotel-navy">테마 설정</h3>
                <div class="space-y-2">
                  ${THEMES.map((t) => {
                    const active = d.selectedThemes.includes(t);
                    return `<button type="button" data-st-theme="${esc(t)}" class="flex w-full items-center justify-between rounded-2xl border px-3.5 py-3 text-left ${active ? 'border-hotel-gold bg-hotel-gold-soft/65 text-hotel-navy' : 'border-hotel-line bg-white text-hotel-muted'}"><span class="text-[13px] font-medium pr-2">${esc(t)}</span><span class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${active ? 'border-hotel-navy bg-hotel-navy text-white' : 'border-hotel-line bg-white'}">${active ? '<i data-lucide="check" class="h-3 w-3"></i>' : ''}</span></button>`;
                  }).join('')}
                </div>
              </section>
              <section>
                <label class="mb-2 block text-xs font-bold uppercase tracking-wider text-hotel-navy">목표일 설정</label>
                <input id="st-date" type="date" value="${esc(d.targetDate)}" class="w-full rounded-2xl border border-hotel-line bg-hotel-surface px-4 py-3 text-sm font-medium text-hotel-navy" />
              </section>
              <section>
                <div class="mb-2.5 flex items-center justify-between">
                  <h3 class="text-xs font-bold uppercase tracking-wider text-hotel-navy">주기별 목표 단어 · 문장</h3>
                  <div class="inline-flex rounded-xl border border-hotel-line bg-hotel-surface p-0.5">
                    ${[
                      { v: 'daily', l: '일' },
                      { v: 'weekly', l: '주' },
                      { v: 'monthly', l: '월' },
                    ]
                      .map((p) => `<button type="button" data-st-period="${p.v}" class="rounded-lg px-3 py-1 text-xs font-semibold ${d.goalPeriod === p.v ? 'bg-hotel-navy text-white' : 'text-hotel-muted'}">${p.l}</button>`)
                      .join('')}
                  </div>
                </div>
                <div class="grid grid-cols-2 gap-3">
                  <div class="rounded-2xl border border-hotel-line p-3">
                    <p class="text-[11px] text-hotel-muted">목표 단어</p>
                    <div class="mt-2 flex items-center justify-between">
                      <button type="button" data-st-step="w-dec" class="flex h-7 w-7 items-center justify-center rounded-full border border-hotel-line text-hotel-navy"><i data-lucide="minus" class="h-3.5 w-3.5"></i></button>
                      <span class="font-serif-brand text-lg font-bold text-hotel-navy">${d.goalWordCount}</span>
                      <button type="button" data-st-step="w-inc" class="flex h-7 w-7 items-center justify-center rounded-full border border-hotel-line text-hotel-navy"><i data-lucide="plus" class="h-3.5 w-3.5"></i></button>
                    </div>
                  </div>
                  <div class="rounded-2xl border border-hotel-line p-3">
                    <p class="text-[11px] text-hotel-muted">목표 문장</p>
                    <div class="mt-2 flex items-center justify-between">
                      <button type="button" data-st-step="s-dec" class="flex h-7 w-7 items-center justify-center rounded-full border border-hotel-line text-hotel-navy"><i data-lucide="minus" class="h-3.5 w-3.5"></i></button>
                      <span class="font-serif-brand text-lg font-bold text-hotel-gold">${d.goalSentenceCount}</span>
                      <button type="button" data-st-step="s-inc" class="flex h-7 w-7 items-center justify-center rounded-full border border-hotel-line text-hotel-navy"><i data-lucide="plus" class="h-3.5 w-3.5"></i></button>
                    </div>
                  </div>
                </div>
              </section>
              <section>
                <label class="mb-2 block text-xs font-bold uppercase tracking-wider text-hotel-navy">이메일 변경</label>
                <input id="st-email" type="email" value="${esc(d.email)}" class="w-full rounded-2xl border border-hotel-line bg-hotel-surface px-4 py-3 text-sm text-hotel-navy" />
                <div class="mt-2 flex items-center justify-between rounded-xl bg-hotel-gold-soft/70 px-3 py-2 text-[11px] text-hotel-navy">
                  <span class="font-medium">기기 기억 자동 로그인 (${expText}까지)</span>
                  <span class="text-[10px] font-bold uppercase ${state.dbStatus === 'cloud' ? 'text-hotel-navy' : 'text-hotel-rose'}">${state.dbStatus === 'cloud' ? 'cloud' : 'local'}</span>
                </div>
              </section>
              <section class="grid grid-cols-2 gap-2.5">
                <div class="flex rounded-xl border border-hotel-line bg-hotel-surface p-1">
                  ${['en-US', 'en-GB'].map((acc) => `<button type="button" data-st-accent="${acc}" class="flex-1 rounded-lg py-1.5 text-xs font-semibold ${d.ttsAccent === acc ? 'bg-hotel-navy text-white' : 'text-hotel-muted'}">${acc === 'en-US' ? '미국 US' : '영국 UK'}</button>`).join('')}
                </div>
                <div class="flex rounded-xl border border-hotel-line bg-hotel-surface p-1">
                  ${[0.8, 1.0].map((r) => `<button type="button" data-st-rate="${r}" class="flex-1 rounded-lg py-1.5 text-xs font-semibold ${Number(d.ttsRate) === r ? 'bg-hotel-gold text-white' : 'text-hotel-muted'}">${r.toFixed(1)}x</button>`).join('')}
                </div>
              </section>
              <div class="space-y-2.5 pt-2">
                <button type="submit" class="w-full rounded-2xl bg-hotel-navy py-3.5 text-sm font-semibold text-white">변경 사항 저장</button>
                <button type="button" data-action="logout" class="w-full rounded-2xl border border-hotel-rose/25 bg-hotel-rose-soft py-3 text-xs font-semibold text-hotel-rose">현재 기기 자동 로그인 해제</button>
              </div>
            </form>
          </div>
        </div>`;
    }

    // 2. Schedule Modal
    if (state.showScheduleModal) {
      const weeks = Array.from(new Set(schedule.map((d) => d.week)));
      const days = schedule.filter((d) => d.week === state.scheduleWeek);
      html += `
        <div class="fixed inset-0 z-50 flex items-end justify-center bg-hotel-navy/35 backdrop-blur-[2px]">
          <div class="flex max-h-[85dvh] w-full max-w-[430px] flex-col rounded-t-3xl bg-white shadow-floating">
            <div class="flex items-center justify-between border-b border-hotel-line px-5 py-4">
              <h3 class="text-base font-bold text-hotel-navy">365일 연간 로드맵</h3>
              <button type="button" data-action="close-schedule" class="rounded-full p-2 text-hotel-muted"><i data-lucide="x" class="h-5 w-5"></i></button>
            </div>
            <div class="no-scrollbar flex gap-1.5 overflow-x-auto border-b border-hotel-line px-5 py-3">
              ${weeks.map((w) => `<button type="button" data-sched-week="${w}" class="shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${state.scheduleWeek === w ? 'bg-hotel-navy text-white' : 'bg-hotel-surface text-hotel-muted'}">${w}</button>`).join('')}
            </div>
            <div class="flex-1 space-y-2.5 overflow-y-auto px-5 py-4 safe-bottom">
              ${days
                .map((d) => {
                  const done = d.status === 'completed';
                  return `<div class="flex items-center justify-between rounded-2xl border ${d.day === currentDay ? 'border-hotel-gold bg-hotel-gold-soft/50' : 'border-hotel-line bg-white'} p-3.5">
                    <button type="button" data-sched-jump="${d.day}" data-role="${d.role}" class="min-w-0 flex-1 text-left">
                      <span class="text-xs font-bold text-hotel-navy">Day ${d.day}</span>
                      <span class="ml-1.5 text-[11px] text-hotel-muted">${formatDisplayDate(d.date)}</span>
                      <p class="mt-0.5 truncate text-xs font-medium text-hotel-ink">${esc(d.theme)}</p>
                    </button>
                    <button type="button" data-toggle-day="${d.day}" class="ml-3 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold ${done ? 'bg-hotel-navy text-white' : 'border border-hotel-line bg-hotel-surface text-hotel-muted'}">${done ? '완료' : '미완료'}</button>
                  </div>`;
                })
                .join('')}
            </div>
          </div>
        </div>`;
    }

    // 3. Add Custom Item Modal
    if (state.showAddModal) {
      html += `
        <div class="fixed inset-0 z-50 flex items-end justify-center bg-hotel-navy/35 backdrop-blur-[2px]">
          <div class="w-full max-w-[430px] rounded-t-3xl bg-white p-5 shadow-floating safe-bottom">
            <div class="mb-4 flex items-center justify-between">
              <h3 class="text-base font-bold text-hotel-navy">Day ${state.selectedDay} 신규 항목 추가</h3>
              <button type="button" data-action="close-add-item" class="rounded-full p-1.5 text-hotel-muted"><i data-lucide="x" class="h-5 w-5"></i></button>
            </div>
            <form id="add-item-form" class="space-y-3">
              <select id="add-type" class="w-full rounded-xl border border-hotel-line bg-hotel-surface px-3.5 py-2.5 text-xs font-semibold text-hotel-navy">
                <option value="word">단어</option>
                <option value="sentence">예문</option>
                <option value="slang">슬랭</option>
              </select>
              <input id="add-en" required type="text" placeholder="영어 표현 또는 문장" class="w-full rounded-xl border border-hotel-line bg-hotel-surface px-3.5 py-2.5 text-sm" />
              <input id="add-ko" required type="text" placeholder="한글 뜻" class="w-full rounded-xl border border-hotel-line bg-hotel-surface px-3.5 py-2.5 text-sm" />
              <input id="add-meta" type="text" placeholder="품사·발음 또는 안전태그([손님/비즈니스 OK] 등)" class="w-full rounded-xl border border-hotel-line bg-hotel-surface px-3.5 py-2.5 text-xs" />
              <textarea id="add-tip" rows="2" placeholder="실전 뉘앙스 & 팁" class="w-full rounded-xl border border-hotel-line bg-hotel-surface px-3.5 py-2.5 text-xs"></textarea>
              <button type="submit" class="w-full rounded-2xl bg-hotel-navy py-3 text-sm font-semibold text-white">학습장에 추가하기</button>
            </form>
          </div>
        </div>`;
    }

    return html;
  }

  function render() {
    const root = document.getElementById('app');
    if (!root) return;

    if (state.loading) {
      root.innerHTML = `
        <div class="flex min-h-[100dvh] flex-col items-center justify-center bg-white">
          <div class="flex h-12 w-12 items-center justify-center rounded-2xl border border-hotel-gold/40 bg-hotel-gold-soft">
            <i data-lucide="wine" class="h-5 w-5 text-hotel-gold"></i>
          </div>
          <p class="mt-3 font-serif-brand text-lg font-semibold tracking-[0.18em] text-hotel-navy">MAISON 365</p>
        </div>`;
      if (window.lucide) window.lucide.createIcons();
      return;
    }

    if (!state.bundle.profile) {
      root.innerHTML = renderOnboarding();
      if (window.lucide) window.lucide.createIcons();
      bindEvents();
      return;
    }

    const profile = state.bundle.profile;
    const currentDay = getCurrentDayNumber(profile.targetDate);
    const schedule = generate365Schedule(profile.targetDate, state.bundle.dayStatusMap);
    const items = getAllItems();

    let tabHtml = '';
    if (state.activeTab === 'home') tabHtml = renderHome(profile, currentDay, schedule, items);
    else if (state.activeTab === 'study') tabHtml = renderStudy(profile, schedule, items);
    else if (state.activeTab === 'test') tabHtml = renderTest(items);
    else if (state.activeTab === 'review') tabHtml = renderReview(currentDay, schedule, items);
    else tabHtml = renderSlang(items);

    const navItems = [
      { id: 'home', l: '홈', icon: 'home' },
      { id: 'study', l: '학습', icon: 'book-open' },
      { id: 'test', l: '테스트', icon: 'clipboard-check' },
      { id: 'review', l: '오답·영작', icon: 'pen-tool' },
      { id: 'slang', l: '슬랭', icon: 'dices' },
    ];

    root.innerHTML = `
      <div class="min-h-[100dvh] bg-hotel-surface">
        <div class="mx-auto min-h-[100dvh] max-w-[430px] bg-white shadow-card">
          <main class="px-4 pt-4 pb-nav-safe safe-top">${tabHtml}</main>
          <nav class="fixed bottom-0 left-1/2 z-40 w-full max-w-[430px] -translate-x-1/2 border-t border-hotel-line bg-white/95 backdrop-blur-md safe-bottom">
            <div class="grid grid-cols-5 px-2 pt-2 pb-1">
              ${navItems
                .map((n) => {
                  const active = state.activeTab === n.id;
                  return `<button type="button" data-nav="${n.id}" class="flex flex-col items-center justify-center gap-1 py-1">
                    <span class="flex h-7 w-11 items-center justify-center rounded-full ${active ? 'bg-hotel-navy text-white' : 'text-hotel-muted'}">
                      <i data-lucide="${n.icon}" class="h-4 w-4"></i>
                    </span>
                    <span class="text-[10px] font-semibold ${active ? 'text-hotel-navy' : 'text-hotel-muted'}">${n.l}</span>
                  </button>`;
                })
                .join('')}
            </div>
          </nav>
          ${renderModals(schedule, currentDay)}
        </div>
      </div>`;

    if (window.lucide) window.lucide.createIcons();
    bindEvents();
  }

  // ---------------------------------------------------------------------------
  // Event Binding
  // ---------------------------------------------------------------------------
  function bindEvents() {
    const root = document.getElementById('app');
    if (!root) return;

    // Onboarding
    root.querySelectorAll('[data-ob-theme]').forEach((btn) => {
      btn.onclick = () => {
        const t = btn.getAttribute('data-ob-theme');
        if (state.obThemes.includes(t)) {
          if (state.obThemes.length > 1) state.obThemes = state.obThemes.filter((x) => x !== t);
        } else {
          state.obThemes = state.obThemes.concat([t]);
        }
        render();
      };
    });
    const obDate = root.querySelector('#ob-date');
    if (obDate) obDate.onchange = (e) => (state.obTargetDate = e.target.value);
    const obEmail = root.querySelector('#ob-email');
    if (obEmail) obEmail.oninput = (e) => (state.obEmail = e.target.value);

    root.querySelectorAll('[data-ob-period]').forEach((btn) => {
      btn.onclick = () => {
        state.obPeriod = btn.getAttribute('data-ob-period');
        state.obWords = Number(btn.getAttribute('data-w'));
        state.obSentences = Number(btn.getAttribute('data-s'));
        render();
      };
    });
    root.querySelectorAll('[data-ob-step]').forEach((btn) => {
      btn.onclick = () => {
        const s = btn.getAttribute('data-ob-step');
        if (s === 'w-dec') state.obWords = Math.max(1, state.obWords - 1);
        if (s === 'w-inc') state.obWords += 1;
        if (s === 's-dec') state.obSentences = Math.max(1, state.obSentences - 1);
        if (s === 's-inc') state.obSentences += 1;
        render();
      };
    });

    const obForm = root.querySelector('#ob-form');
    if (obForm) {
      obForm.onsubmit = async (e) => {
        e.preventDefault();
        const em = (state.obEmail || '').trim().toLowerCase();
        if (!em || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) {
          state.obError = '올바른 이메일 주소를 입력해 주세요.';
          render();
          return;
        }
        state.obError = '';
        try {
          state.bundle = await loginWithEmail({
            email: em,
            selectedThemes: state.obThemes,
            targetDate: state.obTargetDate,
            goalPeriod: state.obPeriod,
            goalWordCount: state.obWords,
            goalSentenceCount: state.obSentences,
          });
          state.selectedDay = getCurrentDayNumber(state.obTargetDate);
          loadTestWeekAnswers('W01');
          state.activeTab = 'home';
          render();
        } catch (err) {
          state.obError = err && err.message ? err.message : '로그인 중 오류가 발생했습니다.';
          render();
        }
      };
    }

    // Navigation
    root.querySelectorAll('[data-nav]').forEach((el) => {
      el.onclick = () => {
        const tab = el.getAttribute('data-nav');
        const day = el.getAttribute('data-day');
        if (day) state.selectedDay = Number(day);
        if (tab === 'test') loadTestWeekAnswers(state.testWeek);
        state.activeTab = tab;
        window.scrollTo(0, 0);
        render();
      };
    });

    // TTS Speak
    root.querySelectorAll('[data-speak]').forEach((el) => {
      el.onclick = (e) => {
        e.stopPropagation();
        speakEnglish(el.getAttribute('data-speak'));
      };
    });

    // Quick status cycle (Home)
    root.querySelectorAll('[data-cycle-status]').forEach((el) => {
      el.onclick = () => {
        const id = el.getAttribute('data-cycle-status');
        const cur = state.bundle.studyStatusMap[id] || 'unstudied';
        const next = cur === 'unstudied' ? 'learning' : cur === 'learning' ? 'mastered' : cur === 'mastered' ? 'review' : 'unstudied';
        updateItemStatus(id, next);
      };
    });

    // Direct status set
    root.querySelectorAll('[data-set-status]').forEach((el) => {
      el.onclick = (e) => {
        e.stopPropagation();
        updateItemStatus(el.getAttribute('data-set-status'), el.getAttribute('data-val'));
      };
    });

    // Study controls
    root.querySelectorAll('[data-study-day]').forEach((el) => {
      el.onclick = () => {
        state.selectedDay = Number(el.getAttribute('data-study-day'));
        state.fcIndex = 0;
        state.fcRevealed = false;
        render();
      };
    });
    root.querySelectorAll('[data-study-mode]').forEach((el) => {
      el.onclick = () => {
        state.studyMode = el.getAttribute('data-study-mode');
        state.fcIndex = 0;
        state.fcRevealed = false;
        render();
      };
    });
    root.querySelectorAll('[data-study-type]').forEach((el) => {
      el.onclick = () => {
        state.studyType = el.getAttribute('data-study-type');
        state.fcIndex = 0;
        render();
      };
    });
    root.querySelectorAll('[data-study-status]').forEach((el) => {
      el.onclick = () => {
        state.studyStatus = el.getAttribute('data-study-status');
        state.fcIndex = 0;
        render();
      };
    });
    root.querySelectorAll('[data-expand]').forEach((el) => {
      el.onclick = () => {
        const id = el.getAttribute('data-expand');
        state.studyExpandedId = state.studyExpandedId === id ? null : id;
        render();
      };
    });
    const studySearch = root.querySelector('#study-search');
    if (studySearch) {
      studySearch.oninput = (e) => {
        state.studySearch = e.target.value;
        state.fcIndex = 0;
        render();
        const inp = document.getElementById('study-search');
        if (inp) {
          inp.focus();
          inp.setSelectionRange(inp.value.length, inp.value.length);
        }
      };
    }

    // Test controls
    const testWeekSel = root.querySelector('#test-week-select');
    if (testWeekSel) {
      testWeekSel.onchange = (e) => {
        state.testWeek = e.target.value;
        loadTestWeekAnswers(state.testWeek);
        render();
      };
    }
    root.querySelectorAll('[data-test-reveal]').forEach((el) => {
      el.onclick = () => {
        const id = el.getAttribute('data-test-reveal');
        state.testRevealedMap[id] = !state.testRevealedMap[id];
        render();
      };
    });
    root.querySelectorAll('[data-test-ox]').forEach((el) => {
      el.onclick = () => {
        const id = el.getAttribute('data-test-ox');
        const type = el.getAttribute('data-type');
        const res = el.getAttribute('data-res');
        state.testAnswers[id] = Object.assign({}, state.testAnswers[id], {
          itemId: id,
          itemType: type,
          result: res,
        });
        render();
      };
    });

    // Review controls
    const revWeekSel = root.querySelector('#review-week-select');
    if (revWeekSel) {
      revWeekSel.onchange = (e) => {
        state.reviewWeek = e.target.value;
        render();
      };
    }
    root.querySelectorAll('[data-retry-res]').forEach((el) => {
      el.onclick = () => {
        const id = el.getAttribute('data-retry-res');
        const val = el.getAttribute('data-val');
        const rec = state.bundle.weeklyTests[state.reviewWeek];
        if (!rec) return;
        rec.answers = rec.answers.map((a) => (a.itemId === id ? Object.assign({}, a, { mondayRetryResult: val }) : a));
        rec.mondayCompleted = rec.answers.filter((a) => a.result === 'X').every((a) => a.mondayRetryResult);
        saveWeeklyTestRecord(rec);
        updateItemStatus(id, val === 're_review' ? 'review' : 'mastered');
      };
    });
    root.querySelectorAll('[data-chip-word]').forEach((el) => {
      el.onclick = () => {
        const w = el.getAttribute('data-chip-word');
        const lines = getMondayOutputsForWeek(state.reviewWeek);
        const line = Object.assign({}, lines[state.reviewActiveLine - 1]);
        line.usedWords = line.usedWords ? (line.usedWords.includes(w) ? line.usedWords : `${line.usedWords}, ${w}`) : w;
        saveMondayLine(line);
        render();
      };
    });
    root.querySelectorAll('[data-line-field]').forEach((el) => {
      el.onfocus = () => {
        state.reviewActiveLine = Number(el.getAttribute('data-line-no'));
      };
      el.oninput = (e) => {
        const no = Number(el.getAttribute('data-line-no'));
        const field = el.getAttribute('data-line-field');
        const lines = getMondayOutputsForWeek(state.reviewWeek);
        const line = Object.assign({}, lines[no - 1]);
        line[field] = e.target.value;
        saveMondayLine(line);
      };
    });
    root.querySelectorAll('[data-line-done]').forEach((el) => {
      el.onclick = () => {
        const no = Number(el.getAttribute('data-line-done'));
        const lines = getMondayOutputsForWeek(state.reviewWeek);
        const line = Object.assign({}, lines[no - 1]);
        line.completed = !line.completed;
        saveMondayLine(line);
        render();
      };
    });

    // Slang controls
    const slangSearch = root.querySelector('#slang-search');
    if (slangSearch) {
      slangSearch.oninput = (e) => {
        state.slangSearch = e.target.value;
        render();
        const inp = document.getElementById('slang-search');
        if (inp) {
          inp.focus();
          inp.setSelectionRange(inp.value.length, inp.value.length);
        }
      };
    }
    root.querySelectorAll('[data-slang-filter]').forEach((el) => {
      el.onclick = () => {
        state.slangFilter = el.getAttribute('data-slang-filter');
        render();
      };
    });

    // Settings controls
    root.querySelectorAll('[data-st-theme]').forEach((el) => {
      el.onclick = () => {
        const t = el.getAttribute('data-st-theme');
        if (state.stDraft.selectedThemes.includes(t)) {
          if (state.stDraft.selectedThemes.length > 1) {
            state.stDraft.selectedThemes = state.stDraft.selectedThemes.filter((x) => x !== t);
          }
        } else {
          state.stDraft.selectedThemes = state.stDraft.selectedThemes.concat([t]);
        }
        render();
      };
    });
    root.querySelectorAll('[data-st-period]').forEach((el) => {
      el.onclick = () => {
        state.stDraft.goalPeriod = el.getAttribute('data-st-period');
        render();
      };
    });
    root.querySelectorAll('[data-st-step]').forEach((el) => {
      el.onclick = () => {
        const s = el.getAttribute('data-st-step');
        if (s === 'w-dec') state.stDraft.goalWordCount = Math.max(1, state.stDraft.goalWordCount - 1);
        if (s === 'w-inc') state.stDraft.goalWordCount += 1;
        if (s === 's-dec') state.stDraft.goalSentenceCount = Math.max(1, state.stDraft.goalSentenceCount - 1);
        if (s === 's-inc') state.stDraft.goalSentenceCount += 1;
        render();
      };
    });
    root.querySelectorAll('[data-st-accent]').forEach((el) => {
      el.onclick = () => {
        state.stDraft.ttsAccent = el.getAttribute('data-st-accent');
        render();
      };
    });
    root.querySelectorAll('[data-st-rate]').forEach((el) => {
      el.onclick = () => {
        state.stDraft.ttsRate = Number(el.getAttribute('data-st-rate'));
        render();
      };
    });
    const stDate = root.querySelector('#st-date');
    if (stDate) stDate.onchange = (e) => (state.stDraft.targetDate = e.target.value);
    const stEmail = root.querySelector('#st-email');
    if (stEmail) stEmail.oninput = (e) => (state.stDraft.email = e.target.value);

    const stForm = root.querySelector('#settings-form');
    if (stForm) {
      stForm.onsubmit = async (e) => {
        e.preventDefault();
        const prevEmail = state.bundle.profile.email.toLowerCase();
        const nextEmail = state.stDraft.email.trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) return;
        if (prevEmail !== nextEmail) {
          state.bundle = await loginWithEmail({
            email: nextEmail,
            selectedThemes: state.stDraft.selectedThemes,
            targetDate: state.stDraft.targetDate,
            goalPeriod: state.stDraft.goalPeriod,
            goalWordCount: state.stDraft.goalWordCount,
            goalSentenceCount: state.stDraft.goalSentenceCount,
          });
          state.bundle.profile.ttsAccent = state.stDraft.ttsAccent;
          state.bundle.profile.ttsRate = state.stDraft.ttsRate;
          await syncProfile(state.bundle.profile);
          saveLocalBundle(state.bundle);
        } else {
          state.bundle.profile = Object.assign({}, state.stDraft, { email: nextEmail });
          saveLocalBundle(state.bundle);
          await syncProfile(state.bundle.profile);
        }
        state.showSettings = false;
        render();
      };
    }

    const importInput = root.querySelector('#import-json-input');
    if (importInput) {
      importInput.onchange = async (e) => {
        const f = e.target.files && e.target.files[0];
        if (!f) return;
        try {
          const parsed = JSON.parse(await f.text());
          state.bundle = Object.assign(emptyBundle(), state.bundle, parsed);
          saveLocalBundle(state.bundle);
          state.showSettings = false;
          render();
        } catch {}
      };
    }

    // Schedule modal controls
    root.querySelectorAll('[data-sched-week]').forEach((el) => {
      el.onclick = () => {
        state.scheduleWeek = el.getAttribute('data-sched-week');
        render();
      };
    });
    root.querySelectorAll('[data-toggle-day]').forEach((el) => {
      el.onclick = () => toggleDayStatus(Number(el.getAttribute('data-toggle-day')));
    });
    root.querySelectorAll('[data-sched-jump]').forEach((el) => {
      el.onclick = () => {
        const day = Number(el.getAttribute('data-sched-jump'));
        const role = el.getAttribute('data-role');
        state.showScheduleModal = false;
        state.selectedDay = day;
        state.activeTab = role === 'sunday_test' ? 'test' : role === 'monday_review' ? 'review' : 'study';
        render();
      };
    });

    // Add item form
    const addForm = root.querySelector('#add-item-form');
    if (addForm) {
      addForm.onsubmit = (e) => {
        e.preventDefault();
        const type = root.querySelector('#add-type').value;
        const english = root.querySelector('#add-en').value.trim();
        const korean = root.querySelector('#add-ko').value.trim();
        const meta = root.querySelector('#add-meta').value.trim();
        const tip = root.querySelector('#add-tip').value.trim();
        if (!english || !korean) return;
        const dayMeta = getThemeForDay(state.selectedDay);
        const item = {
          id: 'CUSTOM-' + Date.now(),
          week: dayMeta.week,
          day: state.selectedDay,
          type,
          theme: dayMeta.theme,
          english,
          korean,
          meta: meta || (type === 'slang' ? '[손님/비즈니스 OK]' : '직접 추가'),
          tip: tip || '실전 활용 메모',
          blankEnglish:
            type === 'sentence'
              ? english.split(' ').map((w, i) => (i % 3 === 2 ? '_____' : w)).join(' ')
              : undefined,
          safetyTag: type === 'slang' ? meta || '[손님/비즈니스 OK]' : undefined,
          status: 'unstudied',
        };
        state.bundle.customItems.push(item);
        saveLocalBundle(state.bundle);
        if (sb && state.bundle.profile) {
          sb.from('custom_study_items')
            .upsert({ id: item.id, user_id: state.bundle.profile.id, item_data: item })
            .then(() => {});
        }
        state.showAddModal = false;
        render();
      };
    }

    // Generic data-action handlers
    root.querySelectorAll('[data-action]').forEach((el) => {
      el.onclick = async () => {
        const act = el.getAttribute('data-action');
        if (act === 'open-settings') {
          state.stDraft = JSON.parse(JSON.stringify(state.bundle.profile));
          state.showSettings = true;
          render();
          checkCloudConnection().then(() => {
            if (state.showSettings) render();
          });
        } else if (act === 'close-settings') {
          state.showSettings = false;
          render();
        } else if (act === 'open-schedule') {
          state.showScheduleModal = true;
          render();
        } else if (act === 'close-schedule') {
          state.showScheduleModal = false;
          render();
        } else if (act === 'open-add-item') {
          state.showAddModal = true;
          render();
        } else if (act === 'close-add-item') {
          state.showAddModal = false;
          render();
        } else if (act === 'fc-flip') {
          state.fcRevealed = !state.fcRevealed;
          render();
        } else if (act === 'fc-toggle-hide') {
          state.fcHide = state.fcHide === 'korean' ? 'english' : 'korean';
          state.fcRevealed = false;
          render();
        } else if (act === 'fc-prev') {
          state.fcIndex = Math.max(0, state.fcIndex - 1);
          state.fcRevealed = false;
          render();
        } else if (act === 'fc-next') {
          state.fcIndex += 1;
          state.fcRevealed = false;
          render();
        } else if (act === 'test-reveal-all') {
          state.testRevealAll = !state.testRevealAll;
          render();
        } else if (act === 'test-toggle-dir') {
          state.testDirection = state.testDirection === 'en_to_ko' ? 'ko_to_en' : 'en_to_ko';
          render();
        } else if (act === 'save-weekly-test') {
          const wkItems = getAllItems().filter((i) => i.week === state.testWeek);
          const answers = wkItems.map((it) => ({
            itemId: it.id,
            itemType: it.type,
            result: state.testAnswers[it.id]?.result || null,
            mondayRetryResult: state.testAnswers[it.id]?.mondayRetryResult || null,
          }));
          const ok = answers.filter((a) => a.result === 'O').length;
          const ng = answers.filter((a) => a.result === 'X').length;
          const scorePercent = wkItems.length ? Math.round((ok / wkItems.length) * 100) : 0;
          saveWeeklyTestRecord({
            week: state.testWeek,
            wordDirection: state.testDirection,
            answers,
            scorePercent,
            completedAt: new Date().toISOString(),
            mondayCompleted: false,
            weeklyNote: '',
          });
          state.testNotice = `${state.testWeek} 테스트 저장 완료! X 항목 ${ng}개가 월요일 오답 노트로 자동 전송되었습니다.`;
          render();
        } else if (act === 'review-toggle-en') {
          state.reviewHideEn = !state.reviewHideEn;
          render();
        } else if (act === 'spin-slang') {
          const all = getAllItems().filter((i) => i.type === 'slang');
          if (!all.length) return;
          const first = all[Math.floor(Math.random() * all.length)];
          if (first.english.length < 42 && all.length > 1) {
            const others = all.filter((s) => s.id !== first.id);
            const second = others[Math.floor(Math.random() * others.length)];
            state.slangPicked = [first, second];
            state.slangModeLabel = '2개 배정 모드 (42자 미만 짧은 표현)';
          } else {
            state.slangPicked = [first];
            state.slangModeLabel = '1개 집중 모드 (42자 이상 긴 문장)';
          }
          render();
        } else if (act === 'export-json') {
          const blob = new Blob([JSON.stringify(state.bundle, null, 2)], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `maison365-backup-${new Date().toISOString().slice(0, 10)}.json`;
          a.click();
          URL.revokeObjectURL(url);
        } else if (act === 'logout') {
          const tok = localStorage.getItem(DEVICE_TOKEN_KEY) || readCookie(DEVICE_TOKEN_KEY);
          if (sb && tok) await sb.from('device_sessions').delete().eq('device_token', tok);
          clearDeviceToken();
          state.bundle.profile = null;
          saveLocalBundle(state.bundle);
          state.showSettings = false;
          render();
        }
      };
    });
  }

  // ---------------------------------------------------------------------------
  // Bootstrap
  // ---------------------------------------------------------------------------
  render();
  Promise.all([restoreAutoSession(), checkCloudConnection()])
    .then(([restored]) => {
      state.bundle = restored;
      if (restored.profile && restored.profile.targetDate) {
        state.selectedDay = getCurrentDayNumber(restored.profile.targetDate);
      }
      loadTestWeekAnswers('W01');
    })
    .finally(() => {
      state.loading = false;
      render();
    });
})();
