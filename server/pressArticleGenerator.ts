import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { Resvg } from '@resvg/resvg-js';
import type {
  ArticleRecord,
  EditorFactCheckFinding,
  EditorFactCheckReport,
  PressDraftRecord,
  PressTipItem,
  PressTitleCandidate,
  PressTitleType,
} from '../shared/types.ts';
import { getRestrictedLicenseInfo } from '../shared/licenseGuard.ts';
import { extractTextFromHwpBuffer, isHwpFileNameOrMime } from './hwpExtractor.ts';
import { store } from './store.ts';

const execFileAsync = promisify(execFile);

const FONT_PATH = path.resolve(process.cwd(), 'data/fonts/NotoSansKR-Regular.ttf');
const STUDIO_BACKDROP_PATH = path.resolve(
  process.cwd(),
  'src/assets/images/changupboguk_studio_backdrop_1794619221471.jpg',
);

const PHOTOREALISTIC_SCENES = [
  {
    key: 'senior',
    keywords: ['시니어', '은퇴', '중장년', '창직', '인생', '재취업', '노후', '고령', '100세'],
    path: path.resolve(process.cwd(), 'src/assets/images/press_senior_entrepreneur_1795334992687.jpg'),
  },
  {
    key: 'investment',
    keywords: ['투자', '벤처', '펀드', 'IR', '유치', '상장', 'IPO', '금융', '자금', '모태펀드'],
    path: path.resolve(process.cwd(), 'src/assets/images/press_venture_investment_1795334993320.jpg'),
  },
  {
    key: 'export',
    keywords: ['수출', '글로벌', '해외', '관세', '물류', '무역', '진출', '바우처', '항만', '중국'],
    path: path.resolve(process.cwd(), 'src/assets/images/press_global_export_1795334993960.jpg'),
  },
  {
    key: 'manufacturing',
    keywords: ['제조', '스마트공장', '로봇', '공정', '생산', '소재', '부품', '장비', '공학', '가공'],
    path: path.resolve(process.cwd(), 'src/assets/images/press_smart_manufacturing_1795334994401.jpg'),
  },
  {
    key: 'startup',
    keywords: ['스타트업', '포럼', '피칭', '데모데이', '컨퍼런스', '행사', '창업보육', '혁신'],
    path: path.resolve(process.cwd(), 'src/assets/images/press_photo_startup_conference_1795323858267.jpg'),
  },
  {
    key: 'ai-tech',
    keywords: ['AI', '인공지능', '테크', '소프트웨어', 'R&D', '디지털', '데이터', '개발', '반도체', '딥테크'],
    path: path.resolve(process.cwd(), 'src/assets/images/press_photo_ai_tech_lab_1795323858688.jpg'),
  },
  {
    key: 'policy',
    keywords: ['정책', '지원사업', '중소벤처기업부', '공고', '협약', '지자체', '예산', '간담회', '정부'],
    path: path.resolve(process.cwd(), 'src/assets/images/press_photo_policy_briefing_1795323858976.jpg'),
  },
  {
    key: 'small-business',
    keywords: ['소상공인', '소기업', '자영업', '전통시장', '상권', '매장', '유통', '커머스', '로컬', '농산물'],
    path: path.resolve(process.cwd(), 'src/assets/images/press_photo_small_business_1795323858468.jpg'),
  },
];

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY 환경변수가 설정되지 않았습니다.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: 180000,
      retryOptions: { attempts: 1 },
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeXml(str: string): string {
  return escapeHtml(str).replace(/'/g, '&apos;');
}

export function parsePressSourceLines(sourceNote?: string): string[] {
  if (!sourceNote) return [];
  return sourceNote
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-•*]\s*/, '').trim())
    .filter(Boolean);
}

export function buildChangupBogukBodyHtml(draft: {
  subtitle1: string;
  subtitle2: string;
  leadParagraphs: string[];
  section1Title: string;
  section1Paragraphs: string[];
  section2Title: string;
  section2Paragraphs: string[];
  section3Title: string;
  section3Paragraphs: string[];
  startupTips: PressTipItem[];
  localImplications: PressTipItem[];
  conclusion: string;
  nonCopyableSourceNote?: string;
}): string {
  const parts: string[] = [];

  parts.push(`<h3><b><br>${escapeHtml(draft.subtitle1)}</b></h3>`);
  parts.push(`<h3><b><br>${escapeHtml(draft.subtitle2)}</b></h3>`);

  for (const p of draft.leadParagraphs) {
    if (p.trim()) parts.push(`<p>${escapeHtml(p.trim())}</p>`);
  }

  const pushSection = (title: string, paragraphs: string[]) => {
    if (title.trim()) {
      parts.push(`<h3><b><br>${escapeHtml(title.trim())}</b></h3>`);
    }
    for (const p of paragraphs) {
      if (p.trim()) parts.push(`<p>${escapeHtml(p.trim())}</p>`);
    }
  };

  pushSection(draft.section1Title, draft.section1Paragraphs);
  pushSection(draft.section2Title, draft.section2Paragraphs);
  pushSection(draft.section3Title, draft.section3Paragraphs);

  if (draft.startupTips.length > 0) {
    parts.push(`<h3><b><br>▶ [스타트업 실전 팁]</b></h3>`);
    const items = draft.startupTips
      .map(
        (tip) =>
          `<li><p><b>${escapeHtml(tip.title)}<br></b><span style="font-weight: normal; text-align: inherit;">${escapeHtml(tip.detail)}</span></p></li>`,
      )
      .join('');
    parts.push(`<ul>${items}</ul>`);
  }

  if (draft.localImplications.length > 0) {
    parts.push(`<h3><b><br>▶ [지자체 시사점]</b></h3>`);
    const items = draft.localImplications
      .map(
        (imp) =>
          `<li><p><b>${escapeHtml(imp.title)}<br></b><span style="font-weight: normal; text-align: inherit;">${escapeHtml(imp.detail)}</span></p></li>`,
      )
      .join('');
    parts.push(`<ul>${items}</ul>`);
  }

  if (draft.conclusion.trim()) {
    parts.push(`<h3><b><br>[결론 및 전망]</b></h3>`);
    parts.push(`<p><b>${escapeHtml(draft.conclusion.trim())}</b></p>`);
  }

  const sourceLines = parsePressSourceLines(draft.nonCopyableSourceNote);
  if (sourceLines.length > 0) {
    parts.push(`<h3><b><br>[참고문헌 및 출처]</b></h3>`);
    if (sourceLines.length > 1) {
      const items = sourceLines
        .map(
          (line) =>
            `<li><p><span style="font-weight: normal; text-align: inherit;">${escapeHtml(line)}</span></p></li>`,
        )
        .join('');
      parts.push(`<ul>${items}</ul>`);
    } else {
      parts.push(`<p>${escapeHtml(sourceLines[0])}</p>`);
    }
  }

  return parts.join('');
}

function wrapKoreanLines(text: string, maxChars: number): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length <= maxChars) {
      cur = (cur + ' ' + w).trim();
    } else {
      if (cur) lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function isBadEditorialImageUrl(url: string, title = ''): boolean {
  const combined = `${url} ${title}`.toLowerCase();
  return /\.(svg|gif)(\?|$)|coat_of_arms|emblem|flag_of|locator_map|diagram|flowchart|logo|icon|seal_of|wordmark|signature/.test(
    combined,
  );
}

async function normalizeToFullHdJpg(srcPath: string, destPath: string): Promise<boolean> {
  try {
    await execFileAsync('ffmpeg', [
      '-y',
      '-i',
      srcPath,
      '-vf',
      'scale=1920:1080:force_original_aspect_ratio=increase:flags=lanczos,crop=1920:1080',
      '-q:v',
      '2',
      destPath,
    ]);
    return fs.existsSync(destPath) && fs.statSync(destPath).size > 8000;
  } catch {
    return false;
  }
}

async function downloadAndValidateWidePhoto(imageUrl: string, destPath: string): Promise<boolean> {
  const tmpPath = `${destPath}.dl`;
  try {
    const resp = await fetch(imageUrl, {
      headers: {
        'User-Agent': 'ChangupBoguk-MediaAgent/1.0 (https://changupboguk.com)',
        Accept: 'image/*',
      },
      signal: AbortSignal.timeout(4500),
    });
    if (!resp.ok) return false;
    const ctype = resp.headers.get('content-type') || '';
    if (!ctype.startsWith('image/') || ctype.includes('svg') || ctype.includes('gif')) return false;
    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.length < 15000) return false;
    fs.writeFileSync(tmpPath, buf);

    const { stdout } = await execFileAsync('ffprobe', [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=width,height',
      '-of',
      'csv=p=0',
      tmpPath,
    ]);
    const [w, h] = stdout.trim().split(',').map((n) => parseInt(n, 10));
    if (!w || !h || w < 900 || w < h) {
      return false;
    }

    return await normalizeToFullHdJpg(tmpPath, destPath);
  } catch {
    return false;
  } finally {
    if (fs.existsSync(tmpPath)) {
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        // ignore
      }
    }
  }
}

function fallbackKeywordQueries(headline: string, category: string, photoPrompt: string): string[] {
  const text = `${category} ${headline} ${photoPrompt}`.toLowerCase();
  const candidates: Array<{ kw: string[]; queries: string[] }> = [
    {
      kw: ['농산물', '농촌', '식품', '가공', '농업', '푸드'],
      queries: ['food processing kitchen workshop', 'fresh farm agricultural produce', 'modern bakery packaging facility'],
    },
    {
      kw: ['수출', '글로벌', '무역', '항만', '중국', '해외', '관세'],
      queries: ['container cargo shipping port', 'international business delegation meeting', 'modern logistics distribution warehouse'],
    },
    {
      kw: ['ai', '인공지능', '데이터', '반도체', '소프트웨어', '디지털', 'ax'],
      queries: ['software engineers modern office', 'data analytics presentation seminar', 'semiconductor technology cleanroom'],
    },
    {
      kw: ['제조', '스마트공장', '로봇', '공정', '생산', '산업', '바이오', '우주'],
      queries: ['industrial automation factory robotics', 'modern manufacturing engineer', 'research laboratory scientist'],
    },
    {
      kw: ['투자', '펀드', '금융', 'ir', '벤처', '스타트업', '피칭', '데모데이'],
      queries: ['startup pitch presentation audience', 'business executives boardroom meeting', 'venture office coworking team'],
    },
    {
      kw: ['소상공인', '전통시장', '상권', '매장', '관광', '마을', '어촌', '로컬'],
      queries: ['local small business cafe shop', 'artisan shop owner counter', 'seoul modern retail storefront'],
    },
    {
      kw: ['사회연대', '혁신허브', '지자체', '지역', '도시', '협력', '교육', '수료'],
      queries: ['community coworking hub workshop', 'business training lecture hall', 'korean city skyline modern architecture'],
    },
  ];

  for (const group of candidates) {
    if (group.kw.some((k) => text.includes(k))) {
      return group.queries;
    }
  }
  return [
    'modern korean business office',
    'corporate conference presentation hall',
    'startup team workspace collaboration',
  ];
}

