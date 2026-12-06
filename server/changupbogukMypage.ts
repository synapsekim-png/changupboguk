import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { MypagePressItem, PressDraftRecord } from '../shared/types.ts';
import { getRestrictedLicenseInfo, isRestrictedLicense } from '../shared/licenseGuard.ts';
import type { PressAttachmentInput } from './pressArticleGenerator.ts';
import { buildChangupBogukBodyHtml } from './pressArticleGenerator.ts';
import { store } from './store.ts';

const API_BASE = 'https://changupboguk.com/api';

const OFFICIAL_CATEGORIES = new Set([
  '정책',
  '투자',
  '스타트업',
  '글로벌',
  '심층보도',
  '인터뷰',
  '칼럼',
  '스타트업인사이트',
]);

export function mapToChangupBogukCategory(raw: string): string {
  const trimmed = (raw || '').trim();
  if (OFFICIAL_CATEGORIES.has(trimmed)) return trimmed;
  if (trimmed.includes('정책') || trimmed.includes('지원사업')) return '정책';
  if (trimmed.includes('투자') || trimmed.includes('금융')) return '투자';
  if (trimmed.includes('글로벌') || trimmed.includes('수출')) return '글로벌';
  if (trimmed.includes('심층')) return '심층보도';
  return '스타트업';
}

