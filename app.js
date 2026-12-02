(function () {
  'use strict';

  const DEVICE_TOKEN_KEY = 'maison365_device_token';
  const LOCAL_BUNDLE_KEY = 'maison365_local_bundle_v2';
  const SHARED_POOL_STORAGE_KEY = 'maison365_shared_pool_v1';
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

  function addDays(dateStr, days) {
    const d = parseISODate(dateStr);
    d.setDate(d.getDate() + days);
    return formatISODate(d);
  }

  function formatShortDate(dateStr) {
    const d = parseISODate(dateStr);
    return `${d.getMonth() + 1}.${d.getDate()}`;
  }

  function formatDisplayDate(dateStr) {
    const d = parseISODate(dateStr);
    return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
  }

  function getDDay(endDateStr) {
    const end = parseISODate(endDateStr);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((end - today) / 86400000);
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

  function shuffle(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  // ---------------------------------------------------------------------------
  // Week-Based Curriculum Generator (Global Themes + Per-Week Theme Override)
  // ---------------------------------------------------------------------------
  function getShortThemeLabel(themeName) {
    if (!themeName) return '학습';
    if (themeName.startsWith('세일즈')) return '세일즈·협상';
    if (themeName.startsWith('호텔')) return '호텔·VIP';
    if (themeName.startsWith('마케팅')) return '마케팅·실무';
    if (themeName.startsWith('럭셔리')) return '럭셔리 F&B';
    if (themeName.startsWith('바 스몰톡')) return '바 스몰톡';
    return themeName.split(' · ')[0];
  }

  function itemMatchesTheme(item, themeName) {
    if (!item || !themeName) return false;
    if (item.theme === themeName) return true;
    const prefix = themeName.split(' · ')[0].trim();
    return Boolean(prefix && item.theme && item.theme.startsWith(prefix));
  }

  function getEffectiveThemesForWeek(weekCode, profile) {
    const overrides = state.bundle.weekThemes || {};
    if (Array.isArray(overrides[weekCode]) && overrides[weekCode].length > 0) {
      return overrides[weekCode];
    }
    if (profile && Array.isArray(profile.selectedThemes) && profile.selectedThemes.length > 0) {
      return profile.selectedThemes;
    }
    return THEMES;
  }

  function isWeekThemeOverridden(weekCode) {
    const overrides = state.bundle.weekThemes || {};
    return Array.isArray(overrides[weekCode]) && overrides[weekCode].length > 0;
  }

  function getTestWeekday(profile) {
    if (profile && typeof profile.testWeekday === 'number' && profile.testWeekday >= 0 && profile.testWeekday <= 6) {
      return profile.testWeekday;
    }
    return 0; // 기본값: 일요일
  }

  function getSchedulePreviewText(testWd) {
    const t = typeof testWd === 'number' ? testWd : 0;
    const studyNames = [0, 1, 2, 3, 4].map((o) => WEEKDAYS_KO[(t + 2 + o) % 7]).join('·');
    const testName = WEEKDAYS_KO[t];
    const reviewName = WEEKDAYS_KO[(t + 1) % 7];
    return `학습: ${studyNames} → 테스트: ${testName} → 오답노트: ${reviewName}`;
  }

  function renderSplitProgressBar(masteredPct, reviewPct, heightClass) {
    const m = Math.max(0, Math.min(100, Number(masteredPct) || 0));
    const r = Math.max(0, Math.min(100 - m, Number(reviewPct) || 0));
    return `<div class="flex w-full overflow-hidden rounded-full bg-hotel-surface ${heightClass || 'h-2'}">
      ${m > 0 ? `<div class="h-full bg-status-done-text transition-all duration-300" style="width:${m}%"></div>` : ''}
      ${r > 0 ? `<div class="h-full bg-status-todo-text transition-all duration-300" style="width:${r}%"></div>` : ''}
    </div>`;
  }

  function buildWeeks(profile) {
    const startStr = profile.targetDate || '2026-12-01';
    const endStr = profile.endDate || addDays(startStr, 89);
    const start = parseISODate(startStr);
    const end = parseISODate(endStr);
    const totalDays = Math.max(7, Math.floor((end - start) / 86400000) + 1);
    const totalWeeks = Math.min(52, Math.max(1, Math.ceil(totalDays / 7)));

    // 테스트 요일 기준으로 7일 사이클 정렬: [학습 5일] → [테스트 1일] → [오답노트 1일]
    const testWd = getTestWeekday(profile);
    const firstStudyWd = (testWd + 2) % 7;
    const startDow = start.getDay();
    const backShift = (startDow - firstStudyWd + 7) % 7;
    const firstCycleStart = addDays(startStr, -backShift);

    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const elapsedDays = Math.floor((today - parseISODate(firstCycleStart)) / 86400000);
    const currentWeekNum = Math.min(totalWeeks, Math.max(1, Math.floor(elapsedDays / 7) + 1));

    const weeks = [];
    for (let w = 1; w <= totalWeeks; w++) {
      const wkCode = 'W' + String(w).padStart(2, '0');
      const wkStart = addDays(firstCycleStart, (w - 1) * 7);
      const wkEnd = addDays(wkStart, 6);
      const activeThemes = getEffectiveThemesForWeek(wkCode, profile);
      const isCustomTheme = isWeekThemeOverridden(wkCode);

      const days = [0, 1, 2, 3, 4].map((offset) => {
        const absDay = (w - 1) * 7 + (offset + 1);
        const dt = addDays(wkStart, offset);
        const wd = WEEKDAYS_KO[parseISODate(dt).getDay()];
        const assignedTheme = activeThemes[offset % activeThemes.length] || THEMES[0];
        return {
          absDay,
          slotIndex: offset,
          kind: 'study',
          date: dt,
          weekday: wd,
          shortTheme: getShortThemeLabel(assignedTheme),
          fullTheme: assignedTheme,
        };
      });
      const testDate = addDays(wkStart, 5);
      const reviewDate = addDays(wkStart, 6);
      const testDay = {
        slotIndex: 5,
        kind: 'test',
        date: testDate,
        weekday: WEEKDAYS_KO[parseISODate(testDate).getDay()],
        label: '테스트',
      };
      const reviewDay = {
        slotIndex: 6,
        kind: 'review',
        date: reviewDate,
        weekday: WEEKDAYS_KO[parseISODate(reviewDate).getDay()],
        label: '오답노트',
      };

      weeks.push({
        weekNum: w,
        weekCode: wkCode,
        startDate: wkStart,
        endDate: wkEnd,
        isCurrent: w === currentWeekNum,
        isCustomTheme,
        activeThemes,
        days,
        testDay,
        reviewDay,
      });
    }
    return { weeks, totalWeeks, currentWeekNum };
  }

  function rotateArray(arr, shift) {
    if (!arr.length) return [];
    const k = ((shift % arr.length) + arr.length) % arr.length;
    return arr.slice(k).concat(arr.slice(0, k));
  }

  function loadLocalSharedPool() {
    try {
      const raw = localStorage.getItem(SHARED_POOL_STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  function saveLocalSharedPool(poolMap) {
    try {
      localStorage.setItem(SHARED_POOL_STORAGE_KEY, JSON.stringify(poolMap || {}));
    } catch {}
  }

  function getAllAvailableThemes(profile) {
    const set = new Set(THEMES);
    if (profile && Array.isArray(profile.selectedThemes)) {
      profile.selectedThemes.forEach((t) => t && set.add(t));
    }
    const overrides = (state.bundle && state.bundle.weekThemes) || {};
    Object.values(overrides).forEach((arr) => {
      if (Array.isArray(arr)) arr.forEach((t) => t && set.add(t));
    });
    return Array.from(set);
  }

  async function ensureSharedPoolForTheme(weekCode, theme, profile, forceRetry) {
    if (!sb || !weekCode || !theme) return;
    if (weekCode === 'W01' && THEMES.includes(theme)) return;
    const poolKey = `${weekCode}::${theme}`;
    if (!forceRetry && Array.isArray(state.sharedPoolCache[poolKey]) && state.sharedPoolCache[poolKey].length > 0) {
      return;
    }
    if (state.loadingPoolKeys[poolKey]) return;

    state.loadingPoolKeys[poolKey] = true;
    delete state.failedPoolKeys[poolKey];
    render();

    try {
      // 1. 공용 캐시 테이블 먼저 조회 (이미 있으면 AI 호출 0회)
      const { data: cached } = await sb
        .from('shared_curriculum_pool')
        .select('items')
        .eq('pool_key', poolKey)
        .maybeSingle();

      if (cached && Array.isArray(cached.items) && cached.items.length > 0) {
        state.sharedPoolCache[poolKey] = cached.items;
        saveLocalSharedPool(state.sharedPoolCache);
        delete state.loadingPoolKeys[poolKey];
        render();
        return;
      }

      // 2. 최초 1회: Supabase Edge Function 호출해 새 표현 생성 및 공용 저장
      const { data, error } = await sb.functions.invoke('generate-week-content', {
        body: {
          weekCode,
          theme,
          wordCount: Math.max(15, Number((profile && profile.goalWordCount) || 12)),
          sentenceCount: Math.max(5, Number((profile && profile.goalSentenceCount) || 3)),
        },
      });

      if (!error && data && Array.isArray(data.items) && data.items.length > 0) {
        state.sharedPoolCache[poolKey] = data.items;
        saveLocalSharedPool(state.sharedPoolCache);
      } else {
        state.failedPoolKeys[poolKey] = true;
      }
    } catch {
      state.failedPoolKeys[poolKey] = true;
    } finally {
      delete state.loadingPoolKeys[poolKey];
      render();
    }
  }

  function ensureSharedPoolForSlot(weekNum, slotIndex, profile) {
    if (!sb || !profile) return;
    const wkCode = 'W' + String(weekNum).padStart(2, '0');
    const activeThemes = getEffectiveThemesForWeek(wkCode, profile);
    const slotTheme = activeThemes[slotIndex % activeThemes.length] || THEMES[0];
    ensureSharedPoolForTheme(wkCode, slotTheme, profile, false);
  }

  /**
   * 주차별 적용 테마(기본 테마 또는 해당 주차 커스텀 테마)에 속한 단어·예문·슬랭만 추출하고
   * 공용 AI 캐시(sharedPoolCache)가 있으면 우선 사용, 없으면 기본 데이터로 부드럽게 폴백합니다.
   */
  function getItemsForWeekSlot(weekNum, slotIndex, profile, allItems) {
    const wkCode = 'W' + String(weekNum).padStart(2, '0');
    const absDay = (weekNum - 1) * 7 + (slotIndex + 1);
    const activeThemes = getEffectiveThemesForWeek(wkCode, profile);
    const slotTheme = activeThemes[slotIndex % activeThemes.length] || THEMES[0];
    const poolKey = `${wkCode}::${slotTheme}`;

    const cachedPool = state.sharedPoolCache && state.sharedPoolCache[poolKey];
    const themePool =
      Array.isArray(cachedPool) && cachedPool.length > 0
        ? cachedPool
        : allItems.filter((i) => itemMatchesTheme(i, slotTheme));

    const maxWords = Math.max(1, Number(profile.goalWordCount || 12));
    const maxSents = Math.max(1, Number(profile.goalSentenceCount || 3));

    const rawWords = rotateArray(themePool.filter((i) => i.type === 'word'), slotIndex * 2).slice(0, maxWords);
    const rawSents = rotateArray(themePool.filter((i) => i.type === 'sentence'), slotIndex).slice(0, maxSents);
    const rawSlangs = rotateArray(themePool.filter((i) => i.type === 'slang'), slotIndex).slice(0, 2);

    const mapItem = (it) => {
      const mappedId = `${wkCode}-S${slotIndex}-${it.id}`;
      return Object.assign({}, it, {
        id: mappedId,
        week: wkCode,
        day: absDay,
        status: state.bundle.studyStatusMap[mappedId] || 'unstudied',
      });
    };

    const words = rawWords.map(mapItem);
    const sentences = rawSents.map(mapItem);
    const slangs = rawSlangs.map(mapItem);

    return {
      words,
      sentences,
      slangs,
      all: [...words, ...sentences, ...slangs],
    };
  }

  function getWeekStats(weekObj, profile, allItems) {
    let totalCount = 0;
    let masteredCount = 0;
    let reviewCount = 0;
    const dayStats = weekObj.days.map((d) => {
      const group = getItemsForWeekSlot(weekObj.weekNum, d.slotIndex, profile, allItems);
      const t = group.all.length;
      const mastered = group.all.filter((i) => i.status === 'mastered').length;
      const review = group.all.filter((i) => i.status === 'review').length;
      const studied = mastered + review;
      totalCount += t;
      masteredCount += mastered;
      reviewCount += review;
      const masteredPercent = t ? Math.round((mastered / t) * 100) : 0;
      const reviewPercent = t ? Math.round((review / t) * 100) : 0;
      const percent = t ? Math.min(100, Math.round((studied / t) * 100)) : 0;
      return {
        slotIndex: d.slotIndex,
        total: t,
        done: mastered,
        mastered,
        review,
        studied,
        isDone: t > 0 && mastered === t,
        masteredPercent,
        reviewPercent,
        percent,
      };
    });

    const studiedCount = masteredCount + reviewCount;
    const masteredPercent = totalCount ? Math.round((masteredCount / totalCount) * 100) : 0;
    const reviewPercent = totalCount ? Math.round((reviewCount / totalCount) * 100) : 0;
    const percent = totalCount ? Math.min(100, Math.round((studiedCount / totalCount) * 100)) : 0;
    const testRecord = state.bundle.weeklyTests[weekObj.weekCode];
    const allDaysDone = totalCount > 0 && masteredCount === totalCount;
    const isWeekCompleted = allDaysDone && Boolean(testRecord);

    return {
      totalCount,
      doneCount: masteredCount,
      masteredCount,
      reviewCount,
      studiedCount,
      masteredPercent,
      reviewPercent,
      percent,
      dayStats,
      allDaysDone,
      testRecord,
      isWeekCompleted,
    };
  }

  // ---------------------------------------------------------------------------
  // Persistence (Local + Supabase)
  // ---------------------------------------------------------------------------
  function emptyBundle() {
    return {
      profile: null,
      studyStatusMap: {},
      weekThemes: {},
      weeklyTests: {},
      mondayOutputs: {},
      customItems: [],
    };
  }

  function loadLocalBundle() {
    try {
      const raw =
        localStorage.getItem(LOCAL_BUNDLE_KEY) ||
        localStorage.getItem('maison365_local_bundle_v1');
      if (!raw) return emptyBundle();
      const parsed = JSON.parse(raw);
      if (parsed.profile && parsed.profile.sessionExpiresAt) {
        if (Date.now() > new Date(parsed.profile.sessionExpiresAt).getTime()) {
          return Object.assign(emptyBundle(), parsed, { profile: null });
        }
      }
      if (parsed.profile && !parsed.profile.endDate) {
        parsed.profile.endDate = addDays(parsed.profile.targetDate || '2026-12-01', 89);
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
    const start = String(row.target_date || '2026-12-01');
    const localProfile = loadLocalBundle().profile || {};
    return {
      id: String(row.id),
      email: String(row.email),
      selectedThemes: Array.isArray(row.selected_themes) ? row.selected_themes : [...THEMES],
      targetDate: start,
      endDate: row.end_date ? String(row.end_date) : localProfile.endDate || addDays(start, 89),
      testWeekday: typeof localProfile.testWeekday === 'number' ? localProfile.testWeekday : 0,
      goalWordCount: Number(row.goal_word_count || 12),
      goalSentenceCount: Number(row.goal_sentence_count || 3),
      ttsAccent: row.tts_accent || 'en-US',
      ttsRate: Number(row.tts_rate || 1.0),
      sessionExpiresAt: expiresAt,
    };
  }

  async function checkCloudConnection() {
    if (!sb) {
      state.dbStatus = 'local';
      return 'local';
    }
    try {
      const { error } = await sb.from('user_profiles').select('id').limit(1);
      state.dbStatus = error ? 'local' : 'cloud';
    } catch {
      state.dbStatus = 'local';
    }
    return state.dbStatus;
  }

  async function fetchUserBundleFromDB(userId, profile) {
    if (!sb) return Object.assign(loadLocalBundle(), { profile });
    const [studyRes, testRes, outRes, custRes] = await Promise.all([
      sb.from('study_progress').select('*').eq('user_id', userId),
      sb.from('weekly_test_records').select('*').eq('user_id', userId),
      sb.from('monday_outputs').select('*').eq('user_id', userId),
      sb.from('custom_study_items').select('*').eq('user_id', userId),
    ]);
    const studyStatusMap = {};
    (studyRes.data || []).forEach((r) => (studyStatusMap[r.item_id] = r.status));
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
    let weekThemes = {};
    const customItems = [];
    (custRes.data || []).forEach((r) => {
      if (r.item_data && r.item_data.__meta === 'weekThemes') {
        weekThemes = r.item_data.weekThemes || {};
        if (typeof r.item_data.testWeekday === 'number') {
          profile.testWeekday = r.item_data.testWeekday;
        }
      } else if (r.item_data) {
        customItems.push(r.item_data);
      }
    });
    const b = { profile, studyStatusMap, weekThemes, weeklyTests, mondayOutputs, customItems };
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

  async function safeUpsertProfileRow(existingId, payload) {
    // end_date 컬럼이 아직 DB에 없는 경우에도 에러 없이 자동 폴백
    if (!existingId) {
      let res = await sb.from('user_profiles').insert(payload).select('*').single();
      if (res.error && String(res.error.message || '').includes('end_date')) {
        const copy = Object.assign({}, payload);
        delete copy.end_date;
        res = await sb.from('user_profiles').insert(copy).select('*').single();
      }
      return res;
    } else {
      let res = await sb
        .from('user_profiles')
        .update(payload)
        .eq('id', existingId)
        .select('*')
        .single();
      if (res.error && String(res.error.message || '').includes('end_date')) {
        const copy = Object.assign({}, payload);
        delete copy.end_date;
        res = await sb
          .from('user_profiles')
          .update(copy)
          .eq('id', existingId)
          .select('*')
          .single();
      }
      return res;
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
        endDate: params.endDate,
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

    const payload = {
      email,
      selected_themes: params.selectedThemes,
      target_date: params.targetDate,
      end_date: params.endDate,
      goal_period: 'daily',
      goal_word_count: params.goalWordCount,
      goal_sentence_count: params.goalSentenceCount,
      updated_at: new Date().toISOString(),
    };

    const { data: pRow, error } = await safeUpsertProfileRow(
      existing ? existing.id : null,
      payload
    );
    if (error || !pRow) throw error || new Error('프로필 저장 실패');

    await sb.from('device_sessions').upsert({
      device_token: deviceToken,
      user_id: pRow.id,
      user_agent: navigator.userAgent || '',
      expires_at: expiresAt,
      last_seen_at: new Date().toISOString(),
    });

    const mapped = mapDbProfile(pRow, expiresAt);
    mapped.endDate = params.endDate;
    return await fetchUserBundleFromDB(pRow.id, mapped);
  }

  async function syncProfile(p) {
    if (!sb) return;
    await safeUpsertProfileRow(p.id, {
      email: p.email.trim().toLowerCase(),
      selected_themes: p.selectedThemes,
      target_date: p.targetDate,
      end_date: p.endDate,
      goal_period: 'daily',
      goal_word_count: p.goalWordCount,
      goal_sentence_count: p.goalSentenceCount,
      tts_accent: p.ttsAccent,
      tts_rate: p.ttsRate,
      updated_at: new Date().toISOString(),
    });
  }

  // ---------------------------------------------------------------------------
  // App State (No Bottom Tabs — Clean Linear Drill-Down Navigation)
  // views: 'home' | 'week' | 'test' | 'review'
  // ---------------------------------------------------------------------------
  const state = {
    loading: true,
    dbStatus: isSupabaseConfigured ? 'checking' : 'local',
    bundle: emptyBundle(),
    view: 'home',
    activeWeekNum: 1,
    activeSlotIndex: 0, // 0..4 study, 5 test, 6 review
    shouldCenterFocusWeek: true,
    shouldCenterActiveChip: false,
    // Modals
    showThemeModal: false,
    themeModalScope: 'global', // 'global' | 'week'
    showSettingsModal: false,
    showSlangModal: false,
    stDraft: null,
    // Onboarding
    obThemes: [...THEMES],
    obCustomThemes: [],
    obThemeDraft: '',
    obStartDate: '2026-12-01',
    obEndDate: '2027-02-28',
    obWords: 12,
    obSentences: 3,
    obEmail: '',
    obError: '',
    // Week Study view
    studyMode: 'list', // 'list' | 'flashcard'
    studyOnlyReview: false,
    studyListHide: 'none', // 'none' | 'english' | 'korean'
    studyRevealedMap: {},
    studyExpandedId: null,
    fcHide: 'korean',
    fcIndex: 0,
    fcRevealed: false,
    // Daily Writing Practice + AI Grammar Check
    practiceDrafts: {},
    practiceKoDrafts: {},
    practiceResults: {},
    practiceLoading: {},
    practiceErrors: {},
    // Weekly Test (Card Quiz: 12 words + 3 sentences + 1~2 slangs)
    testQueue: [],
    testIndex: 0,
    testRevealed: false,
    testAnswers: {},
    testFinished: false,
    testDirection: 'en_to_ko',
    // Review (Wrong Notes + 3-Line Output + Review Queue)
    reviewHideEn: true,
    reviewActiveLine: 1,
    // Slang Roulette Modal
    slangPicked: [],
    slangModeLabel: '',
    // Shared AI Curriculum Pool Cache
    sharedPoolCache: loadLocalSharedPool(),
    loadingPoolKeys: {},
    failedPoolKeys: {},
  };

  async function syncUserMeta() {
    if (!sb || !state.bundle.profile) return;
    await sb.from('custom_study_items').upsert({
      id: 'META-WEEK-THEMES-' + state.bundle.profile.id,
      user_id: state.bundle.profile.id,
      item_data: {
        __meta: 'weekThemes',
        weekThemes: state.bundle.weekThemes || {},
        testWeekday: getTestWeekday(state.bundle.profile),
      },
    });
  }

  async function checkPracticeGrammar(slotKey, theme) {
    const sentence = (state.practiceDrafts[slotKey] || '').trim();
    const koreanIntent = (state.practiceKoDrafts[slotKey] || '').trim();
    if (!sentence) {
      state.practiceErrors[slotKey] = '영어 문장을 먼저 입력해 주세요.';
      render();
      return;
    }
    if (!sb) {
      state.practiceErrors[slotKey] = '클라우드 연결 시 AI 어법 검사를 사용할 수 있습니다.';
      render();
      return;
    }
    state.practiceLoading[slotKey] = true;
    delete state.practiceErrors[slotKey];
    render();
    try {
      const { data, error } = await sb.functions.invoke('generate-week-content', {
        body: {
          action: 'check_grammar',
          sentence,
          koreanIntent,
          theme,
        },
      });
      if (!error && data && data.result) {
        state.practiceResults[slotKey] = data.result;
      } else {
        state.practiceErrors[slotKey] = '어법 검사에 실패했습니다. 잠시 후 다시 시도해 주세요.';
      }
    } catch {
      state.practiceErrors[slotKey] = '어법 검사 중 오류가 발생했습니다.';
    } finally {
      delete state.practiceLoading[slotKey];
      render();
    }
  }

  function getAllItems() {
    const merged = [...(window.SEED_STUDY_ITEMS || []), ...(state.bundle.customItems || [])];
    return merged.map((it) =>
      Object.assign({}, it, {
        status: state.bundle.studyStatusMap[it.id] || it.status || 'unstudied',
      })
    );
  }

  function updateItemStatus(itemId, status) {
    // 같은 상태를 다시 누르면 미완료(unstudied)로 토글
    const current = state.bundle.studyStatusMap[itemId] || 'unstudied';
    const next = current === status ? 'unstudied' : status;
    state.bundle.studyStatusMap[itemId] = next;
    saveLocalBundle(state.bundle);
    if (sb && state.bundle.profile) {
      sb.from('study_progress')
        .upsert({
          user_id: state.bundle.profile.id,
          item_id: itemId,
          status: next,
          updated_at: new Date().toISOString(),
        })
        .then(() => {});
    }
    render();
  }

  function startWeeklyTest(weekNum) {
    const profile = state.bundle.profile;
    const allItems = getAllItems();
    const weekWords = [];
    const weekSentences = [];
    const weekSlangs = [];

    for (let s = 0; s < 5; s++) {
      const g = getItemsForWeekSlot(weekNum, s, profile, allItems);
      weekWords.push(...g.words);
      weekSentences.push(...g.sentences);
      weekSlangs.push(...g.slangs);
    }

    // 재암기 항목 최우선 + 나머지 랜덤 선별 (단어 12 + 예문 3 + 슬랭 1~2)
    const pickPrioritized = (arr, limit) => {
      const reviews = shuffle(arr.filter((i) => i.status === 'review'));
      const others = shuffle(arr.filter((i) => i.status !== 'review'));
      return [...reviews, ...others].slice(0, limit);
    };

    const selectedWords = pickPrioritized(weekWords, 12);
    const selectedSentences = pickPrioritized(weekSentences, 3);
    // 슬랭: 첫 번째 슬랭이 42자 미만이면 2개, 이상이면 1개
    const shuffledSlangs = pickPrioritized(weekSlangs, 2);
    const selectedSlangs =
      shuffledSlangs.length > 1 && shuffledSlangs[0].english.length < 42
        ? shuffledSlangs.slice(0, 2)
        : shuffledSlangs.slice(0, 1);

    state.testQueue = [...selectedWords, ...selectedSentences, ...selectedSlangs];
    state.testIndex = 0;
    state.testRevealed = false;
    state.testAnswers = {};
    state.testFinished = false;
    state.activeWeekNum = weekNum;
    state.view = 'test';
    window.scrollTo(0, 0);
    render();
  }

  function finishWeeklyTest() {
    const wkCode = 'W' + String(state.activeWeekNum).padStart(2, '0');
    const answers = state.testQueue.map((it) => ({
      itemId: it.id,
      itemType: it.type,
      english: it.english,
      korean: it.korean,
      result: state.testAnswers[it.id] || 'X',
      mondayRetryResult: null,
    }));
    const ok = answers.filter((a) => a.result === 'O').length;
    const scorePercent = answers.length ? Math.round((ok / answers.length) * 100) : 0;

    // 틀린 항목은 자동으로 재암기 표시
    answers.forEach((a) => {
      if (a.result === 'X') {
        state.bundle.studyStatusMap[a.itemId] = 'review';
        if (sb && state.bundle.profile) {
          sb.from('study_progress')
            .upsert({
              user_id: state.bundle.profile.id,
              item_id: a.itemId,
              status: 'review',
              updated_at: new Date().toISOString(),
            })
            .then(() => {});
        }
      }
    });

    const record = {
      week: wkCode,
      wordDirection: state.testDirection,
      answers,
      scorePercent,
      completedAt: new Date().toISOString(),
      mondayCompleted: false,
      weeklyNote: '',
    };
    state.bundle.weeklyTests[wkCode] = record;
    saveLocalBundle(state.bundle);

    if (sb && state.bundle.profile) {
      sb.from('weekly_test_records')
        .upsert({
          user_id: state.bundle.profile.id,
          week: wkCode,
          word_direction: record.wordDirection,
          answers: record.answers,
          score_percent: record.scorePercent,
          completed_at: record.completedAt,
          monday_completed: false,
          weekly_note: '',
          updated_at: new Date().toISOString(),
        })
        .then(() => {});
    }

    state.testFinished = true;
    render();
  }

  function getMondayOutputsForWeek(wkCode) {
    const saved = state.bundle.mondayOutputs[wkCode] || [];
    return [1, 2, 3].map((no) => {
      const found = saved.find((l) => l.lineNo === no);
      if (found) return found;
      return {
        id: `${wkCode}-L${no}`,
        week: wkCode,
        lineNo: no,
        usedWords: '',
        englishSentence: '',
        koreanMeaning: '',
        completed: false,
      };
    });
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

  function spinSlang() {
    const all = getAllItems().filter((i) => i.type === 'slang');
    if (!all.length) return;
    const first = all[Math.floor(Math.random() * all.length)];
    if (first.english.length < 42 && all.length > 1) {
      const others = all.filter((s) => s.id !== first.id);
      const second = others[Math.floor(Math.random() * others.length)];
      state.slangPicked = [first, second];
      state.slangModeLabel = '짧은 표현 2개 배정';
    } else {
      state.slangPicked = [first];
      state.slangModeLabel = '긴 문장 1개 집중';
    }
  }

  // ---------------------------------------------------------------------------
  // 1. Onboarding View
  // ---------------------------------------------------------------------------
  function renderOnboarding() {
    const hasProfile = Boolean(state.bundle.profile);
    const obAvailableThemes = Array.from(new Set([...THEMES, ...(state.obCustomThemes || []), ...(state.obThemes || [])]));
    return `
      <div class="min-h-[100dvh] bg-white safe-top safe-bottom">
        <div class="mx-auto max-w-[430px] px-5 pt-6 pb-12">
          ${hasProfile ? `<div class="mb-4 flex items-center justify-between"><button type="button" data-action="go-home" class="inline-flex items-center gap-1 text-xs font-semibold text-hotel-navy"><i data-lucide="chevron-left" class="h-4 w-4"></i> 홈으로</button><span class="text-[11px] text-hotel-muted">초기 설정 화면</span></div>` : ''}
          <div class="mb-8 text-center">
            <div class="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-hotel-gold/40 bg-hotel-gold-soft">
              <i data-lucide="wine" class="h-5 w-5 text-hotel-gold"></i>
            </div>
            <p class="font-serif-brand text-2xl font-semibold tracking-[0.18em] text-hotel-navy">MAISON 365</p>
            <p class="mt-1 text-xs font-medium text-hotel-muted">나만의 맞춤형 실전 영어 365</p>
          </div>

          <form id="ob-form" class="space-y-6">
            <section>
              <div class="mb-2.5 flex items-center justify-between">
                <div>
                  <h2 class="text-sm font-semibold text-hotel-navy">관심 테마 선택 · 직접 입력</h2>
                  <p class="text-[11px] text-hotel-muted">추천 테마를 고르거나 원하는 주제를 직접 추가하세요</p>
                </div>
                <span class="shrink-0 text-xs font-medium text-hotel-gold">${state.obThemes.length}개 선택</span>
              </div>
              <div class="space-y-2">
                ${obAvailableThemes.map((t) => {
                  const active = state.obThemes.includes(t);
                  const isCustom = !THEMES.includes(t);
                  return `
                    <div class="flex items-center gap-1.5">
                      <button type="button" data-ob-theme="${esc(t)}"
                        class="flex min-w-0 flex-1 items-center justify-between rounded-2xl border px-4 py-3 text-left transition ${
                          active
                            ? 'border-hotel-gold bg-hotel-gold-soft/70 text-hotel-navy'
                            : 'border-hotel-line bg-white text-hotel-muted'
                        }">
                        <span class="flex min-w-0 items-center gap-1.5 pr-3 text-[13px] font-medium">
                          ${isCustom ? '<span class="shrink-0 rounded-md bg-hotel-navy-soft px-1.5 py-0.5 text-[10px] font-bold text-hotel-navy">맞춤</span>' : ''}
                          <span class="truncate">${esc(t)}</span>
                        </span>
                        <span class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                          active ? 'border-hotel-navy bg-hotel-navy text-white' : 'border-hotel-line bg-white'
                        }">${active ? '<i data-lucide="check" class="h-3 w-3"></i>' : ''}</span>
                      </button>
                      ${isCustom ? `<button type="button" data-ob-remove-theme="${esc(t)}" title="테마 삭제" class="flex h-11 w-10 shrink-0 items-center justify-center rounded-2xl border border-status-todo-border bg-status-todo-bg text-status-todo-text active:scale-95"><i data-lucide="x" class="h-4 w-4"></i></button>` : ''}
                    </div>`;
                }).join('')}
              </div>
              <div class="mt-2.5 flex items-center gap-2">
                <input id="ob-custom-theme-input" type="text" maxlength="40" value="${esc(state.obThemeDraft)}" placeholder="새 테마 직접 입력 (예: 와인 소믈리에, 해외 여행)"
                  class="min-w-0 flex-1 rounded-2xl border border-hotel-line bg-hotel-surface px-3.5 py-2.5 text-xs text-hotel-navy outline-none focus:border-hotel-gold focus:bg-white" />
                <button type="button" id="ob-add-theme-btn" class="shrink-0 rounded-2xl border border-hotel-gold/50 bg-hotel-gold-soft px-4 py-2.5 text-xs font-bold text-hotel-navy active:scale-95">추가</button>
              </div>
            </section>

            <section>
              <h2 class="mb-2.5 flex items-center gap-1.5 text-sm font-semibold text-hotel-navy">
                <i data-lucide="calendar" class="h-4 w-4 text-hotel-gold"></i>
                목표 기간 (시작일 ~ 마감일)
              </h2>
              <div class="grid grid-cols-2 gap-2.5">
                <div>
                  <label class="mb-1 block text-[11px] font-medium text-hotel-muted">시작일</label>
                  <input id="ob-start" type="date" value="${esc(state.obStartDate)}"
                    class="w-full rounded-2xl border border-hotel-line bg-hotel-surface px-3 py-3 text-xs font-semibold text-hotel-navy outline-none focus:border-hotel-gold focus:bg-white" />
                </div>
                <div>
                  <label class="mb-1 block text-[11px] font-medium text-hotel-muted">마감일</label>
                  <input id="ob-end" type="date" value="${esc(state.obEndDate)}"
                    class="w-full rounded-2xl border border-hotel-line bg-hotel-surface px-3 py-3 text-xs font-semibold text-hotel-navy outline-none focus:border-hotel-gold focus:bg-white" />
                </div>
              </div>
            </section>

            <section>
              <h2 class="mb-2.5 text-sm font-semibold text-hotel-navy">하루 목표 학습량</h2>
              <div class="grid grid-cols-2 gap-3">
                <div class="rounded-2xl border border-hotel-line bg-white p-3.5">
                  <p class="text-[11px] font-medium text-hotel-muted">일일 단어</p>
                  <div class="mt-2 flex items-center justify-between">
                    <button type="button" data-ob-step="w-dec" class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-hotel-line text-hotel-navy"><i data-lucide="minus" class="h-3.5 w-3.5"></i></button>
                    <div class="flex items-baseline justify-center">
                      <input id="ob-words-input" type="number" inputmode="numeric" min="1" max="100" value="${state.obWords}" class="w-12 bg-transparent text-center font-serif-brand text-xl font-semibold text-hotel-navy outline-none focus:rounded-lg focus:bg-hotel-surface" />
                      <span class="font-sans text-xs text-hotel-muted">개</span>
                    </div>
                    <button type="button" data-ob-step="w-inc" class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-hotel-line text-hotel-navy"><i data-lucide="plus" class="h-3.5 w-3.5"></i></button>
                  </div>
                </div>
                <div class="rounded-2xl border border-hotel-line bg-white p-3.5">
                  <p class="text-[11px] font-medium text-hotel-muted">일일 문장</p>
                  <div class="mt-2 flex items-center justify-between">
                    <button type="button" data-ob-step="s-dec" class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-hotel-line text-hotel-navy"><i data-lucide="minus" class="h-3.5 w-3.5"></i></button>
                    <div class="flex items-baseline justify-center">
                      <input id="ob-sentences-input" type="number" inputmode="numeric" min="1" max="50" value="${state.obSentences}" class="w-12 bg-transparent text-center font-serif-brand text-xl font-semibold text-hotel-gold outline-none focus:rounded-lg focus:bg-hotel-surface" />
                      <span class="font-sans text-xs text-hotel-muted">개</span>
                    </div>
                    <button type="button" data-ob-step="s-inc" class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-hotel-line text-hotel-navy"><i data-lucide="plus" class="h-3.5 w-3.5"></i></button>
                  </div>
                </div>
              </div>
            </section>

            <section>
              <label class="mb-2 flex items-center gap-1.5 text-sm font-semibold text-hotel-navy">
                <i data-lucide="mail" class="h-4 w-4 text-hotel-gold"></i>
                이메일 입력 (비밀번호 없음 · 30일 자동 유지)
              </label>
              <input id="ob-email" type="email" inputmode="email" placeholder="name@hotel.com" value="${esc(state.obEmail)}"
                class="w-full rounded-2xl border border-hotel-line bg-hotel-surface px-4 py-3.5 text-sm text-hotel-navy outline-none focus:border-hotel-gold focus:bg-white" />
              ${state.obError ? `<p class="mt-2 text-xs font-medium text-status-todo-text">${esc(state.obError)}</p>` : ''}
            </section>

            <button type="submit" class="flex w-full items-center justify-center gap-2 rounded-2xl bg-hotel-navy py-4 text-sm font-semibold text-white shadow-card active:scale-[0.99]">
              <i data-lucide="sparkles" class="h-4 w-4 text-hotel-gold"></i>
              학습 시작하기
            </button>
          </form>
        </div>
      </div>`;
  }

  // ---------------------------------------------------------------------------
  // 2. Home View (Slim Hero Progress + CTA + Week Cards, NO Bottom Tabs)
  // ---------------------------------------------------------------------------
  function renderHome(profile, allItems) {
    const { weeks, totalWeeks, currentWeekNum } = buildWeeks(profile);
    const weekStatsList = weeks.map((w) => ({
      week: w,
      stats: getWeekStats(w, profile, allItems),
    }));

    // 총진도율 = 완료 + 재암기 포함 (주차별 평균) 및 완료 / 재암기 분리 비율
    const len = weekStatsList.length || 1;
    const avgMastered = weekStatsList.length
      ? Math.round(weekStatsList.reduce((acc, item) => acc + item.stats.masteredPercent, 0) / len)
      : 0;
    const avgReview = weekStatsList.length
      ? Math.round(weekStatsList.reduce((acc, item) => acc + item.stats.reviewPercent, 0) / len)
      : 0;
    const avgProgress = weekStatsList.length
      ? Math.min(100, Math.round(weekStatsList.reduce((acc, item) => acc + item.stats.percent, 0) / len))
      : 0;

    const isWeekDone = (x) => x.stats.isWeekCompleted || x.stats.masteredPercent === 100;
    const focusEntry =
      weekStatsList.find((x) => !isWeekDone(x)) ||
      weekStatsList[weekStatsList.length - 1] ||
      weekStatsList[0];
    const dDay = getDDay(profile.endDate);
    const dDayText = dDay > 0 ? `D-${dDay}` : dDay === 0 ? 'D-DAY' : `D+${Math.abs(dDay)}`;
    const completedWeeksCount = weekStatsList.filter((x) => isWeekDone(x)).length;
    const scheduleHint = getSchedulePreviewText(getTestWeekday(profile));

    return `
      <div class="space-y-5 pb-10">
        <!-- Top Minimal Header: Logo + [테마] + [설정] -->
        <header class="flex items-center justify-between pt-1">
          <button type="button" data-action="open-onboarding" class="text-left active:opacity-75">
            <p class="font-serif-brand text-xl font-semibold tracking-[0.14em] text-hotel-navy">MAISON 365</p>
            <p class="text-[11px] font-medium text-hotel-muted">${formatDisplayDate(profile.targetDate)} ~ ${formatDisplayDate(profile.endDate)}</p>
          </button>
          <div class="flex items-center gap-1.5">
            <button type="button" data-action="open-theme"
              class="inline-flex items-center gap-1 rounded-full border border-hotel-line bg-white px-3 py-1.5 text-xs font-semibold text-hotel-navy shadow-soft">
              <i data-lucide="sliders-horizontal" class="h-3.5 w-3.5 text-hotel-gold"></i>
              테마
            </button>
            <button type="button" data-action="open-settings"
              class="inline-flex items-center gap-1 rounded-full border border-hotel-line bg-white px-3 py-1.5 text-xs font-semibold text-hotel-navy shadow-soft">
              <i data-lucide="settings-2" class="h-3.5 w-3.5 text-hotel-navy"></i>
              설정
            </button>
          </div>
        </header>

        <!-- Hero Card: 총 진도율(완료+재암기 분리 표시) + 바로 학습 CTA -->
        <section class="rounded-3xl border border-hotel-gold/35 bg-white p-5 shadow-card">
          <div class="flex items-center justify-between">
            <span class="rounded-full bg-hotel-gold-soft px-2.5 py-1 text-[11px] font-bold text-hotel-gold">${dDayText} · 총 ${totalWeeks}주 과정</span>
            <span class="text-xs font-semibold text-hotel-muted">완료 ${completedWeeksCount} / ${totalWeeks}주</span>
          </div>

          <div class="mt-4 flex items-end justify-between">
            <div>
              <p class="text-xs font-semibold text-hotel-muted">전체 총 진도율 (완료+재암기)</p>
              <p class="mt-1 text-[13px] font-medium text-hotel-navy">
                일일 목표 · 단어 ${profile.goalWordCount}개 / 문장 ${profile.goalSentenceCount}개
              </p>
            </div>
            <p class="font-serif-brand text-4xl font-bold leading-none text-hotel-navy">
              ${avgProgress}<span class="ml-0.5 font-sans text-base font-semibold text-hotel-gold">%</span>
            </p>
          </div>

          <div class="mt-3.5">
            ${renderSplitProgressBar(avgMastered, avgReview, 'h-2.5')}
            <div class="mt-2 flex flex-wrap items-center justify-between gap-1 text-[11px]">
              <div class="flex items-center gap-3">
                <span class="inline-flex items-center gap-1 font-semibold text-status-done-text"><span class="h-2 w-2 rounded-full bg-status-done-text"></span>완료 ${avgMastered}%</span>
                <span class="inline-flex items-center gap-1 font-semibold text-status-todo-text"><span class="h-2 w-2 rounded-full bg-status-todo-text"></span>재암기 ${avgReview}%</span>
              </div>
              <span class="text-[10px] text-hotel-muted">${esc(scheduleHint)}</span>
            </div>
          </div>

          <button type="button" data-open-week="${focusEntry.week.weekNum}"
            class="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-hotel-navy py-3.5 text-sm font-semibold text-white shadow-soft active:scale-[0.99]">
            ${focusEntry.week.weekNum}주차 학습 이어하기 (${focusEntry.stats.percent}%)
            <i data-lucide="arrow-right" class="h-4 w-4 text-hotel-gold"></i>
          </button>
        </section>

        <!-- Slang Roulette Quick Banner -->
        <button type="button" data-action="open-slang"
          class="flex w-full items-center justify-between rounded-2xl border border-hotel-line bg-hotel-gold-soft/45 px-4 py-3 text-left transition active:scale-[0.99]">
          <div class="flex items-center gap-2.5">
            <span class="flex h-8 w-8 items-center justify-center rounded-xl bg-white text-hotel-gold shadow-sm">
              <i data-lucide="dices" class="h-4 w-4"></i>
            </span>
            <div>
              <p class="text-xs font-bold text-hotel-navy">오늘의 슬랭 룰렛 뽑기</p>
              <p class="text-[11px] text-hotel-muted">바 · 세일즈 원어민 슬랭 1~2개 랜덤 복습</p>
            </div>
          </div>
          <i data-lucide="chevron-right" class="h-4 w-4 text-hotel-gold"></i>
        </button>

        <!-- Weekly Curriculum Cards -->
        <section class="space-y-3">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-bold text-hotel-navy">주차별 학습 로드맵</h2>
            <span class="text-[11px] text-hotel-muted">주차를 탭해 학습 · 테스트 시작</span>
          </div>

          <div class="space-y-2.5">
            ${weekStatsList
              .map(({ week, stats }) => {
                const isGreen = stats.isWeekCompleted || stats.masteredPercent === 100;
                const isFocusWeek = focusEntry && focusEntry.week.weekNum === week.weekNum;
                const cardClass = isGreen
                  ? 'border-status-done-border bg-status-done-bg/70'
                  : isFocusWeek
                    ? 'border-hotel-gold bg-white shadow-card'
                    : 'border-hotel-line bg-white shadow-soft';
                const badgeClass = isGreen
                  ? 'bg-status-done-text text-white'
                  : 'bg-status-todo-bg text-status-todo-text border border-status-todo-border';
                const badgeLabel = isGreen ? '완료' : '진행중';

                return `
                  <button type="button" data-open-week="${week.weekNum}" ${isFocusWeek ? 'data-focus-week="true"' : ''}
                    class="w-full rounded-2xl border p-4 text-left transition active:scale-[0.99] ${cardClass}">
                    <div class="flex items-center justify-between">
                      <div class="flex items-center gap-1.5 flex-wrap">
                        <span class="font-serif-brand text-lg font-bold ${isGreen ? 'text-status-done-text' : 'text-hotel-navy'}">${week.weekNum}주차</span>
                        <span class="text-[11px] text-hotel-muted">${formatShortDate(week.startDate)} ~ ${formatShortDate(week.endDate)}</span>
                        ${isFocusWeek && !isGreen ? '<span class="rounded-full bg-hotel-gold-soft px-2 py-0.5 text-[10px] font-bold text-hotel-gold">진행할 주차</span>' : ''}
                        ${week.isCustomTheme ? '<span class="rounded-full bg-hotel-navy-soft px-2 py-0.5 text-[10px] font-bold text-hotel-navy">맞춤 테마</span>' : ''}
                      </div>
                      <span class="rounded-full px-2.5 py-0.5 text-[10px] font-bold ${badgeClass}">${badgeLabel}</span>
                    </div>

                    <!-- Split Mini Progress Bar (완료 + 재암기) -->
                    <div class="mt-3 flex items-center gap-2.5">
                      <div class="flex-1">${renderSplitProgressBar(stats.masteredPercent, stats.reviewPercent, 'h-1.5')}</div>
                      <span class="text-xs font-bold ${isGreen ? 'text-status-done-text' : 'text-hotel-navy'}">${stats.percent}%</span>
                    </div>
                    <div class="mt-1 flex items-center gap-2.5 text-[10px]">
                      <span class="font-semibold text-status-done-text">완료 ${stats.masteredPercent}%</span>
                      <span class="font-semibold text-status-todo-text">재암기 ${stats.reviewPercent}%</span>
                    </div>

                    <!-- Day Dots + Test Score -->
                    <div class="mt-2.5 flex items-center justify-between text-[11px]">
                      <div class="flex items-center gap-1">
                        ${stats.dayStats
                          .map(
                            (ds, i) => `
                          <span class="rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                            ds.isDone
                              ? 'bg-status-done-bg text-status-done-text border border-status-done-border'
                              : 'bg-status-todo-bg text-status-todo-text border border-status-todo-border'
                          }">${esc(week.days[i].weekday)}</span>`
                          )
                          .join('')}
                      </div>
                      ${
                        stats.testRecord
                          ? `<span class="font-semibold text-status-done-text">${week.testDay.weekday} 테스트 ${stats.testRecord.scorePercent}%</span>`
                          : `<span class="text-hotel-muted">${week.testDay.weekday} 테스트 예정</span>`
                      }
                    </div>
                  </button>`;
              })
              .join('')}
          </div>
        </section>
      </div>`;
  }

  // ---------------------------------------------------------------------------
  // 3. Week Detail & Study View (Compact 2-State Side Buttons + Flow CTAs)
  // ---------------------------------------------------------------------------
  function renderWeekView(profile, allItems) {
    const { weeks } = buildWeeks(profile);
    const weekObj = weeks.find((w) => w.weekNum === state.activeWeekNum) || weeks[0];
    const stats = getWeekStats(weekObj, profile, allItems);
    const isTestTab = state.activeSlotIndex === 5;
    const isReviewTab = state.activeSlotIndex === 6;
    const wrongCount = stats.testRecord
      ? stats.testRecord.answers.filter((a) => a.result === 'X').length
      : 0;

    let bodyHtml = '';

    if (isTestTab) {
      const rec = stats.testRecord;
      const okCnt = rec ? rec.answers.filter((a) => a.result === 'O').length : 0;
      const ngCnt = rec ? rec.answers.filter((a) => a.result === 'X').length : 0;
      bodyHtml = `
        <section class="rounded-3xl border border-hotel-gold/40 bg-white p-5 shadow-card space-y-4">
          <div class="flex items-center justify-between">
            <div>
              <span class="inline-flex items-center gap-1 rounded-full bg-hotel-gold-soft px-2.5 py-0.5 text-[11px] font-bold text-hotel-gold">${weekObj.testDay.weekday}요일 · ${formatShortDate(weekObj.testDay.date)}</span>
              <h2 class="mt-1.5 font-serif-brand text-xl font-bold text-hotel-navy">${weekObj.weekNum}주차 주간 테스트</h2>
            </div>
            <span class="flex h-11 w-11 items-center justify-center rounded-2xl bg-hotel-navy text-hotel-gold">
              <i data-lucide="clipboard-check" class="h-5 w-5"></i>
            </span>
          </div>

          <div class="rounded-2xl bg-hotel-surface p-3.5 text-xs text-hotel-muted space-y-1">
            <p class="font-semibold text-hotel-navy">출제 구성 · 단어 12개 + 예문 빈칸 3개 + 슬랭 1~2개</p>
            <p>이번 주에 <b>재암기</b>로 표시한 표현이 최우선으로 출제됩니다.</p>
            <p class="pt-1 text-[11px]">현재 주차 진도: <span class="font-bold text-status-done-text">완료 ${stats.masteredPercent}%</span> · <span class="font-bold text-status-todo-text">재암기 ${stats.reviewPercent}%</span> (총 ${stats.percent}%)</p>
          </div>

          ${
            rec
              ? `<div class="rounded-2xl border border-status-done-border bg-status-done-bg/60 p-4">
                  <div class="flex items-center justify-between">
                    <span class="text-xs font-bold text-status-done-text">최근 테스트 점수</span>
                    <span class="font-serif-brand text-2xl font-bold text-hotel-navy">${rec.scorePercent}%</span>
                  </div>
                  <p class="mt-1 text-[11px] text-hotel-muted">정답 ${okCnt}개 · 오답 ${ngCnt}개</p>
                </div>`
              : ''
          }

          <div class="space-y-2">
            <button type="button" data-start-test="${weekObj.weekNum}"
              class="flex w-full items-center justify-center gap-2 rounded-2xl bg-hotel-navy py-4 text-sm font-semibold text-white shadow-soft active:scale-[0.99]">
              <i data-lucide="play" class="h-4 w-4 text-hotel-gold"></i>
              ${rec ? '주간 테스트 다시 보기' : '주간 테스트 시작하기'}
            </button>
            ${
              rec
                ? `<button type="button" data-slot="6"
                    class="flex w-full items-center justify-center gap-2 rounded-2xl border border-status-done-border bg-status-done-bg py-3 text-xs font-bold text-status-done-text active:scale-[0.99]">
                    <i data-lucide="pen-tool" class="h-4 w-4"></i>
                    ${weekObj.reviewDay.weekday}요일 오답노트 작성하러 가기 ${wrongCount > 0 ? `(오답 ${wrongCount}개)` : '(만점!)'}
                  </button>`
                : ''
            }
          </div>
        </section>`;
    } else if (isReviewTab) {
      const wkCode = weekObj.weekCode;
      const rec = stats.testRecord;
      const wrong = rec ? (rec.answers || []).filter((a) => a.result === 'X') : [];
      const lines = getMondayOutputsForWeek(wkCode);
      const weekReviewItems = [];
      for (let s = 0; s < 5; s++) {
        const g = getItemsForWeekSlot(weekObj.weekNum, s, profile, allItems);
        weekReviewItems.push(...g.all.filter((i) => i.status === 'review'));
      }

      bodyHtml = `
        <div class="space-y-5">
          <div class="flex items-center justify-between rounded-2xl bg-hotel-surface px-4 py-3">
            <div>
              <p class="text-xs font-bold text-hotel-navy">${weekObj.reviewDay.weekday}요일 오답노트 · ${formatShortDate(weekObj.reviewDay.date)}</p>
              <p class="text-[11px] text-hotel-muted">${weekObj.testDay.weekday}요일 테스트 오답 복습 및 3줄 영작</p>
            </div>
            ${rec ? `<span class="rounded-full bg-status-done-bg px-2.5 py-1 text-[11px] font-bold text-status-done-text">테스트 ${rec.scorePercent}%</span>` : `<button type="button" data-slot="5" class="rounded-full bg-hotel-navy px-3 py-1.5 text-[11px] font-semibold text-white">${weekObj.testDay.weekday} 테스트 먼저 보기</button>`}
          </div>

          ${
            !rec
              ? `<div class="rounded-2xl border border-hotel-gold/40 bg-hotel-gold-soft/45 p-4 text-center">
                  <p class="text-xs font-bold text-hotel-navy">아직 ${weekObj.testDay.weekday}요일 주간 테스트를 보지 않았어요</p>
                  <p class="mt-1 text-[11px] text-hotel-muted">테스트를 완료하면 틀린 단어와 문장이 여기에 자동으로 정리됩니다.</p>
                  <button type="button" data-slot="5" class="mt-3 rounded-xl bg-hotel-navy px-4 py-2 text-xs font-semibold text-white">${weekObj.testDay.weekday}요일 테스트 보러가기</button>
                </div>`
              : `<section class="space-y-2.5">
                  <div class="flex items-center justify-between">
                    <h2 class="text-sm font-bold text-hotel-navy">① ${weekObj.testDay.weekday}요일 테스트 오답 (${wrong.length}개)</h2>
                    <button type="button" data-action="review-toggle-en" class="rounded-full border border-hotel-line bg-white px-2.5 py-1 text-[11px] font-semibold text-hotel-navy">
                      ${state.reviewHideEn ? '영어 가림' : '정답 공개'}
                    </button>
                  </div>
                  ${
                    wrong.length === 0
                      ? `<div class="rounded-2xl border border-status-done-border bg-status-done-bg/60 p-4 text-center text-xs font-semibold text-status-done-text">오답이 없습니다! 완벽하게 통과했어요.</div>`
                      : wrong
                          .map(
                            (a) => `
                          <div class="flex items-center justify-between gap-2 rounded-2xl border border-hotel-line bg-white p-3.5 shadow-soft">
                            <div class="min-w-0 flex-1">
                              <p class="text-xs font-semibold text-hotel-navy">${esc(a.korean || '')}</p>
                              ${!state.reviewHideEn ? `<p class="mt-0.5 text-sm font-bold text-hotel-gold">${esc(a.english || '')}</p>` : ''}
                            </div>
                            <div class="flex shrink-0 items-center gap-1.5">
                              <button type="button" data-speak="${esc(a.english || '')}" class="rounded-full bg-hotel-surface p-2 text-hotel-gold"><i data-lucide="volume-2" class="h-3.5 w-3.5"></i></button>
                              <button type="button" data-retry-resolve="${esc(a.itemId)}" class="rounded-xl border px-2.5 py-1.5 text-[11px] font-bold ${a.mondayRetryResult === 'resolved' ? 'border-status-done-text bg-status-done-text text-white' : 'border-status-done-border bg-status-done-bg text-status-done-text'}">해결</button>
                            </div>
                          </div>`
                          )
                          .join('')
                  }
                </section>`
          }

          <section class="space-y-3">
            <div class="flex items-center justify-between">
              <h2 class="text-sm font-bold text-hotel-navy">② 내 문장 3줄 영작 노트</h2>
              <span class="text-[11px] text-hotel-muted">자동 저장</span>
            </div>
            ${
              wrong.length
                ? `<div class="rounded-2xl border border-hotel-line bg-hotel-surface p-3">
                    <p class="mb-2 text-[11px] text-hotel-muted">오답 단어 탭 시 Line 0${state.reviewActiveLine} 활용 단어에 추가:</p>
                    <div class="flex flex-wrap gap-1.5">
                      ${wrong.map((a) => `<button type="button" data-chip-word="${esc(a.english || '')}" class="rounded-full border border-hotel-gold/40 bg-white px-2.5 py-1 text-[11px] font-semibold text-hotel-navy">+ ${esc(a.english || '')}</button>`).join('')}
                    </div>
                  </div>`
                : ''
            }
            ${lines
              .map(
                (line) => `
              <div class="rounded-2xl border ${state.reviewActiveLine === line.lineNo ? 'border-hotel-gold' : 'border-hotel-line'} bg-white p-4 shadow-soft">
                <div class="mb-2 flex items-center justify-between">
                  <span class="font-serif-brand text-sm font-bold text-hotel-navy">Line 0${line.lineNo}</span>
                  <button type="button" data-line-done="${line.lineNo}" class="rounded-full px-2.5 py-1 text-[11px] font-bold ${line.completed ? 'bg-status-done-text text-white' : 'bg-hotel-surface text-hotel-muted'}">${line.completed ? '완료됨' : '완료 체크'}</button>
                </div>
                <div class="space-y-2">
                  <input data-line-field="usedWords" data-line-no="${line.lineNo}" type="text" placeholder="활용한 단어" value="${esc(line.usedWords)}" class="w-full rounded-xl border border-hotel-line bg-hotel-surface px-3 py-2 text-xs outline-none focus:border-hotel-gold focus:bg-white" />
                  <textarea data-line-field="englishSentence" data-line-no="${line.lineNo}" rows="2" placeholder="내가 쓴 실전 영어 문장" class="w-full rounded-xl border border-hotel-line bg-hotel-surface px-3 py-2 text-xs font-medium text-hotel-navy outline-none focus:border-hotel-gold focus:bg-white">${esc(line.englishSentence)}</textarea>
                  <input data-line-field="koreanMeaning" data-line-no="${line.lineNo}" type="text" placeholder="한글 의미 · 상황" value="${esc(line.koreanMeaning)}" class="w-full rounded-xl border border-hotel-line bg-hotel-surface px-3 py-2 text-xs outline-none focus:border-hotel-gold focus:bg-white" />
                </div>
              </div>`
              )
              .join('')}
          </section>

          ${
            weekReviewItems.length > 0
              ? `<section class="space-y-2">
                  <h2 class="text-sm font-bold text-hotel-navy">③ 이번 주 재암기 (${weekReviewItems.length}개)</h2>
                  ${weekReviewItems
                    .map(
                      (it) => `<div class="flex items-center justify-between gap-2 rounded-2xl border border-status-todo-border bg-status-todo-bg/40 p-3.5">
                        <div class="min-w-0 flex-1">
                          <p class="text-sm font-semibold text-hotel-navy">${esc(it.english)}</p>
                          <p class="text-xs text-hotel-muted">${esc(it.korean)}</p>
                        </div>
                        <button type="button" data-set-status="${esc(it.id)}" data-val="mastered" class="shrink-0 rounded-xl bg-status-done-text px-3 py-1.5 text-[11px] font-bold text-white">완료</button>
                      </div>`
                    )
                    .join('')}
                </section>`
              : ''
          }
        </div>`;
    } else {
      const currentDayObj = weekObj.days[state.activeSlotIndex] || weekObj.days[0];
      const group = getItemsForWeekSlot(weekObj.weekNum, currentDayObj.slotIndex, profile, allItems);
      const reviewInDayCount = group.all.filter((i) => i.status === 'review').length;
      const list = state.studyOnlyReview
        ? group.all.filter((i) => i.status === 'review')
        : group.all;
      const slotKey = `${weekObj.weekCode}-S${currentDayObj.slotIndex}`;
      const practiceDraft = state.practiceDrafts[slotKey] || '';
      const practiceKoDraft = state.practiceKoDrafts[slotKey] || '';
      const practiceResult = state.practiceResults[slotKey] || null;
      const practiceBusy = Boolean(state.practiceLoading[slotKey]);
      const practiceErr = state.practiceErrors[slotKey] || '';

      let contentHtml = '';
      if (list.length === 0 && state.studyOnlyReview) {
        contentHtml = `
          <div class="rounded-3xl border border-status-done-border bg-status-done-bg/50 p-6 text-center">
            <p class="text-sm font-bold text-status-done-text">재암기 항목이 없습니다</p>
            <p class="mt-1 text-xs text-hotel-muted">이 날의 헷갈리는 표현을 모두 정리하셨어요.</p>
            <button type="button" data-study-filter="all" class="mt-3.5 rounded-xl bg-hotel-navy px-4 py-2 text-xs font-semibold text-white">전체 항목 보기</button>
          </div>`;
      } else if (state.studyMode === 'list') {
        contentHtml = `
          <div class="space-y-2">
            ${list
              .map((item) => {
                const isOpen = state.studyExpandedId === item.id;
                const isDone = item.status === 'mastered';
                const isReview = item.status === 'review';
                const isItemRevealed = Boolean(state.studyRevealedMap && state.studyRevealedMap[item.id]);
                const hideEn = state.studyListHide === 'english' && !isItemRevealed;
                const hideKo = state.studyListHide === 'korean' && !isItemRevealed;
                const typeBadge =
                  item.type === 'word'
                    ? 'bg-hotel-navy-soft text-hotel-navy'
                    : item.type === 'sentence'
                      ? 'bg-hotel-gold-soft text-hotel-gold'
                      : 'bg-hotel-rose-soft text-hotel-rose';
                const typeLabel =
                  item.type === 'word' ? '단어' : item.type === 'sentence' ? '예문' : '슬랭';

                return `
                  <div class="rounded-2xl border px-3.5 py-3 transition ${
                    isDone
                      ? 'border-status-done-border bg-status-done-bg/50'
                      : isReview
                        ? 'border-status-todo-border bg-status-todo-bg/50'
                        : 'border-hotel-line bg-white'
                  }">
                    <div class="flex items-center justify-between gap-2.5">
                      <button type="button" data-expand="${esc(item.id)}" class="min-w-0 flex-1 text-left">
                        <div class="flex items-center gap-1.5">
                          <span class="rounded px-1.5 py-0.5 text-[10px] font-bold ${typeBadge}">${typeLabel}</span>
                          <span data-speak="${esc(item.english)}" class="inline-flex items-center text-hotel-gold p-0.5" title="발음 듣기">
                            <i data-lucide="volume-2" class="h-3.5 w-3.5"></i>
                          </span>
                        </div>
                        ${
                          hideEn
                            ? `<p class="mt-1 inline-block rounded-lg bg-hotel-surface px-2.5 py-1 text-xs font-semibold text-hotel-muted">영어 가림 · 탭하여 확인</p>`
                            : `<p class="mt-1 text-[14px] font-semibold leading-snug text-hotel-navy">${esc(item.english)}</p>`
                        }
                        ${
                          hideKo
                            ? `<p class="mt-1 inline-block rounded-lg bg-hotel-surface px-2.5 py-0.5 text-[11px] font-medium text-hotel-muted">뜻 가림 · 탭하여 확인</p>`
                            : `<p class="mt-0.5 text-xs text-hotel-muted">${esc(item.korean)}</p>`
                        }
                      </button>

                      <div class="flex shrink-0 items-center gap-1.5">
                        <button type="button" data-set-status="${esc(item.id)}" data-val="mastered"
                          class="rounded-xl border px-2.5 py-2 text-[11px] font-bold transition active:scale-95 ${
                            isDone
                              ? 'border-status-done-text bg-status-done-text text-white'
                              : 'border-status-done-border bg-status-done-bg text-status-done-text'
                          }">
                          완료
                        </button>
                        <button type="button" data-set-status="${esc(item.id)}" data-val="review"
                          class="rounded-xl border px-2.5 py-2 text-[11px] font-bold transition active:scale-95 ${
                            isReview
                              ? 'border-status-todo-text bg-status-todo-text text-white'
                              : 'border-status-todo-border bg-status-todo-bg text-status-todo-text'
                          }">
                          재암기
                        </button>
                      </div>
                    </div>

                    ${
                      isOpen
                        ? `<div class="mt-2.5 rounded-xl bg-white/85 px-3 py-2 text-[11px] leading-relaxed border border-hotel-line/60">
                            <p class="font-semibold text-hotel-navy">${esc(item.meta)}</p>
                            <p class="mt-0.5 text-hotel-muted">${esc(item.tip)}</p>
                          </div>`
                        : ''
                    }
                  </div>`;
              })
              .join('')}
          </div>`;
      } else if (list.length > 0) {
        const idx = Math.min(state.fcIndex, list.length - 1);
        const card = list[idx];
        const isDone = card.status === 'mastered';
        const isReview = card.status === 'review';
        contentHtml = `
          <div class="space-y-3">
            <div class="flex items-center justify-between text-xs">
              <span class="font-semibold text-hotel-navy">${idx + 1} / ${list.length}</span>
              <button type="button" data-action="fc-toggle-hide" class="rounded-full border border-hotel-line bg-white px-3 py-1 text-[11px] font-semibold text-hotel-navy">
                ${state.fcHide === 'korean' ? '뜻 가리기 중' : '영어 가리기 중'}
              </button>
            </div>
            <div data-action="fc-flip" class="flex min-h-[250px] cursor-pointer flex-col justify-between rounded-3xl border border-hotel-gold/40 bg-white p-5 shadow-card">
              <div class="flex items-center justify-between">
                <span class="rounded-full bg-hotel-navy-soft px-2.5 py-0.5 text-[11px] font-bold text-hotel-navy">
                  ${card.type === 'word' ? '단어' : card.type === 'sentence' ? '예문' : '슬랭'}
                </span>
                <button type="button" data-speak="${esc(card.english)}" class="inline-flex items-center gap-1 rounded-full bg-hotel-gold-soft px-3 py-1 text-xs font-semibold text-hotel-navy">
                  <i data-lucide="volume-2" class="h-3.5 w-3.5 text-hotel-gold"></i> 듣기
                </button>
              </div>
              <div class="my-5 text-center">
                ${
                  state.fcHide === 'korean'
                    ? `<p class="text-xl font-bold text-hotel-navy">${esc(card.english)}</p>
                       ${state.fcRevealed ? `<div class="mt-4 rounded-2xl bg-hotel-surface p-3.5 text-left"><p class="text-sm font-semibold text-hotel-navy">${esc(card.korean)}</p><p class="mt-1 text-xs text-hotel-muted">${esc(card.tip)}</p></div>` : `<p class="mt-5 text-xs font-medium text-hotel-gold">탭해서 뜻 확인하기</p>`}`
                    : `<p class="text-lg font-bold text-hotel-navy">${esc(card.korean)}</p>
                       ${state.fcRevealed ? `<div class="mt-4 rounded-2xl bg-hotel-surface p-3.5 text-left"><p class="text-base font-bold text-hotel-navy">${esc(card.english)}</p><p class="mt-1 text-xs text-hotel-muted">${esc(card.tip)}</p></div>` : `<p class="mt-5 text-xs font-medium text-hotel-gold">탭해서 영어 정답 확인</p>`}`
                }
              </div>
              <div class="grid grid-cols-2 gap-2">
                <button type="button" data-set-status="${esc(card.id)}" data-val="mastered" class="rounded-xl border py-2.5 text-xs font-bold ${isDone ? 'border-status-done-text bg-status-done-text text-white' : 'border-status-done-border bg-status-done-bg text-status-done-text'}">완료</button>
                <button type="button" data-set-status="${esc(card.id)}" data-val="review" class="rounded-xl border py-2.5 text-xs font-bold ${isReview ? 'border-status-todo-text bg-status-todo-text text-white' : 'border-status-todo-border bg-status-todo-bg text-status-todo-text'}">재암기</button>
              </div>
            </div>
            <div class="flex gap-2.5">
              <button type="button" data-action="fc-prev" ${idx === 0 ? 'disabled' : ''} class="flex-1 rounded-2xl border border-hotel-line bg-white py-3 text-xs font-semibold text-hotel-navy disabled:opacity-40">이전</button>
              <button type="button" data-action="fc-next" ${idx >= list.length - 1 ? 'disabled' : ''} class="flex-1 rounded-2xl bg-hotel-navy py-3 text-xs font-semibold text-white disabled:opacity-40">다음</button>
            </div>
          </div>`;
      }

      const currentPoolKey = `${weekObj.weekCode}::${currentDayObj.fullTheme}`;
      const poolBanner = state.loadingPoolKeys[currentPoolKey]
        ? `<div class="flex items-center gap-2.5 rounded-2xl border border-hotel-gold/40 bg-hotel-gold-soft/50 px-3.5 py-2.5 text-xs text-hotel-navy">
            <i data-lucide="sparkles" class="h-4 w-4 shrink-0 animate-pulse text-hotel-gold"></i>
            <span>AI가 ${weekObj.weekNum}주차 '${esc(currentDayObj.shortTheme)}' 새 표현을 준비하고 있어요...</span>
          </div>`
        : sb && state.failedPoolKeys[currentPoolKey] && !(state.sharedPoolCache[currentPoolKey] && state.sharedPoolCache[currentPoolKey].length)
          ? `<div class="flex items-center justify-between gap-2 rounded-2xl border border-hotel-line bg-hotel-surface px-3.5 py-2 text-[11px] text-hotel-muted">
              <span>기본 커리큘럼으로 표시 중입니다.</span>
              <button type="button" data-action="retry-pool" data-pool-week="${esc(weekObj.weekCode)}" data-pool-theme="${esc(currentDayObj.fullTheme)}" class="shrink-0 font-semibold text-hotel-navy underline">AI 새 표현 불러오기</button>
            </div>`
          : '';

      bodyHtml = `
        <div class="flex items-center justify-between gap-2 rounded-2xl bg-hotel-surface px-3.5 py-2.5 text-xs">
          <div class="min-w-0 flex-1">
            <p class="truncate font-semibold text-hotel-navy">${esc(currentDayObj.fullTheme)}</p>
            <p class="text-[10px] font-medium text-hotel-muted">단어 ${group.words.length} · 예문 ${group.sentences.length} · 슬랭 ${group.slangs.length}</p>
          </div>
          <button type="button" data-action="open-week-theme"
            class="inline-flex shrink-0 items-center gap-1 rounded-full border border-hotel-gold/40 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-hotel-navy shadow-sm active:scale-95">
            <i data-lucide="sliders-horizontal" class="h-3 w-3 text-hotel-gold"></i>
            ${weekObj.isCustomTheme ? '맞춤 테마' : '이 주 테마'}
          </button>
        </div>

        ${poolBanner}

        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-1.5">
            <button type="button" data-study-filter="all"
              class="rounded-full px-3 py-1.5 text-xs font-semibold transition ${!state.studyOnlyReview ? 'bg-hotel-navy text-white' : 'border border-hotel-line bg-white text-hotel-muted'}">
              전체 (${group.all.length})
            </button>
            <button type="button" data-study-filter="review"
              class="rounded-full px-3 py-1.5 text-xs font-bold transition ${state.studyOnlyReview ? 'bg-status-todo-text text-white' : 'border border-status-todo-border bg-status-todo-bg text-status-todo-text'}">
              재암기 (${reviewInDayCount})
            </button>
          </div>

          ${
            state.studyMode === 'list'
              ? `<div class="inline-flex items-center rounded-full border border-hotel-line bg-hotel-surface p-0.5 text-[11px] font-semibold">
                  <button type="button" data-list-hide="none" class="rounded-full px-2.5 py-1 transition ${state.studyListHide === 'none' ? 'bg-white text-hotel-navy shadow-sm' : 'text-hotel-muted'}">모두</button>
                  <button type="button" data-list-hide="english" class="rounded-full px-2.5 py-1 transition ${state.studyListHide === 'english' ? 'bg-hotel-navy text-white shadow-sm' : 'text-hotel-muted'}">영어 가림</button>
                  <button type="button" data-list-hide="korean" class="rounded-full px-2.5 py-1 transition ${state.studyListHide === 'korean' ? 'bg-hotel-gold text-white shadow-sm' : 'text-hotel-muted'}">뜻 가림</button>
                </div>`
              : ''
          }
        </div>

        ${contentHtml}

        <!-- 직접 영어 영작 & AI 어법 체크 섹션 -->
        <section class="mt-5 space-y-3 rounded-3xl border border-hotel-gold/40 bg-white p-4 shadow-card">
          <div>
            <h3 class="flex items-center gap-1.5 text-sm font-bold text-hotel-navy">
              <i data-lucide="sparkles" class="h-4 w-4 text-hotel-gold"></i>
              직접 영어 영작 &amp; AI 어법 체크
            </h3>
            <p class="mt-0.5 text-[11px] text-hotel-muted">오늘 외운 단어로 문장을 써보면 어법과 자연스러움을 비교해 드려요</p>
          </div>

          ${
            group.words.length
              ? `<div class="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
                  ${group.words.slice(0, 8).map((w) => `<button type="button" data-practice-word="${esc(w.english)}" data-practice-key="${esc(slotKey)}" class="shrink-0 rounded-full border border-hotel-line bg-hotel-surface px-2.5 py-1 text-[11px] font-medium text-hotel-navy active:scale-95">+ ${esc(w.english)}</button>`).join('')}
                </div>`
              : ''
          }

          <form id="practice-check-form" data-practice-key="${esc(slotKey)}" data-practice-theme="${esc(currentDayObj.fullTheme)}" class="space-y-2">
            <textarea id="practice-en-input" data-practice-key="${esc(slotKey)}" rows="2" placeholder="예: I would like to recommend our signature cocktail to you."
              class="w-full rounded-2xl border border-hotel-line bg-hotel-surface px-3.5 py-2.5 text-xs font-medium text-hotel-navy outline-none focus:border-hotel-gold focus:bg-white">${esc(practiceDraft)}</textarea>
            <input id="practice-ko-input" data-practice-key="${esc(slotKey)}" type="text" value="${esc(practiceKoDraft)}" placeholder="표현하고 싶은 한국어 뜻 (선택 입력)"
              class="w-full rounded-2xl border border-hotel-line bg-hotel-surface px-3.5 py-2 text-xs text-hotel-navy outline-none focus:border-hotel-gold focus:bg-white" />
            ${practiceErr ? `<p class="text-[11px] font-medium text-status-todo-text">${esc(practiceErr)}</p>` : ''}
            <button type="submit" ${practiceBusy ? 'disabled' : ''}
              class="flex w-full items-center justify-center gap-1.5 rounded-2xl bg-hotel-navy py-3 text-xs font-semibold text-white shadow-soft active:scale-[0.99] disabled:opacity-60">
              <i data-lucide="check-circle-2" class="h-4 w-4 text-hotel-gold"></i>
              ${practiceBusy ? 'AI가 어법을 분석하고 있어요...' : '어법 검사 · 교정 비교하기'}
            </button>
          </form>

          ${
            practiceResult
              ? `<div class="space-y-3 rounded-2xl border p-3.5 ${practiceResult.isCorrect ? 'border-status-done-border bg-status-done-bg/45' : 'border-status-todo-border bg-status-todo-bg/45'}">
                  <div class="flex items-center justify-between">
                    <span class="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${practiceResult.isCorrect ? 'bg-status-done-text text-white' : 'bg-status-todo-text text-white'}">
                      ${practiceResult.isCorrect ? '✓ 어법이 정확하고 자연스러워요!' : '! 어법·표현을 다듬어 보세요'}
                    </span>
                    <button type="button" data-speak="${esc(practiceResult.corrected)}" class="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-hotel-navy shadow-sm">
                      <i data-lucide="volume-2" class="h-3 w-3 text-hotel-gold"></i> 듣기
                    </button>
                  </div>

                  <div class="grid grid-cols-1 gap-2">
                    <div class="rounded-xl border border-hotel-line bg-white p-3">
                      <p class="text-[10px] font-bold uppercase tracking-wider text-hotel-muted">내가 쓴 문장</p>
                      <p class="mt-1 text-xs font-medium ${practiceResult.isCorrect ? 'text-hotel-navy' : 'text-status-todo-text'}">${esc(practiceResult.original)}</p>
                    </div>
                    <div class="rounded-xl border border-status-done-border bg-white p-3">
                      <p class="text-[10px] font-bold uppercase tracking-wider text-status-done-text">올바른 자연스러운 표현</p>
                      <p class="mt-1 text-xs font-bold text-hotel-navy">${esc(practiceResult.corrected)}</p>
                      ${practiceResult.koreanTranslation ? `<p class="mt-1 text-[11px] text-hotel-muted">${esc(practiceResult.koreanTranslation)}</p>` : ''}
                    </div>
                  </div>

                  ${
                    Array.isArray(practiceResult.reasons) && practiceResult.reasons.length > 0
                      ? `<div class="rounded-xl bg-white/90 p-3 space-y-1.5">
                          <p class="text-[11px] font-bold text-hotel-navy">${practiceResult.isCorrect ? '좋은 포인트' : '왜 올바르지 않을까요?'}</p>
                          ${practiceResult.reasons
                            .map(
                              (r) => `<div class="text-[11px] leading-relaxed">
                                <span class="font-bold text-hotel-navy">• ${esc(r.point)}:</span>
                                <span class="text-hotel-ink"> ${esc(r.explanation)}</span>
                              </div>`
                            )
                            .join('')}
                        </div>`
                      : ''
                  }
                  ${
                    practiceResult.tip
                      ? `<p class="text-[11px] font-medium text-hotel-navy">💡 ${esc(practiceResult.tip)}</p>`
                      : ''
                  }
                </div>`
              : ''
          }
        </section>`;
    }

    return `
      <div class="space-y-4 pb-10">
        <header class="flex items-center justify-between gap-2 pt-1">
          <button type="button" data-action="go-home" class="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-hotel-navy">
            <i data-lucide="chevron-left" class="h-4 w-4"></i> 홈
          </button>
          <div class="text-center">
            <p class="font-serif-brand text-lg font-bold text-hotel-navy">${weekObj.weekNum}주차 학습</p>
            <p class="text-[10px] font-semibold text-hotel-muted">총 ${stats.percent}% (<span class="text-status-done-text">완료 ${stats.masteredPercent}%</span> · <span class="text-status-todo-text">재암기 ${stats.reviewPercent}%</span>)</p>
          </div>
          <div class="flex shrink-0 items-center gap-1.5">
            <button type="button" data-action="reset-current-week" title="이 주차 진행도·테스트 초기화"
              class="inline-flex items-center gap-1 rounded-xl border border-status-todo-border bg-status-todo-bg px-2 py-1.5 text-[11px] font-bold text-status-todo-text active:scale-95">
              <i data-lucide="rotate-ccw" class="h-3 w-3"></i>
              초기화
            </button>
            ${
              !isTestTab && !isReviewTab
                ? `<div class="inline-flex rounded-xl border border-hotel-line bg-hotel-surface p-0.5">
                    <button type="button" data-study-mode="list" class="rounded-lg px-2 py-1 text-[11px] font-semibold ${state.studyMode === 'list' ? 'bg-hotel-navy text-white' : 'text-hotel-muted'}">리스트</button>
                    <button type="button" data-study-mode="flashcard" class="rounded-lg px-2 py-1 text-[11px] font-semibold ${state.studyMode === 'flashcard' ? 'bg-hotel-navy text-white' : 'text-hotel-muted'}">카드</button>
                  </div>`
                : ''
            }
          </div>
        </header>

        ${renderSplitProgressBar(stats.masteredPercent, stats.reviewPercent, 'h-1.5')}

        <div class="no-scrollbar flex gap-1.5 overflow-x-auto pb-1">
          ${weekObj.days
            .map((d, idx) => {
              const ds = stats.dayStats[idx];
              const isSelected = state.activeSlotIndex === idx;
              const chipStyle = isSelected
                ? 'border-hotel-navy bg-hotel-navy text-white shadow-sm'
                : ds.isDone
                  ? 'border-status-done-border bg-status-done-bg text-status-done-text'
                  : 'border-status-todo-border bg-status-todo-bg text-status-todo-text';
              return `
                <button type="button" data-slot="${idx}"
                  class="shrink-0 rounded-2xl border px-3 py-2 text-left transition ${chipStyle}">
                  <p class="text-[10px] font-bold opacity-80">${d.weekday} · ${formatShortDate(d.date)}</p>
                  <p class="text-xs font-bold">${d.shortTheme} ${ds.isDone ? '✓' : `${ds.percent}%`}</p>
                </button>`;
            })
            .join('')}
          <button type="button" data-slot="5"
            class="shrink-0 rounded-2xl border px-3 py-2 text-left transition ${
              isTestTab
                ? 'border-hotel-navy bg-hotel-navy text-white shadow-sm'
                : stats.testRecord
                  ? 'border-status-done-border bg-status-done-bg text-status-done-text'
                  : 'border-hotel-gold/50 bg-hotel-gold-soft/70 text-hotel-navy'
            }">
            <p class="text-[10px] font-bold opacity-80">${weekObj.testDay.weekday} · ${formatShortDate(weekObj.testDay.date)}</p>
            <p class="text-xs font-bold">테스트 ${stats.testRecord ? `${stats.testRecord.scorePercent}%` : '보기'}</p>
          </button>
          <button type="button" data-slot="6"
            class="shrink-0 rounded-2xl border px-3 py-2 text-left transition ${
              isReviewTab
                ? 'border-hotel-navy bg-hotel-navy text-white shadow-sm'
                : stats.testRecord && wrongCount === 0
                  ? 'border-status-done-border bg-status-done-bg text-status-done-text'
                  : 'border-hotel-line bg-white text-hotel-navy'
            }">
            <p class="text-[10px] font-bold opacity-80">${weekObj.reviewDay.weekday} · ${formatShortDate(weekObj.reviewDay.date)}</p>
            <p class="text-xs font-bold">오답노트 ${stats.testRecord ? (wrongCount > 0 ? `(${wrongCount})` : '✓') : ''}</p>
          </button>
        </div>

        ${bodyHtml}
      </div>`;
  }

  // ---------------------------------------------------------------------------
  // 4. Weekly Test View (Card Quiz: 12 Words + 3 Sentences + 1~2 Slangs)
  // ---------------------------------------------------------------------------
  function renderTestView() {
    const wkCode = 'W' + String(state.activeWeekNum).padStart(2, '0');
    const total = state.testQueue.length;

    if (state.testFinished) {
      const rec = state.bundle.weeklyTests[wkCode];
      const ok = rec ? rec.answers.filter((a) => a.result === 'O').length : 0;
      const ng = rec ? rec.answers.filter((a) => a.result === 'X').length : 0;
      const score = rec ? rec.scorePercent : 0;
      const grade = score >= 90 ? '최우수' : score >= 75 ? '양호' : '복습 필요';

      return `
        <div class="space-y-5 pb-10">
          <header class="flex items-center justify-between pt-1">
            <button type="button" data-open-week="${state.activeWeekNum}" class="inline-flex items-center gap-1 text-xs font-semibold text-hotel-navy">
              <i data-lucide="chevron-left" class="h-4 w-4"></i> ${state.activeWeekNum}주차
            </button>
            <span class="font-serif-brand text-lg font-bold text-hotel-navy">테스트 결과</span>
            <span class="w-12"></span>
          </header>

          <section class="rounded-3xl border border-status-done-border bg-status-done-bg/60 p-6 text-center shadow-card">
            <p class="text-xs font-bold text-status-done-text">${state.activeWeekNum}주차 주간 테스트 완료</p>
            <p class="mt-2 font-serif-brand text-5xl font-bold text-hotel-navy">${score}<span class="text-xl text-hotel-gold">%</span></p>
            <p class="mt-1 text-sm font-semibold text-hotel-navy">등급: ${grade}</p>
            <div class="mt-4 grid grid-cols-2 gap-2.5">
              <div class="rounded-2xl bg-white p-3">
                <p class="text-[11px] text-status-done-text">정답 (O)</p>
                <p class="font-serif-brand text-2xl font-bold text-status-done-text">${ok}</p>
              </div>
              <div class="rounded-2xl bg-white p-3">
                <p class="text-[11px] text-status-todo-text">오답 (X)</p>
                <p class="font-serif-brand text-2xl font-bold text-status-todo-text">${ng}</p>
              </div>
            </div>
          </section>

          <div class="space-y-2.5">
            <button type="button" data-open-review="${state.activeWeekNum}"
              class="flex w-full items-center justify-center gap-2 rounded-2xl bg-hotel-navy py-4 text-sm font-semibold text-white shadow-card">
              <i data-lucide="pen-tool" class="h-4 w-4 text-hotel-gold"></i>
              오답노트 · 3줄 영작 작성하러 가기
            </button>
            <button type="button" data-action="go-home"
              class="w-full rounded-2xl border border-hotel-line bg-white py-3.5 text-xs font-semibold text-hotel-navy">
              홈으로 돌아가기
            </button>
          </div>
        </div>`;
    }

    const q = state.testQueue[state.testIndex];
    if (!q) return '';
    const pct = Math.round(((state.testIndex + 1) / Math.max(1, total)) * 100);
    const typeLabel = q.type === 'word' ? 'Part 1 · 단어' : q.type === 'sentence' ? 'Part 2 · 예문 빈칸' : 'Part 3 · 슬랭';

    let promptHtml = '';
    let answerHtml = '';
    if (q.type === 'word') {
      const prompt = state.testDirection === 'en_to_ko' ? q.english : q.korean;
      const ans = state.testDirection === 'en_to_ko' ? q.korean : q.english;
      promptHtml = `<p class="text-2xl font-bold text-hotel-navy">${esc(prompt)}</p>`;
      answerHtml = `<p class="text-base font-bold text-hotel-navy">${esc(ans)}</p><p class="mt-1 text-xs text-hotel-muted">${esc(q.tip)}</p>`;
    } else if (q.type === 'sentence') {
      promptHtml = `<p class="text-base font-bold leading-relaxed text-hotel-navy">${esc(q.blankEnglish || q.english)}</p><p class="mt-2 text-xs text-hotel-muted">${esc(q.korean)}</p>`;
      answerHtml = `<p class="text-sm font-bold text-hotel-navy">${esc(q.english)}</p><p class="mt-1 text-[11px] font-medium text-hotel-gold">${esc(q.meta)}</p>`;
    } else {
      promptHtml = `<span class="inline-block rounded-md bg-hotel-rose-soft px-2 py-0.5 text-[11px] font-bold text-hotel-rose">${esc(q.safetyTag || q.meta)}</span><p class="mt-2.5 text-lg font-bold text-hotel-navy">${esc(q.korean)}</p>`;
      answerHtml = `<p class="text-base font-bold text-hotel-navy">${esc(q.english)}</p><p class="mt-1 text-xs text-hotel-muted">${esc(q.tip)}</p>`;
    }

    return `
      <div class="space-y-5 pb-10">
        <header class="flex items-center justify-between pt-1">
          <button type="button" data-open-week="${state.activeWeekNum}" class="inline-flex items-center gap-1 text-xs font-semibold text-hotel-navy">
            <i data-lucide="chevron-left" class="h-4 w-4"></i> 나가기
          </button>
          <span class="text-xs font-bold text-hotel-navy">${state.activeWeekNum}주차 테스트 (${state.testIndex + 1} / ${total})</span>
          <button type="button" data-action="test-toggle-dir" class="rounded-lg border border-hotel-line bg-white px-2 py-1 text-[11px] font-semibold text-hotel-navy">
            ${state.testDirection === 'en_to_ko' ? '영→한' : '한→영'}
          </button>
        </header>

        <div class="h-1.5 w-full overflow-hidden rounded-full bg-hotel-surface">
          <div class="h-full rounded-full bg-hotel-gold transition-all" style="width:${pct}%"></div>
        </div>

        <div class="flex min-h-[300px] flex-col justify-between rounded-3xl border border-hotel-line bg-white p-6 shadow-card">
          <div class="flex items-center justify-between">
            <span class="rounded-full bg-hotel-navy-soft px-3 py-1 text-[11px] font-bold text-hotel-navy">${typeLabel}</span>
            <button type="button" data-speak="${esc(q.english)}" class="inline-flex items-center gap-1 rounded-full bg-hotel-gold-soft px-3 py-1 text-xs font-semibold text-hotel-navy">
              <i data-lucide="volume-2" class="h-3.5 w-3.5 text-hotel-gold"></i> 발음
            </button>
          </div>

          <div class="my-6 text-center">
            ${promptHtml}
            ${
              state.testRevealed
                ? `<div class="mt-5 rounded-2xl bg-hotel-surface p-4 text-left">${answerHtml}</div>`
                : `<button type="button" data-action="test-reveal-one" class="mt-6 rounded-full border border-hotel-gold/50 bg-hotel-gold-soft px-4 py-2 text-xs font-semibold text-hotel-navy">정답 확인하기</button>`
            }
          </div>

          <div class="grid grid-cols-2 gap-2.5">
            <button type="button" data-test-answer="O"
              class="rounded-2xl border border-status-done-border bg-status-done-bg py-3.5 text-sm font-bold text-status-done-text active:scale-95">
              맞았어요 (O)
            </button>
            <button type="button" data-test-answer="X"
              class="rounded-2xl border border-status-todo-border bg-status-todo-bg py-3.5 text-sm font-bold text-status-todo-text active:scale-95">
              틀렸어요 (X)
            </button>
          </div>
        </div>
      </div>`;
  }

  // ---------------------------------------------------------------------------
  // 5. Wrong Answer Note & 3-Line Output View
  // ---------------------------------------------------------------------------
  function renderReviewView(allItems) {
    const wkCode = 'W' + String(state.activeWeekNum).padStart(2, '0');
    const rec = state.bundle.weeklyTests[wkCode];
    const wrong = rec ? (rec.answers || []).filter((a) => a.result === 'X') : [];
    const lines = getMondayOutputsForWeek(wkCode);
    const reviewQueue = allItems.filter((i) => i.status === 'review');

    return `
      <div class="space-y-5 pb-10">
        <header class="flex items-center justify-between pt-1">
          <button type="button" data-open-week="${state.activeWeekNum}" class="inline-flex items-center gap-1 text-xs font-semibold text-hotel-navy">
            <i data-lucide="chevron-left" class="h-4 w-4"></i> ${state.activeWeekNum}주차
          </button>
          <span class="font-serif-brand text-lg font-bold text-hotel-navy">${state.activeWeekNum}주차 오답노트</span>
          <button type="button" data-action="go-home" class="text-xs font-semibold text-hotel-gold">홈</button>
        </header>

        <!-- ① 테스트 오답 2차 재시험 -->
        <section class="space-y-2.5">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-bold text-hotel-navy">① 테스트 오답 재확인 (${wrong.length}개)</h2>
            <button type="button" data-action="review-toggle-en" class="rounded-full border border-hotel-line bg-white px-2.5 py-1 text-[11px] font-semibold text-hotel-navy">
              ${state.reviewHideEn ? '영어 가림' : '정답 공개'}
            </button>
          </div>
          ${
            wrong.length === 0
              ? `<div class="rounded-2xl border border-status-done-border bg-status-done-bg/60 p-4 text-center text-xs font-semibold text-status-done-text">오답이 없습니다! 완벽하게 통과했어요.</div>`
              : wrong
                  .map(
                    (a) => `
                  <div class="flex items-center justify-between gap-2 rounded-2xl border border-hotel-line bg-white p-3.5 shadow-soft">
                    <div class="min-w-0 flex-1">
                      <p class="text-xs font-semibold text-hotel-navy">${esc(a.korean || '')}</p>
                      ${!state.reviewHideEn ? `<p class="mt-0.5 text-sm font-bold text-hotel-gold">${esc(a.english || '')}</p>` : ''}
                    </div>
                    <div class="flex shrink-0 items-center gap-1.5">
                      <button type="button" data-speak="${esc(a.english || '')}" class="rounded-full bg-hotel-surface p-2 text-hotel-gold"><i data-lucide="volume-2" class="h-3.5 w-3.5"></i></button>
                      <button type="button" data-retry-resolve="${esc(a.itemId)}" class="rounded-xl border px-2.5 py-1.5 text-[11px] font-bold ${a.mondayRetryResult === 'resolved' ? 'border-status-done-text bg-status-done-text text-white' : 'border-status-done-border bg-status-done-bg text-status-done-text'}">해결</button>
                    </div>
                  </div>`
                  )
                  .join('')
          }
        </section>

        <!-- ② 내 문장 3줄 영작 노트 -->
        <section class="space-y-3">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-bold text-hotel-navy">② 내 문장 3줄 영작 노트</h2>
            <span class="text-[11px] text-hotel-muted">자동 저장</span>
          </div>
          ${
            wrong.length
              ? `<div class="rounded-2xl border border-hotel-line bg-hotel-surface p-3">
                  <p class="mb-2 text-[11px] text-hotel-muted">오답 단어 탭 시 Line 0${state.reviewActiveLine} 활용 단어에 추가:</p>
                  <div class="flex flex-wrap gap-1.5">
                    ${wrong.map((a) => `<button type="button" data-chip-word="${esc(a.english || '')}" class="rounded-full border border-hotel-gold/40 bg-white px-2.5 py-1 text-[11px] font-semibold text-hotel-navy">+ ${esc(a.english || '')}</button>`).join('')}
                  </div>
                </div>`
              : ''
          }
          ${lines
            .map(
              (line) => `
            <div class="rounded-2xl border ${state.reviewActiveLine === line.lineNo ? 'border-hotel-gold' : 'border-hotel-line'} bg-white p-4 shadow-soft">
              <div class="mb-2 flex items-center justify-between">
                <span class="font-serif-brand text-sm font-bold text-hotel-navy">Line 0${line.lineNo}</span>
                <button type="button" data-line-done="${line.lineNo}" class="rounded-full px-2.5 py-1 text-[11px] font-bold ${line.completed ? 'bg-status-done-text text-white' : 'bg-hotel-surface text-hotel-muted'}">${line.completed ? '완료됨' : '완료 체크'}</button>
              </div>
              <div class="space-y-2">
                <input data-line-field="usedWords" data-line-no="${line.lineNo}" type="text" placeholder="활용한 단어" value="${esc(line.usedWords)}" class="w-full rounded-xl border border-hotel-line bg-hotel-surface px-3 py-2 text-xs outline-none focus:border-hotel-gold focus:bg-white" />
                <textarea data-line-field="englishSentence" data-line-no="${line.lineNo}" rows="2" placeholder="내가 쓴 실전 영어 문장" class="w-full rounded-xl border border-hotel-line bg-hotel-surface px-3 py-2 text-xs font-medium text-hotel-navy outline-none focus:border-hotel-gold focus:bg-white">${esc(line.englishSentence)}</textarea>
                <input data-line-field="koreanMeaning" data-line-no="${line.lineNo}" type="text" placeholder="한글 의미 · 상황" value="${esc(line.koreanMeaning)}" class="w-full rounded-xl border border-hotel-line bg-hotel-surface px-3 py-2 text-xs outline-none focus:border-hotel-gold focus:bg-white" />
              </div>
            </div>`
            )
            .join('')}
        </section>

        <!-- ③ 누적 재암기 리스트 -->
        ${
          reviewQueue.length > 0
            ? `<section class="space-y-2">
                <h2 class="text-sm font-bold text-hotel-navy">③ 누적 재암기 (${reviewQueue.length}개)</h2>
                ${reviewQueue
                  .map(
                    (it) => `<div class="flex items-center justify-between gap-2 rounded-2xl border border-status-todo-border bg-status-todo-bg/40 p-3.5">
                      <div class="min-w-0 flex-1">
                        <p class="text-sm font-semibold text-hotel-navy">${esc(it.english)}</p>
                        <p class="text-xs text-hotel-muted">${esc(it.korean)}</p>
                      </div>
                      <button type="button" data-set-status="${esc(it.id)}" data-val="mastered" class="shrink-0 rounded-xl bg-status-done-text px-3 py-1.5 text-[11px] font-bold text-white">완료</button>
                    </div>`
                  )
                  .join('')}
              </section>`
            : ''
        }
      </div>`;
  }

  // ---------------------------------------------------------------------------
  // Modals: Theme Modal, Settings Modal, Slang Roulette Modal
  // ---------------------------------------------------------------------------
  function renderModals(profile) {
    let html = '';

    // 1. Theme Quick Modal (전역 기본 테마 / 주차별 커스텀 테마 공용)
    if (state.showThemeModal) {
      const isWeekScope = state.themeModalScope === 'week';
      const wkCode = 'W' + String(state.activeWeekNum).padStart(2, '0');
      const activeList = isWeekScope
        ? getEffectiveThemesForWeek(wkCode, profile)
        : profile.selectedThemes || THEMES;
      const hasOverride = isWeekScope && isWeekThemeOverridden(wkCode);
      const availableThemes = getAllAvailableThemes(profile);

      html += `
        <div class="fixed inset-0 z-50 flex items-center justify-center bg-hotel-navy/35 p-4 backdrop-blur-[2px]">
          <div class="flex max-h-[85dvh] w-full max-w-[400px] flex-col rounded-3xl bg-white p-5 shadow-floating">
            <div class="mb-4 flex items-center justify-between">
              <div>
                <h2 class="text-base font-bold text-hotel-navy">${isWeekScope ? `${state.activeWeekNum}주차 테마 설정` : '기본 학습 테마 (전체 기간 유지)'}</h2>
                <p class="text-[11px] text-hotel-muted">${isWeekScope ? '이 주차에만 적용할 테마를 1개 이상 선택하세요' : '시작일부터 마감일까지 기본 적용되는 테마입니다'}</p>
              </div>
              <button type="button" data-action="close-theme" class="rounded-full p-2 text-hotel-muted"><i data-lucide="x" class="h-5 w-5"></i></button>
            </div>
            <div class="flex-1 space-y-2 overflow-y-auto pr-0.5">
              ${availableThemes.map((t) => {
                const active = activeList.includes(t);
                const isCustom = !THEMES.includes(t);
                return `<div class="flex items-center gap-1.5">
                  <button type="button" data-quick-theme="${esc(t)}"
                    class="flex min-w-0 flex-1 items-center justify-between rounded-2xl border px-4 py-3 text-left ${active ? 'border-hotel-gold bg-hotel-gold-soft/70 text-hotel-navy' : 'border-hotel-line bg-white text-hotel-muted'}">
                    <span class="flex min-w-0 items-center gap-1.5 pr-2 text-[13px] font-medium">
                      ${isCustom ? '<span class="shrink-0 rounded-md bg-hotel-navy-soft px-1.5 py-0.5 text-[10px] font-bold text-hotel-navy">맞춤</span>' : ''}
                      <span class="truncate">${esc(t)}</span>
                    </span>
                    <span class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${active ? 'border-hotel-navy bg-hotel-navy text-white' : 'border-hotel-line bg-white'}">${active ? '<i data-lucide="check" class="h-3 w-3"></i>' : ''}</span>
                  </button>
                  ${isCustom ? `<button type="button" data-remove-custom-theme="${esc(t)}" title="테마 삭제" class="flex h-11 w-10 shrink-0 items-center justify-center rounded-2xl border border-status-todo-border bg-status-todo-bg text-status-todo-text active:scale-95"><i data-lucide="x" class="h-4 w-4"></i></button>` : ''}
                </div>`;
              }).join('')}
            </div>
            <form id="custom-theme-form" class="mt-3 flex items-center gap-2">
              <input id="custom-theme-input" type="text" maxlength="40" placeholder="새 테마 직접 추가 (예: 와인 · 소믈리에)"
                class="min-w-0 flex-1 rounded-2xl border border-hotel-line bg-hotel-surface px-3.5 py-2.5 text-xs text-hotel-navy outline-none focus:border-hotel-gold focus:bg-white" />
              <button type="submit" class="shrink-0 rounded-2xl border border-hotel-gold/50 bg-hotel-gold-soft px-3.5 py-2.5 text-xs font-bold text-hotel-navy active:scale-95">추가</button>
            </form>
            <div class="mt-4 space-y-2">
              ${hasOverride ? `<button type="button" data-action="reset-week-theme" class="w-full rounded-2xl border border-hotel-line bg-hotel-surface py-3 text-xs font-semibold text-hotel-navy">기본 테마로 되돌리기</button>` : ''}
              <button type="button" data-action="close-theme" class="w-full rounded-2xl bg-hotel-navy py-3.5 text-sm font-semibold text-white">적용 완료</button>
            </div>
          </div>
        </div>`;
    }

    // 2. Settings Modal ([설정] 버튼)
    if (state.showSettingsModal && state.stDraft) {
      const d = state.stDraft;
      const expText = d.sessionExpiresAt
        ? new Date(d.sessionExpiresAt).toLocaleDateString('ko-KR')
        : '30일 자동 연장';
      html += `
        <div class="fixed inset-0 z-50 flex items-center justify-center bg-hotel-navy/35 p-4 backdrop-blur-[2px]">
          <div class="flex max-h-[85dvh] w-full max-w-[400px] flex-col rounded-3xl bg-white shadow-floating">
            <div class="flex items-center justify-between border-b border-hotel-line px-5 py-4">
              <div>
                <h2 class="text-base font-bold text-hotel-navy">설정 및 정보 수정</h2>
                <p class="text-[11px] text-hotel-muted">목표 기간, 일일 학습량, 계정 관리</p>
              </div>
              <button type="button" data-action="close-settings" class="rounded-full p-2 text-hotel-muted"><i data-lucide="x" class="h-5 w-5"></i></button>
            </div>

            <form id="settings-form" data-scroll-box="settings" class="flex-1 space-y-5 overflow-y-auto px-5 py-5">
              <!-- 데이터 연결 상태 (CLOUD / LOCAL) -->
              <section class="flex items-center justify-between rounded-2xl border border-hotel-line bg-hotel-surface px-4 py-3">
                <div>
                  <p class="text-[11px] font-semibold uppercase tracking-wider text-hotel-muted">데이터 연결 상태</p>
                  <p class="mt-0.5 text-xs text-hotel-navy">${state.dbStatus === 'cloud' ? 'Supabase 클라우드 DB 연결됨' : state.dbStatus === 'checking' ? '연결 확인 중...' : '브라우저 로컬 저장 (DB 미연결)'}</p>
                </div>
                <span class="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wide ${state.dbStatus === 'cloud' ? 'bg-status-done-bg text-status-done-text border border-status-done-border' : 'bg-status-todo-bg text-status-todo-text border border-status-todo-border'}">
                  <span class="h-2 w-2 rounded-full ${state.dbStatus === 'cloud' ? 'bg-status-done-text' : 'bg-status-todo-text'}"></span>
                  ${state.dbStatus === 'cloud' ? 'cloud' : 'local'}
                </span>
              </section>

              <!-- 목표 시작일 ~ 마감일 -->
              <section>
                <h3 class="mb-2 text-xs font-bold uppercase tracking-wider text-hotel-navy">목표 기간</h3>
                <div class="grid grid-cols-2 gap-2.5">
                  <div>
                    <label class="mb-1 block text-[11px] text-hotel-muted">시작일</label>
                    <input id="st-start" type="date" value="${esc(d.targetDate)}" class="w-full rounded-2xl border border-hotel-line bg-hotel-surface px-3 py-2.5 text-xs font-semibold text-hotel-navy" />
                  </div>
                  <div>
                    <label class="mb-1 block text-[11px] text-hotel-muted">마감일</label>
                    <input id="st-end" type="date" value="${esc(d.endDate)}" class="w-full rounded-2xl border border-hotel-line bg-hotel-surface px-3 py-2.5 text-xs font-semibold text-hotel-navy" />
                  </div>
                </div>
              </section>

              <!-- 일일 목표 단어 / 문장 개수 -->
              <section>
                <h3 class="mb-2 text-xs font-bold uppercase tracking-wider text-hotel-navy">하루 목표 학습량</h3>
                <div class="grid grid-cols-2 gap-3">
                  <div class="rounded-2xl border border-hotel-line p-3">
                    <p class="text-[11px] text-hotel-muted">일일 단어</p>
                    <div class="mt-2 flex items-center justify-between">
                      <button type="button" data-st-step="w-dec" class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-hotel-line text-hotel-navy"><i data-lucide="minus" class="h-3.5 w-3.5"></i></button>
                      <input id="st-words-input" type="number" inputmode="numeric" min="1" max="100" value="${d.goalWordCount}" class="w-12 bg-transparent text-center font-serif-brand text-lg font-bold text-hotel-navy outline-none focus:rounded-lg focus:bg-hotel-surface" />
                      <button type="button" data-st-step="w-inc" class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-hotel-line text-hotel-navy"><i data-lucide="plus" class="h-3.5 w-3.5"></i></button>
                    </div>
                  </div>
                  <div class="rounded-2xl border border-hotel-line p-3">
                    <p class="text-[11px] text-hotel-muted">일일 문장</p>
                    <div class="mt-2 flex items-center justify-between">
                      <button type="button" data-st-step="s-dec" class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-hotel-line text-hotel-navy"><i data-lucide="minus" class="h-3.5 w-3.5"></i></button>
                      <input id="st-sentences-input" type="number" inputmode="numeric" min="1" max="50" value="${d.goalSentenceCount}" class="w-12 bg-transparent text-center font-serif-brand text-lg font-bold text-hotel-gold outline-none focus:rounded-lg focus:bg-hotel-surface" />
                      <button type="button" data-st-step="s-inc" class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-hotel-line text-hotel-navy"><i data-lucide="plus" class="h-3.5 w-3.5"></i></button>
                    </div>
                  </div>
                </div>
              </section>

              <!-- 이메일 변경 -->
              <section>
                <label class="mb-2 block text-xs font-bold uppercase tracking-wider text-hotel-navy">이메일 변경</label>
                <input id="st-email" type="email" value="${esc(d.email)}" class="w-full rounded-2xl border border-hotel-line bg-hotel-surface px-4 py-3 text-sm text-hotel-navy" />
                <p class="mt-1.5 text-[11px] text-hotel-muted">자동 로그인 유지: ${expText}까지</p>
              </section>

              <!-- 주간 테스트 요일 설정 (테스트 요일 기준 5일 학습 + 테스트 + 오답노트 자동 구성) -->
              <section>
                <h3 class="mb-2 text-xs font-bold uppercase tracking-wider text-hotel-navy">주간 테스트 요일</h3>
                <div class="grid grid-cols-7 gap-1">
                  ${WEEKDAYS_KO.map((wd, idx) => {
                    const selected = getTestWeekday(d) === idx;
                    return `<button type="button" data-st-test-weekday="${idx}" class="rounded-xl border py-2 text-xs font-bold transition ${selected ? 'border-hotel-navy bg-hotel-navy text-white shadow-sm' : 'border-hotel-line bg-hotel-surface text-hotel-muted'}">${wd}</button>`;
                  }).join('')}
                </div>
                <p class="mt-2 rounded-xl bg-hotel-gold-soft/55 px-3 py-2 text-[11px] font-semibold text-hotel-navy">${esc(getSchedulePreviewText(getTestWeekday(d)))}</p>
              </section>

              <!-- TTS 음성 -->
              <section class="grid grid-cols-2 gap-2.5">
                <div class="flex rounded-xl border border-hotel-line bg-hotel-surface p-1">
                  ${['en-US', 'en-GB'].map((acc) => `<button type="button" data-st-accent="${acc}" class="flex-1 rounded-lg py-1.5 text-xs font-semibold ${d.ttsAccent === acc ? 'bg-hotel-navy text-white' : 'text-hotel-muted'}">${acc === 'en-US' ? '미국 US' : '영국 UK'}</button>`).join('')}
                </div>
                <div class="flex rounded-xl border border-hotel-line bg-hotel-surface p-1">
                  ${[0.8, 1.0].map((r) => `<button type="button" data-st-rate="${r}" class="flex-1 rounded-lg py-1.5 text-xs font-semibold ${Number(d.ttsRate) === r ? 'bg-hotel-gold text-white' : 'text-hotel-muted'}">${r.toFixed(1)}x</button>`).join('')}
                </div>
              </section>

              <!-- 초기화 관리 -->
              <section class="rounded-2xl border border-hotel-line bg-hotel-surface p-3.5">
                <p class="mb-2.5 text-[11px] font-bold uppercase tracking-wider text-hotel-muted">변경 사항 · 진행도 초기화</p>
                <div class="grid grid-cols-2 gap-2">
                  <button type="button" data-action="reset-settings"
                    class="inline-flex items-center justify-center gap-1 rounded-xl border border-hotel-line bg-white py-2.5 text-[11px] font-semibold text-hotel-navy active:scale-95">
                    <i data-lucide="rotate-ccw" class="h-3 w-3 text-hotel-gold"></i>
                    테마·설정 초기화
                  </button>
                  <button type="button" data-action="reset-all-progress"
                    class="inline-flex items-center justify-center gap-1 rounded-xl border border-status-todo-border bg-status-todo-bg py-2.5 text-[11px] font-bold text-status-todo-text active:scale-95">
                    <i data-lucide="trash-2" class="h-3 w-3"></i>
                    진행도·테스트 초기화
                  </button>
                </div>
              </section>

              <div class="space-y-2.5 pt-1">
                <button type="submit" class="w-full rounded-2xl bg-hotel-navy py-3.5 text-sm font-semibold text-white">변경 사항 저장</button>
                <button type="button" data-action="logout" class="w-full rounded-2xl border border-status-todo-border bg-status-todo-bg py-3 text-xs font-semibold text-status-todo-text">현재 기기 자동 로그인 해제</button>
              </div>
            </form>
          </div>
        </div>`;
    }

    // 3. Slang Roulette Modal
    if (state.showSlangModal) {
      if (state.slangPicked.length === 0) spinSlang();
      html += `
        <div class="fixed inset-0 z-50 flex items-center justify-center bg-hotel-navy/35 p-4 backdrop-blur-[2px]">
          <div class="w-full max-w-[400px] rounded-3xl bg-white p-5 shadow-floating">
            <div class="mb-4 flex items-center justify-between">
              <div>
                <h2 class="text-base font-bold text-hotel-navy">오늘의 슬랭 룰렛</h2>
                <p class="text-[11px] text-hotel-gold font-semibold">${esc(state.slangModeLabel)}</p>
              </div>
              <button type="button" data-action="close-slang" class="rounded-full p-2 text-hotel-muted"><i data-lucide="x" class="h-5 w-5"></i></button>
            </div>
            <div class="space-y-2.5">
              ${state.slangPicked
                .map(
                  (s) => `
                <div class="rounded-2xl border border-hotel-line bg-hotel-surface p-4">
                  <div class="flex items-center justify-between">
                    <span class="rounded-md bg-hotel-rose-soft px-2 py-0.5 text-[10px] font-bold text-hotel-rose">${esc(s.safetyTag || s.meta)}</span>
                    <button type="button" data-speak="${esc(s.english)}" class="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-hotel-navy shadow-sm">
                      <i data-lucide="volume-2" class="h-3.5 w-3.5 text-hotel-gold"></i> 듣기
                    </button>
                  </div>
                  <p class="mt-2 text-base font-bold text-hotel-navy">${esc(s.english)}</p>
                  <p class="mt-0.5 text-xs font-medium text-hotel-ink">${esc(s.korean)}</p>
                  <p class="mt-1.5 text-[11px] text-hotel-muted">${esc(s.tip)}</p>
                </div>`
                )
                .join('')}
            </div>
            <button type="button" data-action="spin-slang" class="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-hotel-navy py-3.5 text-sm font-semibold text-white">
              <i data-lucide="dices" class="h-4 w-4 text-hotel-gold"></i> 다시 뽑기
            </button>
          </div>
        </div>`;
    }

    return html;
  }

  // ---------------------------------------------------------------------------
  // Root Render
  // ---------------------------------------------------------------------------
  function render(options) {
    const root = document.getElementById('app');
    if (!root) return;

    // 버튼 클릭 후 재렌더링 시 스크롤이 맨 위로 튀는 현상 방지
    const resetScroll = Boolean(options && options.resetScroll);
    const prevWinY = resetScroll ? 0 : window.scrollY;
    const prevScrollBox = root.querySelector('[data-scroll-box]');
    const prevModalY = prevScrollBox ? prevScrollBox.scrollTop : 0;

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

    if (!state.bundle.profile || state.view === 'onboarding') {
      root.innerHTML = renderOnboarding();
      if (window.lucide) window.lucide.createIcons();
      bindEvents();
      window.scrollTo(0, prevWinY);
      return;
    }

    const profile = state.bundle.profile;
    const allItems = getAllItems();
    let pageHtml = '';
    if (state.view === 'home') pageHtml = renderHome(profile, allItems);
    else if (state.view === 'week') pageHtml = renderWeekView(profile, allItems);
    else if (state.view === 'test') pageHtml = renderTestView();
    else pageHtml = renderReviewView(allItems);

    root.innerHTML = `
      <div class="min-h-[100dvh] bg-hotel-surface">
        <div class="mx-auto min-h-[100dvh] max-w-[430px] bg-white shadow-card">
          <main class="px-4 pt-4 safe-top safe-bottom">${pageHtml}</main>
          ${renderModals(profile)}
        </div>
      </div>`;

    if (window.lucide) window.lucide.createIcons();
    bindEvents();

    window.scrollTo(0, prevWinY);
    const nextScrollBox = root.querySelector('[data-scroll-box]');
    if (nextScrollBox && !resetScroll) {
      nextScrollBox.scrollTop = prevModalY;
    }

    // 홈 진입 시 완료된 주차 다음 주차를 화면 중앙에 자동 위치
    if (state.view === 'home' && state.shouldCenterFocusWeek && !state.showThemeModal && !state.showSettingsModal && !state.showSlangModal) {
      state.shouldCenterFocusWeek = false;
      const focusEl = root.querySelector('[data-focus-week="true"]');
      if (focusEl && Number(focusEl.getAttribute('data-open-week')) > 1) {
        requestAnimationFrame(() => {
          focusEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
      }
    }

    // 주차 진입 시 오늘 날짜에 해당하는 요일 칩을 가로 중앙에 자동 위치
    if (state.view === 'week' && state.shouldCenterActiveChip) {
      state.shouldCenterActiveChip = false;
      const chipEl = root.querySelector(`[data-slot="${state.activeSlotIndex}"]`);
      if (chipEl) {
        requestAnimationFrame(() => {
          chipEl.scrollIntoView({ behavior: 'auto', inline: 'center', block: 'nearest' });
        });
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Event Binding
  // ---------------------------------------------------------------------------
  function bindEvents() {
    const root = document.getElementById('app');
    if (!root) return;

    // Onboarding events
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
    root.querySelectorAll('[data-ob-remove-theme]').forEach((btn) => {
      btn.onclick = () => {
        const t = btn.getAttribute('data-ob-remove-theme');
        state.obCustomThemes = (state.obCustomThemes || []).filter((x) => x !== t);
        const nextSelected = state.obThemes.filter((x) => x !== t);
        state.obThemes = nextSelected.length > 0 ? nextSelected : [THEMES[0]];
        render();
      };
    });
    const addObCustomTheme = () => {
      const raw = (state.obThemeDraft || '').trim().replace(/\s+/g, ' ');
      if (!raw) return;
      if (!THEMES.includes(raw) && !(state.obCustomThemes || []).includes(raw)) {
        state.obCustomThemes = (state.obCustomThemes || []).concat([raw]);
      }
      if (!state.obThemes.includes(raw)) {
        state.obThemes = state.obThemes.concat([raw]);
      }
      state.obThemeDraft = '';
      render();
    };
    const obThemeInput = root.querySelector('#ob-custom-theme-input');
    if (obThemeInput) {
      obThemeInput.oninput = (e) => (state.obThemeDraft = e.target.value);
      obThemeInput.onkeydown = (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          addObCustomTheme();
        }
      };
    }
    const obAddThemeBtn = root.querySelector('#ob-add-theme-btn');
    if (obAddThemeBtn) obAddThemeBtn.onclick = addObCustomTheme;
    const obStart = root.querySelector('#ob-start');
    if (obStart) obStart.onchange = (e) => (state.obStartDate = e.target.value);
    const obEnd = root.querySelector('#ob-end');
    if (obEnd) obEnd.onchange = (e) => (state.obEndDate = e.target.value);
    const obEmail = root.querySelector('#ob-email');
    if (obEmail) obEmail.oninput = (e) => (state.obEmail = e.target.value);
    root.querySelectorAll('[data-ob-step]').forEach((btn) => {
      btn.onclick = () => {
        const s = btn.getAttribute('data-ob-step');
        if (s === 'w-dec') state.obWords = Math.max(1, state.obWords - 1);
        if (s === 'w-inc') state.obWords = Math.min(100, state.obWords + 1);
        if (s === 's-dec') state.obSentences = Math.max(1, state.obSentences - 1);
        if (s === 's-inc') state.obSentences = Math.min(50, state.obSentences + 1);
        render();
      };
    });
    const obWordsInput = root.querySelector('#ob-words-input');
    if (obWordsInput) {
      obWordsInput.oninput = (e) => {
        const v = parseInt(e.target.value, 10);
        if (!Number.isNaN(v)) state.obWords = Math.min(100, Math.max(1, v));
      };
      obWordsInput.onblur = (e) => {
        const v = parseInt(e.target.value, 10);
        state.obWords = Number.isNaN(v) ? 12 : Math.min(100, Math.max(1, v));
        e.target.value = String(state.obWords);
      };
    }
    const obSentsInput = root.querySelector('#ob-sentences-input');
    if (obSentsInput) {
      obSentsInput.oninput = (e) => {
        const v = parseInt(e.target.value, 10);
        if (!Number.isNaN(v)) state.obSentences = Math.min(50, Math.max(1, v));
      };
      obSentsInput.onblur = (e) => {
        const v = parseInt(e.target.value, 10);
        state.obSentences = Number.isNaN(v) ? 3 : Math.min(50, Math.max(1, v));
        e.target.value = String(state.obSentences);
      };
    }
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
        if (parseISODate(state.obEndDate) < parseISODate(state.obStartDate)) {
          state.obError = '마감일은 시작일 이후로 설정해 주세요.';
          render();
          return;
        }
        state.obError = '';
        try {
          state.bundle = await loginWithEmail({
            email: em,
            selectedThemes: state.obThemes,
            targetDate: state.obStartDate,
            endDate: state.obEndDate,
            goalWordCount: state.obWords,
            goalSentenceCount: state.obSentences,
          });
          state.view = 'home';
          render();
        } catch {
          state.obError = '저장 중 오류가 발생했습니다. 다시 시도해 주세요.';
          render();
        }
      };
    }

    // Navigation & Drill-down
    root.querySelectorAll('[data-open-week]').forEach((el) => {
      el.onclick = () => {
        const wkNum = Number(el.getAttribute('data-open-week'));
        const { weeks } = buildWeeks(state.bundle.profile);
        const weekObj = weeks.find((w) => w.weekNum === wkNum) || weeks[0];
        const todayISO = formatISODate(new Date());
        let targetSlot = -1;
        if (weekObj) {
          const matchedDay = weekObj.days.find((d) => d.date === todayISO);
          if (matchedDay) {
            targetSlot = matchedDay.slotIndex;
          } else if (weekObj.testDay && weekObj.testDay.date === todayISO) {
            targetSlot = 5;
          } else if (weekObj.reviewDay && weekObj.reviewDay.date === todayISO) {
            targetSlot = 6;
          } else {
            // 오늘 날짜가 없는 주차는 아직 완료하지 않은 첫 학습일(또는 테스트일)로 이동
            const stats = getWeekStats(weekObj, state.bundle.profile, getAllItems());
            const firstIncomplete = stats.dayStats.findIndex((ds) => !ds.isDone);
            if (firstIncomplete >= 0) targetSlot = firstIncomplete;
            else if (!stats.testRecord) targetSlot = 5;
            else targetSlot = 0;
          }
        }
        state.activeWeekNum = wkNum;
        state.activeSlotIndex = targetSlot >= 0 ? targetSlot : 0;
        state.fcIndex = 0;
        state.fcRevealed = false;
        state.studyRevealedMap = {};
        state.shouldCenterActiveChip = true;
        state.view = 'week';
        window.scrollTo(0, 0);
        render();
        if (state.activeSlotIndex < 5) {
          ensureSharedPoolForSlot(state.activeWeekNum, state.activeSlotIndex, state.bundle.profile);
        }
      };
    });
    root.querySelectorAll('[data-slot]').forEach((el) => {
      el.onclick = () => {
        state.activeSlotIndex = Number(el.getAttribute('data-slot'));
        state.fcIndex = 0;
        state.fcRevealed = false;
        state.studyRevealedMap = {};
        render();
        if (state.activeSlotIndex < 5) {
          ensureSharedPoolForSlot(state.activeWeekNum, state.activeSlotIndex, state.bundle.profile);
        }
      };
    });
    root.querySelectorAll('[data-start-test]').forEach((el) => {
      el.onclick = () => startWeeklyTest(Number(el.getAttribute('data-start-test')));
    });
    root.querySelectorAll('[data-open-review]').forEach((el) => {
      el.onclick = () => {
        state.activeWeekNum = Number(el.getAttribute('data-open-review'));
        state.activeSlotIndex = 6;
        state.view = 'week';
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

    // Study item controls
    root.querySelectorAll('[data-expand]').forEach((el) => {
      el.onclick = () => {
        const id = el.getAttribute('data-expand');
        if (state.studyListHide !== 'none' && !state.studyRevealedMap[id]) {
          state.studyRevealedMap[id] = true;
          render();
          return;
        }
        state.studyExpandedId = state.studyExpandedId === id ? null : id;
        render();
      };
    });
    root.querySelectorAll('[data-list-hide]').forEach((el) => {
      el.onclick = () => {
        state.studyListHide = el.getAttribute('data-list-hide') || 'none';
        state.studyRevealedMap = {};
        render();
      };
    });
    root.querySelectorAll('[data-practice-word]').forEach((el) => {
      el.onclick = () => {
        const word = el.getAttribute('data-practice-word') || '';
        const key = el.getAttribute('data-practice-key') || '';
        if (!key || !word) return;
        const cur = (state.practiceDrafts[key] || '').trim();
        state.practiceDrafts[key] = cur ? `${cur} ${word}` : word;
        render();
      };
    });
    const practiceEnInput = root.querySelector('#practice-en-input');
    if (practiceEnInput) {
      practiceEnInput.oninput = (e) => {
        const key = practiceEnInput.getAttribute('data-practice-key') || '';
        if (key) state.practiceDrafts[key] = e.target.value;
      };
    }
    const practiceKoInput = root.querySelector('#practice-ko-input');
    if (practiceKoInput) {
      practiceKoInput.oninput = (e) => {
        const key = practiceKoInput.getAttribute('data-practice-key') || '';
        if (key) state.practiceKoDrafts[key] = e.target.value;
      };
    }
    const practiceForm = root.querySelector('#practice-check-form');
    if (practiceForm) {
      practiceForm.onsubmit = (e) => {
        e.preventDefault();
        const key = practiceForm.getAttribute('data-practice-key') || '';
        const theme = practiceForm.getAttribute('data-practice-theme') || '';
        if (key) checkPracticeGrammar(key, theme);
      };
    }
    root.querySelectorAll('[data-set-status]').forEach((el) => {
      el.onclick = (e) => {
        e.stopPropagation();
        updateItemStatus(el.getAttribute('data-set-status'), el.getAttribute('data-val'));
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
    root.querySelectorAll('[data-study-filter]').forEach((el) => {
      el.onclick = () => {
        state.studyOnlyReview = el.getAttribute('data-study-filter') === 'review';
        state.fcIndex = 0;
        state.fcRevealed = false;
        render();
      };
    });

    // Test quiz answer
    root.querySelectorAll('[data-test-answer]').forEach((el) => {
      el.onclick = () => {
        const q = state.testQueue[state.testIndex];
        if (!q) return;
        state.testAnswers[q.id] = el.getAttribute('data-test-answer');
        if (state.testIndex >= state.testQueue.length - 1) {
          finishWeeklyTest();
        } else {
          state.testIndex += 1;
          state.testRevealed = false;
          render();
        }
      };
    });

    // Review controls
    root.querySelectorAll('[data-retry-resolve]').forEach((el) => {
      el.onclick = () => {
        const id = el.getAttribute('data-retry-resolve');
        const wkCode = 'W' + String(state.activeWeekNum).padStart(2, '0');
        const rec = state.bundle.weeklyTests[wkCode];
        if (rec) {
          rec.answers = rec.answers.map((a) =>
            a.itemId === id ? Object.assign({}, a, { mondayRetryResult: 'resolved' }) : a
          );
          saveLocalBundle(state.bundle);
        }
        updateItemStatus(id, 'mastered');
      };
    });
    root.querySelectorAll('[data-chip-word]').forEach((el) => {
      el.onclick = () => {
        const w = el.getAttribute('data-chip-word');
        const wkCode = 'W' + String(state.activeWeekNum).padStart(2, '0');
        const lines = getMondayOutputsForWeek(wkCode);
        const line = Object.assign({}, lines[state.reviewActiveLine - 1]);
        line.usedWords = line.usedWords
          ? line.usedWords.includes(w)
            ? line.usedWords
            : `${line.usedWords}, ${w}`
          : w;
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
        const wkCode = 'W' + String(state.activeWeekNum).padStart(2, '0');
        const lines = getMondayOutputsForWeek(wkCode);
        const line = Object.assign({}, lines[no - 1]);
        line[field] = e.target.value;
        saveMondayLine(line);
      };
    });
    root.querySelectorAll('[data-line-done]').forEach((el) => {
      el.onclick = () => {
        const no = Number(el.getAttribute('data-line-done'));
        const wkCode = 'W' + String(state.activeWeekNum).padStart(2, '0');
        const lines = getMondayOutputsForWeek(wkCode);
        const line = Object.assign({}, lines[no - 1]);
        line.completed = !line.completed;
        saveMondayLine(line);
        render();
      };
    });

    // Quick Theme Modal toggle (전역 기본 테마 vs 주차별 커스텀 테마)
    root.querySelectorAll('[data-quick-theme]').forEach((el) => {
      el.onclick = async () => {
        const t = el.getAttribute('data-quick-theme');
        if (state.themeModalScope === 'week') {
          const wkCode = 'W' + String(state.activeWeekNum).padStart(2, '0');
          const cur = getEffectiveThemesForWeek(wkCode, state.bundle.profile);
          let next = cur;
          if (cur.includes(t)) {
            if (cur.length > 1) next = cur.filter((x) => x !== t);
          } else {
            next = cur.concat([t]);
          }
          state.bundle.weekThemes = Object.assign({}, state.bundle.weekThemes, { [wkCode]: next });
          saveLocalBundle(state.bundle);
          render();
          if (sb && state.bundle.profile) {
            await sb.from('custom_study_items').upsert({
              id: 'META-WEEK-THEMES-' + state.bundle.profile.id,
              user_id: state.bundle.profile.id,
              item_data: { __meta: 'weekThemes', weekThemes: state.bundle.weekThemes },
            });
          }
        } else {
          const cur = state.bundle.profile.selectedThemes || [];
          let next = cur;
          if (cur.includes(t)) {
            if (cur.length > 1) next = cur.filter((x) => x !== t);
          } else {
            next = cur.concat([t]);
          }
          state.bundle.profile.selectedThemes = next;
          saveLocalBundle(state.bundle);
          render();
          await syncProfile(state.bundle.profile);
        }
      };
    });

    root.querySelectorAll('[data-remove-custom-theme]').forEach((btn) => {
      btn.onclick = async () => {
        const t = btn.getAttribute('data-remove-custom-theme');
        const nextGlobal = (state.bundle.profile.selectedThemes || []).filter((x) => x !== t);
        state.bundle.profile.selectedThemes = nextGlobal.length > 0 ? nextGlobal : [THEMES[0]];
        const overrides = Object.assign({}, state.bundle.weekThemes || {});
        Object.keys(overrides).forEach((wk) => {
          const filtered = (overrides[wk] || []).filter((x) => x !== t);
          if (filtered.length > 0) overrides[wk] = filtered;
          else delete overrides[wk];
        });
        state.bundle.weekThemes = overrides;
        saveLocalBundle(state.bundle);
        render();
        await syncProfile(state.bundle.profile);
        if (sb && state.bundle.profile) {
          await sb.from('custom_study_items').upsert({
            id: 'META-WEEK-THEMES-' + state.bundle.profile.id,
            user_id: state.bundle.profile.id,
            item_data: { __meta: 'weekThemes', weekThemes: state.bundle.weekThemes },
          });
        }
      };
    });

    const customThemeForm = root.querySelector('#custom-theme-form');
    if (customThemeForm) {
      customThemeForm.onsubmit = async (e) => {
        e.preventDefault();
        const input = root.querySelector('#custom-theme-input');
        const raw = input ? input.value.trim().replace(/\s+/g, ' ') : '';
        if (!raw) return;
        if (state.themeModalScope === 'week') {
          const wkCode = 'W' + String(state.activeWeekNum).padStart(2, '0');
          const cur = getEffectiveThemesForWeek(wkCode, state.bundle.profile);
          const next = cur.includes(raw) ? cur : cur.concat([raw]);
          state.bundle.weekThemes = Object.assign({}, state.bundle.weekThemes, { [wkCode]: next });
          saveLocalBundle(state.bundle);
          render();
          if (sb && state.bundle.profile) {
            await sb.from('custom_study_items').upsert({
              id: 'META-WEEK-THEMES-' + state.bundle.profile.id,
              user_id: state.bundle.profile.id,
              item_data: { __meta: 'weekThemes', weekThemes: state.bundle.weekThemes },
            });
          }
        } else {
          const cur = state.bundle.profile.selectedThemes || [];
          const next = cur.includes(raw) ? cur : cur.concat([raw]);
          state.bundle.profile.selectedThemes = next;
          saveLocalBundle(state.bundle);
          render();
          await syncProfile(state.bundle.profile);
        }
      };
    }

    // Settings Modal controls
    root.querySelectorAll('[data-st-step]').forEach((el) => {
      el.onclick = () => {
        const s = el.getAttribute('data-st-step');
        if (s === 'w-dec') state.stDraft.goalWordCount = Math.max(1, state.stDraft.goalWordCount - 1);
        if (s === 'w-inc') state.stDraft.goalWordCount = Math.min(100, state.stDraft.goalWordCount + 1);
        if (s === 's-dec') state.stDraft.goalSentenceCount = Math.max(1, state.stDraft.goalSentenceCount - 1);
        if (s === 's-inc') state.stDraft.goalSentenceCount = Math.min(50, state.stDraft.goalSentenceCount + 1);
        render();
      };
    });
    const stWordsInput = root.querySelector('#st-words-input');
    if (stWordsInput) {
      stWordsInput.oninput = (e) => {
        const v = parseInt(e.target.value, 10);
        if (!Number.isNaN(v)) state.stDraft.goalWordCount = Math.min(100, Math.max(1, v));
      };
      stWordsInput.onblur = (e) => {
        const v = parseInt(e.target.value, 10);
        state.stDraft.goalWordCount = Number.isNaN(v) ? 12 : Math.min(100, Math.max(1, v));
        e.target.value = String(state.stDraft.goalWordCount);
      };
    }
    const stSentsInput = root.querySelector('#st-sentences-input');
    if (stSentsInput) {
      stSentsInput.oninput = (e) => {
        const v = parseInt(e.target.value, 10);
        if (!Number.isNaN(v)) state.stDraft.goalSentenceCount = Math.min(50, Math.max(1, v));
      };
      stSentsInput.onblur = (e) => {
        const v = parseInt(e.target.value, 10);
        state.stDraft.goalSentenceCount = Number.isNaN(v) ? 3 : Math.min(50, Math.max(1, v));
        e.target.value = String(state.stDraft.goalSentenceCount);
      };
    }
    root.querySelectorAll('[data-st-test-weekday]').forEach((el) => {
      el.onclick = () => {
        state.stDraft.testWeekday = Number(el.getAttribute('data-st-test-weekday'));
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
    const stStart = root.querySelector('#st-start');
    if (stStart) stStart.onchange = (e) => (state.stDraft.targetDate = e.target.value);
    const stEnd = root.querySelector('#st-end');
    if (stEnd) stEnd.onchange = (e) => (state.stDraft.endDate = e.target.value);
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
            endDate: state.stDraft.endDate,
            goalWordCount: state.stDraft.goalWordCount,
            goalSentenceCount: state.stDraft.goalSentenceCount,
          });
          state.bundle.profile.ttsAccent = state.stDraft.ttsAccent;
          state.bundle.profile.ttsRate = state.stDraft.ttsRate;
          state.bundle.profile.testWeekday = getTestWeekday(state.stDraft);
          await syncProfile(state.bundle.profile);
          await syncUserMeta();
          saveLocalBundle(state.bundle);
        } else {
          state.bundle.profile = Object.assign({}, state.stDraft, { email: nextEmail });
          saveLocalBundle(state.bundle);
          await syncProfile(state.bundle.profile);
          await syncUserMeta();
        }
        state.showSettingsModal = false;
        render();
      };
    }

    // Generic actions
    root.querySelectorAll('[data-action]').forEach((el) => {
      el.onclick = async () => {
        const act = el.getAttribute('data-action');
        if (act === 'go-home') {
          state.view = 'home';
          state.shouldCenterFocusWeek = true;
          render({ resetScroll: true });
        } else if (act === 'open-onboarding') {
          const p = state.bundle.profile;
          if (p) {
            state.obThemes = (p.selectedThemes && p.selectedThemes.length) ? [...p.selectedThemes] : [...THEMES];
            state.obCustomThemes = state.obThemes.filter((t) => !THEMES.includes(t));
            state.obThemeDraft = '';
            state.obStartDate = p.targetDate || '2026-12-01';
            state.obEndDate = p.endDate || '2027-02-28';
            state.obWords = Number(p.goalWordCount || 12);
            state.obSentences = Number(p.goalSentenceCount || 3);
            state.obEmail = p.email || '';
          }
          state.obError = '';
          state.view = 'onboarding';
          render({ resetScroll: true });
        } else if (act === 'open-theme') {
          state.themeModalScope = 'global';
          state.showThemeModal = true;
          render();
        } else if (act === 'open-week-theme') {
          state.themeModalScope = 'week';
          state.showThemeModal = true;
          render();
        } else if (act === 'reset-week-theme') {
          const wkCode = 'W' + String(state.activeWeekNum).padStart(2, '0');
          if (state.bundle.weekThemes && state.bundle.weekThemes[wkCode]) {
            delete state.bundle.weekThemes[wkCode];
            saveLocalBundle(state.bundle);
            if (sb && state.bundle.profile) {
              await sb.from('custom_study_items').upsert({
                id: 'META-WEEK-THEMES-' + state.bundle.profile.id,
                user_id: state.bundle.profile.id,
                item_data: { __meta: 'weekThemes', weekThemes: state.bundle.weekThemes },
              });
            }
          }
          render();
        } else if (act === 'close-theme') {
          state.showThemeModal = false;
          render();
          if (state.view === 'week') {
            ensureSharedPoolForSlot(state.activeWeekNum, state.activeSlotIndex, state.bundle.profile);
          }
        } else if (act === 'retry-pool') {
          const wk = el.getAttribute('data-pool-week');
          const th = el.getAttribute('data-pool-theme');
          if (wk && th) ensureSharedPoolForTheme(wk, th, state.bundle.profile, true);
        } else if (act === 'open-settings') {
          state.stDraft = JSON.parse(JSON.stringify(state.bundle.profile));
          state.showSettingsModal = true;
          render();
          checkCloudConnection().then(() => {
            if (state.showSettingsModal) render();
          });
        } else if (act === 'close-settings') {
          state.showSettingsModal = false;
          render();
        } else if (act === 'open-slang') {
          spinSlang();
          state.showSlangModal = true;
          render();
        } else if (act === 'close-slang') {
          state.showSlangModal = false;
          render();
        } else if (act === 'spin-slang') {
          spinSlang();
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
        } else if (act === 'test-reveal-one') {
          state.testRevealed = true;
          render();
        } else if (act === 'test-toggle-dir') {
          state.testDirection = state.testDirection === 'en_to_ko' ? 'ko_to_en' : 'en_to_ko';
          render();
        } else if (act === 'review-toggle-en') {
          state.reviewHideEn = !state.reviewHideEn;
          render();
        } else if (act === 'reset-current-week') {
          const wkNum = state.activeWeekNum;
          const wkCode = 'W' + String(wkNum).padStart(2, '0');
          if (!window.confirm(`${wkNum}주차의 학습 진행도와 테스트·오답 기록을 모두 초기화할까요?`)) return;
          Object.keys(state.bundle.studyStatusMap || {}).forEach((k) => {
            if (k.startsWith(wkCode + '-')) delete state.bundle.studyStatusMap[k];
          });
          if (state.bundle.weeklyTests && state.bundle.weeklyTests[wkCode]) {
            delete state.bundle.weeklyTests[wkCode];
          }
          if (state.bundle.mondayOutputs && state.bundle.mondayOutputs[wkCode]) {
            delete state.bundle.mondayOutputs[wkCode];
          }
          saveLocalBundle(state.bundle);
          render();
          if (sb && state.bundle.profile) {
            const uid = state.bundle.profile.id;
            await Promise.all([
              sb.from('study_progress').delete().eq('user_id', uid).like('item_id', wkCode + '-%'),
              sb.from('weekly_test_records').delete().eq('user_id', uid).eq('week', wkCode),
              sb.from('monday_outputs').delete().eq('user_id', uid).eq('week', wkCode),
            ]);
          }
        } else if (act === 'reset-settings') {
          if (!window.confirm('테마(기본 5개), 주차별 맞춤 테마, 테스트 요일(일요일), 일일 학습량(단어 12·문장 3), 음성 설정을 기본값으로 초기화할까요?')) return;
          const resetProfile = Object.assign({}, state.bundle.profile, {
            selectedThemes: [...THEMES],
            testWeekday: 0,
            goalWordCount: 12,
            goalSentenceCount: 3,
            ttsAccent: 'en-US',
            ttsRate: 1.0,
          });
          state.bundle.profile = resetProfile;
          state.bundle.weekThemes = {};
          state.stDraft = JSON.parse(JSON.stringify(resetProfile));
          saveLocalBundle(state.bundle);
          render();
          await syncProfile(resetProfile);
          await syncUserMeta();
        } else if (act === 'reset-all-progress') {
          if (!window.confirm('모든 주차의 학습 진행도, 주간 테스트 점수, 오답노트 기록을 초기화할까요? (되돌릴 수 없습니다)')) return;
          state.bundle.studyStatusMap = {};
          state.bundle.weeklyTests = {};
          state.bundle.mondayOutputs = {};
          saveLocalBundle(state.bundle);
          state.showSettingsModal = false;
          render();
          if (sb && state.bundle.profile) {
            const uid = state.bundle.profile.id;
            await Promise.all([
              sb.from('study_progress').delete().eq('user_id', uid),
              sb.from('weekly_test_records').delete().eq('user_id', uid),
              sb.from('monday_outputs').delete().eq('user_id', uid),
            ]);
          }
        } else if (act === 'logout') {
          const tok = localStorage.getItem(DEVICE_TOKEN_KEY) || readCookie(DEVICE_TOKEN_KEY);
          if (sb && tok) await sb.from('device_sessions').delete().eq('device_token', tok);
          clearDeviceToken();
          state.bundle.profile = null;
          saveLocalBundle(state.bundle);
          state.showSettingsModal = false;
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
    })
    .finally(() => {
      state.loading = false;
      render();
    });
})();
