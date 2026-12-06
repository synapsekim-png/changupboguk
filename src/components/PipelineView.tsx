import { useMemo, useState } from 'react';
import {
  ExternalLink,
  Film,
  Loader2,
  Play,
  Search,
  Send,
  Video,
} from 'lucide-react';
import type { ArticleRecord, PublicAppState } from '../../shared/types';
import { ArticleCover } from './ArticleCover';
import { NaverStatusIndicator, YoutubeStatusIndicator } from './StatusBadge';

type FilterTab = 'all' | 'pending' | 'published' | 'failed';

function getKstRecentCutoff(daysAgo = 3): string {
  const kstToday = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const [y, m, d] = kstToday.split('-').map((v) => parseInt(v, 10));
  const utcMidnight = Date.UTC(y, m - 1, d);
  return new Date(utcMidnight - Math.max(0, daysAgo) * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function isWithinRecentDaysKst(dateStr?: string, fallbackIso?: string, daysAgo = 3): boolean {
  const raw = String(dateStr || fallbackIso || '')
    .trim()
    .replace(/\./g, '-')
    .slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  return raw >= getKstRecentCutoff(daysAgo);
}

interface PipelineViewProps {
  state: PublicAppState;
  selectedUuid: string | null;
  onSelectArticle: (uuid: string) => void;
  onRunPipeline: (uuid: string, mode: 'all' | 'prepare' | 'naver' | 'youtube') => Promise<void>;
  onChangeYoutubeAutoPublish: (autoPublish: boolean) => Promise<void>;
  onOpenStudio: (uuid: string) => void;
  busyUuid: string | null;
}

export function PipelineView({
  state,
  selectedUuid,
  onSelectArticle,
  onRunPipeline,
  onChangeYoutubeAutoPublish,
  onOpenStudio,
  busyUuid,
}: PipelineViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [savingYtMode, setSavingYtMode] = useState(false);

  const youtubeIsAuto = Boolean(state.youtube.autoPublish);

  const handleYoutubeModeSelect = async (autoPublish: boolean) => {
    if (savingYtMode || youtubeIsAuto === autoPublish) return;
    setSavingYtMode(true);
    try {
      await onChangeYoutubeAutoPublish(autoPublish);
    } finally {
      setSavingYtMode(false);
    }
  };

  const recentCutoffDate = getKstRecentCutoff(3);

  const recentArticles = useMemo(
    () => state.articles.filter((article) => isWithinRecentDaysKst(article.date, article.detectedAt, 3)),
    [state.articles],
  );

  const filteredArticles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return recentArticles.filter((article) => {
      const matchesSearch =
        !q ||
        article.title.toLowerCase().includes(q) ||
        article.category.toLowerCase().includes(q) ||
        article.author.toLowerCase().includes(q);
      if (!matchesSearch) return false;

      if (filterTab === 'published') {
        return article.naverStatus === 'published' || article.youtubeStatus === 'published';
      }
      if (filterTab === 'failed') {
        return article.naverStatus === 'failed' || article.youtubeStatus === 'failed';
      }
      if (filterTab === 'pending') {
        return article.naverStatus === 'idle' && article.youtubeStatus === 'idle';
      }
      return true;
    });
  }, [recentArticles, searchQuery, filterTab]);

  const selectedArticle: ArticleRecord | undefined =
    recentArticles.find((a) => a.uuid === selectedUuid) ?? filteredArticles[0];

  const stats = useMemo(() => {
    const total = state.articles.length;
    const naverDone = state.articles.filter((a) => a.naverStatus === 'published').length;
    const youtubeDone = state.articles.filter((a) => a.youtubeStatus === 'published').length;
    const videoReady = state.articles.filter((a) => Boolean(a.localVideoUrl)).length;
    return { total, naverDone, youtubeDone, videoReady };
  }, [state.articles]);

  return (
    <div className="space-y-6">
      {/* 4-column summary strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">감지된 창업보국 기사</div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 font-mono tabular-nums">{stats.total}</span>
            <span className="text-xs text-slate-500">건</span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">네이버 카페 배포</div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 font-mono tabular-nums">{stats.naverDone}</span>
            <span className="text-xs text-slate-500">
              건 · {state.naver.connected ? '계정 연결됨' : '연동 대기'}
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-medium text-slate-500">유튜브 영상 변환 / 배포</div>
            <div
              role="group"
              aria-label="유튜브 실행 방식 선택"
              className="inline-flex items-center p-0.5 bg-slate-100 border border-slate-200 rounded-md shrink-0"
            >
              <button
                type="button"
                disabled={savingYtMode}
                onClick={() => void handleYoutubeModeSelect(true)}
                className={`px-2 py-0.5 text-[11px] font-semibold rounded transition-colors cursor-pointer ${
                  youtubeIsAuto
                    ? 'bg-[#1C407D] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                자동
              </button>
              <button
                type="button"
                disabled={savingYtMode}
                onClick={() => void handleYoutubeModeSelect(false)}
                className={`px-2 py-0.5 text-[11px] font-semibold rounded transition-colors cursor-pointer ${
                  !youtubeIsAuto
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                수동
              </button>
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 font-mono tabular-nums">{stats.youtubeDone}</span>
            <span className="text-xs text-slate-500">
              업로드 · <span className="font-mono tabular-nums">{stats.videoReady}</span>건 MP4 ·{' '}
              <span className="font-semibold text-slate-700">
                {youtubeIsAuto ? '자동' : '수동'}
              </span>
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">실시간 감시 주기</div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
              {state.settings.pollingEnabled ? `${state.settings.pollIntervalSec}s` : '수동'}
            </span>
            <span className="text-xs text-slate-500 truncate">
              {state.settings.lastPolledAt
                ? `최근 ${new Date(state.settings.lastPolledAt).toLocaleTimeString('ko-KR', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}`
                : '동기화 전'}
            </span>
          </div>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
          {(
            [
              { id: 'all', label: '전체 기사' },
              { id: 'pending', label: '배포 대기' },
              { id: 'published', label: '배포 완료' },
              { id: 'failed', label: '오류 확인' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterTab(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filterTab === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="기사 제목, 카테고리, 기자 검색..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1C407D]/20 focus:border-[#1C407D]"
          />
        </div>
      </div>

      {/* Main Split Workspace: Article Table (Left) + Execution Inspector (Right) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: High-density Article Pipeline List */}
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              창업보국 실시간 기사 목록{' '}
              <span className="text-xs font-normal text-slate-500">
                (최근 3일 이내 · {recentCutoffDate}~)
              </span>
            </h2>
            <div className="flex items-center gap-2 shrink-0">
              {!youtubeIsAuto && (
                <span className="text-[11px] font-medium text-slate-500">
                  영상 자동생성 꺼짐
                </span>
              )}
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                {filteredArticles.length}건 표시
              </span>
            </div>
          </div>

          {filteredArticles.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-medium text-slate-700">최근 3일 이내 표시할 기사가 없습니다.</p>
              <p className="mt-1 text-xs text-slate-500">
                검색 조건을 변경하거나 상단의 ‘새 기사 동기화’ 버튼을 눌러 최신 기사를 불러오세요.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredArticles.map((article) => {
                const isSelected = selectedArticle?.uuid === article.uuid;
                const isBusy = busyUuid === article.uuid;
                return (
                  <div
                    key={article.uuid}
                    onClick={() => onSelectArticle(article.uuid)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectArticle(article.uuid);
                      }
                    }}
                    className={`p-4 transition-colors cursor-pointer flex items-start gap-4 ${
                      isSelected ? 'bg-slate-50' : 'hover:bg-slate-50/70'
                    }`}
                  >
                    <ArticleCover
                      src={article.imageUrl}
                      alt={article.title}
                      className="w-20 h-14 rounded-lg shrink-0 border border-slate-200"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <span className="font-mono tabular-nums text-slate-600">#{article.seq}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-[#1C407D]">{article.category}</span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{article.author}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums shrink-0">{article.date}</span>
                      </div>

                      <h3 className="mt-1 text-sm font-semibold text-slate-900 line-clamp-2 leading-snug">
                        {article.title}
                      </h3>

                      <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-1">
                        <div className="flex items-center gap-1.5 text-xs text-slate-500">
                          <span>네이버 카페:</span>
                          <NaverStatusIndicator status={article.naverStatus} />
                        </div>
                        <div className="flex items-center gap-1.5 text-xs text-slate-500">
                          <span>유튜브:</span>
                          <YoutubeStatusIndicator
                            status={article.youtubeStatus}
                            hasLocalVideo={Boolean(article.localVideoUrl)}
                            manualMode={!youtubeIsAuto}
                          />
                        </div>
                        {isBusy && (
                          <span className="text-xs font-medium text-[#1C407D]">파이프라인 처리 중...</span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Selected Article Execution & Preview Inspector */}
        <div className="xl:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden xl:sticky xl:top-6">
          {!selectedArticle ? (
            <div className="p-8 text-center text-sm text-slate-500">
              좌측 목록에서 기사를 선택하면 자동화 배포 제어 및 상세 정보를 확인할 수 있습니다.
            </div>
          ) : (
            <div>
              <div className="relative h-48 w-full overflow-hidden border-b border-slate-200">
                <ArticleCover
                  src={selectedArticle.imageUrl}
                  alt={selectedArticle.title}
                  className="w-full h-full"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/35 to-transparent" />
                <div className="absolute bottom-4 left-4 right-4 text-white">
                  <div className="text-xs text-slate-200 flex items-center gap-2">
                    <span>{selectedArticle.category}</span>
                    <span aria-hidden="true">·</span>
                    <span>{selectedArticle.author}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{selectedArticle.date}</span>
                  </div>
                  <h3 className="mt-1 text-base font-bold leading-snug line-clamp-2">
                    {selectedArticle.title}
                  </h3>
                </div>
              </div>

              <div className="p-5 space-y-5">
                {/* Summary */}
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700">기사 핵심 요약</span>
                    <a
                      href={selectedArticle.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#1C407D] hover:underline whitespace-nowrap"
                    >
                      원문 보기
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  <p className="mt-1.5 text-sm text-slate-600 leading-relaxed line-clamp-4">
                    {selectedArticle.summary || selectedArticle.bodyParagraphs?.[0] || ''}
                  </p>
                </div>

                <div className="border-t border-slate-100 pt-4 space-y-3">
                  <div className="text-xs font-semibold text-slate-700">배포 실행 제어</div>

                  {/* Primary Action: Respects YouTube Auto/Manual mode */}
                  <button
                    type="button"
                    disabled={busyUuid === selectedArticle.uuid}
                    onClick={() => onRunPipeline(selectedArticle.uuid, youtubeIsAuto ? 'all' : 'naver')}
                    className="w-full py-2.5 px-4 bg-[#1C407D] hover:bg-[#153263] disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {busyUuid === selectedArticle.uuid ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Play className="w-4 h-4" />
                    )}
                    {youtubeIsAuto
                      ? '네이버 카페 + 유튜브 영상 동시 변환·배포 실행'
                      : '네이버 카페 배포 실행 (유튜브 수동 모드)'}
                  </button>

                  {/* Secondary Split Actions */}
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      disabled={busyUuid === selectedArticle.uuid}
                      onClick={() => onRunPipeline(selectedArticle.uuid, 'prepare')}
                      title="자연스러운 손동작과 카메라 모션이 적용된 앳된 여성 AI 앵커의 9시 뉴스 방송 영상을 생성합니다."
                      className="py-2 px-2.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 text-slate-800 text-xs font-medium rounded-lg transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Film className="w-3.5 h-3.5 shrink-0" />
                      9시 뉴스 영상
                    </button>

                    <button
                      type="button"
                      disabled={busyUuid === selectedArticle.uuid}
                      onClick={() => onRunPipeline(selectedArticle.uuid, 'naver')}
                      className="py-2 px-2.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 text-slate-800 text-xs font-medium rounded-lg transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5 shrink-0" />
                      카페만 배포
                    </button>

                    <button
                      type="button"
                      disabled={busyUuid === selectedArticle.uuid}
                      onClick={() => onRunPipeline(selectedArticle.uuid, 'youtube')}
                      className="py-2 px-2.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 text-slate-800 text-xs font-medium rounded-lg transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Video className="w-3.5 h-3.5 shrink-0" />
                      유튜브만 배포
                    </button>
                  </div>
                </div>

                {/* Channel Delivery Status */}
                <div className="border-t border-slate-100 pt-4 space-y-3">
                  <div className="text-xs font-semibold text-slate-700">채널별 처리 현황</div>

                  {/* Naver Cafe status block */}
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-800">네이버 카페</span>
                      <NaverStatusIndicator status={selectedArticle.naverStatus} />
                    </div>
                    {selectedArticle.naverPostUrl && (
                      <a
                        href={selectedArticle.naverPostUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-[#1C407D] hover:underline break-all"
                      >
                        {selectedArticle.naverPostUrl}
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                    )}
                    {selectedArticle.naverError && (
                      <p className="text-xs text-red-700 leading-snug">{selectedArticle.naverError}</p>
                    )}
                  </div>

                  {/* YouTube status block */}
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-800">유튜브 뉴스 영상</span>
                      <div className="flex items-center gap-2">
                        <div
                          role="group"
                          aria-label="유튜브 자동 수동 전환"
                          className="inline-flex items-center p-0.5 bg-white border border-slate-200 rounded-md"
                        >
                          <button
                            type="button"
                            disabled={savingYtMode}
                            onClick={() => void handleYoutubeModeSelect(true)}
                            className={`px-2 py-0.5 text-[11px] font-semibold rounded transition-colors cursor-pointer ${
                              youtubeIsAuto
                                ? 'bg-[#1C407D] text-white'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            자동
                          </button>
                          <button
                            type="button"
                            disabled={savingYtMode}
                            onClick={() => void handleYoutubeModeSelect(false)}
                            className={`px-2 py-0.5 text-[11px] font-semibold rounded transition-colors cursor-pointer ${
                              !youtubeIsAuto
                                ? 'bg-slate-800 text-white'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            수동
                          </button>
                        </div>
                        <YoutubeStatusIndicator
                          status={selectedArticle.youtubeStatus}
                          hasLocalVideo={Boolean(selectedArticle.localVideoUrl)}
                          manualMode={!youtubeIsAuto}
                        />
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      {youtubeIsAuto
                        ? '자동 모드: 신규 기사 감지 시 AI 영상 생성 후 유튜브에 자동 업로드됩니다.'
                        : '수동 모드: 자동 실행하지 않으며 위 버튼 클릭 시에만 영상을 생성·업로드합니다.'}
                    </p>
                    {selectedArticle.youtubeUrl && (
                      <a
                        href={selectedArticle.youtubeUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-[#1C407D] hover:underline break-all"
                      >
                        {selectedArticle.youtubeUrl}
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                    )}
                    {selectedArticle.youtubeError && (
                      <p className="text-xs text-red-700 leading-snug">{selectedArticle.youtubeError}</p>
                    )}
                    {(selectedArticle.localVideoUrl || selectedArticle.assets) && (
                      <button
                        type="button"
                        onClick={() => onOpenStudio(selectedArticle.uuid)}
                        className="w-full mt-1 py-2 px-3 bg-white border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-800 rounded-md transition-colors cursor-pointer"
                      >
                        영상 스튜디오에서 MP4 미리보기 · 대본 편집
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
