import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { Resvg } from '@resvg/resvg-js';
import type {
  ArticleRecord,
  GeneratedDistributionAssets,
  TtsVoiceName,
  VideoFormat,
  VideoSlide,
} from '../shared/types.ts';
import { store } from './store.ts';

const execFileAsync = promisify(execFile);

const FONT_REGULAR_PATH = path.resolve(process.cwd(), 'data/fonts/NotoSansKR-Regular.ttf');
const FONT_MEDIUM_PATH = path.resolve(process.cwd(), 'data/fonts/Pretendard-Medium.otf');
const FONT_BOLD_PATH = path.resolve(process.cwd(), 'data/fonts/Pretendard-Bold.otf');

const STUDIO_BACKDROP_PATH = path.resolve(
  process.cwd(),
  'src/assets/images/changupboguk_studio_backdrop_1794619221471.jpg',
);
const FEMALE_ANCHOR_PATH = path.resolve(
  process.cwd(),
  'src/assets/images/news_anchor_female_1796388539607.jpg',
);
const FEMALE_ANCHOR_BLINK_PATH = path.resolve(
  process.cwd(),
  'src/assets/images/anchor_f_blink_1796395641411.jpg',
);
const FEMALE_ANCHOR_GESTURE_CLOSED_PATH = path.resolve(
  process.cwd(),
  'src/assets/images/anchor_f_gesture_closed_1796397481760.jpg',
);
const FEMALE_ANCHOR_GESTURE_PATH = path.resolve(
  process.cwd(),
  'src/assets/images/anchor_f_gesture_right_1796395640187.jpg',
);

const MALE_ANCHOR_PATH = path.resolve(
  process.cwd(),
  'src/assets/images/news_anchor_male_1796388540792.jpg',
);
const MALE_ANCHOR_GESTURE_CLOSED_PATH = path.resolve(
  process.cwd(),
  'src/assets/images/anchor_m_gesture_closed_1796397482993.jpg',
);
const MALE_ANCHOR_GESTURE_PATH = path.resolve(
  process.cwd(),
  'src/assets/images/anchor_m_gesture_1796395643396.jpg',
);

interface AnchorPoseRig {
  base: string;
  blink?: string;
  faceOval: { cx: number; cy: number; rx: number; ry: number };
  eyeSplitY?: number;
}

interface AnchorRig {
  poised: AnchorPoseRig;
  gesture?: AnchorPoseRig;
}

function resolveAnchorRig(voiceName?: TtsVoiceName): AnchorRig {
  const isMaleVoice = voiceName === 'Puck' || voiceName === 'Charon' || voiceName === 'Fenrir';
  if (isMaleVoice && fs.existsSync(MALE_ANCHOR_PATH)) {
    const gestureBase = fs.existsSync(MALE_ANCHOR_GESTURE_CLOSED_PATH)
      ? MALE_ANCHOR_GESTURE_CLOSED_PATH
      : fs.existsSync(MALE_ANCHOR_GESTURE_PATH)
        ? MALE_ANCHOR_GESTURE_PATH
        : undefined;
    return {
      poised: {
        base: MALE_ANCHOR_PATH,
        faceOval: { cx: 692, cy: 208, rx: 60, ry: 44 },
      },
      gesture: gestureBase
        ? {
            base: gestureBase,
            faceOval: { cx: 689, cy: 208, rx: 60, ry: 44 },
          }
        : undefined,
    };
  }
  const base = fs.existsSync(FEMALE_ANCHOR_PATH)
    ? FEMALE_ANCHOR_PATH
    : fs.existsSync(MALE_ANCHOR_PATH)
      ? MALE_ANCHOR_PATH
      : STUDIO_BACKDROP_PATH;

  if (base === FEMALE_ANCHOR_PATH) {
    const gestureBase = fs.existsSync(FEMALE_ANCHOR_GESTURE_CLOSED_PATH)
      ? FEMALE_ANCHOR_GESTURE_CLOSED_PATH
      : fs.existsSync(FEMALE_ANCHOR_GESTURE_PATH)
        ? FEMALE_ANCHOR_GESTURE_PATH
        : undefined;
    return {
      poised: {
        base,
        blink: fs.existsSync(FEMALE_ANCHOR_BLINK_PATH) ? FEMALE_ANCHOR_BLINK_PATH : undefined,
        faceOval: { cx: 688, cy: 205, rx: 60, ry: 44 },
        eyeSplitY: 223,
      },
      gesture: gestureBase
        ? {
            base: gestureBase,
            faceOval: { cx: 696, cy: 205, rx: 60, ry: 44 },
          }
        : undefined,
    };
  }

  return {
    poised: {
      base,
      faceOval: { cx: 690, cy: 232, rx: 60, ry: 78 },
    },
  };
}

function resolveAnchorStudioImage(voiceName?: TtsVoiceName): string {
  return resolveAnchorRig(voiceName).poised.base;
}

function getAnchorDisplayName(voiceName?: TtsVoiceName): string {
  const isMaleVoice = voiceName === 'Puck' || voiceName === 'Charon' || voiceName === 'Fenrir';
  return isMaleVoice ? '한도윤 AI 앵커' : '서연주 AI 앵커';
}

