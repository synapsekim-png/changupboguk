export type NaverPublishStatus = 'idle' | 'queued' | 'publishing' | 'published' | 'failed';
export type YoutubePublishStatus =
  | 'idle'
  | 'queued'
  | 'scripting'
  | 'tts'
  | 'rendering'
  | 'uploading'
  | 'published'
  | 'failed';

export type VideoFormat = '16:9' | '9:16';
export type YoutubePrivacy = 'public' | 'unlisted' | 'private';
export type TtsVoiceName = 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';

export interface VideoSlide {
  index: number;
  kicker: string;
  headline: string;
  bulletPoints: string[];
  narrationSegment: string;
  accentStat?: string;
  visualQuery?: string;
}

export interface GeneratedDistributionAssets {
  cafeTitle: string;
  cafeHtmlBody: string;
  youtubeTitle: string;
  youtubeDescription: string;
  youtubeTags: string[];
  narrationScript: string;
  slides: VideoSlide[];
  generatedAt: string;
}

export interface ArticleRecord {
  uuid: string;
  seq: number;
  slug: string;
  title: string;
  summary: string;
  category: string;
  author: string;
  date: string;
  url: string;
  imageUrl: string;
  localCoverPath?: string;
  tags: string[];
  bodyParagraphs: string[];
  bodyHtml: string;
  sourceCafePostedTime?: string;

  detectedAt: string;
  assets?: GeneratedDistributionAssets;

  naverStatus: NaverPublishStatus;
  naverArticleId?: string;
  naverPostUrl?: string;
  naverError?: string;
  naverPublishedAt?: string;

  youtubeStatus: YoutubePublishStatus;
  youtubeVideoId?: string;
  youtubeUrl?: string;
  youtubeError?: string;
  youtubePublishedAt?: string;
  localAudioUrl?: string;
  localVideoUrl?: string;
  localThumbnailUrl?: string;
  videoDurationSec?: number;
  scenePhotoUrls?: string[];
  videoRenderCount?: number;
}

export interface NaverConfig {
  connected: boolean;
  nickname?: string;
  email?: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  clubId: string;
  menuId: string;
  autoPublish: boolean;
  titlePrefix: string;
  includeOriginalLink: boolean;
}

export interface YoutubeConfig {
  connected: boolean;
  channelId?: string;
  channelTitle?: string;
  channelThumbnail?: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  privacyStatus: YoutubePrivacy;
  categoryId: string;
  autoPublish: boolean;
  voiceName: TtsVoiceName;
  videoFormat: VideoFormat;
}

export interface AutomationSettings {
  pollingEnabled: boolean;
  pollIntervalSec: number;
  lastPolledAt?: string;
  lastPollCount?: number;
  lastPollError?: string;
  autoRunOnNewArticle: boolean;
}

export interface ExecutionLog {
  id: string;
  timestamp: string;
  articleUuid?: string;
  articleTitle?: string;
  channel: 'crawler' | 'gemini' | 'naver' | 'youtube' | 'system';
  level: 'info' | 'success' | 'warning' | 'error';
  message: string;
}

export type PressTitleType = 'A' | 'B' | 'C' | 'D';

export interface PressTitleCandidate {
  type: PressTitleType;
  typeLabel: string;
  title: string;
}

export interface PressTipItem {
  title: string;
  detail: string;
}

export interface EditorFactCheckFinding {
  category: string;
  status: 'verified' | 'exaggerated' | 'corrected' | 'removed' | 'added';
  originalFact: string;
  draftStatement: string;
  correctionNote: string;
}

export interface EditorFactCheckReport {
  checkedAt: string;
  verdict: 'matched' | 'minor_mismatch' | 'major_mismatch';
  matchScore: number;
  editorSummary: string;
  findings: EditorFactCheckFinding[];
  exaggerationsCount?: number;
  falsehoodsCount?: number;
  correctionsCount?: number;
  originalDraftId?: string;
  originalDraftTitle?: string;
  comparisonMode: 'stored-source' | 'override-source';
}

