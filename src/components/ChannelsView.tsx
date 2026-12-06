import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Link2,
  Save,
  Unlink,
} from 'lucide-react';
import type {
  PublicAppState,
  TtsVoiceName,
  VideoFormat,
  YoutubePrivacy,
} from '../../shared/types';

interface ChannelsViewProps {
  state: PublicAppState;
  onSaveSettings: (payload: {
    settings?: Partial<PublicAppState['settings']>;
    naver?: Record<string, unknown>;
    youtube?: Record<string, unknown>;
  }) => Promise<void>;
  onConnectOAuth: (provider: 'naver' | 'youtube') => Promise<void>;
  onDisconnectOAuth: (provider: 'naver' | 'youtube') => Promise<void>;
}

export function ChannelsView({
  state,
  onSaveSettings,
  onConnectOAuth,
  onDisconnectOAuth,
}: ChannelsViewProps) {
  const [pollingEnabled, setPollingEnabled] = useState(state.settings.pollingEnabled);
  const [pollIntervalSec, setPollIntervalSec] = useState(state.settings.pollIntervalSec);
  const [autoRunOnNewArticle, setAutoRunOnNewArticle] = useState(state.settings.autoRunOnNewArticle);

  const [clubId, setClubId] = useState(state.naver.clubId);
  const [menuId, setMenuId] = useState(state.naver.menuId);
  const [titlePrefix, setTitlePrefix] = useState(state.naver.titlePrefix);
  const [naverAutoPublish, setNaverAutoPublish] = useState(state.naver.autoPublish);
  const [includeOriginalLink, setIncludeOriginalLink] = useState(state.naver.includeOriginalLink);

  const [privacyStatus, setPrivacyStatus] = useState<YoutubePrivacy>(state.youtube.privacyStatus);
  const [voiceName, setVoiceName] = useState<TtsVoiceName>(state.youtube.voiceName);
  const [videoFormat, setVideoFormat] = useState<VideoFormat>(state.youtube.videoFormat);
  const [youtubeAutoPublish, setYoutubeAutoPublish] = useState(state.youtube.autoPublish);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [savedFlag, setSavedFlag] = useState(false);

  useEffect(() => {
    setPollingEnabled(state.settings.pollingEnabled);
    setPollIntervalSec(state.settings.pollIntervalSec);
    setAutoRunOnNewArticle(state.settings.autoRunOnNewArticle);
    setClubId(state.naver.clubId);
    setMenuId(state.naver.menuId);
    setTitlePrefix(state.naver.titlePrefix);
    setNaverAutoPublish(state.naver.autoPublish);
    setIncludeOriginalLink(state.naver.includeOriginalLink);
    setPrivacyStatus(state.youtube.privacyStatus);
    setVoiceName(state.youtube.voiceName);
    setVideoFormat(state.youtube.videoFormat);
    setYoutubeAutoPublish(state.youtube.autoPublish);
  }, [state]);

  const handleCopy = async (key: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleSaveAll = async () => {
    await onSaveSettings({
      settings: {
        pollingEnabled,
        pollIntervalSec,
        autoRunOnNewArticle,
      },
      naver: {
        clubId,
        menuId,
        titlePrefix,
        autoPublish: naverAutoPublish,
        includeOriginalLink,
      },
      youtube: {
        privacyStatus,
        voiceName,
        videoFormat,
        autoPublish: youtubeAutoPublish,
      },
    });
    setSavedFlag(true);
    setTimeout(() => setSavedFlag(false), 2000);
  };

  return (
    <div className="space-y-6">
      {/* Top Save Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">채널 OAuth 연동 및 자동 배포 규칙</h2>
          <p className="text-xs text-slate-500 mt-1">
            창업보국(changupboguk.com)에 새 기사가 등록되면 네이버 카페와 유튜브 채널에 자동으로 동시 배포됩니다.
          </p>
        </div>
        <button
          type="button"
          onClick={handleSaveAll}
          className="px-4 py-2.5 bg-[#1C407D] hover:bg-[#153263] text-white text-xs font-semibold rounded-lg flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
        >
          {savedFlag ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
          {savedFlag ? '설정이 저장되었습니다' : '모든 설정 저장'}
        </button>
      </div>

      {/* Crawler / Poller Rule Section */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <h3 className="text-sm font-semibold text-slate-900">01. 창업보국 사이트 실시간 감시 설정</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <label className="flex items-start gap-3 p-3.5 bg-slate-50 border border-slate-200 rounded-lg cursor-pointer">
            <input
              type="checkbox"
              checked={pollingEnabled}
              onChange={(e) => setPollingEnabled(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-[#1C407D]"
            />
            <div>
              <div className="text-sm font-semibold text-slate-900">자동 폴링 감시 활성화</div>
              <div className="text-xs text-slate-500 mt-0.5">
                창업보국 최신 기사 API를 주기적으로 확인합니다.
              </div>
            </div>
          </label>

          <label className="flex items-start gap-3 p-3.5 bg-slate-50 border border-slate-200 rounded-lg cursor-pointer">
            <input
              type="checkbox"
              checked={autoRunOnNewArticle}
              onChange={(e) => setAutoRunOnNewArticle(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-[#1C407D]"
            />
            <div>
              <div className="text-sm font-semibold text-slate-900">신규 기사 즉시 자동 실행</div>
              <div className="text-xs text-slate-500 mt-0.5">
                새 글 감지 시 네이버 카페·유튜브 파이프라인을 자동 시작합니다.
              </div>
            </div>
          </label>

          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
            <label htmlFor="poll-interval" className="block text-xs font-semibold text-slate-700 mb-1.5">
              감시 주기 (초)
            </label>
            <select
              id="poll-interval"
              value={pollIntervalSec}
              onChange={(e) => setPollIntervalSec(Number(e.target.value))}
              className="w-full px-3 py-1.5 text-sm bg-white border border-slate-200 rounded-md text-slate-900 font-mono tabular-nums"
            >
              <option value={30}>30초마다 확인</option>
              <option value={60}>60초마다 확인 (권장)</option>
              <option value={180}>3분마다 확인</option>
              <option value={300}>5분마다 확인</option>
            </select>
          </div>
        </div>
      </div>

      {/* Naver Cafe & YouTube Two-Column Configuration */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Naver Cafe Configuration */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">02. 네이버 카페 자동 배포 (Naver OAuth)</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {state.naver.connected
                  ? `연동된 계정: ${state.naver.nickname ?? '네이버 사용자'} ${state.naver.email ? `(${state.naver.email})` : ''}`
                  : '네이버 개발자센터 애플리케이션을 연결해 카페 자동 글쓰기를 활성화하세요.'}
              </p>
            </div>
            {state.naver.connected ? (
              <button
                type="button"
                onClick={() => onDisconnectOAuth('naver')}
                className="px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Unlink className="w-3.5 h-3.5" />
                연결 해제
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onConnectOAuth('naver')}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-[#03C75A] hover:bg-[#02b350] rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5" />
                네이버 계정 연결
              </button>
            )}
          </div>

          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700">네이버 OAuth 환경변수 상태</span>
              {state.oauthEnvStatus.naverConfigured ? (
                <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  NAVER_CLIENT_ID 설정됨
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                  <AlertCircle className="w-3.5 h-3.5" />
                  Secrets에 NAVER_CLIENT_ID / SECRET 필요
                </span>
              )}
            </div>
            <div className="text-xs text-slate-600">
              네이버 개발자센터 Callback URL 등록 주소:
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 px-2.5 py-1.5 bg-white border border-slate-200 rounded text-xs font-mono text-slate-800 truncate">
                {state.oauthEnvStatus.naverCallbackUrl}
              </code>
              <button
                type="button"
                onClick={() => handleCopy('naver-cb', state.oauthEnvStatus.naverCallbackUrl)}
                className="px-2.5 py-1.5 bg-white border border-slate-200 hover:bg-slate-100 rounded text-xs font-medium text-slate-700 flex items-center gap-1 shrink-0 cursor-pointer"
              >
                {copiedKey === 'naver-cb' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                복사
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="naver-club-id" className="block text-xs font-semibold text-slate-700 mb-1">
                카페 Club ID (숫자)
              </label>
              <input
                id="naver-club-id"
                type="text"
                value={clubId}
                onChange={(e) => setClubId(e.target.value)}
                placeholder="예: 31234567"
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1C407D]/20"
              />
            </div>

            <div>
              <label htmlFor="naver-menu-id" className="block text-xs font-semibold text-slate-700 mb-1">
                게시판 Menu ID (숫자)
              </label>
              <input
                id="naver-menu-id"
                type="text"
                value={menuId}
                onChange={(e) => setMenuId(e.target.value)}
                placeholder="예: 12"
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1C407D]/20"
              />
            </div>
          </div>

          <div>
            <label htmlFor="naver-prefix" className="block text-xs font-semibold text-slate-700 mb-1">
              게시글 제목 말머리
            </label>
            <input
              id="naver-prefix"
              type="text"
              value={titlePrefix}
              onChange={(e) => setTitlePrefix(e.target.value)}
              placeholder="[창업보국 뉴스]"
              className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1C407D]/20"
            />
          </div>

          <div className="space-y-2 pt-1">
            <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={naverAutoPublish}
                onChange={(e) => setNaverAutoPublish(e.target.checked)}
                className="w-4 h-4 accent-[#1C407D]"
              />
              신규 기사 감지 시 네이버 카페에 즉시 자동 게시
            </label>
            <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={includeOriginalLink}
                onChange={(e) => setIncludeOriginalLink(e.target.checked)}
                className="w-4 h-4 accent-[#1C407D]"
              />
              게시글 하단에 창업보국 원문 기사 링크 자동 삽입
            </label>
          </div>
        </div>

        {/* YouTube Channel Configuration */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <div className="flex items-center gap-3 min-w-0">
              {state.youtube.channelThumbnail && (
                <img
                  src={state.youtube.channelThumbnail}
                  alt={state.youtube.channelTitle || 'YouTube Channel'}
                  referrerPolicy="no-referrer"
                  className="w-9 h-9 rounded-full border border-slate-200 shrink-0"
                />
              )}
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900">03. 유튜브 자동 영상 변환·업로드 (YouTube OAuth)</h3>
                <p className="text-xs text-slate-500 mt-0.5 truncate">
                  {state.youtube.connected
                    ? `연동된 채널: ${state.youtube.channelTitle ?? state.youtube.channelId}`
                    : 'Google Cloud YouTube Data API v3를 연결해 영상을 자동 업로드하세요.'}
                </p>
              </div>
            </div>
            {state.youtube.connected ? (
              <button
                type="button"
                onClick={() => onDisconnectOAuth('youtube')}
                className="px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Unlink className="w-3.5 h-3.5" />
                연결 해제
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onConnectOAuth('youtube')}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#b91c1c] rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5" />
                유튜브 채널 연결
              </button>
            )}
          </div>

          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700">Google OAuth 환경변수 상태</span>
              {state.oauthEnvStatus.youtubeConfigured ? (
                <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  GOOGLE_CLIENT_ID 설정됨
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                  <AlertCircle className="w-3.5 h-3.5" />
                  Secrets에 GOOGLE_CLIENT_ID / SECRET 필요
                </span>
              )}
            </div>
            <div className="text-xs text-slate-600">
              Google Cloud Console 승인된 리디렉션 URI:
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 px-2.5 py-1.5 bg-white border border-slate-200 rounded text-xs font-mono text-slate-800 truncate">
                {state.oauthEnvStatus.youtubeCallbackUrl}
              </code>
              <button
                type="button"
                onClick={() => handleCopy('yt-cb', state.oauthEnvStatus.youtubeCallbackUrl)}
                className="px-2.5 py-1.5 bg-white border border-slate-200 hover:bg-slate-100 rounded text-xs font-medium text-slate-700 flex items-center gap-1 shrink-0 cursor-pointer"
              >
                {copiedKey === 'yt-cb' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                복사
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="yt-format" className="block text-xs font-semibold text-slate-700 mb-1">
                영상 화면 비율
              </label>
              <select
                id="yt-format"
                value={videoFormat}
                onChange={(e) => setVideoFormat(e.target.value as VideoFormat)}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
              >
                <option value="16:9">16:9 일반 영상 (1080p)</option>
                <option value="9:16">9:16 유튜브 쇼츠 (세로)</option>
              </select>
            </div>

            <div>
              <label htmlFor="yt-voice" className="block text-xs font-semibold text-slate-700 mb-1">
                AI 아나운서 음성
              </label>
              <select
                id="yt-voice"
                value={voiceName}
                onChange={(e) => setVoiceName(e.target.value as TtsVoiceName)}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
              >
                <option value="Zephyr">Zephyr (맑고 앳된 여성 아나운서 · 기본)</option>
                <option value="Kore">Kore (차분한 여성 뉴스 앵커)</option>
                <option value="Charon">Charon (중후한 남성 톤)</option>
                <option value="Puck">Puck (활기찬 진행자)</option>
                <option value="Fenrir">Fenrir (강조형 해설자)</option>
              </select>
            </div>

            <div>
              <label htmlFor="yt-privacy" className="block text-xs font-semibold text-slate-700 mb-1">
                업로드 공개 설정
              </label>
              <select
                id="yt-privacy"
                value={privacyStatus}
                onChange={(e) => setPrivacyStatus(e.target.value as YoutubePrivacy)}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
              >
                <option value="public">전체 공개 (Public)</option>
                <option value="unlisted">일부 공개 (Unlisted)</option>
                <option value="private">비공개 (Private)</option>
              </select>
            </div>
          </div>

          <div className="pt-1 space-y-2">
            <div className="text-xs font-semibold text-slate-700">유튜브 실행 방식 선택</div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setYoutubeAutoPublish(true)}
                className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                  youtubeAutoPublish
                    ? 'bg-[#1C407D]/8 border-[#1C407D] text-slate-900'
                    : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold">자동 업로드</span>
                  {youtubeAutoPublish && <Check className="w-4 h-4 text-[#1C407D]" />}
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  신규 기사 감지 시 AI TTS·MP4 렌더링 후 유튜브에 즉시 자동 업로드
                </p>
              </button>

              <button
                type="button"
                onClick={() => setYoutubeAutoPublish(false)}
                className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                  !youtubeAutoPublish
                    ? 'bg-slate-900/5 border-slate-800 text-slate-900'
                    : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold">수동 업로드</span>
                  {!youtubeAutoPublish && <Check className="w-4 h-4 text-slate-900" />}
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  자동 실행 없이 사용자가 직접 버튼으로 영상 생성·업로드 실행
                </p>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