const SCENE_LIBRARY = [
  {
    key: 'senior',
    keywords: ['시니어', '은퇴', '중장년', '창직', '인생', '재취업', '노후', '고령', '백세', '100세'],
    path: path.resolve(process.cwd(), 'src/assets/images/press_senior_entrepreneur_1795334992687.jpg'),
  },
  {
    key: 'investment',
    keywords: ['투자', '벤처', '펀드', 'IR', '유치', '상장', 'IPO', '금융', '자금', '모태펀드'],
    path: path.resolve(process.cwd(), 'src/assets/images/press_venture_investment_1795334993320.jpg'),
  },
  {
    key: 'export',
    keywords: ['수출', '글로벌', '해외', '관세', '물류', '무역', '진출', '바우처', '항만'],
    path: path.resolve(process.cwd(), 'src/assets/images/press_global_export_1795334993960.jpg'),
  },
  {
    key: 'manufacturing',
    keywords: ['제조', '스마트공장', '로봇', '공정', '생산', '소재', '부품', '장비', '공학', 'R&D'],
    path: path.resolve(process.cwd(), 'src/assets/images/press_smart_manufacturing_1795334994401.jpg'),
  },
  {
    key: 'policy',
    keywords: ['정책', '지원', '중소벤처기업부', '공고', '협약', '지자체', '예산', '간담회', '정부'],
    path: path.resolve(process.cwd(), 'src/assets/images/press_photo_policy_briefing_1795323858976.jpg'),
  },
  {
    key: 'ai-tech',
    keywords: ['AI', '인공지능', '테크', '소프트웨어', '디지털', '데이터', '반도체', '딥테크', '기술'],
    path: path.resolve(process.cwd(), 'src/assets/images/press_photo_ai_tech_lab_1795323858688.jpg'),
  },
  {
    key: 'startup',
    keywords: ['스타트업', '포럼', '피칭', '데모데이', '컨퍼런스', '행사', '창업', '혁신'],
    path: path.resolve(process.cwd(), 'src/assets/images/press_photo_startup_conference_1795323858267.jpg'),
  },
  {
    key: 'small-business',
    keywords: ['소상공인', '소기업', '자영업', '전통시장', '상권', '매장', '유통', '커머스', '로컬'],
    path: path.resolve(process.cwd(), 'src/assets/images/press_photo_small_business_1795323858468.jpg'),
  },
];

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function measureVisualUnits(text: string): number {
  let units = 0;
  for (const ch of text) {
    if (ch === ' ') {
      units += 0.34;
    } else if (/[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF\u4E00-\u9FFF\u3000-\u303F\uFF00-\uFFEF]/.test(ch)) {
      units += 1.0;
    } else if (/[A-Z0-9%₩$@#&+]/.test(ch)) {
      units += 0.66;
    } else if (/[.,:;!?'"()·\-_/|]/.test(ch)) {
      units += 0.36;
    } else {
      units += 0.54;
    }
  }
  return units;
}

function wrapKoreanText(text: string, maxVisualUnitsPerLine: number): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const words = cleaned.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (measureVisualUnits(candidate) <= maxVisualUnitsPerLine) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (measureVisualUnits(word) > maxVisualUnitsPerLine) {
        let chunk = '';
        for (const ch of word) {
          if (measureVisualUnits(chunk + ch) > maxVisualUnitsPerLine && chunk) {
            lines.push(chunk);
            chunk = ch;
          } else {
            chunk += ch;
          }
        }
        current = chunk;
      } else {
        current = word;
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

function splitSentencesKorean(text: string): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const raw = cleaned.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
  return raw.length > 0 ? raw : [cleaned];
}

function syncSlideCaptionsWithNarrationScript(
  slides: VideoSlide[],
  narrationScript: string,
): string[] {
  const fullScript = (narrationScript || '').replace(/\s+/g, ' ').trim();
  const baseCaptions = slides.map((s) => (s.narrationSegment || '').replace(/\s+/g, ' ').trim());

  if (!fullScript) {
    return baseCaptions.map((c, idx) => c || slides[idx].headline || '');
  }

  const joined = baseCaptions.filter(Boolean).join(' ');
  if (!joined) {
    const sentences = splitSentencesKorean(fullScript);
    const out: string[] = Array.from({ length: slides.length }, () => '');
    sentences.forEach((sent, i) => {
      const slot = Math.min(slides.length - 1, Math.floor((i / Math.max(1, sentences.length)) * slides.length));
      out[slot] = out[slot] ? `${out[slot]} ${sent}` : sent;
    });
    return out.map((c, idx) => c || slides[idx].headline || '');
  }

  const synced = [...baseCaptions];

  // Check if opening line of narrationScript is missing from slide 1
  if (synced[0]) {
    const anchor = synced[0].slice(0, Math.min(14, synced[0].length));
    const idxInFull = fullScript.indexOf(anchor);
    if (idxInFull > 4) {
      const prefix = fullScript.slice(0, idxInFull).trim();
      if (prefix && !synced[0].includes(prefix.slice(0, Math.min(10, prefix.length)))) {
        synced[0] = `${prefix} ${synced[0]}`.trim();
      }
    }
  }

  // Check if closing line of narrationScript is missing from last slide
  const lastIdx = synced.length - 1;
  if (lastIdx >= 0 && synced[lastIdx]) {
    const tailAnchor = synced[lastIdx].slice(-Math.min(14, synced[lastIdx].length));
    const idxInFull = fullScript.lastIndexOf(tailAnchor);
    if (idxInFull >= 0) {
      const afterEnd = fullScript.slice(idxInFull + tailAnchor.length).trim();
      if (afterEnd.length > 4) {
        synced[lastIdx] = `${synced[lastIdx]} ${afterEnd}`.trim();
      }
    }
  }

  // If user edited narrationScript substantially or segments don't cover script, distribute fullScript cleanly
  const updatedJoined = synced.filter(Boolean).join(' ');
  if (Math.abs(fullScript.length - updatedJoined.length) > 30) {
    const sentences = splitSentencesKorean(fullScript);
    if (sentences.length >= slides.length) {
      const distributed: string[] = Array.from({ length: slides.length }, () => '');
      const totalChars = sentences.reduce((acc, s) => acc + s.length, 0);
      let cursor = 0;
      for (let i = 0; i < slides.length; i++) {
        const remainingSlides = slides.length - i;
        if (i === slides.length - 1) {
          distributed[i] = sentences.slice(cursor).join(' ').trim();
          break;
        }
        const target = totalChars / slides.length;
        let acc = '';
        while (cursor < sentences.length - (remainingSlides - 1)) {
          const next = acc ? `${acc} ${sentences[cursor]}` : sentences[cursor];
          acc = next;
          cursor += 1;
          if (acc.length >= target * 0.85) break;
        }
        distributed[i] = acc.trim();
      }
      if (distributed.every((d) => d.length > 0)) {
        return distributed;
      }
    }
  }

  return synced.map((c, idx) => c || slides[idx].headline || '');
}

function splitCaptionIntoSubtitlePages(
  caption: string,
  maxUnitsPerLine: number,
  maxLinesPerPage = 2,
): string[] {
  const cleaned = caption.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [''];

  if (wrapKoreanText(cleaned, maxUnitsPerLine).length <= maxLinesPerPage) {
    return [cleaned];
  }

  const sentences = splitSentencesKorean(cleaned);
  const pages: string[] = [];
  let current = '';

  const pushChunkByWords = (text: string) => {
    const words = text.split(' ').filter(Boolean);
    let buf = '';
    for (const w of words) {
      const candidate = buf ? `${buf} ${w}` : w;
      if (wrapKoreanText(candidate, maxUnitsPerLine).length <= maxLinesPerPage) {
        buf = candidate;
      } else {
        if (buf) pages.push(buf);
        buf = w;
      }
    }
    if (buf) pages.push(buf);
  };

  for (const sent of sentences) {
    const candidate = current ? `${current} ${sent}` : sent;
    if (wrapKoreanText(candidate, maxUnitsPerLine).length <= maxLinesPerPage) {
      current = candidate;
    } else {
      if (current) {
        pages.push(current);
        current = '';
      }
      if (wrapKoreanText(sent, maxUnitsPerLine).length <= maxLinesPerPage) {
        current = sent;
      } else {
        pushChunkByWords(sent);
      }
    }
  }
  if (current) pages.push(current);

  return pages.length > 0 ? pages : [cleaned];
}

function md5File(filePath: string): string {
  return crypto.createHash('md5').update(fs.readFileSync(filePath)).digest('hex');
}

function isBadEditorialImageUrl(url: string, title = ''): boolean {
  const combined = `${url} ${title}`.toLowerCase();
  return /\.(svg|gif)(\?|$)|coat_of_arms|emblem|flag_of|locator_map|diagram|flowchart|logo|icon|seal_of|wordmark|signature|sketchfab\.com|thingiverse\.com|opengameart\.org|deviantart\.com/.test(
    combined,
  );
}

function simplifyQueryToBroadTerms(query: string): string[] {
  const stopWords = new Set(['korean', 'korea', 'south', 'authenticity', 'compliance', 'certification', 'reviewing', 'analyzing', 'strategy', 'solutions']);
  const tokens = query
    .toLowerCase()
    .replace(/[^\w\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stopWords.has(w));
  const out: string[] = [];
  if (tokens.length >= 2) {
    out.push(tokens.slice(0, 2).join(' '));
    if (tokens.length >= 3) {
      out.push(`${tokens[0]} ${tokens[tokens.length - 1]}`);
      out.push(tokens.slice(-2).join(' '));
    }
  } else if (tokens.length === 1) {
    out.push(`${tokens[0]} business`);
  }
  return out;
}

const TOPIC_QUERY_BUCKETS: Array<{ kw: string[]; queries: string[] }> = [
  {
    kw: ['해킹', '보안', '유출', '스미싱', '사이버', 'ip', '네트워크', '데이터센터', '서버'],
    queries: ['server room data center', 'cybersecurity computer screen', 'network engineer technology', 'software developer workstation'],
  },
  {
    kw: ['특허', '지식재산', '상표', '계약', '법률', '조달', '환수', '규정', '심사', '인증'],
    queries: ['business contract document', 'corporate legal meeting', 'office document inspection', 'executive boardroom discussion'],
  },
  {
    kw: ['수출', '글로벌', '무역', '해외', '관세', '물류', '항만', '독일', '선적'],
    queries: ['cargo shipping port', 'container ship terminal', 'international airport logistics', 'global trade conference'],
  },
  {
    kw: ['태양광', '태양전지', '에너지', '신재생', '탄소', '친환경', '그린'],
    queries: ['solar panel energy', 'renewable energy power', 'environmental research lab', 'clean technology engineering'],
  },
  {
    kw: ['의료', '바이오', '병원', '헬스', '건강', '제약', '임상'],
    queries: ['medical laboratory microscope', 'hospital healthcare technology', 'biotech scientist research', 'medical equipment exhibition'],
  },
  {
    kw: ['농산물', '농촌', '식품', '가공', '농업', '푸드', '주방'],
    queries: ['food processing factory', 'commercial kitchen equipment', 'agricultural greenhouse farm', 'food quality testing'],
  },
  {
    kw: ['제조', '스마트공장', '로봇', '공정', '생산', '소재', '부품', '장비', '테스트베드', '공장'],
    queries: ['industrial robotics factory', 'manufacturing production line', 'mechanical engineer workshop', 'automated machinery plant'],
  },
  {
    kw: ['ai', '인공지능', '테크', '소프트웨어', '디지털', '데이터', '반도체', '딥테크', '기술', '솔루션'],
    queries: ['technology laboratory research', 'software engineers office', 'modern computer workstation', 'tech innovation conference'],
  },
  {
    kw: ['시니어', '은퇴', '중장년', '창직', '고령', '멘토', '교육', '컨설팅', '강의', '세미나'],
    queries: ['business mentoring workshop', 'executive seminar presentation', 'senior professional office', 'coworking discussion laptop'],
  },
  {
    kw: ['소상공인', '소기업', '자영업', '전통시장', '상권', '매장', '유통', '커머스', '로컬', '카페'],
    queries: ['coffee shop owner', 'small retail storefront', 'local market business', 'artisan bakery shop'],
  },
  {
    kw: ['투자', '벤처', '펀드', 'ir', '유치', '상장', 'ipo', '금융', '자금', '모태펀드', '예산', '추경', '억원'],
    queries: ['financial chart presentation', 'startup pitch audience', 'business handshake office', 'venture capital meeting'],
  },
  {
    kw: ['협약', '협업', '협력', '대기업', 'poc', '발굴', '지원', '정책', '정부', '중기부', '개방'],
    queries: ['corporate partnership handshake', 'modern government building', 'business team meeting', 'startup summit auditorium'],
  },
];

const SLIDE_SLOT_FALLBACKS: string[][] = [
  ['press conference auditorium', 'seoul city skyline', 'modern corporate headquarters', 'startup summit stage'],
  ['modern office workspace', 'business analytics team', 'urban commercial district', 'industry workshop seminar'],
  ['technology research laboratory', 'financial strategy meeting', 'industrial factory equipment', 'business mentoring workshop'],
  ['corporate handshake partnership', 'global business skyline', 'coworking team collaboration', 'innovation office discussion'],
];

function buildSlideQueryCandidates(
  article: ArticleRecord,
  slide: VideoSlide,
  idx: number,
  renderCount: number,
): string[] {
  const candidates: string[] = [];
  const pushUnique = (q?: string) => {
    const clean = (q ?? '').replace(/\s+/g, ' ').trim();
    if (clean.length >= 4 && !candidates.includes(clean)) {
      candidates.push(clean);
    }
  };

  // 1) Slide's own visualQuery + simplified 2-word core variants
  if (slide.visualQuery && slide.visualQuery.trim().length >= 3) {
    const vq = slide.visualQuery.trim();
    pushUnique(vq);
    for (const simple of simplifyQueryToBroadTerms(vq)) {
      pushUnique(simple);
    }
  }

  // 2) Slide-specific keyword matching first (kicker + headline + bullets + narration)
  const slideText = `${slide.kicker} ${slide.headline} ${slide.bulletPoints.join(' ')} ${slide.narrationSegment}`.toLowerCase();
  const articleText = `${article.category} ${article.title} ${article.summary}`.toLowerCase();

  const slideMatchedQueries: string[] = [];
  for (const bucket of TOPIC_QUERY_BUCKETS) {
    if (bucket.kw.some((k) => slideText.includes(k))) {
      const offset = (idx + renderCount + (article.seq || 0)) % bucket.queries.length;
      slideMatchedQueries.push(bucket.queries[offset]);
      slideMatchedQueries.push(bucket.queries[(offset + 1) % bucket.queries.length]);
    }
  }
  for (const q of slideMatchedQueries) {
    pushUnique(q);
  }

  // 3) Article-level topic fallback rotated specifically per slide index so slides 1..4 diverge
  for (const bucket of TOPIC_QUERY_BUCKETS) {
    if (bucket.kw.some((k) => articleText.includes(k))) {
      const offset = (idx * 2 + renderCount + (article.seq || 0)) % bucket.queries.length;
      pushUnique(bucket.queries[offset]);
      pushUnique(bucket.queries[(offset + 1) % bucket.queries.length]);
    }
  }

  // 4) Distinct per-slide-slot guaranteed broad editorial queries
  const slotList = SLIDE_SLOT_FALLBACKS[idx % SLIDE_SLOT_FALLBACKS.length];
  const slotStart = ((article.seq || 0) + renderCount + idx) % slotList.length;
  for (let k = 0; k < slotList.length; k++) {
    pushUnique(slotList[(slotStart + k) % slotList.length]);
  }

  return candidates.slice(0, 8);
}

function extractInlineImageUrls(bodyHtml: string, excludeUrl?: string): string[] {
  const urls: string[] = [];
  const regex = /<img[^>]+src=["']([^"']+)["']/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(bodyHtml || '')) !== null) {
    const raw = match[1];
    if (!raw || raw.startsWith('data:')) continue;
    const abs = raw.startsWith('http') ? raw : `https://changupboguk.com${raw.startsWith('/') ? '' : '/'}${raw}`;
    if (abs !== excludeUrl && !urls.includes(abs)) {
      urls.push(abs);
    }
  }
  return urls;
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

async function downloadAndValidateWidePhoto(
  imageUrl: string,
  destPath: string,
  usedImageHashes?: Set<string>,
): Promise<boolean> {
  const tmpPath = `${destPath}.dl`;
  try {
    const resp = await fetch(imageUrl, {
      headers: {
        'User-Agent': 'ChangupBoguk-MediaAgent/1.0 (https://changupboguk.com)',
        Accept: 'image/*',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) return false;
    const ctype = resp.headers.get('content-type') || '';
    if (!ctype.startsWith('image/') || ctype.includes('svg') || ctype.includes('gif')) return false;
    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.length < 15000) return false;
    fs.writeFileSync(tmpPath, buf);

    // Check actual resolution using ffprobe (must be crisp >= 850px wide & landscape)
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
    if (!w || !h || w < 850 || w < h) {
      return false;
    }

    const ok = await normalizeToFullHdJpg(tmpPath, destPath);
    if (!ok) return false;

    if (usedImageHashes) {
      const hash = md5File(destPath);
      if (usedImageHashes.has(hash)) {
        try {
          fs.unlinkSync(destPath);
        } catch {
          // ignore
        }
        return false;
      }
      usedImageHashes.add(hash);
    }
    return true;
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

async function fetchFreeEditorialPhoto(
  queries: string[],
  usedUrls: Set<string>,
  usedImageHashes: Set<string>,
  destPath: string,
  variationSeed = 0,
): Promise<string | null> {
  const startedAt = Date.now();
  const MAX_SEARCH_MS = 16000;

  for (const query of queries) {
    if (Date.now() - startedAt > MAX_SEARCH_MS) break;

    // 1) Openverse CC search: try strict wide+large, then wide, then unfiltered (ffprobe guarantees >=850px wide landscape)
    for (const filterParam of ['&aspect_ratio=wide&size=large', '&aspect_ratio=wide', '']) {
      if (Date.now() - startedAt > MAX_SEARCH_MS) break;
      try {
        const probeUrl = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}${filterParam}&mature=false&page_size=15`;
        const resp = await fetch(probeUrl, {
          headers: { 'User-Agent': 'ChangupBoguk-MediaAgent/1.0' },
          signal: AbortSignal.timeout(4500),
        });
        if (!resp.ok) continue;
        const json = (await resp.json()) as {
          result_count?: number;
          page_count?: number;
          results?: Array<{ url?: string; title?: string; width?: number; height?: number }>;
        };
        let results = json.results ?? [];
        if (results.length === 0) continue;

        // If plenty of pages exist and variationSeed > 0, occasionally sample page 2/3 so articles diverge even on broad queries
        const pageCount = json.page_count ?? 1;
        if (pageCount >= 2 && variationSeed % pageCount > 0) {
          const targetPage = Math.min(3, (variationSeed % Math.min(3, pageCount)) + 1);
          try {
            const pagedResp = await fetch(`${probeUrl}&page=${targetPage}`, {
              headers: { 'User-Agent': 'ChangupBoguk-MediaAgent/1.0' },
              signal: AbortSignal.timeout(4000),
            });
            if (pagedResp.ok) {
              const pagedJson = (await pagedResp.json()) as {
                results?: Array<{ url?: string; title?: string; width?: number; height?: number }>;
              };
              if (pagedJson.results && pagedJson.results.length > 0) {
                results = [...pagedJson.results, ...results];
              }
            }
          } catch {
            // keep page 1 results
          }
        }

        const startOffset = Math.abs(variationSeed) % results.length;
        const rotated = [...results.slice(startOffset), ...results.slice(0, startOffset)];
        let attempts = 0;
        for (const item of rotated) {
          if (attempts >= 4 || Date.now() - startedAt > MAX_SEARCH_MS) break;
          if (!item.url || usedUrls.has(item.url)) continue;
          if (isBadEditorialImageUrl(item.url, item.title)) continue;
          if (item.width && item.width < 850) continue;
          if (item.width && item.height && item.width < item.height) continue;
          attempts += 1;
          const ok = await downloadAndValidateWidePhoto(item.url, destPath, usedImageHashes);
          if (ok) {
            usedUrls.add(item.url);
            return item.url;
          }
        }
        // We got results from this filter tier; if none validated, try broader filter or next query
        break;
      } catch {
        // fallback to next tier / source
      }
    }

    // 2) Wikimedia Commons wide bitmap search
    if (Date.now() - startedAt > MAX_SEARCH_MS) break;
    try {
      const wikiUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(query + ' filetype:bitmap')}&gsrnamespace=6&gsrlimit=12&prop=imageinfo&iiprop=url|size&iiurlwidth=1920&format=json`;
      const resp = await fetch(wikiUrl, {
        headers: { 'User-Agent': 'ChangupBoguk-MediaAgent/1.0' },
        signal: AbortSignal.timeout(5000),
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
        const pages = Object.values(json.query?.pages ?? {});
        if (pages.length > 0) {
          const startOffset = Math.abs(variationSeed) % pages.length;
          const rotated = [...pages.slice(startOffset), ...pages.slice(0, startOffset)];
          let attempts = 0;
          for (const p of rotated) {
            if (attempts >= 3 || Date.now() - startedAt > MAX_SEARCH_MS) break;
            const info = p.imageinfo?.[0];
            const candidateUrl = info?.thumburl || info?.url;
            if (!candidateUrl || usedUrls.has(candidateUrl)) continue;
            if (isBadEditorialImageUrl(candidateUrl, p.title)) continue;
            if (info?.width && info?.height && info.width < info.height) continue;
            attempts += 1;
            const ok = await downloadAndValidateWidePhoto(candidateUrl, destPath, usedImageHashes);
            if (ok) {
              usedUrls.add(candidateUrl);
              return candidateUrl;
            }
          }
        }
      }
    } catch {
      // continue to next query
    }
  }

  return null;
}

function collectPreviouslyUsedSceneUrls(currentUuid: string, excludeCurrentToo: boolean): Set<string> {
  const used = new Set<string>();
  const articles = store.getState().articles || [];
  // Exclude URLs used in other recently rendered videos so scenes 2..4 don't repeat across articles
  for (const art of articles) {
    if (!art.scenePhotoUrls || art.scenePhotoUrls.length === 0) continue;
    if (art.uuid === currentUuid && !excludeCurrentToo) continue;
    for (const src of art.scenePhotoUrls) {
      if (src.startsWith('http://') || src.startsWith('https://')) {
        used.add(src);
      }
    }
  }
  return used;
}

/**
 * Guarantees 4+ distinct, article-relevant high-resolution 1920x1080 photos
 * (1 per slide + article cover) saved locally as scene_1.jpg..scene_N.jpg.
 */
export async function resolveArticleSlidePhotos(
  article: ArticleRecord,
  slides: VideoSlide[],
  mediaDir: string,
  options?: { forceRefresh?: boolean; renderCount?: number },
): Promise<{ scenePaths: string[]; sceneSources: string[] }> {
  const renderCount = options?.renderCount ?? article.videoRenderCount ?? 0;
  const forceRefresh = options?.forceRefresh ?? false;
  const inlineUrls = extractInlineImageUrls(article.bodyHtml, article.imageUrl);
  const usedUrls = collectPreviouslyUsedSceneUrls(article.uuid, forceRefresh || renderCount > 0);
  const usedLibKeys = new Set<string>();
  const usedImageHashes = new Set<string>();
  const resolvedPaths: string[] = [];
  const sceneSources: string[] = [];

  for (let i = 0; i < slides.length; i++) {
    const destPath = path.join(mediaDir, `scene_${i + 1}.jpg`);

    // Reuse already-resolved crisp scene ONLY if not forced to refresh and its image hash isn't a duplicate
    if (!forceRefresh && fs.existsSync(destPath) && fs.statSync(destPath).size > 20000) {
      const existingHash = md5File(destPath);
      if (!usedImageHashes.has(existingHash)) {
        usedImageHashes.add(existingHash);
        resolvedPaths.push(destPath);
        sceneSources.push(article.scenePhotoUrls?.[i] ?? `cached:scene_${i + 1}`);
        continue;
      }
    }

    let acquired = false;
    let sourceLabel = '';

    // Slide 1: Use article's own cover photo first
    if (i === 0 && article.localCoverPath && fs.existsSync(article.localCoverPath)) {
      acquired = await normalizeToFullHdJpg(article.localCoverPath, destPath);
      if (acquired) {
        usedImageHashes.add(md5File(destPath));
        sourceLabel = article.imageUrl || 'cover:local';
      }
    }

    // Inline images embedded inside the article body
    while (!acquired && inlineUrls.length > 0) {
      const nextInline = inlineUrls.shift();
      if (nextInline && !usedUrls.has(nextInline)) {
        acquired = await downloadAndValidateWidePhoto(nextInline, destPath, usedImageHashes);
        if (acquired) {
          usedUrls.add(nextInline);
          sourceLabel = nextInline;
        }
      }
    }

    // Dynamic free per-slide photo search via Openverse / Wikimedia Commons
    if (!acquired) {
      const slideQueries = buildSlideQueryCandidates(article, slides[i], i, renderCount);
      const variationSeed = (article.seq || 0) * 7 + i * 3 + renderCount * 5;
      const webSourceUrl = await fetchFreeEditorialPhoto(
        slideQueries,
        usedUrls,
        usedImageHashes,
        destPath,
        variationSeed,
      );
      if (webSourceUrl) {
        acquired = true;
        sourceLabel = webSourceUrl;
      }
    }

    // Offline / last-resort fallback to per-slide scored + rotated Korean editorial scene
    if (!acquired) {
      const slideHaystack = `${slides[i].kicker} ${slides[i].headline} ${slides[i].bulletPoints.join(' ')} ${slides[i].visualQuery || ''} ${article.category}`.toLowerCase();
      const rankedForSlide = SCENE_LIBRARY.map((scene, libIdx) => {
        let score = 0;
        for (const kw of scene.keywords) {
          if (slideHaystack.includes(kw.toLowerCase())) score += 3;
        }
        return { key: scene.key, path: scene.path, score, libIdx };
      })
        .filter((s) => fs.existsSync(s.path))
        .sort((a, b) => {
          if (b.score !== a.score) return b.score - a.score;
          // Break ties uniquely per article, slide index, and render count instead of static order
          const aRot = (a.libIdx + (article.seq || 0) + i * 2 + renderCount) % SCENE_LIBRARY.length;
          const bRot = (b.libIdx + (article.seq || 0) + i * 2 + renderCount) % SCENE_LIBRARY.length;
          return aRot - bRot;
        });

      const available = rankedForSlide.filter((s) => !usedLibKeys.has(s.key));
      const pool = available.length > 0 ? available : rankedForSlide;
      const offset = pool.length > 1 && available.length === pool.length && renderCount > 0
        ? renderCount % pool.length
        : 0;
      const chosen = pool[offset] ?? pool[0];

      if (chosen) {
        usedLibKeys.add(chosen.key);
        const ok = await normalizeToFullHdJpg(chosen.path, destPath);
        if (ok) {
          const hash = md5File(destPath);
          if (!usedImageHashes.has(hash)) {
            usedImageHashes.add(hash);
            acquired = true;
            sourceLabel = `library:${chosen.key}`;
          }
        }
      }
    }

    resolvedPaths.push(acquired ? destPath : STUDIO_BACKDROP_PATH);
    sceneSources.push(sourceLabel || 'library:studio');
  }

  return { scenePaths: resolvedPaths, sceneSources };
}

function getFontFiles(): string[] {
  return [FONT_BOLD_PATH, FONT_MEDIUM_PATH, FONT_REGULAR_PATH].filter((p) => fs.existsSync(p));
}

function renderSvgToPng(svgString: string, outPath: string): void {
  const resvg = new Resvg(svgString, {
    font: {
      fontFiles: getFontFiles(),
      loadSystemFonts: true,
      defaultFontFamily: 'Pretendard',
    },
  });
  const rendered = resvg.render();
  fs.writeFileSync(outPath, rendered.asPng());
}

function computeAnchorCrop(
  srcW: number,
  srcH: number,
  targetW: number,
  targetH: number,
  tightness: 'wide' | 'medium' | 'closeup' = 'medium',
): { cropW: number; cropH: number; cropX: number; cropY: number } {
  const targetRatio = targetW / Math.max(1, targetH);
  const scaleFactor = tightness === 'wide' ? 1.0 : tightness === 'closeup' ? 0.87 : 0.94;
  let cropH = Math.round(srcH * scaleFactor);
  let cropW = Math.round(cropH * targetRatio);
  if (cropW > srcW) {
    cropW = srcW;
    cropH = Math.round(cropW / targetRatio);
  }
  const cropX = Math.max(0, Math.round((srcW - cropW) / 2));
  const maxCropY = Math.max(0, srcH - cropH);
  const cropY = tightness === 'closeup' ? Math.min(maxCropY, Math.round(srcH * 0.035)) : 0;
  return { cropW, cropH, cropX, cropY };
}

interface SpeechBin {
  start: number;
  end: number;
  level: 0 | 1 | 2 | 3;
}

interface DecodedWavPcm {
  pcm: Buffer;
  sampleRate: number;
  channels: number;
  totalSamples: number;
  durationSec: number;
}

function loadWavPcm(ttsWavPath: string): DecodedWavPcm | null {
  if (!fs.existsSync(ttsWavPath)) return null;
  try {
    const buf = fs.readFileSync(ttsWavPath);
    if (buf.length <= 44) return null;
    const sampleRate = buf.readUInt32LE(24) || 24000;
    const channels = buf.readUInt16LE(22) || 1;
    const pcm = buf.subarray(44);
    const totalSamples = Math.floor(pcm.length / 2 / channels);
    return {
      pcm,
      sampleRate,
      channels,
      totalSamples,
      durationSec: totalSamples / Math.max(1, sampleRate),
    };
  } catch {
    return null;
  }
}

function computeWavWindowRms(wav: DecodedWavPcm | null, startSec: number, endSec: number, maxSamples = 180): number {
  if (!wav || endSec <= 0 || wav.totalSamples <= 0) return 0;
  const s0 = Math.max(0, Math.floor(startSec * wav.sampleRate));
  const s1 = Math.min(wav.totalSamples, Math.floor(endSec * wav.sampleRate));
  if (s1 <= s0) return 0;
  let sumSq = 0;
  let count = 0;
  const stride = Math.max(1, Math.floor((s1 - s0) / maxSamples));
  for (let s = s0; s < s1; s += stride) {
    const byteIdx = s * wav.channels * 2;
    if (byteIdx + 1 < wav.pcm.length) {
      const sample = wav.pcm.readInt16LE(byteIdx) / 32768;
      sumSq += sample * sample;
      count += 1;
    }
  }
  return count > 0 ? Math.sqrt(sumSq / count) : 0;
}

interface SpeechPause {
  start: number;
  end: number;
  mid: number;
  len: number;
}

function findWavSpeechPauses(wav: DecodedWavPcm | null): SpeechPause[] {
  if (!wav || wav.durationSec <= 0.5) return [];
  const pauses: SpeechPause[] = [];
  const step = 0.02;
  let silentStart: number | null = null;

  for (let t = 0; t < wav.durationSec; t += step) {
    const rms = computeWavWindowRms(wav, t, t + step, 80);
    if (rms < 0.018) {
      if (silentStart === null) silentStart = t;
    } else {
      if (silentStart !== null && t - silentStart >= 0.14) {
        pauses.push({
          start: silentStart,
          end: t,
          mid: (silentStart + t) * 0.5,
          len: t - silentStart,
        });
      }
      silentStart = null;
    }
  }
  return pauses;
}

function snapBoundaryToPause(
  targetT: number,
  minT: number,
  maxT: number,
  pauses: SpeechPause[],
  searchRadius = 2.8,
): number {
  const clampedTarget = Math.min(maxT, Math.max(minT, targetT));
  let bestMid = clampedTarget;
  let bestScore = -Infinity;

  for (const p of pauses) {
    if (p.mid < minT || p.mid > maxT) continue;
    const dist = Math.abs(p.mid - targetT);
    if (dist > searchRadius) continue;
    const score = p.len * 1.45 - dist * 0.24;
    if (score > bestScore) {
      bestScore = score;
      bestMid = p.mid;
    }
  }
  return bestMid;
}

function alignSlideAndPageDurations(params: {
  slideCaptions: string[];
  slideSubtitlePages: string[][];
  speechTotal: number;
  pauses: SpeechPause[];
}): { slideDurs: number[]; pageDursBySlide: number[][] } {
  const { slideCaptions, slideSubtitlePages, speechTotal, pauses } = params;
  const n = slideCaptions.length;
  if (n === 0) return { slideDurs: [], pageDursBySlide: [] };

  const weights = slideCaptions.map((cap, idx) => Math.max(12, cap.length || idx + 12));
  const totalWeight = weights.reduce((acc, w) => acc + w, 0);

  const slideBounds: number[] = [0];
  let cumWeight = 0;
  const minSlideDur = 2.2;

  for (let i = 0; i < n - 1; i++) {
    cumWeight += weights[i];
    const targetEnd = (cumWeight / totalWeight) * speechTotal;
    const prevBound = slideBounds[slideBounds.length - 1];
    const minT = prevBound + minSlideDur;
    const maxT = speechTotal - (n - 1 - i) * minSlideDur;
    const snapped = snapBoundaryToPause(targetEnd, minT, maxT, pauses, 2.8);
    slideBounds.push(snapped);
  }
  slideBounds.push(speechTotal);

  const slideDurs: number[] = [];
  const pageDursBySlide: number[][] = [];

  for (let i = 0; i < n; i++) {
    const startT = slideBounds[i];
    const endT = slideBounds[i + 1];
    const slideDur = Math.max(minSlideDur, endT - startT);
    slideDurs.push(slideDur);

    const pages = slideSubtitlePages[i] || [''];
    if (pages.length <= 1) {
      pageDursBySlide.push([slideDur]);
      continue;
    }

    const pWeights = pages.map((p) => Math.max(8, p.length));
    const pSum = pWeights.reduce((a, b) => a + b, 0);
    const minPageDur = 1.25;
    const pBounds: number[] = [startT];
    let pCum = 0;
    for (let p = 0; p < pages.length - 1; p++) {
      pCum += pWeights[p];
      const pTarget = startT + (pCum / pSum) * slideDur;
      const pMin = pBounds[pBounds.length - 1] + minPageDur;
      const pMax = endT - (pages.length - 1 - p) * minPageDur;
      const pSnapped = pMax > pMin ? snapBoundaryToPause(pTarget, pMin, pMax, pauses, 1.8) : pMin;
      pBounds.push(pSnapped);
    }
    pBounds.push(endT);

    const pDurs: number[] = [];
    for (let p = 0; p < pages.length; p++) {
      pDurs.push(Math.max(1.0, pBounds[p + 1] - pBounds[p]));
    }
    pageDursBySlide.push(pDurs);
  }

  return { slideDurs, pageDursBySlide };
}

function readWavSpeechBins(
  wav: DecodedWavPcm | null,
  timelineStartSec: number,
  segmentDurSec: number,
  voiceDelaySec = 0.9,
): SpeechBin[] {
  if (!wav) return [];
  const stepSec = 0.16;
  const rawBins: SpeechBin[] = [];

  for (let localT = 0; localT < segmentDurSec; localT += stepSec) {
    const binEnd = Math.min(segmentDurSec, localT + stepSec);
    const ttsStart = timelineStartSec + localT - voiceDelaySec;
    const ttsEnd = timelineStartSec + binEnd - voiceDelaySec;
    const rms = computeWavWindowRms(wav, ttsStart, ttsEnd, 140);
    let level: 0 | 1 | 2 | 3 = 0;
    if (rms > 0.14) level = 3;
    else if (rms > 0.065) level = 2;
    else if (rms > 0.022) level = 1;

    const prev = rawBins[rawBins.length - 1];
    if (prev && prev.level === level) {
      prev.end = binEnd;
    } else {
      rawBins.push({ start: localT, end: binEnd, level });
    }
  }
  return rawBins;
}

interface LoadedPosePatchBuffers {
  pose: AnchorPoseRig;
  patchX: number;
  patchY: number;
  patchW: number;
  patchH: number;
  baseRgb: Buffer;
  blinkRgb?: Buffer;
  alphaMask: Float32Array;
  eyeBlendMask?: Float32Array;
}

async function decodePosePatchBuffers(pose: AnchorPoseRig): Promise<LoadedPosePatchBuffers> {
  const patchW = 160;
  const patchH = 128;
  const patchX = Math.max(0, Math.min(1376 - patchW, pose.faceOval.cx - Math.round(patchW / 2)));
  const patchY = Math.max(0, Math.min(768 - patchH, pose.faceOval.cy - Math.round(patchH / 2)));
  const localCx = pose.faceOval.cx - patchX;
  const localCy = pose.faceOval.cy - patchY;

  const extractRgbCrop = async (imgPath: string): Promise<Buffer> => {
    const { stdout } = await execFileAsync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-i',
        imgPath,
        '-vf',
        `crop=${patchW}:${patchH}:${patchX}:${patchY}`,
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgb24',
        '-',
      ],
      { encoding: 'buffer', maxBuffer: 4 * 1024 * 1024 },
    );
    return stdout as unknown as Buffer;
  };

  const baseRgb = await extractRgbCrop(pose.base);
  const blinkRgb =
    pose.blink && fs.existsSync(pose.blink) ? await extractRgbCrop(pose.blink) : undefined;

  const totalPixels = patchW * patchH;
  const alphaMask = new Float32Array(totalPixels);
  for (let y = 0; y < patchH; y++) {
    const dy = (y - localCy) / Math.max(1, pose.faceOval.ry);
    for (let x = 0; x < patchW; x++) {
      const dx = (x - localCx) / Math.max(1, pose.faceOval.rx);
      const r = Math.sqrt(dx * dx + dy * dy);
      let a = 0;
      if (r <= 0.56) {
        a = 1;
      } else if (r < 1.0) {
        const t = (r - 0.56) / 0.44;
        a = 0.5 * (1 + Math.cos(Math.PI * t));
      }
      alphaMask[y * patchW + x] = a;
    }
  }

  let eyeBlendMask: Float32Array | undefined;
  if (blinkRgb && pose.eyeSplitY !== undefined) {
    eyeBlendMask = new Float32Array(totalPixels);
    const localSplitY = pose.eyeSplitY - patchY;
    for (let y = 0; y < patchH; y++) {
      let ey = 0;
      if (y <= localSplitY - 7) {
        ey = 1;
      } else if (y < localSplitY + 7) {
        const t = (y - (localSplitY - 7)) / 14;
        ey = 0.5 * (1 + Math.cos(Math.PI * t));
      }
      for (let x = 0; x < patchW; x++) {
        eyeBlendMask[y * patchW + x] = ey;
      }
    }
  }

  return {
    pose,
    patchX,
    patchY,
    patchW,
    patchH,
    baseRgb,
    blinkRgb,
    alphaMask,
    eyeBlendMask,
  };
}

/**
 * Generates an eye-blink-only RGBA stream keeping the anchor's natural mouth intact.
 * Returns `false` if the pose does not define an upper-eyelid blink texture.
 */
function writeNaturalBlinkRgbaStream(params: {
  patchBuf: LoadedPosePatchBuffers;
  timelineStartSec: number;
  durationSec: number;
  outRgbaPath: string;
}): boolean {
  const { patchBuf, timelineStartSec, durationSec, outRgbaPath } = params;
  const { patchW, patchH, baseRgb, blinkRgb, alphaMask, eyeBlendMask } = patchBuf;
  if (!blinkRgb || !eyeBlendMask) return false;

  const fps = 30;
  const totalFrames = Math.max(2, Math.ceil(durationSec * fps) + 2);
  const pixelCount = patchW * patchH;
  const frameByteSize = pixelCount * 4;

  const blinkEnv = new Float32Array(totalFrames);
  for (let f = 0; f < totalFrames; f++) {
    const localT = f / fps;
    const absT = timelineStartSec + localT;
    if (localT > 0.25 && localT < durationSec - 0.25) {
      const phase = (absT + 0.7) % 3.4;
      if (phase < 0.17) {
        const tri = phase < 0.075 ? phase / 0.075 : phase < 0.10 ? 1 : (0.17 - phase) / 0.07;
        blinkEnv[f] = Math.max(0, Math.min(1, tri));
      }
    }
  }

  const fd = fs.openSync(outRgbaPath, 'w');
  const frameBuf = Buffer.allocUnsafe(frameByteSize);

  try {
    for (let f = 0; f < totalFrames; f++) {
      const bAmt = blinkEnv[f];

      for (let p = 0; p < pixelCount; p++) {
        const alpha = alphaMask[p];
        const dstIdx = p * 4;
        if (alpha <= 0.002) {
          frameBuf[dstIdx] = 0;
          frameBuf[dstIdx + 1] = 0;
          frameBuf[dstIdx + 2] = 0;
          frameBuf[dstIdx + 3] = 0;
          continue;
        }
        const rgbIdx = p * 3;
        let r = baseRgb[rgbIdx];
        let g = baseRgb[rgbIdx + 1];
        let b = baseRgb[rgbIdx + 2];

        if (bAmt > 0.005) {
          const eb = bAmt * eyeBlendMask[p];
          if (eb > 0.002) {
            const invEb = 1 - eb;
            r = r * invEb + blinkRgb[rgbIdx] * eb;
            g = g * invEb + blinkRgb[rgbIdx + 1] * eb;
            b = b * invEb + blinkRgb[rgbIdx + 2] * eb;
          }
        }

        frameBuf[dstIdx] = r < 0 ? 0 : r > 255 ? 255 : Math.round(r);
        frameBuf[dstIdx + 1] = g < 0 ? 0 : g > 255 ? 255 : Math.round(g);
        frameBuf[dstIdx + 2] = b < 0 ? 0 : b > 255 ? 255 : Math.round(b);
        frameBuf[dstIdx + 3] = Math.round(alpha * 255);
      }

      fs.writeSync(fd, frameBuf, 0, frameByteSize);
    }
  } finally {
    fs.closeSync(fd);
  }
  return true;
}

function buildVoiceMeterDrawboxFilters(bins: SpeechBin[], format: VideoFormat): string {
  if (bins.length === 0) return '';
  const isVertical = format === '9:16';
  const baseX = isVertical ? 908 : 614;
  const bottomY = isVertical ? 580 : 750;
  const barW = 7;
  const barGap = 5;

  const barSpecs = [
    { minLevel: 1, h: 10, color: '#38BDF8@0.92' },
    { minLevel: 1, h: 18, color: '#60A5FA@0.95' },
    { minLevel: 2, h: 26, color: '#22D3EE@0.98' },
    { minLevel: 2, h: 16, color: '#60A5FA@0.95' },
    { minLevel: 3, h: 24, color: '#93C5FD@0.98' },
  ];

  const filters: string[] = [];
  barSpecs.forEach((spec, idx) => {
    const activeIntervals = bins
      .filter((b) => b.level >= spec.minLevel)
      .map((b) => `between(t,${b.start.toFixed(2)},${b.end.toFixed(2)})`);
    if (activeIntervals.length === 0) return;
    const x = baseX + idx * (barW + barGap);
    const y = bottomY - spec.h;
    const enableExpr = activeIntervals.join('+');
    filters.push(
      `drawbox=x=${x}:y=${y}:w=${barW}:h=${spec.h}:color=${spec.color}:t=fill:enable='${enableExpr}'`,
    );
  });

  return filters.length > 0 ? `,${filters.join(',')}` : '';
}

interface LayoutWindows {
  anchorWin: { x: number; y: number; w: number; h: number; r: number };
  brollWin: { x: number; y: number; w: number; h: number; r: number };
}

function getSlideBroadcastWindows(format: VideoFormat): LayoutWindows {
  if (format === '9:16') {
    return {
      anchorWin: { x: 56, y: 128, w: 968, h: 472, r: 16 },
      brollWin: { x: 56, y: 622, w: 968, h: 492, r: 16 },
    };
  }
  return {
    anchorWin: { x: 56, y: 112, w: 660, h: 664, r: 14 },
    brollWin: { x: 744, y: 112, w: 1120, h: 468, r: 14 },
  };
}

/**
 * Renders the 9PM TV News studio HUD overlay with transparent cutouts for BOTH
 * the live virtual news anchor camera box and the newsroom B-roll LED monitor.
 */
function buildBroadcastSlideOverlaySvg(params: {
  slide: VideoSlide;
  totalSlides: number;
  article: ArticleRecord;
  format: VideoFormat;
  captionText?: string;
  anchorName: string;
}): string {
  const { slide, totalSlides, article, format, captionText, anchorName } = params;
  const isVertical = format === '9:16';
  const width = isVertical ? 1080 : 1920;
  const height = isVertical ? 1920 : 1080;

  const { anchorWin, brollWin } = getSlideBroadcastWindows(format);

  const effectiveCaption = (captionText ?? slide.narrationSegment ?? '').trim();
  let subtitleFontSize = isVertical ? 30 : 32;
  let subtitleUnits = isVertical ? 26 : 43;
  let subtitleLines = wrapKoreanText(effectiveCaption, subtitleUnits);
  if (subtitleLines.length >= 3) {
    subtitleFontSize = isVertical ? 26 : 27;
    subtitleUnits = isVertical ? 30 : 50;
    subtitleLines = wrapKoreanText(effectiveCaption, subtitleUnits).slice(0, 3);
  }

  const monitorHeadlineLines = wrapKoreanText(slide.headline, isVertical ? 20 : 27).slice(0, 2);

  const progressRatio = Math.min(1, Math.max(0.14, slide.index / Math.max(1, totalSlides)));
  const progressBarTotal = width - 112;
  const progressWidth = Math.round(progressBarTotal * progressRatio);

  // Key bullet panel coordinates
  const bulletPanel = isVertical
    ? { x: 56, y: 1136, w: 968, h: 318 }
    : { x: 744, y: 598, w: 1120, h: 178 };

  const bulletRows: string[] = [];
  const rowGap = isVertical ? 14 : 10;
  const rowStartY = bulletPanel.y + (isVertical ? 60 : 20);
  const rowH = isVertical ? 76 : 44;

  if (isVertical) {
    bulletRows.push(
      `<text x="${bulletPanel.x + 26}" y="${bulletPanel.y + 38}" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="22" font-weight="700" fill="#60A5FA">9시 뉴스 핵심 브리핑</text>`,
    );
  }

  slide.bulletPoints.slice(0, 3).forEach((bp, idx) => {
    const ry = rowStartY + idx * (rowH + rowGap);
    const bpLines = wrapKoreanText(bp, isVertical ? 28 : 42).slice(0, isVertical ? 2 : 1);
    bulletRows.push(
      `<rect x="${bulletPanel.x + 18}" y="${ry}" width="${bulletPanel.w - 36}" height="${rowH}" rx="8" fill="#0F172A" fill-opacity="0.88" stroke="#1E3A8A" stroke-width="1" />`,
      `<rect x="${bulletPanel.x + 18}" y="${ry}" width="6" height="${rowH}" rx="3" fill="#3B82F6" />`,
    );
    bpLines.forEach((line, li) => {
      const ty =
        bpLines.length === 1
          ? ry + Math.round(rowH * 0.65)
          : ry + 28 + li * 30;
      bulletRows.push(
        `<text x="${bulletPanel.x + 40}" y="${ty}" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="${isVertical ? 26 : 25}" font-weight="500" fill="#F1F5F9">${escapeXml(line)}</text>`,
      );
    });
  });

  // Monitor bottom headline + accentStat badge
  const monitorTitleBaseY =
    monitorHeadlineLines.length <= 1
      ? brollWin.y + brollWin.h - 32
      : brollWin.y + brollWin.h - 72;

  const monitorTitleElements = monitorHeadlineLines
    .map(
      (line, i) =>
        `<text x="${brollWin.x + 28}" y="${monitorTitleBaseY + i * 44}" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="${isVertical ? 34 : 36}" font-weight="700" fill="#FFFFFF">${escapeXml(line)}</text>`,
    )
    .join('\n');

  const statBadgeWidth = slide.accentStat
    ? Math.min(360, Math.max(210, Math.round(measureVisualUnits(slide.accentStat) * 24 + 54)))
    : 0;
  const monitorStatBadge = slide.accentStat
    ? `
      <rect x="${brollWin.x + brollWin.w - statBadgeWidth - 22}" y="${brollWin.y + 20}" width="${statBadgeWidth}" height="50" rx="8" fill="#D97706" fill-opacity="0.95" stroke="#FDE68A" stroke-width="1.5" />
      <text x="${brollWin.x + brollWin.w - statBadgeWidth / 2 - 22}" y="${brollWin.y + 53}" text-anchor="middle" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="24" font-weight="700" fill="#FFFFFF">${escapeXml(slide.accentStat)}</text>
    `
    : '';

  // Anchor Nameplate inside bottom of Anchor Window
  const nameplateY = anchorWin.y + anchorWin.h - 76;
  const eqBaseX = isVertical ? 908 : 614;
  const eqBottomY = isVertical ? 580 : 750;
  const eqPlaceholderTicks = Array.from({ length: 5 })
    .map((_, i) => `<rect x="${eqBaseX + i * 12}" y="${eqBottomY - 5}" width="7" height="5" rx="2" fill="#334155" />`)
    .join('\n');

  // Lower-third 9PM caption bar
  const lowerThirdY = isVertical ? 1478 : 798;
  const lowerThirdH = isVertical ? 344 : 204;
  const captionTextElements = subtitleLines
    .map((line, i) => {
      const y =
        subtitleLines.length <= 1
          ? lowerThirdY + (isVertical ? 202 : 114)
          : subtitleLines.length === 2
            ? lowerThirdY + (isVertical ? 168 + i * 50 : 84 + i * 50)
            : lowerThirdY + (isVertical ? 142 + i * 44 : 62 + i * 44);
      return `<text x="${isVertical ? width / 2 : 316}" y="${y}" ${isVertical ? 'text-anchor="middle"' : ''} font-family="Pretendard, Noto Sans KR, sans-serif" font-size="${subtitleFontSize}" font-weight="700" fill="#FFFFFF">${escapeXml(line)}</text>`;
    })
    .join('\n');

  const tickerY = height - 62;
  const kickerWidth = Math.max(150, Math.round(measureVisualUnits(slide.kicker) * 24 + 44));

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <mask id="studioCutoutMask">
      <rect width="${width}" height="${height}" fill="#FFFFFF" />
      <rect x="${anchorWin.x}" y="${anchorWin.y}" width="${anchorWin.w}" height="${anchorWin.h}" rx="${anchorWin.r}" fill="#000000" />
      <rect x="${brollWin.x}" y="${brollWin.y}" width="${brollWin.w}" height="${brollWin.h}" rx="${brollWin.r}" fill="#000000" />
    </mask>
    <clipPath id="anchorClip">
      <rect x="${anchorWin.x}" y="${anchorWin.y}" width="${anchorWin.w}" height="${anchorWin.h}" rx="${anchorWin.r}" />
    </clipPath>
    <clipPath id="brollClip">
      <rect x="${brollWin.x}" y="${brollWin.y}" width="${brollWin.w}" height="${brollWin.h}" rx="${brollWin.r}" />
    </clipPath>
    <linearGradient id="studioWallBg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#040B1A" stop-opacity="0.98" />
      <stop offset="55%" stop-color="#081734" stop-opacity="0.96" />
      <stop offset="100%" stop-color="#030816" stop-opacity="0.98" />
    </linearGradient>
    <linearGradient id="monitorBottomFade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#020617" stop-opacity="0" />
      <stop offset="45%" stop-color="#020617" stop-opacity="0.62" />
      <stop offset="100%" stop-color="#020617" stop-opacity="0.92" />
    </linearGradient>
    <linearGradient id="anchorPlateFade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#020617" stop-opacity="0.10" />
      <stop offset="100%" stop-color="#020617" stop-opacity="0.92" />
    </linearGradient>
  </defs>

  <rect width="${width}" height="${height}" fill="url(#studioWallBg)" mask="url(#studioCutoutMask)" />

  <rect x="0" y="0" width="${width}" height="94" fill="#030917" fill-opacity="0.96" />
  <rect x="0" y="92" width="${width}" height="3" fill="#2563EB" />

  <rect x="56" y="22" width="144" height="50" rx="6" fill="#DC2626" />
  <circle cx="80" cy="47" r="6" fill="#FFFFFF" />
  <text x="96" y="56" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="24" font-weight="700" fill="#FFFFFF">9시 뉴스</text>

  <text x="218" y="57" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="32" font-weight="700" fill="#FFFFFF">창업보국 뉴스 9</text>
  ${
    isVertical
      ? ''
      : `<text x="464" y="56" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="22" font-weight="500" fill="#94A3B8">·  ${escapeXml(article.category)}  ·  ${escapeXml(article.date)}  ·  경제·정책 데스크</text>`
  }

  <rect x="${width - 332}" y="24" width="140" height="46" rx="8" fill="#0F172A" stroke="#1E3A8A" stroke-width="1.5" />
  <text x="${width - 262}" y="55" text-anchor="middle" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="22" font-weight="700" fill="#E2E8F0">21:00 KST</text>

  <rect x="${width - 178}" y="24" width="122" height="46" rx="8" fill="#1E293B" stroke="#334155" stroke-width="1.5" />
  <text x="${width - 117}" y="55" text-anchor="middle" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="22" font-weight="700" fill="#93C5FD">0${slide.index} / 0${totalSlides}</text>

  <rect x="${anchorWin.x}" y="${nameplateY - 36}" width="${anchorWin.w}" height="112" fill="url(#anchorPlateFade)" clip-path="url(#anchorClip)" />
  <rect x="${anchorWin.x}" y="${anchorWin.y}" width="${anchorWin.w}" height="${anchorWin.h}" rx="${anchorWin.r}" fill="none" stroke="#38BDF8" stroke-opacity="0.55" stroke-width="2.5" />

  <rect x="${anchorWin.x + 18}" y="${anchorWin.y + 18}" width="120" height="34" rx="6" fill="#0F172A" fill-opacity="0.86" stroke="#DC2626" stroke-width="1.5" />
  <circle cx="${anchorWin.x + 36}" cy="${anchorWin.y + 35}" r="5" fill="#EF4444" />
  <text x="${anchorWin.x + 50}" y="${anchorWin.y + 42}" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="18" font-weight="700" fill="#FFFFFF">STUDIO</text>

  <rect x="${anchorWin.x + 16}" y="${nameplateY + 12}" width="108" height="36" rx="6" fill="#DC2626" />
  <circle cx="${anchorWin.x + 33}" cy="${nameplateY + 30}" r="4.5" fill="#FFFFFF" />
  <text x="${anchorWin.x + 78}" y="${nameplateY + 37}" text-anchor="middle" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="17" font-weight="700" fill="#FFFFFF">ON AIR</text>
  <text x="${anchorWin.x + 138}" y="${nameplateY + 34}" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="23" font-weight="700" fill="#FFFFFF">${escapeXml(anchorName)}</text>
  <text x="${anchorWin.x + 138}" y="${nameplateY + 58}" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="16" font-weight="500" fill="#93C5FD">창업보국 9시 뉴스 진행</text>
  ${eqPlaceholderTicks}

  <rect x="${brollWin.x}" y="${brollWin.y + brollWin.h - 196}" width="${brollWin.w}" height="196" fill="url(#monitorBottomFade)" clip-path="url(#brollClip)" />
  <rect x="${brollWin.x}" y="${brollWin.y}" width="${brollWin.w}" height="${brollWin.h}" rx="${brollWin.r}" fill="none" stroke="#38BDF8" stroke-opacity="0.58" stroke-width="2.5" />

  <rect x="${brollWin.x + 22}" y="${brollWin.y + 20}" width="180" height="38" rx="6" fill="#0F172A" fill-opacity="0.86" stroke="#3B82F6" stroke-width="1.2" />
  <text x="${brollWin.x + 112}" y="${brollWin.y + 46}" text-anchor="middle" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="18" font-weight="700" fill="#E0F2FE">보도 현장 · SCENE ${slide.index}</text>
  ${monitorStatBadge}

  <rect x="${brollWin.x + 26}" y="${monitorTitleBaseY - 82}" width="${kickerWidth}" height="38" rx="6" fill="#1D4ED8" />
  <text x="${brollWin.x + 26 + kickerWidth / 2}" y="${monitorTitleBaseY - 56}" text-anchor="middle" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="20" font-weight="700" fill="#FFFFFF">${escapeXml(slide.kicker)}</text>
  ${monitorTitleElements}

  <rect x="${bulletPanel.x}" y="${bulletPanel.y}" width="${bulletPanel.w}" height="${bulletPanel.h}" rx="12" fill="#071226" fill-opacity="0.92" stroke="#1E3A8A" stroke-width="1.5" />
  ${bulletRows.join('\n')}

  <rect x="56" y="${lowerThirdY}" width="${width - 112}" height="${lowerThirdH}" rx="12" fill="#020617" fill-opacity="0.95" stroke="#2563EB" stroke-width="2" />
  ${
    isVertical
      ? `<rect x="56" y="${lowerThirdY}" width="${width - 112}" height="56" rx="12" fill="#DC2626" />
         <text x="${width / 2}" y="${lowerThirdY + 37}" text-anchor="middle" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="24" font-weight="700" fill="#FFFFFF">창업보국 9시 뉴스  ·  ${escapeXml(anchorName)}</text>`
      : `<rect x="56" y="${lowerThirdY}" width="228" height="${lowerThirdH}" rx="12" fill="#B91C1C" />
         <rect x="56" y="${lowerThirdY}" width="228" height="10" rx="4" fill="#EF4444" />
         <text x="170" y="${lowerThirdY + 86}" text-anchor="middle" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="34" font-weight="700" fill="#FFFFFF">9시 뉴스</text>
         <text x="170" y="${lowerThirdY + 128}" text-anchor="middle" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="22" font-weight="700" fill="#FEE2E2">창업보국</text>
         <text x="170" y="${lowerThirdY + 162}" text-anchor="middle" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="16" font-weight="500" fill="#FECACA">ANCHOR REPORT</text>`
  }
  ${captionTextElements}

  <rect x="0" y="${tickerY}" width="${width}" height="62" fill="#020617" fill-opacity="0.98" />
  <rect x="56" y="${tickerY + 6}" width="${progressBarTotal}" height="5" rx="2.5" fill="#1E293B" />
  <rect x="56" y="${tickerY + 6}" width="${progressWidth}" height="5" rx="2.5" fill="#3B82F6" />
  <text x="56" y="${tickerY + 42}" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="21" font-weight="700" fill="#60A5FA">창업보국 9시 뉴스</text>
  <text x="242" y="${tickerY + 42}" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="20" font-weight="500" fill="#CBD5E1">대한민국 스타트업 · 중소기업 · 소상공인 정책·지원사업 심층 보도  |  changupboguk.com</text>
</svg>`;
}

function buildIntroOverlaySvg(
  article: ArticleRecord,
  assets: GeneratedDistributionAssets,
  format: VideoFormat,
  anchorName: string,
): string {
  const isVertical = format === '9:16';
  const width = isVertical ? 1080 : 1920;
  const height = isVertical ? 1920 : 1080;
  const cleanTitle = (assets.youtubeTitle || article.title).replace(/^\[.*?\]\s*/, '');
  const titleLines = wrapKoreanText(cleanTitle, isVertical ? 17 : 31).slice(0, 2);

  if (isVertical) {
    const anchorWin = { x: 56, y: 210, w: 968, h: 580, r: 18 };
    const titleEls = titleLines
      .map(
        (line, idx) =>
          `<text x="${width / 2}" y="${1020 + idx * 72}" text-anchor="middle" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="52" font-weight="700" fill="#FFFFFF">${escapeXml(line)}</text>`,
      )
      .join('\n');

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <mask id="introCutoutV">
      <rect width="${width}" height="${height}" fill="#FFFFFF" />
      <rect x="${anchorWin.x}" y="${anchorWin.y}" width="${anchorWin.w}" height="${anchorWin.h}" rx="${anchorWin.r}" fill="#000000" />
    </mask>
  </defs>
  <rect width="${width}" height="${height}" fill="#040B1A" mask="url(#introCutoutV)" />
  <rect x="${anchorWin.x}" y="${anchorWin.y}" width="${anchorWin.w}" height="${anchorWin.h}" rx="${anchorWin.r}" fill="none" stroke="#38BDF8" stroke-opacity="0.6" stroke-width="3" />
  <rect x="330" y="96" width="420" height="58" rx="8" fill="#DC2626" />
  <text x="${width / 2}" y="135" text-anchor="middle" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="28" font-weight="700" fill="#FFFFFF">창업보국 9시 뉴스 · 21:00</text>
  <rect x="56" y="846" width="968" height="420" rx="16" fill="#071226" stroke="#2563EB" stroke-width="2" />
  <rect x="390" y="882" width="300" height="44" rx="6" fill="#1D4ED8" />
  <text x="${width / 2}" y="912" text-anchor="middle" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="22" font-weight="700" fill="#FFFFFF">${escapeXml(anchorName)} 진행</text>
  ${titleEls}
  <text x="${width / 2}" y="1216" text-anchor="middle" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="24" font-weight="500" fill="#93C5FD">${escapeXml(article.category)}  ·  ${escapeXml(article.date)}  ·  ${escapeXml(article.author)}</text>
</svg>`;
  }

  const titleEls = titleLines
    .map(
      (line, idx) =>
        `<text x="322" y="${(titleLines.length === 1 ? 884 : 856) + idx * 58}" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="44" font-weight="700" fill="#FFFFFF">${escapeXml(line)}</text>`,
    )
    .join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="introTopShade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#020617" stop-opacity="0.72" />
      <stop offset="100%" stop-color="#020617" stop-opacity="0" />
    </linearGradient>
    <linearGradient id="introBotShade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#020617" stop-opacity="0" />
      <stop offset="100%" stop-color="#020617" stop-opacity="0.88" />
    </linearGradient>
  </defs>
  <rect x="0" y="0" width="${width}" height="150" fill="url(#introTopShade)" />
  <rect x="0" y="720" width="${width}" height="360" fill="url(#introBotShade)" />

  <rect x="56" y="40" width="380" height="54" rx="8" fill="#DC2626" />
  <circle cx="84" cy="67" r="7" fill="#FFFFFF" />
  <text x="104" y="77" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="28" font-weight="700" fill="#FFFFFF">창업보국 9시 뉴스</text>

  <rect x="1656" y="40" width="208" height="54" rx="8" fill="#0F172A" fill-opacity="0.90" stroke="#38BDF8" stroke-width="1.5" />
  <text x="1760" y="76" text-anchor="middle" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="24" font-weight="700" fill="#E0F2FE">21:00 LIVE</text>

  <rect x="56" y="784" width="1808" height="224" rx="14" fill="#030A18" fill-opacity="0.92" stroke="#2563EB" stroke-width="2" />
  <rect x="56" y="784" width="234" height="224" rx="14" fill="#B91C1C" />
  <text x="173" y="876" text-anchor="middle" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="38" font-weight="700" fill="#FFFFFF">9시 뉴스</text>
  <text x="173" y="924" text-anchor="middle" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="22" font-weight="700" fill="#FEE2E2">${escapeXml(anchorName)}</text>
  <text x="173" y="960" text-anchor="middle" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="16" font-weight="500" fill="#FECACA">MAIN ANCHOR</text>

  ${titleEls}
  <text x="322" y="974" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="24" font-weight="500" fill="#93C5FD">${escapeXml(article.category)}  ·  ${escapeXml(article.date)}  ·  ${escapeXml(article.author)}  ·  창업·정책 정통 브리핑</text>
</svg>`;
}

function buildOutroOverlaySvg(article: ArticleRecord, format: VideoFormat, anchorName: string): string {
  const isVertical = format === '9:16';
  const width = isVertical ? 1080 : 1920;
  const height = isVertical ? 1920 : 1080;

  if (isVertical) {
    const anchorWin = { x: 56, y: 210, w: 968, h: 580, r: 18 };
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <mask id="outroCutoutV">
      <rect width="${width}" height="${height}" fill="#FFFFFF" />
      <rect x="${anchorWin.x}" y="${anchorWin.y}" width="${anchorWin.w}" height="${anchorWin.h}" rx="${anchorWin.r}" fill="#000000" />
    </mask>
  </defs>
  <rect width="${width}" height="${height}" fill="#040B1A" mask="url(#outroCutoutV)" />
  <rect x="${anchorWin.x}" y="${anchorWin.y}" width="${anchorWin.w}" height="${anchorWin.h}" rx="${anchorWin.r}" fill="none" stroke="#38BDF8" stroke-opacity="0.6" stroke-width="3" />
  <rect x="56" y="846" width="968" height="420" rx="16" fill="#071226" stroke="#2563EB" stroke-width="2" />
  <rect x="360" y="886" width="360" height="50" rx="8" fill="#1C407D" />
  <text x="${width / 2}" y="920" text-anchor="middle" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="25" font-weight="700" fill="#FFFFFF">창업보국 9시 뉴스</text>
  <text x="${width / 2}" y="1020" text-anchor="middle" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="48" font-weight="700" fill="#FFFFFF">시청해 주셔서 감사합니다</text>
  <text x="${width / 2}" y="1096" text-anchor="middle" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="26" font-weight="500" fill="#93C5FD">${escapeXml(anchorName)} · 구독과 좋아요로 창업 속보를 받아보세요</text>
  <text x="${width / 2}" y="1186" text-anchor="middle" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="24" font-weight="700" fill="#F8FAFC">changupboguk.com (${escapeXml(article.category)})</text>
</svg>`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="outroBotShade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#020617" stop-opacity="0" />
      <stop offset="100%" stop-color="#020617" stop-opacity="0.90" />
    </linearGradient>
  </defs>
  <rect x="0" y="720" width="${width}" height="360" fill="url(#outroBotShade)" />

  <rect x="56" y="40" width="340" height="52" rx="8" fill="#1C407D" />
  <text x="226" y="76" text-anchor="middle" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="26" font-weight="700" fill="#FFFFFF">창업보국 9시 뉴스</text>

  <rect x="56" y="784" width="1808" height="224" rx="14" fill="#030A18" fill-opacity="0.93" stroke="#2563EB" stroke-width="2" />
  <rect x="56" y="784" width="234" height="224" rx="14" fill="#1D4ED8" />
  <text x="173" y="876" text-anchor="middle" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="38" font-weight="700" fill="#FFFFFF">9시 뉴스</text>
  <text x="173" y="924" text-anchor="middle" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="22" font-weight="700" fill="#DBEAFE">${escapeXml(anchorName)}</text>
  <text x="173" y="960" text-anchor="middle" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="16" font-weight="500" fill="#93C5FD">CLOSING</text>

  <text x="322" y="876" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="48" font-weight="700" fill="#FFFFFF">지금까지 창업보국 9시 뉴스였습니다. 시청해 주셔서 감사합니다.</text>
  <text x="322" y="944" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="26" font-weight="500" fill="#93C5FD">구독 · 좋아요 · 알림 설정으로 창업·정책 속보를 받아보세요  |  changupboguk.com (${escapeXml(article.category)})</text>
</svg>`;
}

function buildThumbnailOverlaySvg(
  article: ArticleRecord,
  assets: GeneratedDistributionAssets,
  anchorName: string,
): string {
  const width = 1280;
  const height = 720;
  const cleanTitle = (assets.youtubeTitle || article.title).replace(/^\[.*?\]\s*/, '');
  const titleLines = wrapKoreanText(cleanTitle, 11.5).slice(0, 3);
  const topStat = assets.slides.find((s) => s.accentStat)?.accentStat || '';

  const titleElements = titleLines
    .map(
      (line, idx) =>
        `<text x="64" y="${276 + idx * 84}" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="60" font-weight="700" fill="#FFFFFF">${escapeXml(line)}</text>`,
    )
    .join('\n');

  const statPill = topStat
    ? `
      <rect x="64" y="544" width="${Math.max(250, Math.round(measureVisualUnits(topStat) * 32 + 58))}" height="60" rx="10" fill="#F59E0B" />
      <text x="92" y="585" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="32" font-weight="700" fill="#0F172A">${escapeXml(topStat)}</text>
    `
    : '';

  const anchorWin = { x: 734, y: 74, w: 486, h: 572, r: 18 };

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <mask id="thumbWindowMask">
      <rect width="${width}" height="${height}" fill="#FFFFFF" />
      <rect x="${anchorWin.x}" y="${anchorWin.y}" width="${anchorWin.w}" height="${anchorWin.h}" rx="${anchorWin.r}" fill="#000000" />
    </mask>
    <linearGradient id="thumbScrim" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#050D1E" stop-opacity="0.98" />
      <stop offset="60%" stop-color="#0A1938" stop-opacity="0.94" />
      <stop offset="100%" stop-color="#040B1A" stop-opacity="0.92" />
    </linearGradient>
    <linearGradient id="thumbFrameFade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#020617" stop-opacity="0" />
      <stop offset="100%" stop-color="#020617" stop-opacity="0.88" />
    </linearGradient>
    <clipPath id="thumbFrameClip">
      <rect x="${anchorWin.x}" y="${anchorWin.y}" width="${anchorWin.w}" height="${anchorWin.h}" rx="${anchorWin.r}" />
    </clipPath>
  </defs>
  <rect width="${width}" height="${height}" fill="url(#thumbScrim)" mask="url(#thumbWindowMask)" />
  <rect x="${anchorWin.x}" y="${anchorWin.y + anchorWin.h - 126}" width="${anchorWin.w}" height="126" fill="url(#thumbFrameFade)" clip-path="url(#thumbFrameClip)" />
  <rect x="${anchorWin.x}" y="${anchorWin.y}" width="${anchorWin.w}" height="${anchorWin.h}" rx="${anchorWin.r}" fill="none" stroke="#38BDF8" stroke-opacity="0.78" stroke-width="3" />
  <rect x="${anchorWin.x + 18}" y="${anchorWin.y + 18}" width="118" height="36" rx="6" fill="#DC2626" />
  <text x="${anchorWin.x + 77}" y="${anchorWin.y + 43}" text-anchor="middle" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="20" font-weight="700" fill="#FFFFFF">9시 뉴스</text>
  <text x="${anchorWin.x + 24}" y="${anchorWin.y + anchorWin.h - 46}" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="24" font-weight="700" fill="#FFFFFF">${escapeXml(anchorName)}</text>
  <text x="${anchorWin.x + 24}" y="${anchorWin.y + anchorWin.h - 18}" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="18" font-weight="500" fill="#93C5FD">창업보국 9시 뉴스 · 단독 브리핑</text>

  <rect x="64" y="88" width="278" height="54" rx="8" fill="#DC2626" />
  <text x="203" y="125" text-anchor="middle" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="27" font-weight="700" fill="#FFFFFF">창업보국 9시 뉴스</text>
  <rect x="358" y="88" width="184" height="54" rx="8" fill="#1D4ED8" />
  <text x="450" y="125" text-anchor="middle" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="25" font-weight="700" fill="#FFFFFF">${escapeXml(article.category)}</text>
  ${titleElements}
  ${statPill}
  <text x="64" y="668" font-family="Pretendard, Noto Sans KR, sans-serif" font-size="23" font-weight="500" fill="#CBD5E1">changupboguk.com · ${escapeXml(article.date)} · AI 앵커 뉴스 브리핑</text>
</svg>`;
}

/**
 * Builds FFmpeg inputs & filter chain for an animated news anchor cropped to `crop`,
 * compositing the smooth 30fps continuous RGBA face-stream (interpolated mouth shapes +
 * isolated upper-eyelid blinks) onto the single-pose anchor frame, followed by calm
 * linear broadcast jib camera motion (zero circular sine-wobble and zero ghost arms).
 */
function buildAnimatedAnchorGraph(params: {
  patchBuf: LoadedPosePatchBuffers;
  faceRgbaPath: string | null;
  crop: { cropW: number; cropH: number; cropX: number; cropY: number };
  outW: number;
  outH: number;
  durationSec: number;
  zoomStart: number;
  zoomEnd: number;
  outLabel: string;
}): { inputs: string[]; filterLines: string[]; nextInputIdx: number } {
  const { patchBuf, faceRgbaPath, crop, outW, outH, durationSec, zoomStart, zoomEnd, outLabel } = params;
  const durStr = durationSec.toFixed(3);
  const inputs: string[] = [
    '-loop',
    '1',
    '-framerate',
    '30',
    '-t',
    durStr,
    '-i',
    patchBuf.pose.base,
  ];
  const filterLines: string[] = [`[0:v]crop=${crop.cropW}:${crop.cropH}:${crop.cropX}:${crop.cropY}[anc_b]`];
  let curLabel = '[anc_b]';
  let nextInputIdx = 1;

  const relPatchX = patchBuf.patchX - crop.cropX;
  const relPatchY = patchBuf.patchY - crop.cropY;
  const patchFits =
    faceRgbaPath !== null &&
    relPatchX >= 0 &&
    relPatchY >= 0 &&
    relPatchX + patchBuf.patchW <= crop.cropW &&
    relPatchY + patchBuf.patchH <= crop.cropH;

  if (patchFits && faceRgbaPath) {
    inputs.push(
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgba',
      '-s',
      `${patchBuf.patchW}x${patchBuf.patchH}`,
      '-framerate',
      '30',
      '-t',
      durStr,
      '-i',
      faceRgbaPath,
    );
    filterLines.push(
      `${curLabel}[${nextInputIdx}:v]overlay=${relPatchX}:${relPatchY}:shortest=1[anc_face]`,
    );
    curLabel = '[anc_face]';
    nextInputIdx += 1;
  }

  // Calm, natural broadcast jib glide (1.16x supersample for crisp subpixel anti-aliasing)
  const upW = Math.round((outW * 1.16) / 2) * 2;
  const upH = Math.round((outH * 1.16) / 2) * 2;
  const totalFrames = Math.max(2, Math.round(durationSec * 30));
  const zDelta = zoomEnd - zoomStart;
  const zoomExpr = `${zoomStart.toFixed(4)}+(${zDelta.toFixed(4)})*min(1,in/${totalFrames})`;
  const panXExpr = `iw/2-(iw/zoom/2)`;
  const panYExpr = `ih/2-(ih/zoom/2)`;

  filterLines.push(
    `${curLabel}scale=${upW}:${upH}:flags=bilinear,zoompan=z='${zoomExpr}':x='${panXExpr}':y='${panYExpr}':d=1:s=${outW}x${outH}:fps=30,setsar=1${outLabel}`,
  );

  return { inputs, filterLines, nextInputIdx };
}

/**
 * Renders a full-desk 9PM Anchor intro/outro segment with natural blinking and calm jib camera motion.
 */
async function renderAnchorDeskSegment(params: {
  patchBuf: LoadedPosePatchBuffers;
  faceRgbaPath: string | null;
  overlayPngPath: string;
  outSegmentPath: string;
  durationSec: number;
  format: VideoFormat;
  isOutro: boolean;
}): Promise<void> {
  const { patchBuf, faceRgbaPath, overlayPngPath, outSegmentPath, durationSec, format, isOutro } = params;
  const isVertical = format === '9:16';
  const targetW = isVertical ? 1080 : 1920;
  const targetH = isVertical ? 1920 : 1080;
  const anchorWin = isVertical ? { x: 56, y: 210, w: 968, h: 580 } : { x: 0, y: 0, w: 1920, h: 1080 };
  const crop = isVertical
    ? computeAnchorCrop(1376, 768, anchorWin.w, anchorWin.h, 'wide')
    : { cropW: 1376, cropH: 768, cropX: 0, cropY: 0 };

  const graph = buildAnimatedAnchorGraph({
    patchBuf,
    faceRgbaPath,
    crop,
    outW: anchorWin.w,
    outH: anchorWin.h,
    durationSec,
    zoomStart: isOutro ? 1.016 : 1.000,
    zoomEnd: isOutro ? 1.000 : 1.016,
    outLabel: '[anc]',
  });

  const hudIdx = graph.nextInputIdx;
  const durStr = durationSec.toFixed(3);
  const inputs = [...graph.inputs, '-i', overlayPngPath];

  const filterComplex = isVertical
    ? [
        ...graph.filterLines,
        `color=c=#040B1A:s=${targetW}x${targetH}:r=30:d=${durStr}[canvas]`,
        `[${hudIdx}:v]scale=${targetW}:${targetH}:flags=lanczos,format=rgba[hud]`,
        `[canvas][anc]overlay=${anchorWin.x}:${anchorWin.y}:shortest=1[c1]`,
        `[c1][hud]overlay=0:0:eof_action=repeat:format=auto,format=yuv420p[v]`,
      ].join(';')
    : [
        ...graph.filterLines,
        `[${hudIdx}:v]scale=${targetW}:${targetH}:flags=lanczos,format=rgba[hud]`,
        `[anc][hud]overlay=0:0:eof_action=repeat:format=auto,format=yuv420p[v]`,
      ].join(';');

  await execFileAsync('ffmpeg', [
    '-y',
    ...inputs,
    '-filter_complex',
    filterComplex,
    '-map',
    '[v]',
    '-t',
    durStr,
    '-r',
    '30',
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '16',
    outSegmentPath,
  ]);
}

/**
 * Renders a 9PM TV News studio segment combining the live multi-cam Anchor studio camera
 * (natural eye blinks, clean poised/gesture camera cuts, calm studio jib motion),
 * the crisp 1080p B-roll newsroom monitor, speech-synced audio bars, and HUD captions.
 */
async function renderNewsBroadcastSegment(params: {
  patchBuf: LoadedPosePatchBuffers;
  faceRgbaPath: string | null;
  brollPhotoPath: string;
  overlayPngPath: string;
  outSegmentPath: string;
  durationSec: number;
  format: VideoFormat;
  slideIndex: number;
  zoomStart: number;
  zoomEnd: number;
  speechBins: SpeechBin[];
}): Promise<void> {
  const {
    patchBuf,
    faceRgbaPath,
    brollPhotoPath,
    overlayPngPath,
    outSegmentPath,
    durationSec,
    format,
    slideIndex,
    zoomStart,
    zoomEnd,
    speechBins,
  } = params;
  const isVertical = format === '9:16';
  const targetW = isVertical ? 1080 : 1920;
  const targetH = isVertical ? 1920 : 1080;
  const { anchorWin, brollWin } = getSlideBroadcastWindows(format);

  // Clean multi-cam alternation: medium poised shot on odd slides, closer bust gesture shot on even slides
  const tightness = isVertical ? 'wide' : slideIndex % 2 === 1 ? 'medium' : 'closeup';
  const crop = computeAnchorCrop(1376, 768, anchorWin.w, anchorWin.h, tightness);
  const meterFilters = buildVoiceMeterDrawboxFilters(speechBins, format);

  const graph = buildAnimatedAnchorGraph({
    patchBuf,
    faceRgbaPath,
    crop,
    outW: anchorWin.w,
    outH: anchorWin.h,
    durationSec,
    zoomStart,
    zoomEnd,
    outLabel: '[anc]',
  });

  const durStr = durationSec.toFixed(3);
  const brollIdx = graph.nextInputIdx;
  const hudIdx = graph.nextInputIdx + 1;
  const inputs = [
    ...graph.inputs,
    '-i',
    brollPhotoPath,
    '-i',
    overlayPngPath,
  ];

  const filterComplex = [
    ...graph.filterLines,
    `color=c=#040B1A:s=${targetW}x${targetH}:r=30:d=${durStr}[canvas]`,
    `[${brollIdx}:v]scale=${brollWin.w}:${brollWin.h}:force_original_aspect_ratio=increase:flags=lanczos,crop=${brollWin.w}:${brollWin.h},setsar=1[broll]`,
    `[${hudIdx}:v]scale=${targetW}:${targetH}:flags=lanczos,format=rgba[hud]`,
    `[canvas][anc]overlay=${anchorWin.x}:${anchorWin.y}:shortest=1[c1]`,
    `[c1][broll]overlay=${brollWin.x}:${brollWin.y}:eof_action=repeat[c2]`,
    `[c2][hud]overlay=0:0:eof_action=repeat:format=auto${meterFilters},format=yuv420p[v]`,
  ].join(';');

  await execFileAsync('ffmpeg', [
    '-y',
    ...inputs,
    '-filter_complex',
    filterComplex,
    '-map',
    '[v]',
    '-t',
    durStr,
    '-r',
    '30',
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '16',
    outSegmentPath,
  ]);
}

async function renderBroadcastAudioMix(params: {
  ttsWavPath: string;
  outAudioPath: string;
  totalDurationSec: number;
}): Promise<void> {
  const { ttsWavPath, outAudioPath, totalDurationSec } = params;
  const durStr = totalDurationSec.toFixed(2);
  const fadeOutStart = Math.max(1, totalDurationSec - 1.4).toFixed(2);

  // Authoritative 9PM evening news opening fanfare chime + subtle studio newsbed
  const chimeExpr =
    `0.18*exp(-2.8*t)*(sin(2*PI*392.00*t)+0.85*sin(2*PI*523.25*t)+0.7*sin(2*PI*587.33*t)+0.6*sin(2*PI*783.99*t))`;
  const bedExpr =
    `0.022*(0.85+0.15*sin(2*PI*0.35*t))*(sin(2*PI*130.81*t)+0.7*sin(2*PI*196.00*t)+0.45*sin(2*PI*293.66*t))`;

  const filterComplex = [
    `aevalsrc=${chimeExpr}:s=48000:d=1.6,afade=t=in:st=0:d=0.04,afade=t=out:st=0.8:d=0.8[chime]`,
    `aevalsrc=${bedExpr}:s=48000:d=${durStr},lowpass=f=440,afade=t=in:st=0:d=0.6,afade=t=out:st=${fadeOutStart}:d=1.3[bed]`,
    `[chime][bed]amix=inputs=2:duration=longest:normalize=0[bgmusic]`,
    `[0:a]aresample=48000,highpass=f=85,acompressor=threshold=-18dB:ratio=3:attack=5:release=120,adelay=900|900,apad=whole_dur=${durStr}[voice]`,
    `[voice][bgmusic]amix=inputs=2:duration=first:weights=1.0 0.7:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000,aformat=sample_rates=48000:channel_layouts=stereo[aout]`,
  ].join(';');

  await execFileAsync('ffmpeg', [
    '-y',
    '-i',
    ttsWavPath,
    '-filter_complex',
    filterComplex,
    '-map',
    '[aout]',
    '-t',
    durStr,
    '-ar',
    '48000',
    '-ac',
    '2',
    '-c:a',
    'pcm_s16le',
    outAudioPath,
  ]);
}

export async function ensureUniversalMp4Compatibility(videoPath: string): Promise<void> {
  if (!fs.existsSync(videoPath)) return;
  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v',
      'error',
      '-select_streams',
      'a:0',
      '-show_entries',
      'stream=sample_rate,channels',
      '-of',
      'csv=p=0',
      videoPath,
    ]);
    const [rateStr, chStr] = stdout.trim().split(',');
    if (rateStr === '48000' && chStr === '2') {
      return;
    }
    const fixedPath = `${videoPath}.compat.mp4`;
    await execFileAsync('ffmpeg', [
      '-y',
      '-i',
      videoPath,
      '-c:v',
      'copy',
      '-c:a',
      'aac',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-b:a',
      '192k',
      '-movflags',
      '+faststart',
      fixedPath,
    ]);
    if (fs.existsSync(fixedPath) && fs.statSync(fixedPath).size > 1000) {
      fs.renameSync(fixedPath, videoPath);
    }
  } catch (err) {
    console.warn('MP4 compatibility normalization skipped:', err);
  }
}