export async function deriveArticlePhotoQueries(params: {
  headline: string;
  subtitle?: string;
  category: string;
  photoPrompt?: string;
  sectionTitle?: string;
}): Promise<string[]> {
  const { headline, subtitle = '', category, photoPrompt = '', sectionTitle = '' } = params;
  const fallback = fallbackKeywordQueries(headline, category, `${subtitle} ${photoPrompt} ${sectionTitle}`);

  if (!process.env.GEMINI_API_KEY) {
    return fallback;
  }

  try {
    const ai = getAiClient();
    const promptText = `다음 한국어 뉴스 기사 내용에 가장 잘 어울리는 실제 보도사진(실사)을 찾기 위한 구체적인 영어 사진 검색어 4개를 JSON 배열로 작성하세요.
- 규칙: 각 검색어는 2~4단어 영어 명사구로만 작성하고, 로고/일러스트/텍스트/국기/지도 대신 실제 현장·인물·시설·산업 풍경이 검색되도록 구체적으로 쓸 것.
- 카테고리: ${category}
- 기사 제목: ${headline}
- 부제: ${subtitle}
- 주요 소제목: ${sectionTitle}
- 장면 설명: ${photoPrompt}`;

    const resp = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: promptText,
      config: {
        abortSignal: AbortSignal.timeout(12000),
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            queries: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ['queries'],
        },
      },
    });
    const parsed = JSON.parse((resp.text ?? '').trim()) as { queries?: string[] };
    const clean = (parsed.queries ?? [])
      .map((q) => q.replace(/[^\w\s-]/g, ' ').replace(/\s+/g, ' ').trim())
      .filter((q) => q.split(' ').length >= 2);
    if (clean.length > 0) {
      return [...clean.slice(0, 4), ...fallback].slice(0, 6);
    }
  } catch {
    // use deterministic keyword fallback cleanly
  }
  return fallback;
}

async function fetchUniqueArticlePhotoFromWeb(
  queries: string[],
  excludeUrls: Set<string>,
  destPath: string,
  variation = 0,
): Promise<{ engine: 'openverse' | 'wikimedia'; sourceUrl: string } | null> {
  const list = queries.length > 0 ? queries : ['modern business conference office'];
  const startIdx = Math.abs(variation) % list.length;
  const rotatedQueries = [...list.slice(startIdx), ...list.slice(0, startIdx)];
  const startedAt = Date.now();

  for (const query of rotatedQueries) {
    if (Date.now() - startedAt > 14000) break;

    // 1) Openverse wide large editorial CC photos
    for (const aspectParam of ['&aspect_ratio=wide', '']) {
      if (Date.now() - startedAt > 14000) break;
      try {
        const url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}${aspectParam}&size=large&mature=false&page_size=12`;
        const resp = await fetch(url, {
          headers: { 'User-Agent': 'ChangupBoguk-MediaAgent/1.0' },
          signal: AbortSignal.timeout(4500),
        });
        if (resp.ok) {
          const json = (await resp.json()) as {
            results?: Array<{ url?: string; title?: string; width?: number; height?: number }>;
          };
          let attempts = 0;
          for (const item of json.results ?? []) {
            if (attempts >= 3) break;
            if (!item.url || excludeUrls.has(item.url)) continue;
            if (isBadEditorialImageUrl(item.url, item.title)) continue;
            if (item.width && item.width < 900) continue;
            if (item.width && item.height && item.width < item.height) continue;
            attempts += 1;
            const ok = await downloadAndValidateWidePhoto(item.url, destPath);
            if (ok) {
              return { engine: 'openverse', sourceUrl: item.url };
            }
          }
        }
      } catch {
        // try next source
      }
    }

    // 2) Wikimedia Commons wide bitmap search
    if (Date.now() - startedAt > 14000) break;
    try {
      const wikiUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(query + ' filetype:bitmap')}&gsrnamespace=6&gsrlimit=8&prop=imageinfo&iiprop=url|size&iiurlwidth=1920&format=json`;
      const resp = await fetch(wikiUrl, {
        headers: { 'User-Agent': 'ChangupBoguk-MediaAgent/1.0' },
        signal: AbortSignal.timeout(4500),
      });
      if (resp.ok) {
        const json = (await resp.json()) as {
          query?: {
            pages?: Record<
              string,
              {
                title?: string;
                imageinfo?: Array<{ thumburl?: string; url?: string; width?: number; height?: number }>;
              }
            >;
          };
        };
        let attempts = 0;
        for (const p of Object.values(json.query?.pages ?? {})) {
          if (attempts >= 3) break;
          const info = p.imageinfo?.[0];
          const candidateUrl = info?.thumburl || info?.url;
          if (!candidateUrl || excludeUrls.has(candidateUrl)) continue;
          if (isBadEditorialImageUrl(candidateUrl, p.title)) continue;
          if (info?.width && info?.height && info.width < info.height) continue;
          attempts += 1;
          const ok = await downloadAndValidateWidePhoto(candidateUrl, destPath);
          if (ok) {
            return { engine: 'wikimedia', sourceUrl: candidateUrl };
          }
        }
      }
    } catch {
      // continue to next query
    }
  }

  return null;
}

function collectUsedPhotoSourceUrls(excludeDraftId?: string, includeCurrentDraftToo = false): Set<string> {
  const used = new Set<string>();
  for (const d of store.getState().pressDrafts || []) {
    if (!d.photoSourceUrl) continue;
    if (d.id === excludeDraftId && !includeCurrentDraftToo) continue;
    used.add(d.photoSourceUrl);
  }
  return used;
}

function pickPhotorealisticScene(
  headline: string,
  category: string,
  prompt: string,
  variation = 0,
  excludeKeys = new Set<string>(),
): { path: string; key: string } {
  const haystack = `${category} ${headline} ${prompt}`.toLowerCase();
  const scored = PHOTOREALISTIC_SCENES.map((scene, idx) => {
    let score = 0;
    for (const kw of scene.keywords) {
      if (haystack.includes(kw.toLowerCase())) score += 2;
    }
    if (excludeKeys.has(scene.key)) score -= 1;
    return { scene, score, idx };
  }).sort((a, b) => b.score - a.score);

  const chosen =
    variation > 0
      ? PHOTOREALISTIC_SCENES[(scored[0]?.idx ?? 0 + variation) % PHOTOREALISTIC_SCENES.length]
      : scored[0]?.scene;
  if (chosen && fs.existsSync(chosen.path)) return { path: chosen.path, key: chosen.key };
  for (const s of PHOTOREALISTIC_SCENES) {
    if (fs.existsSync(s.path)) return { path: s.path, key: s.key };
  }
  return { path: STUDIO_BACKDROP_PATH, key: 'studio' };
}

export async function generatePressPhoto16x9(params: {
  draftId: string;
  photoPrompt: string;
  headline: string;
  subtitle?: string;
  sectionTitle?: string;
  category: string;
  photoSearchQueries?: string[];
  variation?: number;
}): Promise<{
  photoUrl: string;
  photoEngine: 'openai' | 'openverse' | 'wikimedia' | 'photorealistic-library' | 'editorial-canvas';
  photoSourceUrl?: string;
  photoSearchQueries: string[];
  localPath: string;
}> {
  const {
    draftId,
    photoPrompt,
    headline,
    subtitle = '',
    sectionTitle = '',
    category,
    variation = 0,
  } = params;
  const mediaKey = `press-${draftId}`;
  const mediaDir = store.getMediaDir(mediaKey);
  const rawPath = path.join(mediaDir, 'cover_raw.png');
  const jpgPath = path.join(mediaDir, 'cover.jpg');

  const searchQueries =
    params.photoSearchQueries && params.photoSearchQueries.length > 0
      ? params.photoSearchQueries
      : await deriveArticlePhotoQueries({
          headline,
          subtitle,
          sectionTitle,
          category,
          photoPrompt,
        });

  const openaiKey = process.env.OPENAI_API_KEY;
  if (openaiKey && openaiKey.trim().length > 10) {
    try {
      const angleVariations = [
        'wide editorial newsroom establishing shot',
        'candid documentary close-up angle with authentic depth of field',
        'dynamic environmental portrait inside modern Korean venue',
        'architectural & workplace editorial angle with natural daylight',
      ];
      const angleHint = variation > 0 ? `, ${angleVariations[variation % angleVariations.length]}` : '';
      const fullPrompt = `${photoPrompt}. Photorealistic editorial news photography${angleHint}, 16:9 widescreen composition, natural authentic lighting, sharp focus, South Korean modern business/innovation context, absolutely no text, no watermarks, no logos.`;
      const resp = await fetch('https://api.openai.com/v1/images/generations', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${openaiKey.trim()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'gpt-image-1',
          prompt: fullPrompt,
          n: 1,
          size: '1536x1024',
          quality: 'medium',
        }),
        signal: AbortSignal.timeout(45000),
      });

      if (resp.ok) {
        const json = (await resp.json()) as {
          data?: Array<{ b64_json?: string; url?: string }>;
        };
        const first = json.data?.[0];
        let imgBuf: Buffer | null = null;
        if (first?.b64_json) {
          imgBuf = Buffer.from(first.b64_json, 'base64');
        } else if (first?.url) {
          const imgResp = await fetch(first.url);
          if (imgResp.ok) imgBuf = Buffer.from(await imgResp.arrayBuffer());
        }

        if (imgBuf && imgBuf.length > 2000) {
          fs.writeFileSync(rawPath, imgBuf);
          await normalizeToFullHdJpg(rawPath, jpgPath);
          return {
            photoUrl: `/api/media/${mediaKey}/cover.jpg?t=${Date.now()}`,
            photoEngine: 'openai',
            photoSearchQueries: searchQueries,
            localPath: jpgPath,
          };
        }
      } else {
        const dalleResp = await fetch('https://api.openai.com/v1/images/generations', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${openaiKey.trim()}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model: 'dall-e-3',
            prompt: fullPrompt,
            n: 1,
            size: '1792x1024',
            response_format: 'b64_json',
          }),
          signal: AbortSignal.timeout(45000),
        });
        if (dalleResp.ok) {
          const dj = (await dalleResp.json()) as { data?: Array<{ b64_json?: string }> };
          const b64 = dj.data?.[0]?.b64_json;
          if (b64) {
            fs.writeFileSync(rawPath, Buffer.from(b64, 'base64'));
            await normalizeToFullHdJpg(rawPath, jpgPath);
            return {
              photoUrl: `/api/media/${mediaKey}/cover.jpg?t=${Date.now()}`,
              photoEngine: 'openai',
              photoSearchQueries: searchQueries,
              localPath: jpgPath,
            };
          }
        }
      }
    } catch (err) {
      console.warn('OpenAI image generation fallback to web editorial photo:', err);
    }
  }

  // Free Unique Article-Tailored 16:9 Editorial Photo (Openverse CC + Wikimedia Commons, deduplicated across all drafts)
  const excludeUrls = collectUsedPhotoSourceUrls(draftId, variation > 0);
  const webPhoto = await fetchUniqueArticlePhotoFromWeb(searchQueries, excludeUrls, jpgPath, variation);
  if (webPhoto) {
    return {
      photoUrl: `/api/media/${mediaKey}/cover.jpg?t=${Date.now()}`,
      photoEngine: webPhoto.engine,
      photoSourceUrl: webPhoto.sourceUrl,
      photoSearchQueries: searchQueries,
      localPath: jpgPath,
    };
  }

  // Offline/fallback 16:9 Photorealistic Editorial Scene (8 distinct Korean business scenes)
  const usedLibKeys = new Set(
    (store.getState().pressDrafts || [])
      .filter((d) => d.id !== draftId && d.photoSourceUrl?.startsWith('library:'))
      .map((d) => d.photoSourceUrl!.replace('library:', '')),
  );
  const scene = pickPhotorealisticScene(headline, category, photoPrompt, variation, usedLibKeys);
  if (fs.existsSync(scene.path)) {
    await normalizeToFullHdJpg(scene.path, jpgPath);
    return {
      photoUrl: `/api/media/${mediaKey}/cover.jpg?t=${Date.now()}`,
      photoEngine: 'photorealistic-library',
      photoSourceUrl: `library:${scene.key}`,
      photoSearchQueries: searchQueries,
      localPath: jpgPath,
    };
  }

  // Last-resort SVG canvas fallback
  const lines = wrapKoreanLines(headline, 24).slice(0, 3);
  const titleSvg = lines
    .map(
      (line, idx) =>
        `<text x="112" y="${430 + idx * 86}" font-family="Noto Sans KR, sans-serif" font-size="60" font-weight="700" fill="#FFFFFF">${escapeXml(line)}</text>`,
    )
    .join('\n');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080">
  <rect width="1920" height="1080" fill="#0A1931" />
  <text x="138" y="164" font-family="Noto Sans KR, sans-serif" font-size="32" font-weight="700" fill="#93C5FD">창업보국 · ${escapeXml(category)}</text>
  ${titleSvg}
