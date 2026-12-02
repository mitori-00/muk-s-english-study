// ============================================================================
// MAISON 365 — Supabase Edge Function: generate-week-content
// 역할:
//   1. 기본 동작: (주차 + 테마) 조합을 공용 테이블(shared_curriculum_pool)에서 조회하고,
//      최초 1회에만 Gemini API로 새 단어·예문·슬랭을 생성해 영구 저장합니다.
//   2. action === 'check_grammar': 사용자가 작성한 영어 문장의 어법·자연스러움을 검사하고
//      교정 문장과 이유를 한국어로 알기 쉽게 반환합니다.
//
// 배포 방법 (CLI 없이 Supabase 웹 대시보드에서 가능):
// 1. Supabase Dashboard > Edge Functions > generate-week-content > Code
// 2. 아래 코드 전체 붙여넣기 후 Deploy
// ============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const GEMINI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-flash-latest',
];

async function callGeminiJson(geminiApiKey: string, prompt: string) {
  const requestBody = JSON.stringify({
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      responseMimeType: 'application/json',
    },
  });

  let lastErrText = '';
  for (const model of GEMINI_MODELS) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': geminiApiKey.trim(),
      },
      body: requestBody,
    });
    if (res.ok) {
      const json = await res.json();
      const rawText = String(json?.candidates?.[0]?.content?.parts?.[0]?.text || '')
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      return { ok: true as const, data: JSON.parse(rawText) };
    }
    lastErrText = `${model} -> ${res.status}: ${await res.text()}`;
    console.error('[generate-week-content] Gemini attempt failed:', lastErrText);
  }

  return { ok: false as const, error: lastErrText };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const body = await req.json();
    const geminiApiKey = Deno.env.get('GEMINI_API_KEY');

    // -------------------------------------------------------------------------
    // 모드 A: 사용자 영어 영작 어법 검사 (action === 'check_grammar')
    // -------------------------------------------------------------------------
    if (body?.action === 'check_grammar') {
      const sentence = String(body.sentence || '').trim().slice(0, 400);
      const koreanIntent = String(body.koreanIntent || '').trim().slice(0, 200);
      const theme = String(body.theme || '').trim().slice(0, 80);

      if (!sentence) {
        return new Response(
          JSON.stringify({ error: 'sentence is required' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      if (!geminiApiKey) {
        return new Response(
          JSON.stringify({ error: 'GEMINI_API_KEY secret is not configured' }),
          { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      const grammarPrompt = `당신은 친절하고 정확한 원어민 영어 회화·문법 코치입니다.
사용자가 직접 영작한 문장을 보고 어법상 맞는지, 원어민에게 자연스러운지 검사해 주세요.

- 학습 테마: ${theme || '실전 영어'}
- 사용자가 쓴 영어 문장: "${sentence}"
${koreanIntent ? `- 사용자가 표현하고 싶었던 한국어 뜻: "${koreanIntent}"` : ''}

아래 JSON 객체 형식으로만 응답하세요:
{
  "isCorrect": true 또는 false (문법 오류가 없고 자연스러우면 true, 어법 오류나 어색한 표현이 있으면 false),
  "original": "사용자가 입력한 원문 그대로",
  "corrected": "어법상 올바르고 원어민처럼 자연스럽게 다듬은 영어 문장 (원문이 이미 완벽하면 원문 그대로 또는 더 세련된 대안 제시)",
  "koreanTranslation": "교정된 문장의 자연스러운 한국어 해석",
  "reasons": [
    {
      "point": "틀리거나 어색한 핵심 포인트 (예: 관사 누락, 시제 불일치, 전치사 오용, 어순 등)",
      "explanation": "왜 올바르지 않은지 영어 학습 초보자도 바로 이해할 수 있는 친절한 한국어 설명 (1~2문장)"
    }
  ],
  "tip": "비슷한 상황에서 자연스럽게 응용할 수 있는 한 줄 실전 팁"
}

원문이 문법적으로 완벽하다면 reasons에는 칭찬 포인트 1개를 간단히 담아 주세요. 반드시 순수 JSON 객체만 반환하세요.`;

      const aiRes = await callGeminiJson(geminiApiKey, grammarPrompt);
      if (!aiRes.ok || !aiRes.data || typeof aiRes.data !== 'object') {
        return new Response(
          JSON.stringify({ error: 'Gemini grammar check failed', detail: aiRes.ok ? 'Invalid JSON' : aiRes.error }),
          { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      const d = aiRes.data as Record<string, unknown>;
      const reasons = Array.isArray(d.reasons)
        ? d.reasons
            .map((r: Record<string, unknown>) => ({
              point: String(r?.point || '').trim(),
              explanation: String(r?.explanation || '').trim(),
            }))
            .filter((r) => r.point || r.explanation)
        : [];

      const result = {
        isCorrect: Boolean(d.isCorrect),
        original: sentence,
        corrected: String(d.corrected || sentence).trim(),
        koreanTranslation: String(d.koreanTranslation || '').trim(),
        reasons,
        tip: String(d.tip || '').trim(),
      };

      return new Response(
        JSON.stringify({ result }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // -------------------------------------------------------------------------
    // 모드 B: 주차·테마별 공용 커리큘럼 생성 (기본 동작)
    // -------------------------------------------------------------------------
    const weekCode = String(body?.weekCode || '').trim();
    const theme = String(body?.theme || '').trim().replace(/\s+/g, ' ');
    const wordCount = body?.wordCount ?? 15;
    const sentenceCount = body?.sentenceCount ?? 5;

    if (!weekCode || !theme) {
      return new Response(
        JSON.stringify({ error: 'weekCode and theme are required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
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

    const aiRes = await callGeminiJson(geminiApiKey, prompt);
    if (!aiRes.ok) {
      return new Response(
        JSON.stringify({ error: 'Gemini API failed', detail: aiRes.error }),
        { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const parsed = aiRes.data;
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