export async function renderArticleVideo(params: {
  article: ArticleRecord;
  assets: GeneratedDistributionAssets;
  audioPath: string;
  durationSec: number;
  format: VideoFormat;
  renderCount?: number;
  voiceName?: TtsVoiceName;
}): Promise<{ videoPath: string; thumbnailPath: string; scenePhotoUrls: string[] }> {
  const { article, assets, audioPath, durationSec, format, renderCount, voiceName } = params;
  const mediaDir = store.getMediaDir(article.uuid);
  const rig = resolveAnchorRig(voiceName);
  const anchorImagePath = rig.poised.base;
  const anchorName = getAnchorDisplayName(voiceName);

  // Decode face patch RGB buffers once in memory (poised + gesture multi-cam rigs)
  const poisedPatchBuf = await decodePosePatchBuffers(rig.poised);
  const gesturePatchBuf = rig.gesture ? await decodePosePatchBuffers(rig.gesture) : poisedPatchBuf;

  // Guarantee at least 4 structured slides for 4+ distinct visual photo scenes
  const baseSlides: VideoSlide[] =
    assets.slides.length >= 4
      ? assets.slides
      : assets.slides.length > 0
        ? [
            ...assets.slides,
            ...Array.from({ length: 4 - assets.slides.length }).map((_, k) => ({
              index: assets.slides.length + k + 1,
              kicker: '현장 전망',
              headline: article.title.slice(0, 24),
              bulletPoints: [article.summary.slice(0, 32)],
              narrationSegment: assets.narrationScript.slice(-70),
            })),
          ].map((s, idx) => ({ ...s, index: idx + 1 }))
        : [
            {
              index: 1,
              kicker: '핵심 속보',
              headline: article.title.slice(0, 24),
              bulletPoints: [article.summary.slice(0, 32)],
              narrationSegment: assets.narrationScript.slice(0, 80),
            },
            {
              index: 2,
              kicker: '배경 및 현황',
              headline: article.title.slice(0, 24),
              bulletPoints: [article.bodyParagraphs[0]?.slice(0, 32) || article.summary.slice(0, 32)],
              narrationSegment: assets.narrationScript.slice(0, 80),
            },
            {
              index: 3,
              kicker: '주요 내용',
              headline: article.title.slice(0, 24),
              bulletPoints: [article.bodyParagraphs[1]?.slice(0, 32) || article.summary.slice(0, 32)],
              narrationSegment: assets.narrationScript.slice(0, 80),
            },
            {
              index: 4,
              kicker: '전망 및 시사점',
              headline: article.title.slice(0, 24),
              bulletPoints: [article.bodyParagraphs[2]?.slice(0, 32) || article.summary.slice(0, 32)],
              narrationSegment: assets.narrationScript.slice(-80),
            },
          ];

  // Fetch / normalize 4+ distinct article-specific 1920x1080 photos
  const { scenePaths, sceneSources } = await resolveArticleSlidePhotos(article, baseSlides, mediaDir, {
    renderCount: renderCount ?? article.videoRenderCount ?? 0,
  });

  // Render high-CTR 1280x720 9PM News Anchor YouTube thumbnail
  const thumbPngPath = path.join(mediaDir, 'thumbnail_overlay.png');
  const thumbnailPath = path.join(mediaDir, 'thumbnail.jpg');
  const thumbSvg = buildThumbnailOverlaySvg(article, assets, anchorName);
  renderSvgToPng(thumbSvg, thumbPngPath);
  const thumbAnchorCrop = computeAnchorCrop(1376, 768, 486, 572, 'medium');
  await execFileAsync('ffmpeg', [
    '-y',
    '-i',
    anchorImagePath,
    '-i',
    thumbPngPath,
    '-filter_complex',
    `color=c=#040B1A:s=1280x720:d=0.1[canvas];[0:v]crop=${thumbAnchorCrop.cropW}:${thumbAnchorCrop.cropH}:${thumbAnchorCrop.cropX}:${thumbAnchorCrop.cropY},scale=486:572:flags=lanczos[anc];[1:v]scale=1280:720,format=rgba[hud];[canvas][anc]overlay=734:74[c1];[c1][hud]overlay=0:0:format=auto[v]`,
    '-map',
    '[v]',
    '-frames:v',
    '1',
    '-q:v',
    '2',
    thumbnailPath,
  ]);

  // Render transparent broadcast overlays for Anchor Desk Intro & Outro
  const introOverlayPath = path.join(mediaDir, 'overlay_intro.png');
  const outroOverlayPath = path.join(mediaDir, 'overlay_outro.png');
  renderSvgToPng(buildIntroOverlaySvg(article, assets, format, anchorName), introOverlayPath);
  renderSvgToPng(buildOutroOverlaySvg(article, format, anchorName), outroOverlayPath);

  const slideCaptions = syncSlideCaptionsWithNarrationScript(baseSlides, assets.narrationScript);
  const pageMaxUnits = format === '9:16' ? 26 : 43;
  const slideSubtitlePages = slideCaptions.map((cap) => splitCaptionIntoSubtitlePages(cap, pageMaxUnits, 2));

  // Decode TTS WAV once and snap slide + subtitle page cuts directly onto natural breath pauses
  const voiceDelaySec = 0.90;
  const wav = loadWavPcm(audioPath);
  const speechPauses = findWavSpeechPauses(wav);
  const actualWavDur = wav ? wav.durationSec : durationSec;
  const slideFadeDur = 0.36;
  const pageFlipDur = 0.04;
  const introDur = voiceDelaySec + slideFadeDur; // Slide 1 starts fading in right at voiceDelaySec (0.90s)
  const outroDur = 2.00;

  const speechTotal = Math.max(actualWavDur + 0.35, baseSlides.length * 3.0);
  const { slideDurs, pageDursBySlide } = alignSlideAndPageDurations({
    slideCaptions,
    slideSubtitlePages,
    speechTotal,
    pauses: speechPauses,
  });

  const slideOverlayPaths: string[] = [];
  const segmentSpecs: Array<{
    kind: 'desk' | 'report';
    slideIndex: number;
    useGestureCam: boolean;
    zoomStart: number;
    zoomEnd: number;
    bg: string;
    overlay: string;
    dur: number;
    transDur: number;
    timelineStart: number;
    path: string;
  }> = [
    {
      kind: 'desk',
      slideIndex: 0,
      useGestureCam: false,
      zoomStart: 1.000,
      zoomEnd: 1.016,
      bg: anchorImagePath,
      overlay: introOverlayPath,
      dur: introDur,
      transDur: 0,
      timelineStart: 0,
      path: path.join(mediaDir, 'seg_0_intro.mp4'),
    },
  ];

  let runningTimelineEnd = introDur;

  for (let i = 0; i < baseSlides.length; i++) {
    const pages = slideSubtitlePages[i];
    const pDurs = pageDursBySlide[i];
    const slideTotalDur = slideDurs[i];
    const useGestureCam = baseSlides[i].index % 2 === 0 && Boolean(rig.gesture);
    const camZoomFrom = useGestureCam ? 1.016 : 1.000;
    const camZoomTo = useGestureCam ? 1.000 : 1.016;
    let slideElapsed = 0;

    for (let p = 0; p < pages.length; p++) {
      const overlayPath = path.join(mediaDir, `overlay_slide_${i + 1}_p${p + 1}.png`);
      const svg = buildBroadcastSlideOverlaySvg({
        slide: baseSlides[i],
        totalSlides: baseSlides.length,
        article,
        format,
        captionText: pages[p],
        anchorName,
      });
      renderSvgToPng(svg, overlayPath);
      slideOverlayPaths.push(overlayPath);

      const transDur = p === 0 ? slideFadeDur : pageFlipDur;
      const pageDisplayDur = pDurs[p] ?? Math.max(1.2, slideTotalDur / Math.max(1, pages.length));
      const frac0 = slideElapsed / Math.max(0.1, slideTotalDur);
      const frac1 = Math.min(1, (slideElapsed + pageDisplayDur) / Math.max(0.1, slideTotalDur));
      slideElapsed += pageDisplayDur;

      const pageZoomStart = camZoomFrom + (camZoomTo - camZoomFrom) * frac0;
      const pageZoomEnd = camZoomFrom + (camZoomTo - camZoomFrom) * frac1;

      const segDur = pageDisplayDur + transDur;
      const segStart = Math.max(0.1, runningTimelineEnd - transDur);
      runningTimelineEnd = segStart + segDur;

      segmentSpecs.push({
        kind: 'report',
        slideIndex: baseSlides[i].index,
        useGestureCam,
        zoomStart: pageZoomStart,
        zoomEnd: pageZoomEnd,
        bg: scenePaths[i],
        overlay: overlayPath,
        dur: segDur,
        transDur,
        timelineStart: segStart,
        path: path.join(mediaDir, `seg_${i + 1}_p${p + 1}_slide.mp4`),
      });
    }
  }

  const outroStart = Math.max(0.1, runningTimelineEnd - slideFadeDur);
  segmentSpecs.push({
    kind: 'desk',
    slideIndex: 99,
    useGestureCam: false,
    zoomStart: 1.016,
    zoomEnd: 1.000,
    bg: anchorImagePath,
    overlay: outroOverlayPath,
    dur: outroDur + slideFadeDur,
    transDur: slideFadeDur,
    timelineStart: outroStart,
    path: path.join(mediaDir, 'seg_99_outro.mp4'),
  });

  // Render 1080p HD 9PM News Anchor segments (2-way batched concurrency)
  const renderOneSegment = async (spec: (typeof segmentSpecs)[number], segIdx: number) => {
    const patchBuf = spec.useGestureCam ? gesturePatchBuf : poisedPatchBuf;
    const rawBlinkPath = path.join(mediaDir, `seg_${segIdx}_blink.rgba`);
    const hasBlinkStream = writeNaturalBlinkRgbaStream({
      patchBuf,
      timelineStartSec: spec.timelineStart,
      durationSec: spec.dur,
      outRgbaPath: rawBlinkPath,
    });
    const faceRgbaPath = hasBlinkStream ? rawBlinkPath : null;

    try {
      if (spec.kind === 'desk') {
        await renderAnchorDeskSegment({
          patchBuf,
          faceRgbaPath,
          overlayPngPath: spec.overlay,
          outSegmentPath: spec.path,
          durationSec: spec.dur,
          format,
          isOutro: spec.slideIndex > 0,
        });
      } else {
        const speechBins = readWavSpeechBins(wav, spec.timelineStart, spec.dur, voiceDelaySec);
        await renderNewsBroadcastSegment({
          patchBuf,
          faceRgbaPath,
          brollPhotoPath: spec.bg,
          overlayPngPath: spec.overlay,
          outSegmentPath: spec.path,
          durationSec: spec.dur,
          format,
          slideIndex: spec.slideIndex,
          zoomStart: spec.zoomStart,
          zoomEnd: spec.zoomEnd,
          speechBins,
        });
      }
    } finally {
      if (faceRgbaPath && fs.existsSync(faceRgbaPath)) {
        try {
          fs.unlinkSync(faceRgbaPath);
        } catch {
          // ignore
        }
      }
    }
  };

  for (let i = 0; i < segmentSpecs.length; i += 2) {
    const batch = segmentSpecs.slice(i, i + 2);
    await Promise.all(batch.map((spec, offset) => renderOneSegment(spec, i + offset)));
  }

  const totalTimelineDur =
    segmentSpecs.reduce((acc, s, idx) => acc + s.dur - (idx > 0 ? s.transDur : 0), 0);

  const masteredAudioPath = path.join(mediaDir, 'broadcast_audio.wav');
  await renderBroadcastAudioMix({
    ttsWavPath: audioPath,
    outAudioPath: masteredAudioPath,
    totalDurationSec: totalTimelineDur,
  });

  // Chain smooth fade transitions across studio segments + mastered broadcast audio
  const xfadeInputs: string[] = [];
  for (const spec of segmentSpecs) {
    xfadeInputs.push('-i', spec.path);
  }
  xfadeInputs.push('-i', masteredAudioPath);

  const audioInputIdx = segmentSpecs.length;
  const xfadeFilters: string[] = [];
  let prevLabel = '[0:v]';
  let currentDuration = segmentSpecs[0].dur;

  for (let i = 1; i < segmentSpecs.length; i++) {
    const transDur = segmentSpecs[i].transDur;
    const offset = Math.max(0.1, currentDuration - transDur);
    const outLabel = i === segmentSpecs.length - 1 ? '[vout]' : `[vx${i}]`;
    xfadeFilters.push(
      `${prevLabel}[${i}:v]xfade=transition=fade:duration=${transDur.toFixed(2)}:offset=${offset.toFixed(3)}${outLabel}`,
    );
    prevLabel = outLabel;
    currentDuration = offset + segmentSpecs[i].dur;
  }

  const videoPath = path.join(mediaDir, 'video.mp4');
  await execFileAsync('ffmpeg', [
    '-y',
    ...xfadeInputs,
    '-filter_complex',
    xfadeFilters.join(';'),
    '-map',
    '[vout]',
    '-map',
    `${audioInputIdx}:a`,
    '-c:v',
    'libx264',
    '-profile:v',
    'high',
    '-level:v',
    '4.1',
    '-preset',
    'veryfast',
    '-crf',
    '16',
    '-pix_fmt',
    'yuv420p',
    '-r',
    '30',
    '-c:a',
    'aac',
    '-ar',
    '48000',
    '-ac',
    '2',
    '-b:a',
    '192k',
    '-shortest',
    '-movflags',
    '+faststart',
    videoPath,
  ]);

  // Clean up intermediate render clips and overlay PNGs (preserving scene_1..N.jpg for instant re-renders)
  for (const tempFile of [
    ...segmentSpecs.map((s) => s.path),
    introOverlayPath,
    outroOverlayPath,
    ...slideOverlayPaths,
    masteredAudioPath,
    thumbPngPath,
  ]) {
    if (fs.existsSync(tempFile)) {
      try {
        fs.unlinkSync(tempFile);
      } catch {
        // ignore
      }
    }
  }

  return { videoPath, thumbnailPath, scenePhotoUrls: sceneSources };
}