</svg>`;
  const fontFiles = fs.existsSync(FONT_PATH) ? [FONT_PATH] : [];
  const resvg = new Resvg(svg, {
    font: { fontFiles, loadSystemFonts: true, defaultFontFamily: 'Noto Sans KR' },
  });
  fs.writeFileSync(rawPath, resvg.render().asPng());
  await execFileAsync('ffmpeg', ['-y', '-i', rawPath, '-q:v', '2', jpgPath]);

  return {
    photoUrl: `/api/media/${mediaKey}/cover.jpg?t=${Date.now()}`,
    photoEngine: 'editorial-canvas',
    photoSearchQueries: searchQueries,
    localPath: jpgPath,
  };
}

export async function saveUploadedPressPhoto16x9(
  draftId: string,
  base64Image: string,
): Promise<{ photoUrl: string; photoEngine: 'chatgpt-upload'; localPath: string }> {
  const mediaKey = `press-${draftId}`;
  const mediaDir = store.getMediaDir(mediaKey);
  const cleanBase64 = base64Image.includes(',') ? base64Image.split(',')[1] : base64Image;
  const tmpPath = path.join(mediaDir, `upload_${Date.now()}.img`);
  const jpgPath = path.join(mediaDir, 'cover.jpg');

  fs.writeFileSync(tmpPath, Buffer.from(cleanBase64, 'base64'));
  try {
    await execFileAsync('ffmpeg', [
      '-y',
      '-i',
      tmpPath,
      '-vf',
      'scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080',
      '-q:v',
      '2',
      jpgPath,
    ]);
  } finally {
    if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
  }

  return {
    photoUrl: `/api/media/${mediaKey}/cover.jpg?t=${Date.now()}`,
    photoEngine: 'chatgpt-upload',
    localPath: jpgPath,
  };
}

export interface PressAttachmentInput {
  name: string;
  mimeType?: string;
  base64: string;
}

function resolveAttachmentMime(att: PressAttachmentInput): string {
  if (att.mimeType && (att.mimeType === 'application/pdf' || att.mimeType.startsWith('image/'))) {
    return att.mimeType;
  }
  const dataPrefixMatch = /^data:([^;]+);base64,/i.exec(att.base64);
  if (dataPrefixMatch?.[1]) {
    return dataPrefixMatch[1].toLowerCase();
  }
  const ext = path.extname(att.name || '').toLowerCase();
  switch (ext) {
    case '.pdf':
      return 'application/pdf';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.png':
      return 'image/png';
    case '.webp':
      return 'image/webp';
    case '.gif':
      return 'image/gif';
    case '.bmp':
      return 'image/bmp';
    case '.tif':
    case '.tiff':
      return 'image/tiff';
    case '.heic':
    case '.heif':
      return 'image/heic';
    case '.avif':
      return 'image/avif';
    default:
      return 'image/jpeg';
  }
}

async function normalizeAttachmentForGemini(
  att: PressAttachmentInput,
): Promise<{ mimeType: string; data: string }> {
  const detectedMime = resolveAttachmentMime(att);
  const cleanBase64 = att.base64.includes(',') ? att.base64.split(',')[1] : att.base64;

  const directlySupported = new Set([
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
  ]);

  if (directlySupported.has(detectedMime)) {
    return { mimeType: detectedMime, data: cleanBase64 };
  }

  // Convert other image formats (e.g., BMP, TIFF, AVIF, HEIC) to standard JPEG via ffmpeg
  const tmpDir = store.getMediaDir('tmp-uploads');
  const safeExt = path.extname(att.name || '').replace(/[^a-z0-9.]/gi, '') || '.img';
  const srcPath = path.join(tmpDir, `${Date.now()}-${Math.random().toString(36).slice(2, 6)}${safeExt}`);
  const outPath = `${srcPath}.jpg`;
  try {
    fs.writeFileSync(srcPath, Buffer.from(cleanBase64, 'base64'));
    await execFileAsync('ffmpeg', ['-y', '-i', srcPath, '-q:v', '2', outPath]);
    const jpgBuf = fs.readFileSync(outPath);
    return { mimeType: 'image/jpeg', data: jpgBuf.toString('base64') };
  } catch {
    return { mimeType: 'image/jpeg', data: cleanBase64 };
  } finally {
    if (fs.existsSync(srcPath)) fs.unlinkSync(srcPath);
    if (fs.existsSync(outPath)) fs.unlinkSync(outPath);
  }
}

type GeminiPart = { text: string } | { inlineData: { mimeType: string; data: string } };

interface PersistedSourceManifestEntry {
  fileName: string;
  originalName: string;
  mimeType: string;
}

function savePersistedSourceAttachments(
  draftId: string,
  attachments: PressAttachmentInput[],
): void {
  // HWP/HWPX text is already extracted into draft.sourcePressText; persist binary PDF/image sources (max 4, max 12MB each)
  const persistable = attachments
    .filter((att) => Boolean(att?.base64) && !isHwpFileNameOrMime(att.name, att.mimeType))
    .slice(0, 4);
  if (persistable.length === 0) return;

  const sourcesDir = path.join(store.getMediaDir(`press-${draftId}`), 'sources');
  if (!fs.existsSync(sourcesDir)) {
    fs.mkdirSync(sourcesDir, { recursive: true });
  }

  const manifest: PersistedSourceManifestEntry[] = [];
  for (let i = 0; i < persistable.length; i++) {
    const att = persistable[i];
    const cleanBase64 = att.base64.includes(',') ? att.base64.split(',')[1] : att.base64;
    const buf = Buffer.from(cleanBase64, 'base64');
    if (buf.length === 0 || buf.length > 15 * 1024 * 1024) continue;
    const mimeType = resolveAttachmentMime(att);
    const ext =
      path.extname(att.name || '').replace(/[^a-z0-9.]/gi, '') ||
      (mimeType === 'application/pdf' ? '.pdf' : '.jpg');
    const fileName = `source-${i + 1}${ext}`;
    fs.writeFileSync(path.join(sourcesDir, fileName), buf);
    manifest.push({
      fileName,
      originalName: att.name || fileName,
      mimeType,
    });
  }

  if (manifest.length > 0) {
    fs.writeFileSync(path.join(sourcesDir, 'sources.json'), JSON.stringify(manifest, null, 2), 'utf-8');
  }
}

function loadPersistedSourceAttachments(draftId: string): PressAttachmentInput[] {
  const sourcesDir = path.join(store.getMediaDir(`press-${draftId}`), 'sources');
  const manifestPath = path.join(sourcesDir, 'sources.json');
  if (!fs.existsSync(manifestPath)) return [];
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as PersistedSourceManifestEntry[];
    if (!Array.isArray(manifest)) return [];
    const loaded: PressAttachmentInput[] = [];
    for (const entry of manifest) {
      const filePath = path.join(sourcesDir, path.basename(entry.fileName));
      if (!fs.existsSync(filePath)) continue;
      const buf = fs.readFileSync(filePath);
      if (buf.length === 0) continue;
      loaded.push({
        name: entry.originalName || entry.fileName,
        mimeType: entry.mimeType,
        base64: buf.toString('base64'),
      });
    }
    return loaded;
  } catch {
    return [];
  }
}

function copyPersistedSourceAttachments(fromDraftId: string, toDraftId: string): void {
  const srcDir = path.join(store.getMediaDir(`press-${fromDraftId}`), 'sources');
  if (!fs.existsSync(path.join(srcDir, 'sources.json'))) return;
  const destDir = path.join(store.getMediaDir(`press-${toDraftId}`), 'sources');
  if (!fs.existsSync(destDir)) {
    fs.mkdirSync(destDir, { recursive: true });
  }
  for (const entry of fs.readdirSync(srcDir)) {
    const srcFile = path.join(srcDir, entry);
    const destFile = path.join(destDir, entry);
    if (fs.statSync(srcFile).isFile()) {
      fs.copyFileSync(srcFile, destFile);
    }
  }
}

async function prepareSourceAttachmentsAndText(
  baseText: string,
  attachments: PressAttachmentInput[],
): Promise<{ combinedText: string; mediaParts: GeminiPart[] }> {
  const mediaParts: GeminiPart[] = [];
  const extractedHwpSections: string[] = [];

  for (const att of attachments) {
    if (!att.base64) continue;

    if (isHwpFileNameOrMime(att.name, att.mimeType)) {
      const cleanBase64 = att.base64.includes(',') ? att.base64.split(',')[1] : att.base64;
      const buf = Buffer.from(cleanBase64, 'base64');
      const extracted = extractTextFromHwpBuffer(buf, att.name || 'document.hwp');
      if (extracted.text) {
        extractedHwpSections.push(`[첨부 한글 문서 (${att.name}) 본문]:\n${extracted.text}`);
      }
      for (const img of extracted.fallbackImages) {
        const normalized = await normalizeAttachmentForGemini(img);
        mediaParts.push({
          inlineData: {
            mimeType: normalized.mimeType,
            data: normalized.data,
          },
        });
      }
      if (!extracted.text && extracted.fallbackImages.length === 0) {
        throw new Error(
          `첨부된 한글 문서(${att.name})에서 읽을 수 있는 본문이나 이미지를 찾지 못했습니다.`,
        );
      }
      continue;
    }

    const normalized = await normalizeAttachmentForGemini(att);
    mediaParts.push({
      inlineData: {
        mimeType: normalized.mimeType,
        data: normalized.data,
      },
    });
  }

  const combinedText = [baseText.trim(), ...extractedHwpSections].filter(Boolean).join('\n\n');
  return { combinedText, mediaParts };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientGeminiError(err: unknown): boolean {
  const errText = err instanceof Error ? `${err.name} ${err.message}` : String(err);
  const lower = errText.toLowerCase();
  return (
    errText.includes('429') ||
    errText.includes('RESOURCE_EXHAUSTED') ||
    errText.includes('503') ||
    errText.includes('504') ||
    errText.includes('UNAVAILABLE') ||
    errText.includes('DEADLINE_EXPIRED') ||
    errText.includes('Deadline expired') ||
    errText.includes('500') ||
    errText.includes('INTERNAL') ||
    lower.includes('high demand') ||
    lower.includes('fetch failed') ||
    errText.includes('ETIMEDOUT') ||
    errText.includes('ECONNRESET') ||
    errText.includes('TimeoutError') ||
    errText.includes('AbortError') ||
    lower.includes('aborted') ||
    lower.includes('timeout')
  );
}

function formatFriendlyGeminiError(err: unknown): Error {
  const errText = err instanceof Error ? err.message : String(err);
  const lower = errText.toLowerCase();
  if (errText.includes('429') || errText.includes('RESOURCE_EXHAUSTED')) {
    return new Error('Gemini API 요청 한도(429)에 도달했습니다. 잠시 후 다시 시도해 주세요.');
  }
  if (
    errText.includes('503') ||
    errText.includes('UNAVAILABLE') ||
    lower.includes('high demand')
  ) {
    return new Error('Gemini AI 서버가 일시적으로 혼잡합니다(503). 잠시 후 다시 시도해 주세요.');
  }
  if (
    errText.includes('504') ||
    errText.includes('DEADLINE_EXPIRED') ||
    errText.includes('Deadline expired') ||
    errText.includes('TimeoutError') ||
    errText.includes('AbortError') ||
    lower.includes('aborted') ||
    lower.includes('timeout')
  ) {
    return new Error('Gemini AI 응답 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요.');
  }
  if (errText.includes('GEMINI_API_KEY')) {
    return err instanceof Error ? err : new Error(errText);
  }
  // If SDK returned a raw JSON blob as message, extract clean readable message
  if (errText.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(errText) as { error?: { message?: string; code?: number } };
      if (parsed?.error?.message) {
        return new Error(`Gemini AI 요청 오류${parsed.error.code ? ` (${parsed.error.code})` : ''}: ${parsed.error.message}`);
      }
    } catch {
      // ignore
    }
  }
  return err instanceof Error ? err : new Error(errText);
}

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenceMatch ? fenceMatch[1].trim() : trimmed;
}

function summarizeAttemptErr(model: string, err: unknown): string {
  const txt = err instanceof Error ? err.message : String(err);
  const lower = txt.toLowerCase();
  if (txt.includes('429') || txt.includes('RESOURCE_EXHAUSTED')) return `${model}(429 할당량 초과)`;
  if (txt.includes('503') || txt.includes('UNAVAILABLE') || lower.includes('high demand')) return `${model}(503 일시 혼잡)`;
  if (
    txt.includes('504') ||
    txt.includes('DEADLINE_EXPIRED') ||
    txt.includes('Deadline expired') ||
    txt.includes('TimeoutError') ||
    txt.includes('AbortError') ||
    lower.includes('aborted') ||
    lower.includes('timeout')
  ) {
    return `${model}(시간 초과)`;
  }
  return `${model}(오류)`;
}

async function generateGeminiJsonWithFallback(
  ai: GoogleGenAI,
  parts: GeminiPart[],
  config: Record<string, unknown>,
  options?: { timeoutMs?: number; models?: string[] },
): Promise<string> {
  const modelPlan = options?.models ?? [
    'gemini-4-hydrogen',
    'gemini-3.1-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-4-hydrogen',
    'gemini-3.1-flash-lite',
  ];
  const timeoutMs = options?.timeoutMs ?? 120000;
  const retryDelaysMs = [1200, 2500, 4500, 6500];
  const quotaExhaustedModels = new Set<string>();
  const attemptSummaries: string[] = [];
  let sawQuota429 = false;
  let sawBusy503 = false;
  let lastErr: unknown;

  for (let attempt = 0; attempt < modelPlan.length; attempt++) {
    const model = modelPlan[attempt];
    if (quotaExhaustedModels.has(model)) {
      continue;
    }
    try {
      const response = await ai.models.generateContent({
        model,
        contents: { parts },
        config: {
          ...config,
          abortSignal: AbortSignal.timeout(timeoutMs),
        },
      });
      const text = stripJsonCodeFences(response.text ?? '');
      if (!text) {
        throw new Error('Gemini API로부터 빈 응답이 반환되었습니다.');
      }
      return text;
    } catch (err) {
      lastErr = err;
      const errMsg = err instanceof Error ? err.message : String(err);
      if (errMsg.includes('429') || errMsg.includes('RESOURCE_EXHAUSTED')) {
        sawQuota429 = true;
        quotaExhaustedModels.add(model);
      }
      if (errMsg.includes('503') || errMsg.includes('UNAVAILABLE') || errMsg.includes('high demand')) {
        sawBusy503 = true;
      }
      attemptSummaries.push(summarizeAttemptErr(model, err));
      const canRetry = attempt < modelPlan.length - 1 && isTransientGeminiError(err);
      if (canRetry) {
        console.log(`[pressArticleGenerator] retry after attempt ${attempt + 1}/${modelPlan.length} (${model}): ${summarizeAttemptErr(model, err)}`);
      } else {
        console.error(`[pressArticleGenerator] final attempt ${attempt + 1}/${modelPlan.length} (${model}) error: ${errMsg.slice(0, 220)}`);
      }
      if (!canRetry) {
        store.addLog({
          channel: 'gemini',
          level: 'error',
          message: `기사 생성 모델 시도 실패: ${attemptSummaries.join(' → ')}`,
        });
        if (sawQuota429 && sawBusy503) {
          throw new Error('Gemini API 할당량 초과(429) 및 서버 일시 혼잡(503)으로 기사 생성이 지연되고 있습니다. 잠시 후 다시 시도해 주세요.');
        }
        throw formatFriendlyGeminiError(err);
      }
      await sleep(retryDelaysMs[attempt] ?? 3000);
    }
  }

  store.addLog({
    channel: 'gemini',
    level: 'error',
    message: `기사 생성 모델 전체 실패: ${attemptSummaries.join(' → ')}`,
  });
  if (sawQuota429 && sawBusy503) {
    throw new Error('Gemini API 할당량 초과(429) 및 서버 일시 혼잡(503)으로 기사 생성이 지연되고 있습니다. 잠시 후 다시 시도해 주세요.');
  }
  throw formatFriendlyGeminiError(lastErr);
}

export async function generatePressArticleFromSources(input: {
  pressText: string;
  pdfFiles?: PressAttachmentInput[];
  attachments?: PressAttachmentInput[];
  category: string;
  author: string;
  targetCompanyType: string;
  preferredTitleType: 'auto' | PressTitleType;
  sourceLicense?: string;
  verifyFacts?: boolean;
  onStageProgress?: (stage: 'draft' | 'stage1_audit' | 'stage2_rewrite') => void;
}): Promise<PressDraftRecord> {
  const {
    pressText,
    category,
    author,
    targetCompanyType,
    preferredTitleType,
    sourceLicense,
    verifyFacts = false,
    onStageProgress,
  } = input;
  const allAttachments = [...(input.attachments ?? []), ...(input.pdfFiles ?? [])];

  if (!pressText.trim() && allAttachments.length === 0) {
    throw new Error('기관 보도자료 본문 텍스트 또는 첨부 파일(HWP·PDF·이미지)을 1개 이상 입력해 주세요.');
  }

  const { combinedText: effectivePressText, mediaParts: sourceMediaParts } =
    await prepareSourceAttachmentsAndText(pressText, allAttachments);

  if (!effectivePressText.trim() && sourceMediaParts.length === 0) {
    throw new Error('제공된 보도자료 본문 또는 첨부 파일(HWP·PDF·이미지)에서 내용을 읽지 못했습니다.');
  }

  const restricted = getRestrictedLicenseInfo(sourceLicense, effectivePressText);
  if (restricted) {
    throw new Error(restricted.reason);
  }

  onStageProgress?.('draft');
  const ai = getAiClient();

  const instruction = `당신은 대한민국 스타트업·중소기업·소상공인 정책 및 산업 생태계를 심층 취재하는 '창업 전문 기자'입니다.
