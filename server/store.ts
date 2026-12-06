import fs from 'node:fs';
import path from 'node:path';
import type {
  ArticleRecord,
  AutomationSettings,
  ExecutionLog,
  MypageAccountConfig,
  MypagePressItem,
  MypageScheduleConfig,
  NaverConfig,
  PressDraftRecord,
  PublicAppState,
  YoutubeConfig,
} from '../shared/types.ts';

export interface PersistedState {
  settings: AutomationSettings;
  naver: NaverConfig;
  youtube: YoutubeConfig;
  mypageAccount: MypageAccountConfig;
  mypageSchedule: MypageScheduleConfig;
  mypageUnwrittenItems: MypagePressItem[];
  seenArticleUuids: string[];
  articles: ArticleRecord[];
  pressDrafts: PressDraftRecord[];
  logs: ExecutionLog[];
  migrations?: {
    youthfulVoiceV2?: boolean;
  };
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const MEDIA_DIR = path.join(DATA_DIR, 'media');
const STATE_FILE = path.join(DATA_DIR, 'automation-state.json');

function ensureDirs(): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(MEDIA_DIR)) fs.mkdirSync(MEDIA_DIR, { recursive: true });
}

export function computeNextRunAtKst(runTimeKst: string, lastRunDateKst?: string): string {
  const cleanTime = /^\d{2}:\d{2}$/.test(runTimeKst) ? runTimeKst : '21:00';
  const [targetH, targetM] = cleanTime.split(':').map((v) => parseInt(v, 10));
  const now = new Date();
  const kstDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const kstTimeParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Seoul',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
    .format(now)
    .split(':');
  const curH = parseInt(kstTimeParts[0] || '0', 10);
  const curM = parseInt(kstTimeParts[1] || '0', 10);

  const alreadyRanToday = lastRunDateKst === kstDate;
  const passedToday = curH > targetH || (curH === targetH && curM > targetM);
  const label = alreadyRanToday || passedToday ? '내일' : '오늘';
  return `${label} ${cleanTime} (KST)`;
}

const defaultState = (): PersistedState => ({
  settings: {
    pollingEnabled: true,
    pollIntervalSec: 60,
    autoRunOnNewArticle: true,
  },
  naver: {
    connected: false,
    clubId: '',
    menuId: '',
    autoPublish: true,
    titlePrefix: '[창업보국 뉴스]',
    includeOriginalLink: true,
  },
  youtube: {
    connected: false,
    privacyStatus: 'unlisted',
    categoryId: '25',
    autoPublish: false,
    voiceName: 'Zephyr',
    videoFormat: '16:9',
  },
  mypageAccount: {
    connected: false,
    email: '',
  },
  mypageSchedule: {
    enabled: false,
    runTimeKst: '21:00',
    relevanceFilter: 'related',
    maxPerRun: 5,
    submitMode: 'draft',
    defaultCategory: '정책',
    defaultAuthor: '창업보국 편집부',
    defaultTargetCompanyType: '스타트업·중소기업',
    autoSendToPipeline: false,
    isRunning: false,
    lastRunStatus: 'idle',
    processedSourceSeqs: [],
  },
  mypageUnwrittenItems: [],
  seenArticleUuids: [],
  articles: [],
  pressDrafts: [],
  logs: [],
  migrations: {
    youthfulVoiceV2: true,
  },
});

class StateStore {
  private state: PersistedState;

  constructor() {
    ensureDirs();
    this.state = this.load();
  }