export interface PressDraftRecord {
  id: string;
  createdAt: string;
  updatedAt: string;
  category: string;
  author: string;
  targetCompanyType: string;
  sourcePressText: string;
  pdfFileNames: string[];

  sourceSeq?: number;
  sourceOrgName?: string;
  sourceLicense?: string;
  mypageSlug?: string;
  mypageStatus?: 'none' | 'draft' | 'published' | 'failed';
  mypageError?: string;
  generatedBySchedule?: boolean;

  isRevisedDraft?: boolean;
  revisedFromDraftId?: string;
  editorFactCheck?: EditorFactCheckReport;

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

  bodyHtml: string;
  nonCopyableSourceNote: string;

  photoPrompt: string;
  photoSearchQueries?: string[];
  photoSourceUrl?: string;
  chatgptKoPrompt?: string;
  imageCredit: string;
  photoUrl?: string;
  photoEngine?:
    | 'openai'
    | 'openverse'
    | 'wikimedia'
    | 'photorealistic-library'
    | 'chatgpt-upload'
    | 'editorial-canvas';
  exportedToPipelineUuid?: string;
}

export interface MypageAccountConfig {
  connected: boolean;
  email: string;
  password?: string;
  accessToken?: string;
  cookies?: string;
  accountName?: string;
  role?: string;
  isStaff?: boolean;
  lastLoginAt?: string;
  lastLoginError?: string;
}

export interface MypagePressItem {
  seq: number;
  title: string;
  sourceName: string;
  sourceKey: string;
  publishedDate: string;
  linkUrl: string;
  summary: string;
  relevance: string;
  crawlStatus?: string;
  license?: string;
  publishedSlug: string;
  doneMark: boolean;
  attachmentsCount: number;
}

export type MypageSubmitMode = 'draft' | 'publish' | 'local-only';

export interface MypageScheduleConfig {
  enabled: boolean;
  runTimeKst: string;
  relevanceFilter: 'related' | 'all';
  maxPerRun: number;
  submitMode: MypageSubmitMode;
  defaultCategory: string;
  defaultAuthor: string;
  defaultTargetCompanyType: string;
  autoSendToPipeline: boolean;
  isRunning: boolean;
  lastRunAt?: string;
  lastRunDateKst?: string;
  lastRunStatus?: 'idle' | 'running' | 'success' | 'partial' | 'failed';
  lastRunMessage?: string;
  lastGeneratedCount?: number;
  lastSubmittedCount?: number;
  nextRunAtKst?: string;
  lastUnwrittenScanAt?: string;
  lastScanTotalChecked?: number;
  lastScanExcludedWritten?: number;
  lastScanExcludedUnrelated?: number;
  lastScanExcludedUndecided?: number;
  lastScanExcludedOld?: number;
  lastScanExcludedRestricted?: number;
  processedSourceSeqs: number[];
}

export interface PublicAppState {
  settings: AutomationSettings;
  naver: Omit<NaverConfig, 'accessToken' | 'refreshToken'> & { hasToken: boolean };
  youtube: Omit<YoutubeConfig, 'accessToken' | 'refreshToken'> & { hasToken: boolean };
  mypageAccount: Omit<MypageAccountConfig, 'password' | 'accessToken' | 'cookies'> & {
    hasCredentials: boolean;
  };
  mypageSchedule: MypageScheduleConfig;
  mypageUnwrittenItems: MypagePressItem[];
  oauthEnvStatus: {
    naverConfigured: boolean;
    youtubeConfigured: boolean;
    openaiConfigured: boolean;
    appUrl: string;
    naverCallbackUrl: string;
    youtubeCallbackUrl: string;
  };
  articles: ArticleRecord[];
  pressDrafts: PressDraftRecord[];
  logs: ExecutionLog[];
}