제공된 기관 보도자료 텍스트([보도자료 본문], [원문 페이지 확인 본문], [첨부 한글 문서 본문])와 첨부된 PDF 및 이미지(JPEG, PNG 등 보도자료 표·포스터·인포그래픽·현장 사진) 파일에 적힌 **검증된 사실만을 근거로** 구독자에게 정확한 정보를 전달하는 창업보국(changupboguk.com) 고정 기사 양식의 한국어 뉴스 기사를 JSON으로 작성하세요.

[필수 작성 · 무(無)할루시네이션 · 과장 금지 원칙]
1. 참조자료·원문 사실 100% 일치 (할루시네이션·과장 절대 금지):
   - 제공된 [보도자료 본문]·[원문 페이지 확인 본문]·[첨부 한글 문서 본문]·첨부 파일에 **명시되지 않은 숫자, 예산, 비율, 날짜, 신청 기한, 기관명, 사업명, 지원 조건, URL은 절대 추측하거나 창작하지 마세요.**
   - 원문에 근거 없는 최상급·과장 수식어("역대 최대", "획기적", "전면 확정", "폭발적", "유례없는", "압도적", "파격적", "대폭", "반드시", "모든 기업", "100%", "무조건")와 시제 왜곡("검토 예정·추진"을 "확정·완료"로 단정)을 절대 사용하지 마세요.
   - [보도자료 본문]과 [원문 페이지 확인 본문]·첨부 한글/PDF 문서의 세부 수치와 일정이 상호 보완될 경우 원문과 정확히 일치시켜 서술하세요.
   - 원자료에 실제 인용·발언이 있는 경우에만 그대로 또는 의미를 왜곡 없이 인용하고, **원자료에 없는 관계자 코멘트("관계자는 ~라고 말했다")를 임의로 만들어내지 마세요.**
   - 타깃 키워드(${targetCompanyType || '스타트업, 벤처기업, 소상공인, 중소기업, 창업기업 중 내용에 부합하는 키워드'})도 원자료의 실제 지원·적용 대상과 어긋나지 않는 범위에서만 반영하세요.
2. 제목 4가지 유형 모두 생성 및 교차 선택:
   - 유형 A(범위 확장형): 지원 대상과 산업 파급력을 넓혀 강조
   - 유형 B(인프라 활용형): 핵심 기관·플랫폼·거점·제도를 전면에 배치
   - 유형 C(질문 강조형): 기업 현장의 애로사항을 질문으로 던지고 해법 제시
   - 유형 D(성과 강조형): 원자료에 기재된 구체적 수치(예산, 매출, 수출액, 비율)와 기대효과 강조
   ${
     preferredTitleType === 'auto'
       ? '4가지 유형을 모두 작성한 뒤 기사 성격에 가장 잘 맞는 1개를 메인 제목(selectedTitleType)으로 선택하고, 나머지 3개를 alternativeTitles로 분리하세요.'
       : `4가지 유형을 모두 작성하되 유형 ${preferredTitleType}을(를) 메인 제목(selectedTitleType="${preferredTitleType}")으로 선택하고, 나머지 3개를 alternativeTitles로 분리하세요.`
   }
3. 자료 교차 보완: 제공된 텍스트와 첨부 HWP·HWPX·PDF·이미지 파일 속 내용(표·통계·일정·지원 조건·현장 목소리)을 모두 대조해 **원자료 팩트 범위 내에서만** 빠짐없이 정확하게 반영하세요.
4. 참고문헌 및 출처 정리: 기사 본문(제목, 부제, 리드, 3개 섹션, 실전 팁, 지자체 시사점, 결론)에는 불필요한 담당자 개인 연락처를 섞지 말고, 기사 최하단 [참고문헌 및 출처] 섹션에 바로 연결될 수 있도록 nonCopyableSourceNote 필드에 출처 목록을 줄바꿈(\n)으로 구분해 정확히 정리하세요. (예: 발행 기관·부서, 보도자료 제목 및 배포일, 첨부 HWP·PDF 문서명, 원자료에 기재된 공식 안내 사이트)
5. 기사 고정 양식 유지:
   - subtitle1: 핵심 정책·행사 개요 및 주요 수치 (1문장 요약 부제, 원자료 수치 일치)
   - subtitle2: 구체적 지원 내용 및 기대 효과 (1문장 요약 부제, 원자료 근거)
   - leadParagraphs: 정확히 2문단 (1문단: 원자료 맥락의 배경 짚기, 2문단: 이번 발표의 핵심 팩트 요약)
   - section1Title, section1Paragraphs: 중간 소제목 1과 본문 2~3문단 (원자료 사실 기반)
   - section2Title, section2Paragraphs: 중간 소제목 2와 본문 2~3문단 (원자료 사실 기반)
   - section3Title, section3Paragraphs: 중간 소제목 3과 본문 2~3문단 (원자료에 관계자 발언이 있을 때만 인용 포함, 없으면 원자료의 향후 계획·추진 방향 서술)
   - startupTips: ▶ [스타트업 실전 팁]에 들어갈 2개 항목 (각 항목은 { title: "실행 전략 제목", detail: "원자료에 근거한 신청 방법·대상 요건·활용 포인트 — 없는 금액이나 마감일 창작 금지" })
   - localImplications: ▶ [지자체 시사점]에 들어갈 1~2개 항목 (각 항목은 { title: "정책 제언 제목", detail: "원자료 내용에 근거한 지역·산업 생태계 접목 포인트" })
   - conclusion: [결론 및 전망]에 들어갈 원자료 기반 전체 요약 및 향후 방향 1문단
