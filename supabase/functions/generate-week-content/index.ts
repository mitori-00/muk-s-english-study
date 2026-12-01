// ============================================================================
// MAISON 365 — Supabase Edge Function: generate-week-content
// 역할: (주차 + 테마) 조합을 공용 테이블(shared_curriculum_pool)에서 먼저 조회하고,
//       최초 1회에만 Gemini API로 새 단어·예문·슬랭을 생성해 영구 저장합니다.
//
// 배포 방법 (CLI 없이 Supabase 웹 대시보드에서 가능):
// 1. Supabase Dashboard > Edge Functions > Deploy a new function > Via Editor
// 2. 함수 이름: generate-week-content
// 3. 아래 코드 전체 붙여넣기 후 Deploy
// 4. Edge Functions > Secrets 에 GEMINI_API_KEY 등록
// ============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const { weekCode, theme: rawTheme, wordCount = 15, sentenceCount = 5 } = await req.json();
    const theme = String(rawTheme || '').trim().replace(/\s+/g, ' ');

    if (!weekCode || !theme) {
      return new Response(
        JSON.stringify({ error: 'weekCode and theme are required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const geminiApiKey = Deno.env.get('GEMINI_API_KEY');

    const supabase = createClient(supabaseUrl, serviceRoleKey);
    const poolKey = `${weekCode}::${theme}`;

    // 1. 공용 캐시(shared_curriculum_pool) 먼저 확인 — 이미 있으면 AI 호출 0회!
    const { data: cached } = await supabase
      .from('shared_curriculum_pool')
      .select('items')
      .eq('pool_key', poolKey)
      .maybeSingle();

    if (cached && Array.isArray(cached.items) && cached.items.length > 0) {
      return new Response(
        JSON.stringify({ items: cached.items, cached: true }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (!geminiApiKey) {
      return new Response(
        JSON.stringify({ error: 'GEMINI_API_KEY secret is not configured' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // 2. 최초 1회: Gemini API로 해당 주차·테마 맞춤 데이터 생성
    const targetWords = Math.min(25, Math.max(15, Number(wordCount) || 15));
    const targetSentences = Math.min(8, Math.max(5, Number(sentenceCount) || 5));

    const prompt = `당신은 다양한 분야의 실전 영어를 가르치는 원어민 수준 영어 콘텐츠 기획자입니다.
선택된 학습 테마: "${theme}"
주차: ${weekCode} (주차가 높아질수록 이전 주차와 표현이 겹치지 않도록 더 다채롭고 실전적인 어휘·상황을 선정하세요)

위 테마의 실제 현장·일상·대화 톤에 자연스럽게 어울리는 실전 영어 학습 데이터를 JSON 배열로만 생성하세요:
1. type: "word" 항목 정확히 ${targetWords}개
   - english: 해당 테마에서 실제로 자주 쓰이는 핵심 영어 단어 또는 숙어
   - korean: 자연스러운 한국어 뜻
   - meta: "품사 · /IPA발음기호/"
   - tip: 어떤 상황에서 어떻게 쓰는지 1줄 실전 뉘앙스 팁
2. type: "sentence" 항목 정확히 ${targetSentences}개
   - english: 위에서 뽑은 단어들을 자연스럽게 조합한 실전 문장
   - blankEnglish: 핵심 단어 2~4개를 _____ 로 바꾼 빈칸 테스트용 문장
   - korean: 자연스러운 한국어 해석
   - meta: "활용단어: word1, word2, ..."
   - tip: 사용 상황 및 톤 1줄 팁
3. type: "slang" 항목 정확히 2개 (1개는 42자 미만 짧은 표현, 1개는 42자 이상 자연스러운 구어체 문장)
   - english: 해당 테마·상황에서 원어민이 자주 쓰는 실전 슬랭 또는 구어체
   - korean: 한국어 의미
   - safetyTag: "[격식·비즈니스 OK]", "[일상·스몰톡]", "[친한 사이·캐주얼]" 중 상황에 가장 맞는 하나
   - meta: safetyTag와 동일한 값
   - tip: 사용 주의점 및 상황 1줄 팁

반드시 순수 JSON 배열([{...}, ...])만 반환하세요.`;

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': geminiApiKey,
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.7,
          },
        }),
      }
    );

    if (!geminiRes.ok) {
      const errText = await geminiRes.text();
      return new Response(
        JSON.stringify({ error: 'Gemini API failed', detail: errText }),
        { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const geminiJson = await geminiRes.json();
    const rawText = geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
    const parsed = JSON.parse(rawText);

    if (!Array.isArray(parsed) || parsed.length === 0) {
      return new Response(
        JSON.stringify({ error: 'Invalid AI response format' }),
        { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // 표준 ID 및 필드 정규화
    const normalized = parsed.map((item: Record<string, unknown>, idx: number) => ({
      id: `${weekCode}-AI-${idx + 1}`,
      week: weekCode,
      type: item.type === 'sentence' || item.type === 'slang' ? item.type : 'word',
      theme,
      english: String(item.english || '').trim(),
      korean: String(item.korean || '').trim(),
      meta: String(item.meta || '').trim(),
      tip: String(item.tip || '').trim(),
      blankEnglish: item.blankEnglish ? String(item.blankEnglish).trim() : undefined,
      safetyTag: item.safetyTag ? String(item.safetyTag).trim() : undefined,
      status: 'unstudied',
    })).filter((it) => it.english && it.korean);

    // 3. 공용 캐시 테이블에 영구 저장 (이후 모든 사용자가 재사용)
    await supabase.from('shared_curriculum_pool').upsert({
      pool_key: poolKey,
      week_code: weekCode,
      theme,
      items: normalized,
    });

    return new Response(
      JSON.stringify({ items: normalized, cached: false }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Unknown error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
