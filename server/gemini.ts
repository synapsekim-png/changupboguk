import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { ArticleRecord, GeneratedDistributionAssets, NaverConfig, TtsVoiceName } from '../shared/types.ts';
import { store } from './store.ts';

function getAiClient(timeoutMs = 90000): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY 환경변수가 설정되지 않았습니다.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: timeoutMs,
      retryOptions: { attempts: 1 },
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// speechMetadata and speechConfig require v1beta
function getTtsAiClient(timeoutMs = 60000): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY 환경변수가 설정되지 않았습니다.');
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      timeout: timeoutMs,
      retryOptions: { attempts: 1 },
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export const VOICE_STYLE_VERSION = 'youthful_v2';

function getVoiceStylePrompt(voiceName: TtsVoiceName): string {
  switch (voiceName) {
    case 'Zephyr':
      return '20대 중반 젊은 여성 뉴스 아나운서처럼 맑고 앳되며 또렷한 하이톤 보이스, 생동감 있고 경쾌한 대한민국 9시 TV 뉴스 진행 발성';
    case 'Kore':
      return '20대 후반 여성 뉴스 아나운서의 맑고 앳되며 단정한 음색, 또렷하고 상큼한 한국어 9시 뉴스 보도 발성';
    case 'Puck':
      return '젊고 활기찬 남성 뉴스 아나운서의 생동감 있고 또렷한 보도 발성';
    case 'Charon':
    case 'Fenrir':
      return '신뢰감 있는 남성 9시 뉴스 앵커의 안정적이고 또렷한 정통 보도 발성';
    default:
      return '20대 젊은 여성 뉴스 아나운서의 맑고 앳되며 또렷한 한국어 9시 뉴스 보도 발성';
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientError(err: unknown): boolean {
  const errText = err instanceof Error ? `${err.name} ${err.message}` : String(err);
  return (
    errText.includes('429') ||
    errText.includes('RESOURCE_EXHAUSTED') ||
    errText.includes('503') ||
    errText.includes('UNAVAILABLE') ||
    errText.includes('504') ||
    errText.includes('DEADLINE_EXPIRED') ||
    errText.includes('Deadline expired') ||
    errText.includes('500') ||
    errText.includes('INTERNAL') ||
    errText.includes('high demand') ||
    errText.includes('fetch failed') ||
    errText.includes('ETIMEDOUT') ||
    errText.includes('ECONNRESET') ||
    errText.includes('TimeoutError') ||
    errText.includes('AbortError') ||
    errText.toLowerCase().includes('aborted') ||
    errText.toLowerCase().includes('timeout')
  );
}

function formatGeminiError(err: unknown): Error {
  const errText = err instanceof Error ? err.message : String(err);
  if (errText.includes('429') || errText.includes('RESOURCE_EXHAUSTED')) {
    return new Error('Gemini API 요청 한도(429)에 도달했습니다. 잠시 후 다시 시도해 주세요.');
  }
  if (errText.includes('503') || errText.includes('UNAVAILABLE') || errText.includes('high demand')) {
    return new Error('Gemini AI 서버가 일시적으로 혼잡합니다(503). 잠시 후 다시 시도해 주세요.');
  }
  if (
    errText.includes('504') ||
    errText.includes('DEADLINE_EXPIRED') ||
    errText.includes('Deadline expired') ||
    errText.includes('TimeoutError') ||
    errText.includes('AbortError') ||
    errText.toLowerCase().includes('aborted') ||
    errText.toLowerCase().includes('timeout')
  ) {
    return new Error('Gemini AI 응답 시간이 초과되었습니다(504). 잠시 후 다시 시도해 주세요.');
  }
  return err instanceof Error ? err : new Error(errText);
}

export async function generateDistributionAssets(
  article: ArticleRecord,
  naverConfig: NaverConfig,
): Promise<GeneratedDistributionAssets> {
  const ai = getAiClient();
  const bodyText = article.bodyParagraphs.slice(0, 18).join('\n\n');

  const prompt = `다음 창업보국(changupboguk.com) 기사를 바탕으로 두 가지 배포 채널용 콘텐츠를 정확하고 전문적인 한국어로 생성하세요.

[기사 원문 정보]
- 카테고리: ${article.category}
- 제목: ${article.title}
- 작성자: ${article.author}
- 게시일: ${article.date}
- 원문 URL: ${article.url}
- 태그: ${article.tags.join(', ')}
- 요약: ${article.summary}
- 본문:
${bodyText}

[생성 요구사항]
1. 네이버 카페 게시글 (cafeTitle, cafeHtmlBody):
   - 제목은 "${naverConfig.titlePrefix ? `${naverConfig.titlePrefix} ` : ''}" 접두어를 포함하거나 자연스럽게 반영해 가독성 있게 작성 (70자 이내).
   - cafeHtmlBody는 네이버 카페 글쓰기 OpenAPI에 바로 게시할 수 있는 깔끔한 HTML(<p>, <h3>, <ul>, <li>, <strong>, <hr>)로 구성.
   - 핵심 요약 박스, 주요 포인트 3~4개, 본문 핵심 정리, ${naverConfig.includeOriginalLink ? `원문 링크(<a href="${article.url}">창업보국 기사 원문 보기</a>)` : '출처 표기'}를 포함.

2. 유튜브 TV 뉴스 리포트 콘텐츠 (youtubeTitle, youtubeDescription, youtubeTags, narrationScript, slides):
   - youtubeTitle: 유튜브 클릭률과 신뢰도가 높은 뉴스 브리핑 제목 (예: "[창업보국 뉴스] ...", 62자 이내).
   - youtubeDescription: 영상 핵심 3줄 요약, 타임라인(00:00 오프닝 브리핑 / 00:12 배경 및 현황 / 00:25 핵심 지원·수치 / 00:38 실전 시사점), 원문 기사 링크(${article.url}), 해시태그(#창업보국 #스타트업뉴스 #중소기업 등) 포함.
   - youtubeTags: 한국어 검색 키워드 8~12개 배열.
   - slides: 정확히 4개의 TV 뉴스 방송 리포트 장면(스토리보드) 배열.
     * 슬라이드 1 (kicker 예: "핵심 속보"): 앵커 오프닝 및 가장 주목해야 할 결론·수치 요약
     * 슬라이드 2 (kicker 예: "정책·시장 배경"): 왜 이 발표가 나왔는지 현장 애로사항과 시장 맥락
     * 슬라이드 3 (kicker 예: "핵심 지원 내용"): 구체적인 지원 금액, 규모, 대상, 일정, 신청 조건
     * 슬라이드 4 (kicker 예: "실전 시사점"): 스타트업·중소기업이 당장 활용할 전략과 향후 전망
     * 작성 규칙: 각 슬라이드의 headline은 24자 이내의 강렬한 방송 자막형 제목, kicker는 12자 이내, bulletPoints는 반드시 3개(각 26자 이내의 명사형 핵심 요약), accentStat은 화면에 크게 띄울 핵심 수치·키워드 10자 이내(예: "총 450억 원", "최대 3억 원", "150개사 모집"), narrationSegment는 실제 아나운서가 읽는 구어체 1~2문장(40~70자, 오프닝·클로징 문구는 별도 문장으로 분리 가능).
     * visualQuery 작성 핵심 규칙 (매우 중요): 슬라이드 1~4의 visualQuery는 반드시 서로 완전히 다른 장면·피사체·장소를 묘사하는 2~3단어 영어 실사 사진 검색어로 작성할 것 (슬라이드 1: 발표·행사 현장, 슬라이드 2: 산업 현장·시장 환경, 슬라이드 3: 구체적 기술·설비·금융·연구 장면, 슬라이드 4: 팀 협업·글로벌 수출·성장 전망). 4단어 이상의 지나치게 좁은 문장이나 "korean business meeting office" 같은 상투적 표현을 반복하지 말고, 실제 스톡 사진 검색이 잘 되는 구체적 2~3단어 영어 키워드(예: "cargo shipping port", "laboratory scientist research", "factory robotics automation", "startup pitch seminar", "retail shop owner", "seoul city skyline")로 4개 슬라이드가 서로 겹치지 않게 작성할 것.
   - narrationScript: 반드시 위 4개 장면의 narrationSegment를 순서대로 그대로 이어 붙인 45~65초 분량의 한국어 9시 뉴스 앵커 전체 대본(슬라이드 1 시작에 "안녕하십니까, 창업보국 9시 뉴스입니다.", 슬라이드 4 끝에 "지금까지 창업보국 9시 뉴스였습니다. 시청해 주셔서 감사합니다." 포함, 특수기호·마크다운·괄호 없이 정통 지상파 9시 뉴스 메인 앵커의 구어체 보도 문장으로 작성).`;

  const genConfig = {
    systemInstruction:
      '당신은 대한민국 대표 창업 전문 언론사 창업보국(創業報國)의 수석 미디어 에디터이자 9시 뉴스 메인 PD입니다. 사실에 기반하여 9시 TV 뉴스 메인 앵커가 보도하는 정통 방송 뉴스 대본과 자막만 작성합니다.',
    thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    responseMimeType: 'application/json',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        cafeTitle: { type: Type.STRING },
        cafeHtmlBody: { type: Type.STRING },
        youtubeTitle: { type: Type.STRING },
        youtubeDescription: { type: Type.STRING },
        youtubeTags: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        narrationScript: { type: Type.STRING },
        slides: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              index: { type: Type.INTEGER },
              kicker: { type: Type.STRING },
              headline: { type: Type.STRING },
              bulletPoints: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              narrationSegment: { type: Type.STRING },
              accentStat: { type: Type.STRING },
              visualQuery: { type: Type.STRING },
            },
            required: ['index', 'kicker', 'headline', 'bulletPoints', 'narrationSegment', 'visualQuery'],
          },
        },
      },
      required: [
        'cafeTitle',
        'cafeHtmlBody',
        'youtubeTitle',
        'youtubeDescription',
        'youtubeTags',
        'narrationScript',
        'slides',
      ],
    },
  };

  const modelPlan = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite', 'gemini-3.1-flash-lite', 'gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
  const delays = [1200, 2500, 4500, 6500];
  const quotaExhausted = new Set<string>();
  let sawQuota429 = false;
  let sawBusy503 = false;
  let response;
  let lastErr: unknown;

  for (let i = 0; i < modelPlan.length; i++) {
    const model = modelPlan[i];
    if (quotaExhausted.has(model)) continue;
    try {
      response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          ...genConfig,
          abortSignal: AbortSignal.timeout(75000),
        },
      });
      break;
    } catch (err) {
      lastErr = err;
      const errText = err instanceof Error ? err.message : String(err);
      if (errText.includes('429') || errText.includes('RESOURCE_EXHAUSTED')) {
        sawQuota429 = true;
        quotaExhausted.add(model);
      }
      if (errText.includes('503') || errText.includes('UNAVAILABLE') || errText.includes('high demand')) {
        sawBusy503 = true;
      }
      if (i < modelPlan.length - 1 && isTransientError(err)) {
        await sleep(delays[i] ?? 3000);
        continue;
      }
      if (sawQuota429 && sawBusy503) {
        throw new Error('Gemini API 할당량 초과(429) 및 서버 일시 혼잡(503)으로 생성이 지연되고 있습니다. 잠시 후 다시 시도해 주세요.');
      }
      throw formatGeminiError(err);
    }
  }

  if (!response) {
    if (sawQuota429 && sawBusy503) {
      throw new Error('Gemini API 할당량 초과(429) 및 서버 일시 혼잡(503)으로 생성이 지연되고 있습니다. 잠시 후 다시 시도해 주세요.');
    }
    throw formatGeminiError(lastErr);
  }

  const rawText = (response.text ?? '')
    .trim()
    .replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1')
    .trim();
  if (!rawText) {
    throw new Error('Gemini API에서 빈 응답이 반환되었습니다.');
  }

  const parsed = JSON.parse(rawText) as Omit<GeneratedDistributionAssets, 'generatedAt'>;
  return {
    ...parsed,
    slides: (parsed.slides ?? []).slice(0, 5).map((s, idx) => ({
      ...s,
      index: idx + 1,
      bulletPoints: (s.bulletPoints ?? []).slice(0, 3),
    })),
    generatedAt: new Date().toISOString(),
  };
}