6. 16:9 실제 사진형식 프롬프트 및 검색어:
   - photoPrompt: 기사의 핵심 현장을 생생하게 담아낸 16:9 실제 보도사진 스타일 영어 프롬프트 (글자/로고 없는 고화질 실사 사진 묘사)
   - photoSearchQueries: 기사의 구체적 산업·현장·대상을 묘사하는 서로 다른 영어 실사 보도사진 검색어 3개 배열 (각 2~4단어, 로고·텍스트·국기·지도 금지, 예: ["food processing factory workers", "fresh agricultural farm produce", "korean culinary packaging studio"])
   - chatgptKoPrompt: 사용자가 무료 ChatGPT(chatgpt.com)에 바로 붙여넣어 16:9 실사 보도사진을 생성할 수 있는 완성형 한국어 지시문 ("다음 기사 내용에 딱 맞는 16:9 가로 비율의 고화질 실제 보도사진(실사판)을 텍스트·로고·워터마크 없이 그려주세요: ..." 형태로 기사 핵심 상황과 배경·인물·조명을 구체적으로 기술)
   - imageCredit: "AI 이미지생성(장면 설명)" 형식의 짧은 캡션`;

  const parts: GeminiPart[] = [
    ...sourceMediaParts,
    {
      text: `${instruction}\n\n[카테고리]: ${category}\n[기자명]: ${author}\n[첨부 파일명]: ${allAttachments.map((f) => f.name).join(', ') || '없음'}\n\n[제공된 기관 보도자료 텍스트]:\n${effectivePressText || '(첨부된 PDF 및 이미지 파일 내용을 전체 분석해 작성하세요)'}`,
    },
  ];

  const requestConfig = {
    thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    responseMimeType: 'application/json',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        selectedTitleType: { type: Type.STRING },
        mainTitle: { type: Type.STRING },
        alternativeTitles: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              type: { type: Type.STRING },
              typeLabel: { type: Type.STRING },
              title: { type: Type.STRING },
            },
            required: ['type', 'typeLabel', 'title'],
          },
        },
        subtitle1: { type: Type.STRING },
        subtitle2: { type: Type.STRING },
        leadParagraphs: { type: Type.ARRAY, items: { type: Type.STRING } },
        section1Title: { type: Type.STRING },
        section1Paragraphs: { type: Type.ARRAY, items: { type: Type.STRING } },
        section2Title: { type: Type.STRING },
        section2Paragraphs: { type: Type.ARRAY, items: { type: Type.STRING } },
        section3Title: { type: Type.STRING },
        section3Paragraphs: { type: Type.ARRAY, items: { type: Type.STRING } },
        startupTips: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              detail: { type: Type.STRING },
            },
            required: ['title', 'detail'],
          },
        },
        localImplications: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              detail: { type: Type.STRING },
            },
            required: ['title', 'detail'],
          },
        },
        conclusion: { type: Type.STRING },
        nonCopyableSourceNote: { type: Type.STRING },
        photoPrompt: { type: Type.STRING },
        photoSearchQueries: { type: Type.ARRAY, items: { type: Type.STRING } },
        chatgptKoPrompt: { type: Type.STRING },
        imageCredit: { type: Type.STRING },
      },
      required: [
        'selectedTitleType',
        'mainTitle',
        'alternativeTitles',
        'subtitle1',
        'subtitle2',
        'leadParagraphs',
        'section1Title',
        'section1Paragraphs',
        'section2Title',
        'section2Paragraphs',
        'section3Title',
        'section3Paragraphs',
        'startupTips',
        'localImplications',
        'conclusion',
        'nonCopyableSourceNote',
        'photoPrompt',
        'photoSearchQueries',
        'chatgptKoPrompt',
        'imageCredit',
      ],
    },
  };

  const rawText = await generateGeminiJsonWithFallback(ai, parts, requestConfig, {
    timeoutMs: 90000,
  });
  if (!rawText) {
    throw new Error('Gemini API로부터 기사 초안을 생성하지 못했습니다.');
  }

  const parsed = JSON.parse(rawText) as {
    selectedTitleType: PressTitleType;
    mainTitle: string;
    alternativeTitles: PressTitleCandidate[];
    subtitle1: string;
    subtitle2: string;
    leadParagraphs: string[];
    section1Title: string;
    section1Paragraphs: string[];
    section2Title: string;
    section2Paragraphs: string[];
    section3Title: string;
    section3Paragraphs: string[];
    startupTips: PressTipItem[];
    localImplications: PressTipItem[];
    conclusion: string;
    nonCopyableSourceNote: string;
    photoPrompt: string;
    photoSearchQueries?: string[];
    chatgptKoPrompt: string;
    imageCredit: string;
  };

  const normalizeType = (raw: string): PressTitleType => {
    const upper = (raw || '').toUpperCase();
    if (upper.includes('A')) return 'A';
    if (upper.includes('B')) return 'B';
    if (upper.includes('C')) return 'C';
    if (upper.includes('D')) return 'D';
    return 'A';
  };

  const articleFields = {
    mainTitle: String(parsed.mainTitle || '').trim() || '창업보국 보도자료 기사',
    alternativeTitles: (Array.isArray(parsed.alternativeTitles) ? parsed.alternativeTitles : [])
      .slice(0, 3)
      .map((alt) => ({
        type: normalizeType(alt?.type || 'A'),
        typeLabel: String(alt?.typeLabel || ''),
        title: String(alt?.title || '').trim(),
      }))
      .filter((alt) => Boolean(alt.title)),
    subtitle1: String(parsed.subtitle1 || '').trim(),
    subtitle2: String(parsed.subtitle2 || '').trim(),
    leadParagraphs: Array.isArray(parsed.leadParagraphs) ? parsed.leadParagraphs.filter(Boolean) : [],
    section1Title: String(parsed.section1Title || '').trim(),
    section1Paragraphs: Array.isArray(parsed.section1Paragraphs) ? parsed.section1Paragraphs.filter(Boolean) : [],
    section2Title: String(parsed.section2Title || '').trim(),
    section2Paragraphs: Array.isArray(parsed.section2Paragraphs) ? parsed.section2Paragraphs.filter(Boolean) : [],
    section3Title: String(parsed.section3Title || '').trim(),
    section3Paragraphs: Array.isArray(parsed.section3Paragraphs) ? parsed.section3Paragraphs.filter(Boolean) : [],
    startupTips: Array.isArray(parsed.startupTips)
      ? parsed.startupTips.filter((t) => t && (t.title || t.detail))
      : [],
    localImplications: Array.isArray(parsed.localImplications)
      ? parsed.localImplications.filter((t) => t && (t.title || t.detail))
      : [],
    conclusion: String(parsed.conclusion || '').trim(),
    nonCopyableSourceNote: String(parsed.nonCopyableSourceNote || '').trim(),
  };

  const draftId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const now = new Date().toISOString();
  const bodyHtml = buildChangupBogukBodyHtml(articleFields);

  let draft: PressDraftRecord = {
    id: draftId,
    createdAt: now,
    updatedAt: now,
    category,
    author,
    targetCompanyType,
    sourcePressText: effectivePressText,
    ...(sourceLicense ? { sourceLicense } : {}),
    pdfFileNames: allAttachments.map((f) => f.name),
    selectedTitleType: normalizeType(parsed.selectedTitleType),
    mainTitle: articleFields.mainTitle,
    alternativeTitles: articleFields.alternativeTitles,
    subtitle1: articleFields.subtitle1,
    subtitle2: articleFields.subtitle2,
    leadParagraphs: articleFields.leadParagraphs,
    section1Title: articleFields.section1Title,
    section1Paragraphs: articleFields.section1Paragraphs,
    section2Title: articleFields.section2Title,
    section2Paragraphs: articleFields.section2Paragraphs,
    section3Title: articleFields.section3Title,
    section3Paragraphs: articleFields.section3Paragraphs,
    startupTips: articleFields.startupTips,
    localImplications: articleFields.localImplications,
    conclusion: articleFields.conclusion,
    bodyHtml,
    nonCopyableSourceNote: articleFields.nonCopyableSourceNote,
    photoPrompt: parsed.photoPrompt,
    photoSearchQueries: parsed.photoSearchQueries,
    chatgptKoPrompt:
      parsed.chatgptKoPrompt ||
      `다음 기사 내용에 맞는 16:9 가로 비율의 실제 보도사진(실사판)을 텍스트·로고·워터마크 없이 고화질로 생성해줘: ${articleFields.mainTitle} — ${articleFields.subtitle1}`,
    imageCredit: parsed.imageCredit,
  };

  store.upsertPressDraft(draft);
  try {
    savePersistedSourceAttachments(draftId, allAttachments);
  } catch (err) {
    console.warn('[pressArticleGenerator] failed to persist source attachments:', err);
  }

  if (verifyFacts) {
    try {
      const verifiedRes = await factCheckAndRevisePressDraft({
        draftId,
        saveAsNewDraft: false,
        extraSourceAttachments: allAttachments,
        skipStage2IfClean: true,
        markAsRevisedDraft: false,
        onStageProgress,
      });
      draft = verifiedRes.draft;
    } catch (verifyErr) {
      store.deletePressDraft(draftId);
      throw verifyErr;
    }
  }

  const photoResult = await generatePressPhoto16x9({
    draftId,
    photoPrompt: draft.photoPrompt,
    headline: draft.mainTitle,
    subtitle: draft.subtitle1,
    sectionTitle: draft.section1Title,
    category,
    photoSearchQueries: draft.photoSearchQueries,
  });

  draft = {
    ...draft,
    photoSearchQueries: photoResult.photoSearchQueries,
    photoSourceUrl: photoResult.photoSourceUrl,
    photoUrl: photoResult.photoUrl,
    photoEngine: photoResult.photoEngine,
    chatgptKoPrompt:
      draft.chatgptKoPrompt ||
      `다음 기사 내용에 맞는 16:9 가로 비율의 실제 보도사진(실사판)을 텍스트·로고·워터마크 없이 고화질로 생성해줘: ${draft.mainTitle} — ${draft.subtitle1}`,
    updatedAt: new Date().toISOString(),
  };

  store.upsertPressDraft(draft);
  store.addLog({
    channel: 'gemini',
    level: 'success',
    articleTitle: draft.mainTitle,
    message: verifyFacts
      ? `보도자료 원문 2단계 정밀 검증 완료 (일치율 ${draft.editorFactCheck?.matchScore ?? 100}%) — 사실 기반 기사 초안과 16:9 보도 사진을 생성했습니다.`
      : '보도자료 및 첨부 자료 기반 창업보국 고정 양식 기사 초안과 16:9 보도 사진을 생성했습니다.',
  });

  return draft;
}

export function exportPressDraftToPipeline(draftId: string): ArticleRecord {
  const draft = store.getPressDraft(draftId);
  if (!draft) {
    throw new Error('보도자료 초안을 찾을 수 없습니다.');
  }
  const restricted = getRestrictedLicenseInfo(draft.sourceLicense, draft.sourcePressText);
  if (restricted) {
    throw new Error(restricted.reason);
  }

  const pipelineUuid = draft.exportedToPipelineUuid || `press-${draft.id}`;
  const mediaDir = store.getMediaDir(pipelineUuid);
  const draftCover = path.join(store.getMediaDir(`press-${draft.id}`), 'cover.jpg');
  const targetCover = path.join(mediaDir, 'cover.jpg');
  if (fs.existsSync(draftCover)) {
    fs.copyFileSync(draftCover, targetCover);
  }

  const state = store.getState();
  const maxSeq = state.articles.reduce((m, a) => Math.max(m, a.seq), 660);

  const sourceLines = parsePressSourceLines(draft.nonCopyableSourceNote);
  const fullBodyHtml = buildChangupBogukBodyHtml(draft);

  const paragraphs = [
    draft.subtitle1,
    draft.subtitle2,
    ...draft.leadParagraphs,
    draft.section1Title,
    ...draft.section1Paragraphs,
    draft.section2Title,
    ...draft.section2Paragraphs,
    draft.section3Title,
    ...draft.section3Paragraphs,
    ...draft.startupTips.map((t) => `${t.title}: ${t.detail}`),
    ...draft.localImplications.map((l) => `${l.title}: ${l.detail}`),
    draft.conclusion,
    ...(sourceLines.length > 0 ? ['[참고문헌 및 출처]', ...sourceLines] : []),
  ].filter(Boolean);

  const article: ArticleRecord = {
    uuid: pipelineUuid,
    seq: store.getArticle(pipelineUuid)?.seq ?? maxSeq + 1,
    slug: pipelineUuid,
    title: draft.mainTitle,
    summary: draft.subtitle1,
    category: draft.category,
    author: draft.author,
    date: new Date().toISOString().slice(0, 10),
    url: 'https://changupboguk.com/mypage',
    imageUrl: draft.photoUrl || `/api/media/${pipelineUuid}/cover.jpg`,
    localCoverPath: fs.existsSync(targetCover) ? targetCover : undefined,
    tags: [draft.category, draft.targetCompanyType, '창업보국'].filter(Boolean),
    bodyParagraphs: paragraphs,
    bodyHtml: fullBodyHtml,
    detectedAt: new Date().toISOString(),
    naverStatus: store.getArticle(pipelineUuid)?.naverStatus ?? 'idle',
    youtubeStatus: store.getArticle(pipelineUuid)?.youtubeStatus ?? 'idle',
  };

  store.upsertArticle(article);
  store.upsertPressDraft({ ...draft, exportedToPipelineUuid: pipelineUuid, updatedAt: new Date().toISOString() });
  store.addLog({
    channel: 'system',
    level: 'success',
    articleUuid: pipelineUuid,
    articleTitle: article.title,
    message: '보도자료 작성 기사를 네이버 카페·유튜브 자동화 파이프라인으로 전송했습니다.',
  });

  return article;
}

export async function factCheckAndRevisePressDraft(input: {
  draftId: string;
  saveAsNewDraft?: boolean;
  overridePressText?: string;
  overrideAttachments?: PressAttachmentInput[];
  extraSourceAttachments?: PressAttachmentInput[];
  skipStage2IfClean?: boolean;
  markAsRevisedDraft?: boolean;
  onStageProgress?: (stage: 'stage1_audit' | 'stage2_rewrite') => void;
}): Promise<{ draft: PressDraftRecord; originalDraft: PressDraftRecord }> {
  const {
    draftId,
    saveAsNewDraft = true,
    overridePressText,
    overrideAttachments = [],
    extraSourceAttachments = [],
    skipStage2IfClean = false,
    markAsRevisedDraft = true,
    onStageProgress,
  } = input;

  const existing = store.getPressDraft(draftId);
  if (!existing) {
    throw new Error('팩트체크할 기사 초안을 찾을 수 없습니다.');
  }

  const hasOverrideSource =
    Boolean(overridePressText && overridePressText.trim()) || overrideAttachments.length > 0;
  const rawBasePressText =
    overridePressText && overridePressText.trim()
      ? overridePressText.trim()
      : existing.sourcePressText || '';

  const persistedAttachments = hasOverrideSource ? [] : loadPersistedSourceAttachments(existing.id);
  const effectiveAttachments =
    overrideAttachments.length > 0
      ? overrideAttachments
      : extraSourceAttachments.length > 0
        ? extraSourceAttachments
        : persistedAttachments;

  if (!rawBasePressText.trim() && effectiveAttachments.length === 0) {
    throw new Error(
      '비교할 보도자료 원문이나 첨부 파일이 없습니다. 왼쪽 입력란에 보도자료 원문 또는 HWP·PDF·이미지를 입력해 주세요.',
    );
  }

  const { combinedText: effectivePressText, mediaParts: sourceMediaParts } =
    await prepareSourceAttachmentsAndText(rawBasePressText, effectiveAttachments);

  if (!effectivePressText.trim() && sourceMediaParts.length === 0) {
    throw new Error(
      '비교할 보도자료 원문 또는 첨부 파일(HWP·PDF·이미지)에서 읽을 수 있는 내용을 찾지 못했습니다.',
    );
  }

  const restricted = getRestrictedLicenseInfo(existing.sourceLicense, effectivePressText);
  if (restricted) {
    throw new Error(restricted.reason);
  }

  const ai = getAiClient();

  const currentDraftSnapshot = {
    selectedTitleType: existing.selectedTitleType,
    mainTitle: existing.mainTitle,
    alternativeTitles: existing.alternativeTitles,
    subtitle1: existing.subtitle1,
    subtitle2: existing.subtitle2,
    leadParagraphs: existing.leadParagraphs,
    section1Title: existing.section1Title,
    section1Paragraphs: existing.section1Paragraphs,
    section2Title: existing.section2Title,
    section2Paragraphs: existing.section2Paragraphs,
    section3Title: existing.section3Title,
    section3Paragraphs: existing.section3Paragraphs,
    startupTips: existing.startupTips,
    localImplications: existing.localImplications,
    conclusion: existing.conclusion,
    nonCopyableSourceNote: existing.nonCopyableSourceNote,
  };

  const attachmentLabel =
    effectiveAttachments.length > 0
      ? effectiveAttachments.map((f) => f.name).join(', ')
      : existing.pdfFileNames.join(', ') || '없음';

  // -------------------------------------------------------------------------
  // STAGE 1: Forensic Claim-by-Claim Fact & Exaggeration Audit (ThinkingLevel.HIGH)
  // -------------------------------------------------------------------------
  const stage1Instruction = `당신은 대한민국 대표 창업·산업 전문지 '창업보국(changupboguk.com)'의 **수석 팩트체크 데스크 및 신문사 편집장**입니다.