  private load(): PersistedState {
    try {
      if (fs.existsSync(STATE_FILE)) {
        const raw = fs.readFileSync(STATE_FILE, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<PersistedState>;
        const base = defaultState();
        const staleNaver = new Set(['queued', 'publishing']);
        const staleYoutube = new Set(['queued', 'scripting', 'tts', 'rendering', 'uploading']);
        const articles = (Array.isArray(parsed.articles) ? parsed.articles : []).map((a) => ({
          ...a,
          naverStatus: staleNaver.has(a.naverStatus) ? 'idle' : a.naverStatus,
          youtubeStatus: staleYoutube.has(a.youtubeStatus) ? 'idle' : a.youtubeStatus,
        }));
        const youtube = { ...base.youtube, ...(parsed.youtube ?? {}) };
        let needsMigrationSave = false;
        const migrations = { ...(parsed.migrations ?? {}) };
        if (!migrations.youthfulVoiceV2) {
          if (youtube.voiceName === 'Kore') {
            youtube.voiceName = 'Zephyr';
          }
          migrations.youthfulVoiceV2 = true;
          needsMigrationSave = true;
        }
        const loaded: PersistedState = {
          settings: { ...base.settings, ...(parsed.settings ?? {}) },
          naver: { ...base.naver, ...(parsed.naver ?? {}) },
          youtube,
          mypageAccount: { ...base.mypageAccount, ...(parsed.mypageAccount ?? {}) },
          mypageSchedule: {
            ...base.mypageSchedule,
            ...(parsed.mypageSchedule ?? {}),
            isRunning: false,
            processedSourceSeqs: Array.isArray(parsed.mypageSchedule?.processedSourceSeqs)
              ? parsed.mypageSchedule.processedSourceSeqs
              : [],
          },
          mypageUnwrittenItems: Array.isArray(parsed.mypageUnwrittenItems)
            ? parsed.mypageUnwrittenItems
            : [],
          seenArticleUuids: Array.isArray(parsed.seenArticleUuids) ? parsed.seenArticleUuids : [],
          articles,
          pressDrafts: Array.isArray(parsed.pressDrafts) ? parsed.pressDrafts : [],
          logs: Array.isArray(parsed.logs) ? parsed.logs : [],
          migrations,
        };
        if (needsMigrationSave) {
          fs.writeFileSync(STATE_FILE, JSON.stringify(loaded, null, 2), 'utf-8');
        }
        return loaded;
      }
    } catch (err) {
      console.error('Failed to load automation-state.json, initializing fresh state:', err);
    }
    return defaultState();
  }

  save(): void {
    ensureDirs();
    fs.writeFileSync(STATE_FILE, JSON.stringify(this.state, null, 2), 'utf-8');
  }

  getState(): PersistedState {
    return this.state;
  }

  getMediaDir(uuid: string): string {
    const dir = path.join(MEDIA_DIR, uuid);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  getMediaRoot(): string {
    ensureDirs();
    return MEDIA_DIR;
  }

  getArticle(uuid: string): ArticleRecord | undefined {
    return this.state.articles.find((a) => a.uuid === uuid);
  }

  upsertArticle(article: ArticleRecord): void {
    const idx = this.state.articles.findIndex((a) => a.uuid === article.uuid);
    if (idx >= 0) {
      this.state.articles[idx] = article;
    } else {
      this.state.articles.unshift(article);
    }
    if (!this.state.seenArticleUuids.includes(article.uuid)) {
      this.state.seenArticleUuids.push(article.uuid);
    }
    // Keep up to 100 most recent articles ordered by seq desc
    this.state.articles.sort((a, b) => b.seq - a.seq);
    if (this.state.articles.length > 100) {
      this.state.articles = this.state.articles.slice(0, 100);
    }
    this.save();
  }

  updateArticle(uuid: string, patch: Partial<ArticleRecord>): ArticleRecord | undefined {
    const existing = this.getArticle(uuid);
    if (!existing) return undefined;
    const updated: ArticleRecord = { ...existing, ...patch };
    const idx = this.state.articles.findIndex((a) => a.uuid === uuid);
    if (idx >= 0) {
      this.state.articles[idx] = updated;
    }
    this.save();
    return updated;
  }

  addLog(entry: Omit<ExecutionLog, 'id' | 'timestamp'>): ExecutionLog {
    const log: ExecutionLog = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: new Date().toISOString(),
      ...entry,
    };
    this.state.logs.unshift(log);
    if (this.state.logs.length > 250) {
      this.state.logs = this.state.logs.slice(0, 250);
    }
    this.save();
    return log;
  }

  getPressDraft(id: string): PressDraftRecord | undefined {
    return this.state.pressDrafts.find((d) => d.id === id);
  }

  upsertPressDraft(draft: PressDraftRecord): void {
    const idx = this.state.pressDrafts.findIndex((d) => d.id === draft.id);
    if (idx >= 0) {
      this.state.pressDrafts[idx] = draft;
    } else {
      this.state.pressDrafts.unshift(draft);
    }
    if (this.state.pressDrafts.length > 60) {
      this.state.pressDrafts = this.state.pressDrafts.slice(0, 60);
    }
    this.save();
  }

  deletePressDraft(id: string): void {
    this.state.pressDrafts = this.state.pressDrafts.filter((d) => d.id !== id);
    this.save();
    const mediaDir = path.join(MEDIA_DIR, `press-${path.basename(id)}`);
    if (fs.existsSync(mediaDir)) {
      try {
        fs.rmSync(mediaDir, { recursive: true, force: true });
      } catch {
        // ignore cleanup failure
      }
    }
  }

  getPublicState(resolvedAppUrl: string): PublicAppState {
    const { accessToken: nToken, refreshToken: _nRefresh, ...naverRest } = this.state.naver;
    const { accessToken: yToken, refreshToken: _yRefresh, ...youtubeRest } = this.state.youtube;
    const {
      password: mypagePassword,
      accessToken: mypageToken,
      cookies: _mypageCookies,
      ...mypageRest
    } = this.state.mypageAccount;

    const cleanBaseUrl = resolvedAppUrl.replace(/\/$/, '');

    return {
      settings: this.state.settings,
      naver: {
        ...naverRest,
        hasToken: Boolean(nToken),
      },
      youtube: {
        ...youtubeRest,
        hasToken: Boolean(yToken),
      },
      mypageAccount: {
        ...mypageRest,
        hasCredentials: Boolean(mypagePassword || mypageToken),
      },
      mypageSchedule: {
        ...this.state.mypageSchedule,
        nextRunAtKst: this.state.mypageSchedule.enabled
          ? computeNextRunAtKst(
              this.state.mypageSchedule.runTimeKst,
              this.state.mypageSchedule.lastRunDateKst,
            )
          : undefined,
      },
      mypageUnwrittenItems: this.state.mypageUnwrittenItems,
      oauthEnvStatus: {
        naverConfigured: Boolean(process.env.NAVER_CLIENT_ID && process.env.NAVER_CLIENT_SECRET),
        youtubeConfigured: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
        openaiConfigured: Boolean(process.env.OPENAI_API_KEY),
        appUrl: cleanBaseUrl,
        naverCallbackUrl: `${cleanBaseUrl}/auth/naver/callback`,
        youtubeCallbackUrl: `${cleanBaseUrl}/auth/youtube/callback`,
      },
      articles: this.state.articles,
      pressDrafts: this.state.pressDrafts,
      logs: this.state.logs,
    };
  }
}

export const store = new StateStore();
