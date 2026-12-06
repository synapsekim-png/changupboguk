import fs from 'node:fs';
import path from 'node:path';
import type { ArticleRecord } from '../shared/types.ts';
import { store } from './store.ts';

const BASE_URL = 'https://changupboguk.com';

interface ChangupBogukApiItem {
  seq: number;
  uuid: string;
  slug: string;
  category?: string;
  title: string;
  summary?: string;
  body?: string[];
  body_html?: string;
  author?: string;
  date?: string;
  image_url?: string;
  tags?: string[];
  cafe_posted_time?: string;
  status?: string;
}

interface ChangupBogukListResponse {
  ok: boolean;
  data?: {
    items?: ChangupBogukApiItem[];
  };
}

interface ChangupBogukDetailResponse {
  ok: boolean;
  data?: ChangupBogukApiItem;
}

function resolveAbsoluteUrl(maybeRelative?: string): string {
  if (!maybeRelative) return '';
  if (maybeRelative.startsWith('http://') || maybeRelative.startsWith('https://')) {
    return maybeRelative;
  }
  return `${BASE_URL}${maybeRelative.startsWith('/') ? '' : '/'}${maybeRelative}`;
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .trim();
}

export async function downloadArticleCover(uuid: string, imageUrl: string): Promise<string | undefined> {
  if (!imageUrl) return undefined;
  try {
    const dir = store.getMediaDir(uuid);
    const coverPath = path.join(dir, 'cover.jpg');
    if (fs.existsSync(coverPath) && fs.statSync(coverPath).size > 1024) {
      return coverPath;
    }
    const resp = await fetch(imageUrl, {
      headers: {
        'User-Agent': 'ChangupBoguk-Automation-Agent/1.0',
        Accept: 'image/*',
      },
      signal: AbortSignal.timeout(12000),
    });
    if (!resp.ok) return undefined;
    const arrayBuffer = await resp.arrayBuffer();
    const buf = Buffer.from(arrayBuffer);
    if (buf.length < 512) return undefined;
    fs.writeFileSync(coverPath, buf);
    return coverPath;
  } catch (err) {
    console.warn(`Cover download failed for ${uuid}:`, err);
    return undefined;
  }
}

export async function fetchChangupBogukDetail(uuid: string): Promise<ChangupBogukApiItem | null> {
  try {
    const resp = await fetch(`${BASE_URL}/api/v1/news/detail/${encodeURIComponent(uuid)}`, {
      headers: {
        'User-Agent': 'ChangupBoguk-Automation-Agent/1.0',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(12000),
    });
    if (!resp.ok) return null;
    const json = (await resp.json()) as ChangupBogukDetailResponse;
    if (!json.ok || !json.data) return null;
    return json.data;
  } catch (err) {
    console.warn(`Detail fetch error for ${uuid}:`, err);
    return null;
  }
}

export async function syncChangupBogukArticles(limit = 12): Promise<{
  fetchedCount: number;
  newlyDetected: ArticleRecord[];
}> {
  const listUrl = `${BASE_URL}/api/v1/news/list?page=1&limit=${limit}`;
  const resp = await fetch(listUrl, {
    headers: {
      'User-Agent': 'ChangupBoguk-Automation-Agent/1.0',
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(15000),
  });

  if (!resp.ok) {
    throw new Error(`창업보국 API 응답 오류 (HTTP ${resp.status})`);
  }

  const json = (await resp.json()) as ChangupBogukListResponse;
  const items = json?.data?.items ?? [];
  const state = store.getState();
  const wasEmptyBaseline = state.seenArticleUuids.length === 0;
  const newlyDetected: ArticleRecord[] = [];

  for (const item of items) {
    if (!item.uuid || !item.title) continue;
    const existing = store.getArticle(item.uuid);
    const isUnseen = !state.seenArticleUuids.includes(item.uuid);

    // Fetch full detail for newly discovered articles or articles missing body
    let detail = item;
    if (!existing || existing.bodyParagraphs.length === 0) {
      const full = await fetchChangupBogukDetail(item.uuid);
      if (full) detail = full;
    }

    const rawBody = Array.isArray(detail.body)
      ? detail.body.map((p) => p.trim()).filter(Boolean)
      : stripHtmlTags(detail.body_html ?? '')
          .split('\n')
          .map((p) => p.trim())
          .filter(Boolean);

    const absoluteImageUrl = resolveAbsoluteUrl(detail.image_url);
    const localCoverPath = existing?.localCoverPath || (await downloadArticleCover(detail.uuid, absoluteImageUrl));

    const record: ArticleRecord = existing
      ? {
          ...existing,
          seq: detail.seq ?? existing.seq,
          title: detail.title,
          summary: detail.summary ?? existing.summary,
          category: detail.category ?? existing.category,
          author: detail.author ?? existing.author,
          date: detail.date ?? existing.date,
          imageUrl: absoluteImageUrl || existing.imageUrl,
          localCoverPath,
          tags: Array.isArray(detail.tags) ? detail.tags : existing.tags,
          bodyParagraphs: rawBody.length > 0 ? rawBody : existing.bodyParagraphs,
          bodyHtml: detail.body_html ?? existing.bodyHtml,
          sourceCafePostedTime: detail.cafe_posted_time ?? existing.sourceCafePostedTime,
        }
      : {
          uuid: detail.uuid,
          seq: detail.seq ?? 0,
          slug: detail.slug ?? detail.uuid,
          title: detail.title,
          summary: detail.summary ?? '',
          category: detail.category ?? '창업뉴스',
          author: detail.author ?? '창업보국 편집부',
          date: detail.date ?? new Date().toISOString().slice(0, 10),
          url: `${BASE_URL}/news/${detail.uuid}`,
          imageUrl: absoluteImageUrl,
          localCoverPath,
          tags: Array.isArray(detail.tags) ? detail.tags : [],
          bodyParagraphs: rawBody,
          bodyHtml: detail.body_html ?? '',
          sourceCafePostedTime: detail.cafe_posted_time,
          detectedAt: new Date().toISOString(),
          naverStatus: 'idle',
          youtubeStatus: 'idle',
        };

    store.upsertArticle(record);
    if (!wasEmptyBaseline && isUnseen) {
      newlyDetected.push(record);
    }
  }

  state.settings.lastPolledAt = new Date().toISOString();
  state.settings.lastPollCount = items.length;
  state.settings.lastPollError = undefined;
  store.save();

  return {
    fetchedCount: items.length,
    newlyDetected,
  };
}