지금은 기사를 고쳐 쓰는 단계가 아니라, [검수 대상 생성 기사]의 **모든 문장·제목·부제·실전 팁·지자체 시사점·결론·출처**를 [보도자료 원문 및 첨부 자료(PDF/이미지)]와 한 글자·한 수치 단위로 엄격히 대조하여 **허위·창작(할루시네이션), 과장·비약, 사실 불일치, 단서 누락을 단 하나도 빠짐없이 적발**하는 1단계 정밀 감사(Forensic Audit) 단계입니다.

[엄격 적발 4대 원칙 — 관대함 금지, 의심스러우면 문제로 적발]
1. 허위·창작(issueType: "falsehood"):
   - 원문에 없는 숫자·예산·비율·날짜·신청 마감일·선정 기업 수·지원 한도·매출/수출 실적·기관명·사업명·URL·담당자 정보.
   - 원문에 없는 **가상 인용문 또는 비출처 발언**("관계자는 ~라고 밝혔다", "업계 전문가는 ~라고 전망했다", "현장에서는 ~라는 평가가 나온다" 등 원문에 실제 인용문이 없는데 기사에 포함된 경우 무조건 severity: "major"로 적발).
   - 원문에 근거가 전혀 없는 지원 혜택, 우대 조건, 가점, 후속 일정, [스타트업 실전 팁]·[지자체 시사점] 속 지어낸 제도·수치.
2. 과장·비약·확정 왜곡(issueType: "exaggerated"):
   - 원문에 없는 최상급·과장 수식어 및 홍보성 미사여구: 예) "역대 최대", "획기적", "전면 확정", "폭발적", "유례없는", "압도적", "파격적", "대폭 확대", "전폭 지원", "본격 도약", "게임체인저", "반드시", "누구나", "모든 기업", "100%", "무조건", "획기적으로 개선".
   - 확정성/시제 왜곡: 원문에서는 "추진 예정", "검토 중", "시범 운영", "모집 공고", "계획"인데 기사에서 "전면 시행", "확정", "완료", "보장", "달성"으로 부풀린 경우.
   - 대상·범위 비약: 원문은 특정 업종·업력·지역·선정 규모 제한이 있는데 "모든 스타트업·전 산업·전국 확대"처럼 범위를 넓혀 서술한 경우.
   - 인과·효과 비약: 원문에 없는 "매출 급증 기대", "글로벌 시장 석권", "생태계 혁신 견인" 같은 과도한 추정.
   - **주의**: mainTitle, alternativeTitles(3종 모두), subtitle1, subtitle2, startupTips, localImplications, conclusion은 AI가 과장과 추측을 가장 많이 넣는 영역이므로 반드시 문장별로 검증하세요.
3. 수치·단위·조건 불일치(issueType: "mismatch"):
   - 금액 단위(억/만/천원), 비율(%), 기업 수, 공고·접수·마감 일시, 주관/주최/후원 기관명, 신청 자격(업력·매출·지역)이 원문과 조금이라도 다른 경우.
4. 단서·제한 조건 누락(issueType: "omission"):
   - 신청 제외 대상, 자부담 비율, 조건부 지원, 제한 사항 등 원문의 핵심 단서가 빠져 독자가 오해할 소지가 있는 경우.

[출력 지침]
- claimAudit: 위 항목별로 최대 20개까지 구체적 감사 결과를 작성하세요(이상이 없는 핵심 항목 1~2개만 "verified", 나머지 문제가 발견된 문구·제목·팁·결론은 빠짐없이 "exaggerated" / "falsehood" / "mismatch" / "omission"으로 기록).
- exaggerationsDetected: 기사에서 발견된 모든 과장·비약·확정 왜곡 표현 목록 (없으면 빈 배열 []).
- falsehoodsDetected: 기사에서 발견된 모든 허위·창작·오류·가상 인용 목록 (없으면 빈 배열 []).
- verdict:
  - "major_mismatch": falsehood가 1건 이상 있거나, major severity의 수치/날짜/기관명/조건 오류 또는 심한 과장 왜곡이 있는 경우
  - "minor_mismatch": 중대 허위는 없으나 과장 수식어(exaggerated)·표현 비약·단서 누락·경미한 불일치가 1건 이상 있는 경우
  - "matched": 제목·부제·본문·팁·시사점·결론·출처까지 과장·허위·오류가 단 1건도 없는 경우에만 선택
- matchScore: 엄격히 채점 (과장·허위가 1건이라도 있으면 절대 95점 이상 주지 말고, 중대 허위·가상 인용·수치 오류가 있으면 75점 이하로 채점).
- mandatoryRevisionPlan: 2단계 수정 기사 작성자가 반드시 고쳐야 할 필드별 지시사항을 빠짐없이 구체적으로 정리하세요.`;

  const stage1Parts: GeminiPart[] = [
    ...sourceMediaParts,
    {
      text: `${stage1Instruction}

[카테고리]: ${existing.category}
[기자명]: ${existing.author}
[타깃 기업군]: ${existing.targetCompanyType}
[보도자료 첨부 파일명]: ${attachmentLabel}

=== [보도자료 원문 및 참조자료] ===
${effectivePressText || '(첨부된 PDF 및 이미지 파일 원문을 기준으로 대조하세요)'}

