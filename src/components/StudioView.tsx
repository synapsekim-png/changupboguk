import { useEffect, useState } from 'react';
import {
  Check,
  Download,
  ExternalLink,
  Film,
  Loader2,
  RefreshCw,
  Save,
  Send,
  Volume2,
} from 'lucide-react';
import type { ArticleRecord, GeneratedDistributionAssets } from '../../shared/types';
import { ArticleCover } from './ArticleCover';

interface StudioViewProps {
  articles: ArticleRecord[];
  selectedUuid: string | null;
  onSelectArticle: (uuid: string) => void;
  onSaveAssets: (uuid: string, assets: Partial<GeneratedDistributionAssets>) => Promise<void>;
  onRebuildVideo: (uuid: string) => Promise<void>;
  onRunPipeline: (uuid: string, mode: 'all' | 'prepare' | 'naver' | 'youtube') => Promise<void>;
  youtubeAutoPublish: boolean;
  onChangeYoutubeAutoPublish: (autoPublish: boolean) => Promise<void>;
  busyUuid: string | null;
}

export function StudioView({
  articles,
  selectedUuid,
  onSelectArticle,
  onSaveAssets,
  onRebuildVideo,
  onRunPipeline,
  youtubeAutoPublish,
  onChangeYoutubeAutoPublish,
  busyUuid,
}: StudioViewProps) {
  const article = articles.find((a) => a.uuid === selectedUuid) ?? articles[0];
  const [savingYtMode, setSavingYtMode] = useState(false);

  const handleToggleYoutubeMode = async (nextAuto: boolean) => {
    if (savingYtMode || youtubeAutoPublish === nextAuto) return;
    setSavingYtMode(true);
    try {
      await onChangeYoutubeAutoPublish(nextAuto);
    } finally {
      setSavingYtMode(false);
    }
  };

  const [cafeTitle, setCafeTitle] = useState('');
  const [cafeHtmlBody, setCafeHtmlBody] = useState('');
  const [youtubeTitle, setYoutubeTitle] = useState('');
  const [youtubeDescription, setYoutubeDescription] = useState('');
  const [narrationScript, setNarrationScript] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);
  const [downloadingMp4, setDownloadingMp4] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  useEffect(() => {
    if (!article) return;
    setCafeTitle(article.assets?.cafeTitle ?? article.title);
    setCafeHtmlBody(article.assets?.cafeHtmlBody ?? `<p>${article.summary}</p>`);
    setYoutubeTitle(article.assets?.youtubeTitle ?? article.title);
    setYoutubeDescription(article.assets?.youtubeDescription ?? `${article.summary}\n\n원문: ${article.url}`);
    setNarrationScript(article.assets?.narrationScript ?? article.summary);
  }, [article?.uuid, article?.assets?.generatedAt]);

  if (!article) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
        <p className="text-sm font-medium text-slate-700">먼저 기사를 동기화해 주세요.</p>
      </div>
    );
  }

  const isBusy = busyUuid === article.uuid;

  const handleSave = async () => {
    await onSaveAssets(article.uuid, {
      cafeTitle,
      cafeHtmlBody,
      youtubeTitle,
      youtubeDescription,
      narrationScript,
    });
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2000);
  };

  const mp4FileName = `changupboguk-${article.seq}.mp4`;
  const mp4DownloadHref = article.localVideoUrl
    ? `${article.localVideoUrl}${article.localVideoUrl.includes('?') ? '&' : '?'}download=1&name=${encodeURIComponent(mp4FileName)}`
    : '';

  const handleDownloadVideo = async (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!mp4DownloadHref || downloadingMp4) return;
    e.preventDefault();
    setDownloadError(null);
    setDownloadingMp4(true);
    try {
      const resp = await fetch(mp4DownloadHref, { cache: 'no-store' });
      if (!resp.ok) {
        throw new Error(`영상 다운로드 실패 (HTTP ${resp.status})`);
      }
      const ctype = resp.headers.get('content-type') || '';
      if (!ctype.includes('video/mp4') && !ctype.includes('application/octet-stream')) {
        throw new Error('올바른 MP4 영상 데이터가 반환되지 않았습니다. 다시 렌더링 후 시도해 주세요.');
      }
      const blob = await resp.blob();
      if (blob.size < 1000) {
        throw new Error('다운로드된 영상 파일이 비어 있습니다. 다시 렌더링 후 시도해 주세요.');
      }
      const url = URL.createObjectURL(blob);
      const tempLink = document.createElement('a');
      tempLink.href = url;
      tempLink.download = mp4FileName;
      document.body.appendChild(tempLink);
      tempLink.click();
      tempLink.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'MP4 다운로드 중 오류가 발생했습니다.');
    } finally {
      setDownloadingMp4(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Article Selector Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex-1 min-w-0">
          <label htmlFor="studio-article-select" className="block text-xs font-semibold text-slate-600 mb-1">
            스튜디오 대상 기사 선택
          </label>
          <select
            id="studio-article-select"
            value={article.uuid}
            onChange={(e) => onSelectArticle(e.target.value)}
            className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1C407D]/20"
          >
            {articles.map((a) => (
              <option key={a.uuid} value={a.uuid}>
                #{a.seq} [{a.category}] {a.title}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-2 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg">
            <span className="text-xs font-medium text-slate-600">유튜브</span>
            <div
              role="group"
              aria-label="스튜디오 유튜브 자동 수동 선택"
              className="inline-flex items-center p-0.5 bg-white border border-slate-200 rounded-md"
            >
              <button
                type="button"
                disabled={savingYtMode}
                onClick={() => void handleToggleYoutubeMode(true)}
                className={`px-2 py-0.5 text-xs font-semibold rounded transition-colors cursor-pointer ${
                  youtubeAutoPublish
                    ? 'bg-[#1C407D] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                자동
              </button>
              <button
                type="button"
                disabled={savingYtMode}
                onClick={() => void handleToggleYoutubeMode(false)}
                className={`px-2 py-0.5 text-xs font-semibold rounded transition-colors cursor-pointer ${
                  !youtubeAutoPublish
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                수동
              </button>
            </div>
          </div>
          {!article.assets && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onRunPipeline(article.uuid, 'prepare')}
              className="px-4 py-2 bg-[#1C407D] hover:bg-[#153263] disabled:opacity-60 text-white text-xs font-semibold rounded-lg flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              {isBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Film className="w-4 h-4" />}
              AI 원고 · TTS · MP4 영상 생성
            </button>
          )}
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onRebuildVideo(article.uuid)}
            className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 text-slate-800 text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            뉴스 방송 MP4 다시 렌더링
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onRunPipeline(article.uuid, 'all')}
            className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            카페·유튜브 동시 배포
          </button>
        </div>
      </div>

      {/* Main Studio Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Video Player, Audio Player, Thumbnail & Slides */}
        <div className="xl:col-span-6 space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">유튜브 뉴스 방송 영상 (MP4 · 1080p 고화질 · 4장 이상 보도사진)</h3>
              {article.localVideoUrl && (
                <a
                  href={mp4DownloadHref}
                  download={mp4FileName}
                  onClick={handleDownloadVideo}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1C407D] hover:underline"
                >
                  {downloadingMp4 ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                  {downloadingMp4 ? 'MP4 호환 변환·저장 중...' : 'MP4 다운로드'}
                </a>
              )}
            </div>

            {downloadError && (
              <div className="px-4 py-2 bg-red-50 border-b border-red-200 text-xs text-red-700 font-medium">
                {downloadError}
              </div>
            )}

            {article.localVideoUrl ? (
              <div className="bg-slate-950">
                <video
                  key={article.localVideoUrl + (article.assets?.generatedAt ?? '')}
                  controls
                  playsInline
                  poster={article.localThumbnailUrl || article.imageUrl}
                  className="w-full max-h-[420px] mx-auto"
                  src={article.localVideoUrl}
                />
              </div>
            ) : (
              <div className="p-10 text-center bg-slate-50">
                <Film className="w-8 h-8 text-slate-400 mx-auto" />
                <p className="mt-2 text-sm font-medium text-slate-700">아직 생성된 MP4 영상이 없습니다.</p>
                <p className="mt-1 text-xs text-slate-500">
                  상단의 ‘AI 원고 · TTS · MP4 영상 생성’ 버튼을 누르면 기사에 맞는 4장 이상의 고화질 보도사진과 뉴스룸 자막바·한국어 앵커 음성이 결합된 1080p 영상이 흔들림 없이 무료 제작됩니다.
                </p>
              </div>
            )}

            {/* Audio Narration Preview */}
            {article.localAudioUrl && (
              <div className="p-4 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <Volume2 className="w-4 h-4 text-[#1C407D]" />
                  <span>한국어 TTS 내레이션</span>
                  {article.videoDurationSec && (
                    <span className="font-mono tabular-nums text-slate-500">
                      ({article.videoDurationSec}초)
                    </span>
                  )}
                </div>
                <audio controls src={article.localAudioUrl} className="h-9 w-full sm:w-72" />
              </div>
            )}
          </div>

          {/* Thumbnail & Slide Deck Preview */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">유튜브 썸네일 및 장면 스토리보드</h3>
              {article.youtubeUrl && (
                <a
                  href={article.youtubeUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#1C407D] hover:underline"
                >
                  유튜브에서 보기
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>

            {article.localThumbnailUrl && (
              <div className="overflow-hidden rounded-lg border border-slate-200">
                <ArticleCover
                  src={article.localThumbnailUrl}
                  alt="YouTube Thumbnail"
                  className="w-full aspect-video"
                />
              </div>
            )}

            {article.assets?.slides && article.assets.slides.length > 0 ? (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {article.assets.slides.map((slide) => (
                  <div key={slide.index} className="p-3.5 flex items-start gap-3.5">
                    {article.localVideoUrl && (
                      <img
                        src={`/api/media/${article.uuid}/scene_${slide.index}.jpg?v=${article.videoRenderCount ?? 0}_${encodeURIComponent(article.localVideoUrl)}`}
                        alt={`장면 ${slide.index} 보도사진`}
                        onError={(e) => {
                          e.currentTarget.style.display = 'none';
                        }}
                        className="w-28 aspect-video rounded-md object-cover border border-slate-200 bg-slate-100 shrink-0 mt-0.5"
                      />
                    )}
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex items-center justify-between text-xs gap-2">
                        <span className="font-semibold text-[#1C407D]">
                          장면 {slide.index} · {slide.kicker}
                        </span>
                        {slide.accentStat && (
                          <span className="font-mono text-slate-600">{slide.accentStat}</span>
                        )}
                      </div>
                      <div className="text-sm font-semibold text-slate-900">{slide.headline}</div>
                      <ul className="text-xs text-slate-600 space-y-0.5 list-disc pl-4">
                        {slide.bulletPoints.map((bp, i) => (
                          <li key={i}>{bp}</li>
                        ))}
                      </ul>
                      <p className="text-xs text-slate-500 pt-1">내레이션: {slide.narrationSegment}</p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500">AI 생성 후 4개 장면 스토리보드가 이곳에 표시됩니다.</p>
            )}
          </div>
        </div>

        {/* Right: Editable Cafe Copy & YouTube Script */}
        <div className="xl:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">배포 원고 및 영상 대본 편집</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                수정 후 저장하면 다음 배포 또는 재렌더링 시 즉시 반영됩니다.
              </p>
            </div>
            <button
              type="button"
              onClick={handleSave}
              className="px-3.5 py-2 bg-[#1C407D] hover:bg-[#153263] text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              {savedNotice ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
              {savedNotice ? '저장 완료' : '변경사항 저장'}
            </button>
          </div>

          {/* Naver Cafe Section */}
          <div className="space-y-3">
            <h4 className="text-xs font-semibold text-slate-800">네이버 카페 게시글 원고</h4>
            <div>
              <label className="block text-xs text-slate-500 mb-1">카페 게시글 제목</label>
              <input
                type="text"
                value={cafeTitle}
                onChange={(e) => setCafeTitle(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1C407D]/20"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">카페 본문 (HTML)</label>
              <textarea
                rows={7}
                value={cafeHtmlBody}
                onChange={(e) => setCafeHtmlBody(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1C407D]/20 leading-relaxed"
              />
            </div>
          </div>

          <div className="border-t border-slate-100 pt-4 space-y-3">
            <h4 className="text-xs font-semibold text-slate-800">유튜브 영상 메타데이터 및 대본</h4>
            <div>
              <label className="block text-xs text-slate-500 mb-1">유튜브 영상 제목</label>
              <input
                type="text"
                value={youtubeTitle}
                onChange={(e) => setYoutubeTitle(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1C407D]/20"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">한국어 뉴스 앵커 내레이션 대본 (TTS 입력)</label>
              <textarea
                rows={5}
                value={narrationScript}
                onChange={(e) => setNarrationScript(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1C407D]/20 leading-relaxed"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">유튜브 영상 설명란</label>
              <textarea
                rows={4}
                value={youtubeDescription}
                onChange={(e) => setYoutubeDescription(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1C407D]/20 leading-relaxed"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