export async function generateKoreanVoiceover(
  uuid: string,
  narrationText: string,
  voiceName: TtsVoiceName = 'Zephyr',
): Promise<{ audioPath: string; durationSec: number }> {
  const ai = getTtsAiClient(60000);
  const cleanNarration = narrationText.replace(/\s+/g, ' ').trim();
  const stylePrompt = getVoiceStylePrompt(voiceName);

  let response;
  let lastTtsErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      response = await ai.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: cleanNarration,
                speechMetadata: {
                  style: stylePrompt,
                },
              },
            ],
          },
        ],
        config: {
          abortSignal: AbortSignal.timeout(60000),
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
        },
      });
      break;
    } catch (err) {
      lastTtsErr = err;
      if (attempt < 2 && isTransientError(err)) {
        await sleep(1500 * (attempt + 1));
        continue;
      }
      throw formatGeminiError(err);
    }
  }
  if (!response) {
    throw formatGeminiError(lastTtsErr);
  }

  const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!base64Audio) {
    throw new Error('Gemini TTS 음성 오디오 데이터를 생성하지 못했습니다.');
  }

  const wavBuffer = Buffer.from(base64Audio, 'base64');
  const mediaDir = store.getMediaDir(uuid);
  const audioPath = path.join(mediaDir, 'narration.wav');
  fs.writeFileSync(audioPath, wavBuffer);

  // Compute exact WAV duration from RIFF PCM header (24kHz, 16-bit mono = 48000 bytes/sec)
  const pcmBytes = Math.max(0, wavBuffer.length - 44);
  const sampleRate = wavBuffer.length >= 28 ? wavBuffer.readUInt32LE(24) : 24000;
  const byteRate = wavBuffer.length >= 32 ? wavBuffer.readUInt32LE(28) : sampleRate * 2;
  const durationSec = byteRate > 0 ? Math.max(5, Number((pcmBytes / byteRate).toFixed(2))) : 15;

  return { audioPath, durationSec };
}