=== [검수 대상 생성 기사 JSON] ===
${JSON.stringify(currentDraftSnapshot, null, 2)}`,
    },
  ];

  const stage1Config = {
    thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
    responseMimeType: 'application/json',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        verdict: { type: Type.STRING },
        matchScore: { type: Type.INTEGER },
        auditSummary: { type: Type.STRING },
        exaggerationsDetected: { type: Type.ARRAY, items: { type: Type.STRING } },
        falsehoodsDetected: { type: Type.ARRAY, items: { type: Type.STRING } },
        claimAudit: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              section: { type: Type.STRING },
              claimInDraft: { type: Type.STRING },
              sourceEvidence: { type: Type.STRING },
              issueType: { type: Type.STRING },
              severity: { type: Type.STRING },
              exactFixDirective: { type: Type.STRING },
            },
            required: [
              'section',
              'claimInDraft',
              'sourceEvidence',
              'issueType',
              'severity',
              'exactFixDirective',
            ],
          },
        },
        mandatoryRevisionPlan: { type: Type.STRING },
      },
      required: [
        'verdict',
        'matchScore',
        'auditSummary',
        'exaggerationsDetected',
        'falsehoodsDetected',
        'claimAudit',
        'mandatoryRevisionPlan',
      ],
    },
  };

  onStageProgress?.('stage1_audit');
  const auditRawText = await generateGeminiJsonWithFallback(ai, stage1Parts, stage1Config, {
    timeoutMs: 140000,
  });
  if (!auditRawText) {
    throw new Error('Gemini AI 1단계 정밀 팩트체크 감사 결과를 받지 못했습니다.');
  }

  interface Stage1ClaimItem {
    section: string;
    claimInDraft: string;
    sourceEvidence: string;
    issueType: string;
    severity: string;
    exactFixDirective: string;
  }

  const stage1Audit = JSON.parse(auditRawText) as {
    verdict: string;
    matchScore: number;
    auditSummary: string;
    exaggerationsDetected: string[];
    falsehoodsDetected: string[];
    claimAudit: Stage1ClaimItem[];
    mandatoryRevisionPlan: string;
  };

  const normalizeFindingStatusEarly = (raw: string): EditorFactCheckFinding['status'] => {
    const s = String(raw || '').toLowerCase();
    if (s.includes('exaggerat') || s.includes('overstat') || s.includes('hype')) return 'exaggerated';
    if (s.includes('remove') || s.includes('false') || s.includes('fabricat') || s.includes('delet')) return 'removed';
    if (s.includes('add') || s.includes('omit')) return 'added';
    if (s.includes('correct') || s.includes('mismatch') || s.includes('fix')) return 'corrected';
    return 'verified';
  };

  const stage1AuditClaims = Array.isArray(stage1Audit.claimAudit) ? stage1Audit.claimAudit : [];
  const stage1NonVerifiedEarly = stage1AuditClaims.filter(
    (c) => c && normalizeFindingStatusEarly(c.issueType) !== 'verified',
  );
  const stage1HasNoIssues =
    String(stage1Audit.verdict || '').toLowerCase() === 'matched' &&
    stage1NonVerifiedEarly.length === 0 &&
    (stage1Audit.exaggerationsDetected?.length ?? 0) === 0 &&
    (stage1Audit.falsehoodsDetected?.length ?? 0) === 0 &&
    stage1AuditClaims.length >= 3 &&
    Number(stage1Audit.matchScore) >= 95;

  if (skipStage2IfClean && !saveAsNewDraft && stage1HasNoIssues) {
    const cleanNow = new Date().toISOString();
    const cleanScore = Math.max(95, Math.min(100, Math.round(Number(stage1Audit.matchScore) || 100)));
    const cleanFindings: EditorFactCheckFinding[] = stage1AuditClaims.slice(0, 14).map((c) => ({
      category: String(c.section || '사실 검증').trim(),
      status: 'verified',
      originalFact: String(c.sourceEvidence || '').trim(),
      draftStatement: String(c.claimInDraft || '').trim(),
      correctionNote: String(c.exactFixDirective || '원문 정보와 일치함을 확인했습니다.').trim(),
    }));
    const cleanReport: EditorFactCheckReport = {
      checkedAt: cleanNow,
      verdict: 'matched',
      matchScore: cleanScore,
      editorSummary:
        String(stage1Audit.auditSummary || '').trim() ||
        '1단계 정밀 감사 결과 과장·허위·가상 인용·수치 불일치 없이 원문 사실과 일치함을 검증했습니다.',
      findings: cleanFindings,
      exaggerationsCount: 0,
      falsehoodsCount: 0,
      correctionsCount: 0,
      originalDraftId: existing.id,
      originalDraftTitle: existing.mainTitle,
      comparisonMode: hasOverrideSource ? 'override-source' : 'stored-source',
    };
    const verifiedDraft: PressDraftRecord = {
      ...existing,
      updatedAt: cleanNow,
      sourcePressText: effectivePressText,
      isRevisedDraft: markAsRevisedDraft ? true : existing.isRevisedDraft,
      editorFactCheck: cleanReport,
    };
    store.upsertPressDraft(verifiedDraft);
    return { draft: verifiedDraft, originalDraft: existing };
  }

  onStageProgress?.('stage2_rewrite');

  // -------------------------------------------------------------------------
  // STAGE 2: Strict Fact-Aligned Article Rewrite (ThinkingLevel.HIGH)
  // -------------------------------------------------------------------------
  const stage2Instruction = `당신은 '창업보국(changupboguk.com)'의 **신문사 편집장(Editor-in-Chief)**입니다.
1단계 팩트체크 감사 결과([1단계 감사 리포트])와 [보도자료 원문 및 참조자료]를 바탕으로, **과장·비약·허위사실·가상 인용·수치 불일치를 완전히 제거하고 원문 사실에만 100% 근거한 새로운 수정 기사**를 창업보국 고정 양식 JSON으로 작성하십시오.

[2단계 수정 기사 작성 절대 원칙]
1. 1단계 감사 지적사항 100% 반영:
   - exaggerationsDetected, falsehoodsDetected, claimAudit의 모든 지적(exaggerated, falsehood, mismatch, omission)과 mandatoryRevisionPlan을 **단 하나도 빠짐없이** 수정 기사에 반영하세요.
   - 기존 기사 문장을 관성적으로 복사하지 말고, 문제된 문장·제목·부제·실전 팁·시사점·결론을 원문 사실 수준에 맞춰 새로 고쳐 쓰세요.
2. 과장 표현 전면 제거:
   - 원문에 근거 없는 최상급·과장 수식어("역대 최대", "획기적", "전면 확정", "폭발적", "유례없는", "압도적", "파격적", "대폭", "반드시", "모든 기업", "무조건" 등)를 모두 객관적이고 절제된 언론 보도 어조로 교체하세요.
   - 원문의 시제·확정성("추진 계획", "검토 예정", "시범 운영", "모집")을 임의로 단정("확정", "완료", "전면 시행")하지 마세요.
3. 허위·창작(할루시네이션) 완전 삭제:
   - 원문에 없는 수치, 날짜, 신청 마감, 지원 조건, 가상 인용("관계자는 ~라고 말했다" 등)은 **즉시 삭제**하고 원문 사실로만 구성하세요.
   - [스타트업 실전 팁]과 [지자체 시사점], [결론 및 전망] 역시 원문에 명시된 대상·절차·계획·정책 취지에서 직접 확인 가능한 내용만 객관적으로 서술하며, 원문에 없는 효과나 전망을 지어내지 마세요.
4. 창업보국 고정 양식 완결성 유지:
   - selectedTitleType, mainTitle, alternativeTitles(3개), subtitle1, subtitle2, leadParagraphs(2문단), section1~3(소제목+각 2~3문단), startupTips(2개), localImplications(1~2개), conclusion(1문단), nonCopyableSourceNote(출처 줄바꿈 정리)를 모두 원문 팩트에 맞춰 충실하게 채워 넣으세요.
5. 최종 팩트체크 리포트 findings 작성:
   - status는 반드시 다음 5가지 중 하나만 사용하세요:
     - "exaggerated": 과장·비약·확정 왜곡 표현을 절제된 원문 사실로 교정함
     - "removed": 원문에 없는 허위사실·가상 인용·추측 문구 삭제함
     - "corrected": 수치·일정·기관명·지원조건 등 사실 불일치 수정함
     - "added": 원문에 있는 핵심 단서·제한 조건·필수 사실 보완함
     - "verified": 원문 정보와 정확히 일치함을 검증함
   - 1단계 감사에서 발견된 모든 핵심 교정 내역을 빠짐없이 findings에 수록하세요 (최대 14건).`;

  const stage2Parts: GeminiPart[] = [
    ...sourceMediaParts,
    {
      text: `${stage2Instruction}

[카테고리]: ${existing.category}
[기자명]: ${existing.author}
[타깃 기업군]: ${existing.targetCompanyType}
[보도자료 첨부 파일명]: ${attachmentLabel}

=== [보도자료 원문 및 참조자료] ===
${effectivePressText || '(첨부된 PDF 및 이미지 파일 원문을 기준으로 대조하세요)'}

=== [수정 전 기존 기사 JSON] ===
${JSON.stringify(currentDraftSnapshot, null, 2)}