function makeChangupBogukSlug(title: string, sourceSeq = 0): string {
  const cleaned = (title || '')
    .trim()
    .toLowerCase()
    .replace(/[^0-9a-z가-힣\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 56);
  const rand = Date.now().toString(36);
  if (sourceSeq > 0) {
    return cleaned ? `gov-${sourceSeq}-${cleaned}-${rand}` : `gov-${sourceSeq}-${rand}`;
  }
  return cleaned ? `${cleaned}-${rand}` : `news-${rand}`;
}

function mergeSetCookies(existingHeader: string | undefined, resp: globalThis.Response): string {
  const jar = new Map<string, string>();
  if (existingHeader) {
    for (const part of existingHeader.split(';')) {
      const idx = part.indexOf('=');
      if (idx > 0) {
        jar.set(part.slice(0, idx).trim(), part.slice(idx + 1).trim());
      }
    }
  }
  const getSetCookie = (resp.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
  const rawList = typeof getSetCookie === 'function' ? getSetCookie.call(resp.headers) : [];
  for (const cookieStr of rawList) {
    const firstSemi = cookieStr.indexOf(';');
    const pair = firstSemi >= 0 ? cookieStr.slice(0, firstSemi) : cookieStr;
    const eq = pair.indexOf('=');
    if (eq > 0) {
      jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
  }
  return Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function extractCsrfFromCookies(cookieHeader?: string): string {
  if (!cookieHeader) return '';
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim().toLowerCase();
      if (k === 'csrf_token' || k === '_csrf' || k === 'xsrf-token') {
        return decodeURIComponent(part.slice(idx + 1).trim());
      }
    }
  }
  return '';
}

function stripHtmlToParagraphs(html: string): string[] {
  if (!html.trim()) return [];
  const withBreaks = html
    .replace(/<\/(p|li|h3|h4|div|blockquote)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"');
  return withBreaks
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

function extractCookieValue(cookieHeader: string | undefined, name: string): string {
  if (!cookieHeader) return '';
  const target = name.toLowerCase();
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0 && part.slice(0, idx).trim().toLowerCase() === target) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return '';
}

function rotl32(v: number, c: number): number {
  return ((v << c) | (v >>> (32 - c))) >>> 0;
}

function quarterRound(x: Uint32Array, a: number, b: number, c: number, d: number): void {
  x[a] = (x[a] + x[b]) >>> 0;
  x[d] = rotl32(x[d] ^ x[a], 16);
  x[c] = (x[c] + x[d]) >>> 0;
  x[b] = rotl32(x[b] ^ x[c], 12);
  x[a] = (x[a] + x[b]) >>> 0;
  x[d] = rotl32(x[d] ^ x[a], 8);
  x[c] = (x[c] + x[d]) >>> 0;
  x[b] = rotl32(x[b] ^ x[c], 7);
}

function hchacha20(key32: Uint8Array, nonce16: Uint8Array): Uint8Array {
  const s = new Uint32Array(16);
  s[0] = 0x61707865;
  s[1] = 0x3320646e;
  s[2] = 0x79622d32;
  s[3] = 0x6b206574;
  const kv = new DataView(key32.buffer, key32.byteOffset, 32);
  for (let i = 0; i < 8; i++) s[4 + i] = kv.getUint32(i * 4, true);
  const nv = new DataView(nonce16.buffer, nonce16.byteOffset, 16);
  for (let i = 0; i < 4; i++) s[12 + i] = nv.getUint32(i * 4, true);
  for (let i = 0; i < 10; i++) {
    quarterRound(s, 0, 4, 8, 12);
    quarterRound(s, 1, 5, 9, 13);
    quarterRound(s, 2, 6, 10, 14);
    quarterRound(s, 3, 7, 11, 15);
    quarterRound(s, 0, 5, 10, 15);
    quarterRound(s, 1, 6, 11, 12);
    quarterRound(s, 2, 7, 8, 13);
    quarterRound(s, 3, 4, 9, 14);
  }
  const out = new Uint8Array(32);
  const ov = new DataView(out.buffer);
  for (let i = 0; i < 4; i++) ov.setUint32(i * 4, s[i], true);
  for (let i = 0; i < 4; i++) ov.setUint32((4 + i) * 4, s[12 + i], true);
  return out;
}

function decryptChangupBogukPacket(buf: Uint8Array, secret: string): Record<string, unknown> {
  const key = new Uint8Array(
    crypto.hkdfSync(
      'sha256',
      Buffer.from(secret, 'utf8'),
      Buffer.from('entity-server:hkdf:v1', 'utf8'),
      Buffer.from('entity-server:packet-encryption', 'utf8'),
      32,
    ),
  );
  const padLen = key.length < 32 ? 2 : 2 + (key[31] % 14);
  if (buf.length < padLen + 24 + 16) {
    throw new Error('Encrypted packet too short');
  }
  const nonce24 = buf.subarray(padLen, padLen + 24);
  const rest = buf.subarray(padLen + 24);
  const ciphertext = rest.subarray(0, rest.length - 16);
  const tag = rest.subarray(rest.length - 16);
  const subkey = hchacha20(key, nonce24.subarray(0, 16));
  const nonce12 = Buffer.alloc(12);
  nonce12.set(nonce24.subarray(16, 24), 4);
  const decipher = crypto.createDecipheriv('chacha20-poly1305', subkey, nonce12, {
    authTagLength: 16,
  });
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(plain.toString('utf8')) as Record<string, unknown>;
}

async function parseChangupBogukResponse(
  resp: globalThis.Response,
  tokenSecret?: string,
  cookieHeader?: string,
): Promise<Record<string, unknown>> {
  const ct = (resp.headers.get('Content-Type') || '').toLowerCase();
  if (ct.includes('application/octet-stream')) {
    const buf = new Uint8Array(await resp.arrayBuffer());
    const anonSecret = extractCookieValue(cookieHeader, 'anon_token');
    const candidates = [tokenSecret, anonSecret].filter((s): s is string => Boolean(s));
    for (const secret of candidates) {
      try {
        return decryptChangupBogukPacket(buf, secret);
      } catch {
        // try next key candidate
      }
    }
    return {};
  }
  return (await resp.json().catch(() => ({}))) as Record<string, unknown>;
}

export async function loginChangupBogukMypage(email: string, password: string): Promise<{
  accountName: string;
  role: string;
  isStaff: boolean;
}> {
  const cleanEmail = email.trim();
  if (!cleanEmail || !password) {
    throw new Error('창업보국 마이페이지 로그인 이메일과 비밀번호를 모두 입력해 주세요.');
  }

  let cookies = '';
  try {
    const healthResp = await fetch(`${API_BASE}/v1/health`, {
      headers: { 'User-Agent': 'ChangupBoguk-MediaAgent/1.0' },
      signal: AbortSignal.timeout(8000),
    });
    cookies = mergeSetCookies(cookies, healthResp);
  } catch {
    // ignore non-fatal preflight failure
  }

  const csrfToken = extractCsrfFromCookies(cookies);
  const loginResp = await fetch(`${API_BASE}/v1/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'ChangupBoguk-MediaAgent/1.0',
      ...(cookies ? { Cookie: cookies } : {}),
      ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
    },
    body: JSON.stringify({ email: cleanEmail, passwd: password }),
    signal: AbortSignal.timeout(12000),
  });

  cookies = mergeSetCookies(cookies, loginResp);
  const loginJson = (await parseChangupBogukResponse(loginResp, undefined, cookies)) as {
    ok?: boolean;
    message?: string;
    error?: string;
    data?: { access_token?: string };
  };

  const headerToken = loginResp.headers.get('X-Access-Token')?.trim() || '';
  const accessToken = loginJson.data?.access_token || headerToken;

  if (!loginResp.ok || loginJson.ok === false || !accessToken) {
    const errMsg = loginJson.message || loginJson.error || `로그인 실패 (HTTP ${loginResp.status})`;
    const state = store.getState();
    state.mypageAccount.connected = false;
    state.mypageAccount.email = cleanEmail;
    state.mypageAccount.lastLoginError = errMsg;
    store.save();
    throw new Error(errMsg);
  }

  // Verify /v1/auth/me (supports XChaCha20-Poly1305 encrypted octet-stream response)
  let accountName = cleanEmail.split('@')[0];
  let role = 'user';
  let isStaff = false;
  try {
    const meResp = await fetch(`${API_BASE}/v1/auth/me`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'User-Agent': 'ChangupBoguk-MediaAgent/1.0',
        ...(cookies ? { Cookie: cookies } : {}),
      },
      signal: AbortSignal.timeout(8000),
    });
    cookies = mergeSetCookies(cookies, meResp);
    const effectiveToken = meResp.headers.get('X-Access-Token')?.trim() || accessToken;
    const meJson = (await parseChangupBogukResponse(meResp, effectiveToken, cookies)) as {
      ok?: boolean;
      data?: {
        name?: string;
        role?: string;
        news_role?: string;
        rbac_role?: string;
        account?: { name?: string; role?: string; news_role?: string; rbac_role?: string };
      };
      name?: string;
      role?: string;
      news_role?: string;
      rbac_role?: string;
    };
    const u = meJson.data?.account || meJson.data || meJson;
    if (u?.name) accountName = String(u.name);
    const detectedRole = String(u?.rbac_role || u?.news_role || u?.role || 'reporter');
    role = detectedRole;
    isStaff = ['admin', 'editor', 'staff', 'chief', 'chief_editor', 'publisher'].includes(
      detectedRole.toLowerCase(),
    );
  } catch {
    // non-fatal
  }

  const state = store.getState();
  state.mypageAccount = {
    connected: true,
    email: cleanEmail,
    password,
    accessToken,
    cookies,
    accountName,
    role,
    isStaff,
    lastLoginAt: new Date().toISOString(),
    lastLoginError: undefined,
  };
  if (
    !state.mypageSchedule.defaultAuthor ||
    state.mypageSchedule.defaultAuthor === '창업보국 편집부' ||
    state.mypageSchedule.defaultAuthor === cleanEmail.split('@')[0]
  ) {
    state.mypageSchedule.defaultAuthor = accountName;
  }
  if (
    state.mypageSchedule.lastRunStatus === 'failed' &&
    state.mypageSchedule.lastRunMessage?.includes('연동되지 않아')
  ) {
    state.mypageSchedule.lastRunStatus = 'idle';
    state.mypageSchedule.lastRunMessage = undefined;
    state.mypageSchedule.lastRunAt = undefined;
  }
  store.save();

  return { accountName, role, isStaff };
}

async function mypageApiFetch<T>(
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  apiPath: string,
  body?: unknown,
  retryAuth = true,
): Promise<T> {
  const account = store.getState().mypageAccount;
  if (!account.accessToken) {
    if (account.email && account.password) {
      await loginChangupBogukMypage(account.email, account.password);
    } else {
      throw new Error('창업보국 마이페이지 계정이 연동되지 않았습니다. 먼저 로그인 연동을 진행해 주세요.');
    }
  }

  const cur = store.getState().mypageAccount;
  const requestToken = cur.accessToken;
  const csrf = extractCsrfFromCookies(cur.cookies);
  const resp = await fetch(`${API_BASE}${apiPath}`, {
    method,
    headers: {
      'User-Agent': 'ChangupBoguk-MediaAgent/1.0',
      ...(requestToken ? { Authorization: `Bearer ${requestToken}` } : {}),
      ...(cur.cookies ? { Cookie: cur.cookies } : {}),
      ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(25000),
  });

  const refreshedToken = resp.headers.get('X-Access-Token')?.trim();
  if (refreshedToken) {
    cur.accessToken = refreshedToken;
  }
  cur.cookies = mergeSetCookies(cur.cookies, resp);

  if (resp.status === 401 && retryAuth && cur.email && cur.password) {
    await loginChangupBogukMypage(cur.email, cur.password);
    return mypageApiFetch<T>(method, apiPath, body, false);
  }

  const json = (await parseChangupBogukResponse(
    resp,
    refreshedToken || requestToken,
    cur.cookies,
  )) as {
    ok?: boolean;
    error?: string;
    message?: string;
    data?: unknown;
  };

  if (!resp.ok || json.ok === false) {
    throw new Error(json.error || json.message || `창업보국 API 오류 (HTTP ${resp.status})`);
  }

  store.save();
  return json as T;
}

export async function syncConnectedMypageProfile(): Promise<void> {
  const state = store.getState();
  const account = state.mypageAccount;
  if (!account.connected && !(account.email && account.password)) {
    return;
  }

  try {
    const meJson = await mypageApiFetch<{
      ok?: boolean;
      data?: {
        name?: string;
        role?: string;
        news_role?: string;
        rbac_role?: string;
        account?: { name?: string; role?: string; news_role?: string; rbac_role?: string };
      };
      name?: string;
      role?: string;
      news_role?: string;
      rbac_role?: string;
    }>('GET', '/v1/auth/me');

    const u = meJson.data?.account || meJson.data || meJson;
    const emailPrefix = account.email ? account.email.split('@')[0] : '';
    if (u?.name) {
      account.accountName = String(u.name);
    }
    const detectedRole = String(u?.rbac_role || u?.news_role || u?.role || account.role || 'reporter');
    account.role = detectedRole;
    account.isStaff = ['admin', 'editor', 'staff', 'chief', 'chief_editor', 'publisher'].includes(
      detectedRole.toLowerCase(),
    );
    account.connected = true;
    account.lastLoginError = undefined;

    if (
      account.accountName &&
      (!state.mypageSchedule.defaultAuthor ||
        state.mypageSchedule.defaultAuthor === '창업보국 편집부' ||
        (emailPrefix && state.mypageSchedule.defaultAuthor === emailPrefix))
    ) {
      state.mypageSchedule.defaultAuthor = account.accountName;
    }

    if (
      state.mypageSchedule.lastRunStatus === 'failed' &&
      state.mypageSchedule.lastRunMessage?.includes('연동되지 않아')
    ) {
      state.mypageSchedule.lastRunStatus = 'idle';
      state.mypageSchedule.lastRunMessage = undefined;
      state.mypageSchedule.lastRunAt = undefined;
    }

    store.save();
  } catch {
    // non-fatal
  }
}

interface RawCrawlerItem {
  seq?: number;
  title?: string;
  source_name?: string;
  source_key?: string;
  published_date?: string;
  link_url?: string;
  summary?: string;
  relevance?: string;
  crawl_status?: string;
  license?: string;
  published_slug?: string;
  done_mark?: boolean;
  writing?: { name?: string; account_seq?: number } | null;
  attachments?: Array<{ name?: string; url?: string; via?: string }>;
  body?: string;
  body_text?: string;
  text?: string;
}

interface RawNewsListItem {
  seq?: number;
  slug?: string;
  status?: string;
  source_seq?: number;
  source_seqs?: number[];
}

async function fetchExistingNewsSourceSeqs(): Promise<Set<number>> {
  const writtenSeqs = new Set<number>();

  // Include active local drafts already created for crawler press releases
  for (const draft of store.getState().pressDrafts || []) {
    if (draft.sourceSeq && draft.sourceSeq > 0) {
      writtenSeqs.add(draft.sourceSeq);
    }
  }

  // Cross-check active ChangupBoguk MyPage drafts, pending, scheduled, and published articles
  const statuses = 'draft,pending,pending_publisher,scheduled,published';
  for (let page = 1; page <= 3; page++) {
    try {
      const qs = new URLSearchParams({
        statuses,
        own_drafts: 'true',
        limit: '200',
        page: String(page),
      });
      const resp = await mypageApiFetch<{
        ok: boolean;
        data?: { items?: RawNewsListItem[] };
      }>('GET', `/v1/news/list?${qs.toString()}`);

      const items = resp.data?.items ?? [];
      for (const newsItem of items) {
        const sSeq = Number(newsItem.source_seq ?? 0);
        if (sSeq > 0) writtenSeqs.add(sSeq);
        if (Array.isArray(newsItem.source_seqs)) {
          for (const extraSeq of newsItem.source_seqs) {
            const n = Number(extraSeq ?? 0);
            if (n > 0) writtenSeqs.add(n);
          }
        }
      }
      if (items.length < 200) break;
    } catch {
      break;
    }
  }

  return writtenSeqs;
}

export function getKstDateCutoff(daysAgo = 3): string {
  const kstToday = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const [y, m, d] = kstToday.split('-').map((v) => parseInt(v, 10));
  const utcMidnight = Date.UTC(y, m - 1, d);
  const cutoffDate = new Date(utcMidnight - Math.max(0, daysAgo) * 24 * 60 * 60 * 1000);
  return cutoffDate.toISOString().slice(0, 10);
}

export function isWithinRecentDaysKst(publishedDate?: string, daysAgo = 3): boolean {
  const clean = String(publishedDate ?? '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return false;
  return clean >= getKstDateCutoff(daysAgo);
}

export function isWaitingMypageItem(
  item: {
    relevance?: string;
    crawlStatus?: string;
    license?: string;
    publishedSlug?: string;
    doneMark?: boolean;
    publishedDate?: string;
  },
  maxAgeDays = 3,
): boolean {
  const rel = String(item.relevance ?? '').trim();
  const crawl = String(item.crawlStatus ?? '').trim();
  const pub = String(item.publishedSlug ?? '').trim();
  if (pub || item.doneMark) return false;
  if (rel === '' || rel === 'unrelated' || rel === 'unsure') return false;
  if (crawl === 'failed') return false;
  if (isRestrictedLicense(item.license)) return false;
  if (maxAgeDays >= 0 && item.publishedDate !== undefined && !isWithinRecentDaysKst(item.publishedDate, maxAgeDays)) {
    return false;
  }
  return true;
}

export async function fetchUnwrittenMypagePressReleases(
  relevanceFilter: 'related' | 'all' = 'related',
  recentDays = 3,
): Promise<MypagePressItem[]> {
  const cutoffDateStr = getKstDateCutoff(recentDays);
  const writtenSeqSet = await fetchExistingNewsSourceSeqs();
  const seenSeqs = new Set<number>();
  const allRawItems: RawCrawlerItem[] = [];

  // Paginate newest pages (stop early once a page has no items within the last 3 days)
  for (let page = 1; page <= 5; page++) {
    const params = new URLSearchParams({
      limit: '200',
      page: String(page),
      // Always query startup-related releases when filtering for '대기' status, or paginate all and filter strictly below
      ...(relevanceFilter === 'related' ? { relevance: 'related' } : {}),
    });

    const resp = await mypageApiFetch<{
      ok: boolean;
      data?: { items?: RawCrawlerItem[]; total?: number };
    }>('GET', `/v1/gov-news-crawler/list?${params.toString()}`);

    const pageItems = resp.data?.items ?? [];
    let hasRecentOnPage = false;
    for (const item of pageItems) {
      const seq = Number(item.seq ?? 0);
      const itemDate = String(item.published_date ?? '').trim().slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(itemDate) && itemDate >= cutoffDateStr) {
        hasRecentOnPage = true;
      }
      if (seq > 0 && !seenSeqs.has(seq)) {
        seenSeqs.add(seq);
        allRawItems.push(item);
      }
    }

    if (pageItems.length < 200 || !hasRecentOnPage) break;
  }

  // Exact ChangupBoguk MyPage '대기' status criteria + recent 3 days filter:
  // excludes 완료, 작성됨, 작성중, 무관, 미정, 기작성 초안/발행기사, 및 최근 3일 초과 기사
  const waitingOnly: MypagePressItem[] = [];
  let excludedWritten = 0;
  let excludedUnrelated = 0;
  let excludedUndecided = 0;
  let excludedOld = 0;
  let excludedRestricted = 0;

  for (const item of allRawItems) {
    const seq = Number(item.seq ?? 0);
    const title = String(item.title ?? '').trim();
    if (seq <= 0 || !title) continue;

    const publishedDate = String(item.published_date ?? '').trim();
    if (!isWithinRecentDaysKst(publishedDate, recentDays)) {
      excludedOld += 1;
      continue;
    }

    const hasPublishedSlug = Boolean(String(item.published_slug ?? '').trim());
    const hasDoneMark = Boolean(item.done_mark);
    const isCurrentlyWriting = Boolean(
      item.writing &&
        (item.writing.name || item.writing.account_seq || Object.keys(item.writing).length > 0),
    );
    const rel = String(item.relevance ?? '').trim();
    const crawlStatus = String(item.crawl_status ?? '').trim();
    const isUndecidedOrFailed = rel === '' || rel === 'unsure' || crawlStatus === 'failed';
    const isUnrelated = rel === 'unrelated';
    const isAlreadyInNewsList = writtenSeqSet.has(seq);

    if (hasPublishedSlug || hasDoneMark || isCurrentlyWriting || isAlreadyInNewsList) {
      excludedWritten += 1;
      continue;
    }
    if (isUnrelated) {
      excludedUnrelated += 1;
      continue;
    }
    if (isUndecidedOrFailed) {
      excludedUndecided += 1;
      continue;
    }

    const itemLicense = String(item.license ?? '').trim();
    if (isRestrictedLicense(itemLicense)) {
      excludedRestricted += 1;
    }

    waitingOnly.push({
      seq,
      title,
      sourceName: String(item.source_name ?? '정부·공공기관').trim(),
      sourceKey: String(item.source_key ?? '').trim(),
      publishedDate,
      linkUrl: String(item.link_url ?? '').trim(),
      summary: String(item.summary ?? '').trim(),
      relevance: rel,
      crawlStatus,
      license: itemLicense,
      publishedSlug: '',
      doneMark: false,
      attachmentsCount: Array.isArray(item.attachments) ? item.attachments.length : 0,
    });
  }

  const state = store.getState();
  state.mypageUnwrittenItems = waitingOnly;
  state.mypageSchedule.lastUnwrittenScanAt = new Date().toISOString();
  state.mypageSchedule.lastScanTotalChecked = allRawItems.length;
  state.mypageSchedule.lastScanExcludedWritten = excludedWritten;
  state.mypageSchedule.lastScanExcludedUnrelated = excludedUnrelated;
  state.mypageSchedule.lastScanExcludedUndecided = excludedUndecided;
  state.mypageSchedule.lastScanExcludedOld = excludedOld;
  state.mypageSchedule.lastScanExcludedRestricted = excludedRestricted;
  store.save();
  return waitingOnly;
}

async function fetchOriginPressPageText(linkUrl?: string): Promise<string> {
  const cleanUrl = String(linkUrl ?? '').trim();
  if (!/^https?:\/\//i.test(cleanUrl)) return '';
  try {
    const resp = await fetch(cleanUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; ChangupBoguk-MediaAgent/1.0)',
        Accept: 'text/html,application/xhtml+xml',
      },
      signal: AbortSignal.timeout(6000),
    });
    if (!resp.ok) return '';
    const ct = (resp.headers.get('Content-Type') || '').toLowerCase();
    if (!ct.includes('text/html') && !ct.includes('application/xhtml')) return '';

    const rawBytes = new Uint8Array(await resp.arrayBuffer());
    const charsetMatch = ct.match(/charset=([^\s;]+)/i);
    const charset = (charsetMatch?.[1] || 'utf-8').toLowerCase();
    let html = '';
    try {
      html = new TextDecoder(charset === 'euc-kr' || charset === 'ks_c_5601-1987' ? 'euc-kr' : 'utf-8').decode(
        rawBytes,
      );
    } catch {
      html = new TextDecoder('utf-8').decode(rawBytes);
    }

    const bodyOnly = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<header[\s\S]*?<\/header>/gi, ' ')
      .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
      .replace(/<nav[\s\S]*?<\/nav>/gi, ' ');

    const lines = stripHtmlToParagraphs(bodyOnly).filter((line) => line.length >= 12);
    const joined = lines.join('\n').trim();
    return joined.length >= 80 ? joined.slice(0, 4500) : '';
  } catch {
    return '';
  }
}

export async function fetchPressReleaseDetailAndAttachments(seq: number): Promise<{
  item: MypagePressItem;
  pressText: string;
  attachments: PressAttachmentInput[];
  sourceUrl: string;
}> {
  const detailResp = await mypageApiFetch<{ ok: boolean; data?: RawCrawlerItem }>(
    'GET',
    `/v1/gov-news-crawler/detail/${encodeURIComponent(String(seq))}`,
  );
  let detail = detailResp.data;
  if (!detail) {
    throw new Error(`보도자료(#${seq}) 상세 내용을 찾을 수 없습니다.`);
  }

  let bodyText = String(detail.body_text || detail.body || detail.text || '').trim();
  if (bodyText.length < 120) {
    try {
      const fetchedResp = await mypageApiFetch<{ ok: boolean; data?: RawCrawlerItem }>(
        'POST',
        `/v1/gov-news-crawler/detail/${encodeURIComponent(String(seq))}/fetch`,
        {},
      );
      if (fetchedResp.data) {
        detail = fetchedResp.data;
        bodyText = String(detail.body_text || detail.body || detail.text || '').trim();
      }
    } catch {
      // keep available summary/body if origin scrape fails
    }
  }

  const originPageText = await fetchOriginPressPageText(detail.link_url);

  const pressTextParts = [
    detail.title ? `[보도자료 제목] ${detail.title}` : '',
    detail.source_name ? `[발행 기관] ${detail.source_name}` : '',
    detail.published_date ? `[배포일] ${detail.published_date}` : '',
    detail.link_url ? `[원문 링크] ${detail.link_url}` : '',
    detail.summary ? `[요약]\n${detail.summary}` : '',
    bodyText ? `[보도자료 본문]\n${bodyText}` : '',
    originPageText ? `[원문 페이지 확인 본문]\n${originPageText}` : '',
  ].filter(Boolean);

  const detailLicense = String(detail.license ?? '').trim();
  const pressText = pressTextParts.join('\n\n');
  const restrictedInfo = getRestrictedLicenseInfo(detailLicense, pressText);
  if (restrictedInfo) {
    throw new Error(`[보도자료 #${seq}] ${restrictedInfo.reason}`);
  }

  // Download up to 2 HWP/HWPX, PDF, or image attachments so article generation & fact-check can inspect full tables/documents
  const downloadedAttachments: PressAttachmentInput[] = [];
  const rawAttachments = Array.isArray(detail.attachments) ? detail.attachments : [];
  for (const att of rawAttachments) {
    if (downloadedAttachments.length >= 2) break;
    const attName = String(att.name || '').trim();
    const attUrl = String(att.url || '').trim();
    if (!attUrl || att.via === 'page') continue;
    const lowerName = attName.toLowerCase();
    const isPdf = lowerName.endsWith('.pdf');
    const isHwp = lowerName.endsWith('.hwp');
    const isHwpx = lowerName.endsWith('.hwpx');
    const isImage = /\.(jpe?g|png|webp|gif)$/i.test(lowerName);
    if (!isPdf && !isHwp && !isHwpx && !isImage) continue;

    try {
      const absUrl = attUrl.startsWith('http')
        ? attUrl
        : `https://changupboguk.com${attUrl.startsWith('/') ? '' : '/'}${attUrl}`;
      const fileResp = await fetch(absUrl, {
        headers: {
          'User-Agent': 'ChangupBoguk-MediaAgent/1.0',
          ...(detail.link_url ? { Referer: detail.link_url } : {}),
        },
        signal: AbortSignal.timeout(12000),
      });
      if (!fileResp.ok) continue;
      const buf = Buffer.from(await fileResp.arrayBuffer());
      if (buf.length < 256 || buf.length > 15 * 1024 * 1024) continue;
      const mimeType = isPdf
        ? 'application/pdf'
        : isHwpx
          ? 'application/vnd.hancom.hwpx'
          : isHwp
            ? 'application/x-hwp'
            : lowerName.endsWith('.png')
              ? 'image/png'
              : lowerName.endsWith('.webp')
                ? 'image/webp'
                : lowerName.endsWith('.gif')
                  ? 'image/gif'
                  : 'image/jpeg';
      downloadedAttachments.push({
        name:
          attName ||
          (isPdf
            ? `attachment-${seq}.pdf`
            : isHwpx
              ? `attachment-${seq}.hwpx`
              : isHwp
                ? `attachment-${seq}.hwp`
                : `attachment-${seq}.jpg`),
        mimeType,
        base64: buf.toString('base64'),
      });
    } catch {
      // ignore unreachable origin attachments cleanly
    }
  }

  return {
    item: {
      seq,
      title: String(detail.title ?? '').trim(),
      sourceName: String(detail.source_name ?? '정부·공공기관').trim(),
      sourceKey: String(detail.source_key ?? '').trim(),
      publishedDate: String(detail.published_date ?? '').trim(),
      linkUrl: String(detail.link_url ?? '').trim(),
      summary: String(detail.summary ?? '').trim(),
      relevance: String(detail.relevance ?? '').trim(),
      crawlStatus: String(detail.crawl_status ?? '').trim(),
      license: detailLicense,
      publishedSlug: String(detail.published_slug ?? '').trim(),
      doneMark: Boolean(detail.done_mark),
      attachmentsCount: rawAttachments.length,
    },
    pressText,
    attachments: downloadedAttachments,
    sourceUrl: String(detail.link_url ?? '').trim(),
  };
}

export async function submitArticleToChangupBogukMypage(
  draftId: string,
  targetStatus: 'draft' | 'published' = 'draft',
): Promise<{ seq: number; slug: string; status: 'draft' | 'published' }> {
  const draft = store.getPressDraft(draftId);
  if (!draft) {
    throw new Error('보도자료 초안을 찾을 수 없습니다.');
  }

  const restricted = getRestrictedLicenseInfo(draft.sourceLicense, draft.sourcePressText);
  if (restricted) {
    throw new Error(restricted.reason);
  }

  const account = store.getState().mypageAccount;
  if (!account.connected && !(account.email && account.password)) {
    throw new Error('창업보국 마이페이지 계정이 연동되지 않았습니다.');
  }

  const slug = draft.mypageSlug || makeChangupBogukSlug(draft.mainTitle, draft.sourceSeq || 0);
  const fullBodyHtml = buildChangupBogukBodyHtml(draft);
  const bodyParagraphs = stripHtmlToParagraphs(fullBodyHtml);
  const todayKst = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

  // Load 16:9 cover.jpg as base64 data URI if generated locally
  let thumbnailDataUri: string | undefined;
  const coverPath = path.join(store.getMediaDir(`press-${draft.id}`), 'cover.jpg');
  if (fs.existsSync(coverPath) && fs.statSync(coverPath).size > 1000) {
    thumbnailDataUri = `data:image/jpeg;base64,${fs.readFileSync(coverPath).toString('base64')}`;
  }

  const officialCategory = mapToChangupBogukCategory(draft.category);
  const payload: Record<string, unknown> = {
    slug,
    category: officialCategory,
    extra_categories: [],
    title: draft.mainTitle.trim(),
    summary: (draft.subtitle1 || draft.leadParagraphs[0] || '').trim(),
    body: bodyParagraphs,
    body_html: fullBodyHtml,
    attachments: [],
    tags: [officialCategory, draft.targetCompanyType, '창업보국'].filter(Boolean).slice(0, 6),
    author: (draft.author || account.accountName || '창업보국 편집부').trim(),
    date: todayKst,
    premium: false,
    status: targetStatus,
    ...(draft.sourceSeq ? { source_seq: draft.sourceSeq, source_seqs: [draft.sourceSeq] } : { source_seqs: [] }),
    source_links: [],
    source_files: [],
    source_link_reads: [],
    brief: null,
    issue_title: '',
    writing_style: '',
    extra_sections: [],
    keep_title: true,
    preserve_source: false,
    scheduled_time: '',
    keywords: [],
    source_text: draft.sourcePressText.slice(0, 8000),
    source_name: draft.sourceOrgName || '',
    source_url: '',
    source_label: '',
    image_credit: draft.imageCredit || 'AI 이미지생성',
    list_cover: thumbnailDataUri ? 'image' : '',
    hero_hidden: false,
    author_email: account.email || '',
    ...(thumbnailDataUri ? { thumbnail: thumbnailDataUri } : {}),
  };

  const isStaff = Boolean(account.isStaff);
  const endpoint = isStaff ? '/v1/news/upsert' : '/v1/news/request';
  const reqBody = isStaff ? payload : { ...payload, submit: targetStatus === 'published' };

  const resp = await mypageApiFetch<{
    ok: boolean;
    data?: { seq?: number };
  }>('POST', endpoint, reqBody);

  // If draft came from gov-news-crawler and user chose publish, mark source item done
  if (draft.sourceSeq && targetStatus === 'published') {
    try {
      await mypageApiFetch('POST', `/v1/gov-news-crawler/done/${draft.sourceSeq}`, { done: true });
    } catch {
      // non-fatal
    }
  }

  const updated: PressDraftRecord = {
    ...draft,
    mypageSlug: slug,
    mypageStatus: targetStatus,
    mypageError: undefined,
    updatedAt: new Date().toISOString(),
  };
  store.upsertPressDraft(updated);

  return {
    seq: Number(resp.data?.seq ?? 0),
    slug,
    status: targetStatus,
  };
}