=== [1단계 수석 팩트체크 데스크 정밀 감사 리포트] ===
${JSON.stringify(stage1Audit, null, 2)}`,
    },
  ];

  const stage2Config = {
    thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
    responseMimeType: 'application/json',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        verdict: { type: Type.STRING },
        matchScore: { type: Type.INTEGER },
        editorSummary: { type: Type.STRING },
        findings: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              category: { type: Type.STRING },
              status: { type: Type.STRING },
              originalFact: { type: Type.STRING },
              draftStatement: { type: Type.STRING },
              correctionNote: { type: Type.STRING },
            },
            required: ['category', 'status', 'originalFact', 'draftStatement', 'correctionNote'],
          },
        },
        selectedTitleType: { type: Type.STRING },
        mainTitle: { type: Type.STRING },
        alternativeTitles: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              type: { type: Type.STRING },
              typeLabel: { type: Type.STRING },
              title: { type: Type.STRING },
            },
            required: ['type', 'typeLabel', 'title'],
          },
        },
        subtitle1: { type: Type.STRING },
        subtitle2: { type: Type.STRING },
        leadParagraphs: { type: Type.ARRAY, items: { type: Type.STRING } },
        section1Title: { type: Type.STRING },
        section1Paragraphs: { type: Type.ARRAY, items: { type: Type.STRING } },
        section2Title: { type: Type.STRING },
        section2Paragraphs: { type: Type.ARRAY, items: { type: Type.STRING } },
        section3Title: { type: Type.STRING },
        section3Paragraphs: { type: Type.ARRAY, items: { type: Type.STRING } },
        startupTips: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              detail: { type: Type.STRING },
            },
            required: ['title', 'detail'],
          },
        },
        localImplications: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              detail: { type: Type.STRING },
            },
            required: ['title', 'detail'],
          },
        },
        conclusion: { type: Type.STRING },
        nonCopyableSourceNote: { type: Type.STRING },
      },
      required: [
        'verdict',
        'matchScore',
        'editorSummary',
        'findings',
        'selectedTitleType',
        'mainTitle',
        'alternativeTitles',
        'subtitle1',
        'subtitle2',
        'leadParagraphs',
        'section1Title',
        'section1Paragraphs',
        'section2Title',
        'section2Paragraphs',
        'section3Title',
        'section3Paragraphs',
        'startupTips',
        'localImplications',
        'conclusion',
        'nonCopyableSourceNote',
      ],
    },
  };

  const rawText = await generateGeminiJsonWithFallback(ai, stage2Parts, stage2Config, {
    timeoutMs: 120000,
  });
  if (!rawText) {
    throw new Error('Gemini AI로부터 편집장 팩트체크 수정 기사 결과를 받지 못했습니다.');
  }

  const parsed = JSON.parse(rawText) as {
    verdict: string;
    matchScore: number;
    editorSummary: string;
    findings: EditorFactCheckFinding[];
    selectedTitleType: string;
    mainTitle: string;
    alternativeTitles: PressTitleCandidate[];
    subtitle1: string;
    subtitle2: string;
    leadParagraphs: string[];
    section1Title: string;
    section1Paragraphs: string[];
    section2Title: string;
    section2Paragraphs: string[];
    section3Title: string;
    section3Paragraphs: string[];
    startupTips: PressTipItem[];
    localImplications: PressTipItem[];
    conclusion: string;
    nonCopyableSourceNote: string;
  };

  const normalizeType = (raw: string): PressTitleType => {
    const upper = (raw || '').toUpperCase();
    if (upper.includes('A')) return 'A';
    if (upper.includes('B')) return 'B';
    if (upper.includes('C')) return 'C';
    if (upper.includes('D')) return 'D';
    return existing.selectedTitleType;
  };

  const normalizeVerdict = (raw: string): EditorFactCheckReport['verdict'] => {
    const v = String(raw || '').toLowerCase();
    if (v.includes('major')) return 'major_mismatch';
    if (v.includes('minor')) return 'minor_mismatch';
    return 'matched';
  };

  const normalizeFindingStatus = (raw: string): EditorFactCheckFinding['status'] => {
    const s = String(raw || '').toLowerCase();
    if (s.includes('exaggerat') || s.includes('overstat') || s.includes('hype')) return 'exaggerated';
    if (s.includes('remove') || s.includes('false') || s.includes('fabricat') || s.includes('delet')) return 'removed';
    if (s.includes('add') || s.includes('omit')) return 'added';
    if (s.includes('correct') || s.includes('mismatch') || s.includes('fix')) return 'corrected';
    return 'verified';
  };

  const revisedFields = {
    mainTitle: String(parsed.mainTitle || '').trim() || existing.mainTitle,
    alternativeTitles: (Array.isArray(parsed.alternativeTitles) && parsed.alternativeTitles.length > 0
      ? parsed.alternativeTitles
      : existing.alternativeTitles
    )
      .slice(0, 3)
      .map((alt) => ({
        type: normalizeType(alt?.type || 'A'),
        typeLabel: String(alt?.typeLabel || ''),
        title: String(alt?.title || '').trim(),
      }))
      .filter((alt) => Boolean(alt.title)),
    subtitle1: String(parsed.subtitle1 || '').trim() || existing.subtitle1,
    subtitle2: String(parsed.subtitle2 || '').trim() || existing.subtitle2,
    leadParagraphs:
      Array.isArray(parsed.leadParagraphs) && parsed.leadParagraphs.filter(Boolean).length > 0
        ? parsed.leadParagraphs.filter(Boolean)
        : existing.leadParagraphs,
    section1Title: String(parsed.section1Title || '').trim() || existing.section1Title,
    section1Paragraphs:
      Array.isArray(parsed.section1Paragraphs) && parsed.section1Paragraphs.filter(Boolean).length > 0
        ? parsed.section1Paragraphs.filter(Boolean)
        : existing.section1Paragraphs,
    section2Title: String(parsed.section2Title || '').trim() || existing.section2Title,
    section2Paragraphs:
      Array.isArray(parsed.section2Paragraphs) && parsed.section2Paragraphs.filter(Boolean).length > 0
        ? parsed.section2Paragraphs.filter(Boolean)
        : existing.section2Paragraphs,
    section3Title: String(parsed.section3Title || '').trim() || existing.section3Title,
    section3Paragraphs:
      Array.isArray(parsed.section3Paragraphs) && parsed.section3Paragraphs.filter(Boolean).length > 0
        ? parsed.section3Paragraphs.filter(Boolean)
        : existing.section3Paragraphs,
    startupTips:
      Array.isArray(parsed.startupTips) && parsed.startupTips.filter((t) => t && (t.title || t.detail)).length > 0
        ? parsed.startupTips.filter((t) => t && (t.title || t.detail))
        : existing.startupTips,
    localImplications:
      Array.isArray(parsed.localImplications) &&
      parsed.localImplications.filter((t) => t && (t.title || t.detail)).length > 0
        ? parsed.localImplications.filter((t) => t && (t.title || t.detail))
        : existing.localImplications,
    conclusion: String(parsed.conclusion || '').trim() || existing.conclusion,
    nonCopyableSourceNote: String(parsed.nonCopyableSourceNote || '').trim() || existing.nonCopyableSourceNote,
  };

  let findings: EditorFactCheckFinding[] = (Array.isArray(parsed.findings) ? parsed.findings : [])
    .filter((f) => f && (f.originalFact || f.draftStatement || f.correctionNote))
    .map((f) => ({
      category: String(f.category || '사실 검증').trim(),
      status: normalizeFindingStatus(f.status),
      originalFact: String(f.originalFact || '').trim(),
      draftStatement: String(f.draftStatement || '').trim(),
      correctionNote: String(f.correctionNote || '').trim(),
    }));

  // Safeguard: merge any Stage 1 non-verified findings that Stage 2 might have skipped
  const stage1NonVerified = (Array.isArray(stage1Audit.claimAudit) ? stage1Audit.claimAudit : []).filter(
    (c) => c && normalizeFindingStatus(c.issueType) !== 'verified',
  );
  for (const item of stage1NonVerified) {
    const mappedStatus = normalizeFindingStatus(item.issueType);
    const claimNeedle = String(item.claimInDraft || '').trim().slice(0, 24);
    const alreadyCovered = findings.some(
      (f) =>
        f.status === mappedStatus &&
        claimNeedle.length >= 6 &&
        (f.draftStatement.includes(claimNeedle) || f.correctionNote.includes(claimNeedle)),
    );
    if (!alreadyCovered && findings.length < 14) {
      findings.unshift({
        category: String(item.section || '정밀 감사').trim(),
        status: mappedStatus,
        originalFact: String(item.sourceEvidence || '원문에 해당 내용 명시 없음').trim(),
        draftStatement: String(item.claimInDraft || '').trim(),
        correctionNote: String(item.exactFixDirective || '').trim(),
      });
    }
  }
  findings = findings.slice(0, 14);

  // Calibrate verdict & matchScore deterministically based on Stage 1 audit + findings
  const exaggerationsCount = Math.max(
    findings.filter((f) => f.status === 'exaggerated').length,
    Array.isArray(stage1Audit.exaggerationsDetected) ? stage1Audit.exaggerationsDetected.length : 0,
  );
  const falsehoodsCount = Math.max(
    findings.filter((f) => f.status === 'removed').length,
    Array.isArray(stage1Audit.falsehoodsDetected) ? stage1Audit.falsehoodsDetected.length : 0,
  );
  const correctionsCount = findings.filter((f) => f.status === 'corrected' || f.status === 'added').length;
  const hasMajorAuditIssue = stage1NonVerified.some((c) => String(c.severity || '').toLowerCase() === 'major');

  let verdict = normalizeVerdict(parsed.verdict);
  const stage1Verdict = normalizeVerdict(stage1Audit.verdict);
  if (stage1Verdict === 'major_mismatch' || falsehoodsCount > 0 || hasMajorAuditIssue) {
    verdict = 'major_mismatch';
  } else if (
    verdict === 'matched' &&
    (stage1Verdict === 'minor_mismatch' || exaggerationsCount > 0 || correctionsCount > 0)
  ) {
    verdict = 'minor_mismatch';
  }

  const rawStage2Score = Number(parsed.matchScore);
  const rawStage1Score = Number(stage1Audit.matchScore);
  const scoreCandidates = [rawStage2Score, rawStage1Score].filter((n) => Number.isFinite(n));
  let matchScore =
    scoreCandidates.length > 0 ? Math.round(Math.min(...scoreCandidates)) : verdict === 'matched' ? 100 : 75;
  matchScore = Math.max(0, Math.min(100, matchScore));

  if (verdict === 'major_mismatch') {
    matchScore = Math.min(matchScore, 78);
  } else if (verdict === 'minor_mismatch') {
    matchScore = Math.min(matchScore, 89);
  }

  const now = new Date().toISOString();
  const report: EditorFactCheckReport = {
    checkedAt: now,
    verdict,
    matchScore,
    editorSummary:
      String(parsed.editorSummary || '').trim() ||
      String(stage1Audit.auditSummary || '').trim() ||
      '원문과 기사 내용을 정밀 대조하여 과장·허위·불일치 항목을 수정 기사에 반영했습니다.',
    findings,
    exaggerationsCount,
    falsehoodsCount,
    correctionsCount,
    originalDraftId: existing.id,
    originalDraftTitle: existing.mainTitle,
    comparisonMode: hasOverrideSource ? 'override-source' : 'stored-source',
  };

  const bodyHtml = buildChangupBogukBodyHtml(revisedFields);

  let targetDraft: PressDraftRecord;
  if (saveAsNewDraft) {
    const newId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    let nextPhotoUrl = existing.photoUrl;
    const oldCover = path.join(store.getMediaDir(`press-${existing.id}`), 'cover.jpg');
    if (fs.existsSync(oldCover)) {
      const newDir = store.getMediaDir(`press-${newId}`);
      const newCover = path.join(newDir, 'cover.jpg');
      fs.copyFileSync(oldCover, newCover);
      nextPhotoUrl = `/api/media/press-${newId}/cover.jpg?t=${Date.now()}`;
    }

    try {
      if (overrideAttachments.length > 0) {
        savePersistedSourceAttachments(newId, overrideAttachments);
      } else if (extraSourceAttachments.length > 0) {
        savePersistedSourceAttachments(newId, extraSourceAttachments);
      } else {
        copyPersistedSourceAttachments(existing.id, newId);
      }
    } catch (err) {
      console.warn('[pressArticleGenerator] failed to copy persisted sources for revised draft:', err);
    }

    targetDraft = {
      ...existing,
      id: newId,
      createdAt: now,
      updatedAt: now,
      sourcePressText: effectivePressText,
      pdfFileNames:
        overrideAttachments.length > 0
          ? overrideAttachments.map((f) => f.name)
          : existing.pdfFileNames,
      mypageSlug: undefined,
      mypageStatus: 'none',
      mypageError: undefined,
      exportedToPipelineUuid: undefined,
      isRevisedDraft: true,
      revisedFromDraftId: existing.id,
      editorFactCheck: report,
      selectedTitleType: normalizeType(parsed.selectedTitleType),
      ...revisedFields,
      bodyHtml,
      photoUrl: nextPhotoUrl,
    };
  } else {
    if (overrideAttachments.length > 0) {
      try {
        savePersistedSourceAttachments(existing.id, overrideAttachments);
      } catch {
        // non-fatal
      }
    }
    targetDraft = {
      ...existing,
      updatedAt: now,
      sourcePressText: effectivePressText,
      pdfFileNames:
        overrideAttachments.length > 0
          ? overrideAttachments.map((f) => f.name)
          : existing.pdfFileNames,
      isRevisedDraft: markAsRevisedDraft ? true : existing.isRevisedDraft,
      revisedFromDraftId: markAsRevisedDraft
        ? existing.revisedFromDraftId || existing.id
        : existing.revisedFromDraftId,
      editorFactCheck: report,
      selectedTitleType: normalizeType(parsed.selectedTitleType),
      ...revisedFields,
      bodyHtml,
    };
  }

  store.upsertPressDraft(targetDraft);
  store.addLog({
    channel: 'gemini',
    level: verdict === 'matched' ? 'success' : 'info',
    articleTitle: targetDraft.mainTitle,
    message: `편집장 2단계 정밀 팩트체크 완료 (일치율 ${matchScore}% · 과장 ${exaggerationsCount}건 · 허위/삭제 ${falsehoodsCount}건 · 오류수정 ${correctionsCount}건) — 수정 기사가 생성되었습니다.`,
  });

  return { draft: targetDraft, originalDraft: existing };
}


