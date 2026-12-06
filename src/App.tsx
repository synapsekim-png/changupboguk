import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Film,
  Loader2,
  Newspaper,
  RefreshCw,
  ScrollText,
  Settings2,
  XCircle,
} from 'lucide-react';
import type {
  GeneratedDistributionAssets,
  MypagePressItem,
  MypageScheduleConfig,
  PressDraftRecord,
  PressTitleType,
  PublicAppState,
} from '../shared/types';
import { ChannelsView } from './components/ChannelsView';
import { LogsView } from './components/LogsView';
import { PipelineView } from './components/PipelineView';
import { PressArticleView } from './components/PressArticleView';
import { StudioView } from './components/StudioView';

type NavTab = 'pipeline' | 'press' | 'studio' | 'channels' | 'logs';

async function safeReadJson<T>(resp: Response): Promise<T & { ok?: boolean; error?: string }> {
  const raw = await resp.text();
  if (!raw.trim()) {
    if (!resp.ok) {
      throw new Error(`서버 응답이 비어 있습니다 (HTTP ${resp.status}). 잠시 후 다시 시도해 주세요.`);
    }
    return {} as T & { ok?: boolean; error?: string };
  }
  try {
    return JSON.parse(raw) as T & { ok?: boolean; error?: string };
  } catch {
    if (!resp.ok) {
      throw new Error(`서버 응답 지연 또는 오류 (HTTP ${resp.status}). 잠시 후 다시 시도해 주세요.`);
    }
    throw new Error('서버 응답을 해석하지 못했습니다. 잠시 후 다시 시도해 주세요.');
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('pipeline');
  const [appState, setAppState] = useState<PublicAppState | null>(null);
  const [selectedUuid, setSelectedUuid] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [busyUuid, setBusyUuid] = useState<string | null>(null);
  const [bannerNotice, setBannerNotice] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  const showNotice = useCallback((type: 'error' | 'success', text: string) => {
    setBannerNotice({ type, text });
    setTimeout(() => {
      setBannerNotice((prev) => (prev?.text === text ? null : prev));
    }, 5000);
  }, []);

  const fetchState = useCallback(async () => {
    try {
      const resp = await fetch('/api/state');
      if (!resp.ok) return;
      const data = await safeReadJson<PublicAppState>(resp);
      setAppState(data);
      setSelectedUuid((prev) => prev ?? data.articles?.[0]?.uuid ?? null);
    } catch (err) {
      console.error('Failed to fetch state:', err);
    }
  }, []);

  const isBatchRunning = Boolean(appState?.mypageSchedule?.isRunning);

  useEffect(() => {
    void fetchState();
    const timer = setInterval(
      () => {
        void fetchState();
      },
      isBatchRunning ? 1500 : 4000,
    );
    return () => clearInterval(timer);
  }, [fetchState, isBatchRunning]);

  // Listen for popup OAuth postMessage completion
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const origin = event.origin;
      if (!origin.endsWith('.run.app') && !origin.includes('localhost')) {
        return;
      }
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        showNotice('success', event.data.message || '채널 계정이 성공적으로 연동되었습니다.');
        void fetchState();
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        showNotice('error', event.data.message || '채널 연동 중 오류가 발생했습니다.');
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [fetchState, showNotice]);

  const handleManualSync = async () => {
    setSyncing(true);
    try {
      const resp = await fetch('/api/sync', { method: 'POST' });
      const data = await safeReadJson<{
        ok: boolean;
        fetchedCount?: number;
        newlyDetectedCount?: number;
        error?: string;
        state?: PublicAppState;
      }>(resp);
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || '동기화 실패');
      }
      if (data.state) setAppState(data.state);
      showNotice(
        'success',
        data.newlyDetectedCount && data.newlyDetectedCount > 0
          ? `신규 기사 ${data.newlyDetectedCount}건을 감지하여 자동화 파이프라인을 시작했습니다.`
          : `창업보국 최신 기사 ${data.fetchedCount ?? 0}건을 동기화했습니다.`,
      );
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : '동기화 중 오류가 발생했습니다.');
    } finally {
      setSyncing(false);
    }
  };

  const handleRunPipeline = async (uuid: string, mode: 'all' | 'prepare' | 'naver' | 'youtube') => {
    setBusyUuid(uuid);
    try {
      const resp = await fetch(`/api/articles/${encodeURIComponent(uuid)}/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode }),
      });
      const data = await safeReadJson<{ ok: boolean; error?: string; state?: PublicAppState }>(resp);
      if (data.state) setAppState(data.state);
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || '파이프라인 실행 오류');
      }
      showNotice(
        'success',
        mode === 'prepare'
          ? 'AI 원고, 한국어 TTS 음성, 1080p MP4 영상이 생성되었습니다.'
          : '자동화 배포 파이프라인 처리가 완료되었습니다.',
      );
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : '파이프라인 실행 중 오류가 발생했습니다.');
    } finally {
      setBusyUuid(null);
    }
  };

  const handleSaveAssets = async (uuid: string, assets: Partial<GeneratedDistributionAssets>) => {
    const resp = await fetch(`/api/articles/${encodeURIComponent(uuid)}/assets`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(assets),
    });
    const data = (await resp.json()) as { ok: boolean; state?: PublicAppState; error?: string };
    if (!resp.ok || !data.ok) {
      showNotice('error', data.error || '저장 실패');
      return;
    }
    if (data.state) setAppState(data.state);
    showNotice('success', '수정된 원고와 영상 대본이 저장되었습니다.');
  };

  const handleRebuildVideo = async (uuid: string) => {
    setBusyUuid(uuid);
    try {
      const resp = await fetch(`/api/articles/${encodeURIComponent(uuid)}/rebuild-video`, {
        method: 'POST',
      });
      const data = (await resp.json()) as { ok: boolean; state?: PublicAppState; error?: string };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || '영상 재렌더링 오류');
      }
      if (data.state) setAppState(data.state);
      showNotice('success', '최신 대본으로 MP4 영상과 썸네일을 다시 렌더링했습니다.');
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : '영상 재렌더링 실패');
    } finally {
      setBusyUuid(null);
    }
  };

  const handleSaveSettings = async (payload: {
    settings?: Partial<PublicAppState['settings']>;
    naver?: Record<string, unknown>;
    youtube?: Record<string, unknown>;
  }) => {
    const resp = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await safeReadJson<{ ok: boolean; state?: PublicAppState }>(resp);
    if (data.state) setAppState(data.state);
    showNotice('success', '자동화 채널 및 감시 설정이 저장되었습니다.');
  };

  const handleSetYoutubeAutoPublish = async (autoPublish: boolean) => {
    try {
      const resp = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ youtube: { autoPublish } }),
      });
      const data = await safeReadJson<{ ok: boolean; state?: PublicAppState; error?: string }>(resp);
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || '유튜브 실행 모드 변경 실패');
      }
      if (data.state) setAppState(data.state);
      showNotice(
        'success',
        autoPublish
          ? '유튜브 배포 모드가 [자동]으로 변경되었습니다.'
          : '유튜브 배포 모드가 [수동]으로 변경되었습니다.',
      );
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : '유튜브 모드 변경 중 오류가 발생했습니다.');
    }
  };

  const handleConnectOAuth = async (provider: 'naver' | 'youtube') => {
    try {
      const resp = await fetch(`/api/oauth/${provider}/url`);
      const data = await safeReadJson<{ ok: boolean; url?: string; error?: string }>(resp);
      if (!resp.ok || !data.ok || !data.url) {
        throw new Error(data.error || 'OAuth URL을 가져올 수 없습니다.');
      }
      const popup = window.open(data.url, `${provider}_oauth_popup`, 'width=600,height=720');
      if (!popup) {
        showNotice('error', '브라우저에서 팝업 차단이 활성화되어 있습니다. 팝업을 허용해 주세요.');
      }
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'OAuth 연결을 시작할 수 없습니다.');
    }
  };

  const handleDisconnectOAuth = async (provider: 'naver' | 'youtube') => {
    const resp = await fetch(`/api/oauth/${provider}/disconnect`, { method: 'POST' });
    const data = await safeReadJson<{ ok: boolean; state?: PublicAppState }>(resp);
    if (data.state) setAppState(data.state);
    showNotice('success', `${provider === 'naver' ? '네이버 카페' : '유튜브 채널'} 연결이 해제되었습니다.`);
  };

  const handleGeneratePressDraft = async (payload: {
    pressText: string;
    attachments: Array<{ name: string; mimeType: string; base64: string }>;
    category: string;
    author: string;
    targetCompanyType: string;
    preferredTitleType: 'auto' | PressTitleType;
  }): Promise<PressDraftRecord> => {
    const resp = await fetch('/api/press-drafts/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await safeReadJson<{
      ok: boolean;
      draft?: PressDraftRecord;
      state?: PublicAppState;
      error?: string;
    }>(resp);
    if (data.state) setAppState(data.state);
    if (!resp.ok || !data.ok || !data.draft) {
      throw new Error(data.error || '보도자료 기사 생성에 실패했습니다.');
    }
    showNotice('success', '창업보국 고정 양식 기사 초안과 16:9 보도 사진이 생성되었습니다.');
    return data.draft;
  };

  const handleUpdatePressDraft = async (id: string, patch: Partial<PressDraftRecord>) => {
    const resp = await fetch(`/api/press-drafts/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = await safeReadJson<{ ok: boolean; state?: PublicAppState; error?: string }>(resp);
    if (!resp.ok || !data.ok) {
      showNotice('error', data.error || '기사 초안 업데이트 실패');
      return;
    }
    if (data.state) setAppState(data.state);
    showNotice('success', '기사 제목 및 양식이 업데이트되었습니다.');
  };

  const handleRegeneratePressPhoto = async (id: string, photoPrompt: string, variation = 0) => {
    const resp = await fetch(`/api/press-drafts/${encodeURIComponent(id)}/regenerate-photo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ photoPrompt, variation }),
    });
    const data = await safeReadJson<{ ok: boolean; state?: PublicAppState; error?: string }>(resp);
    if (!resp.ok || !data.ok) {
      showNotice('error', data.error || '16:9 보도 사진 재생성 실패');
      return;
    }
    if (data.state) setAppState(data.state);
    showNotice('success', '16:9 실사 보도 사진이 새로 적용되었습니다.');
  };

  const handleUploadPressPhoto = async (id: string, base64Image: string) => {
    const resp = await fetch(`/api/press-drafts/${encodeURIComponent(id)}/upload-photo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ base64Image }),
    });
    const data = await safeReadJson<{ ok: boolean; state?: PublicAppState; error?: string }>(resp);
    if (!resp.ok || !data.ok) {
      showNotice('error', data.error || 'ChatGPT 16:9 이미지 적용 실패');
      return;
    }
    if (data.state) setAppState(data.state);
    showNotice('success', 'ChatGPT 16:9 실사 이미지가 기사에 적용되었습니다.');
  };

  const handleEditorFactCheckPressDraft = async (
    id: string,
    options?: {
      saveAsNewDraft?: boolean;
      overridePressText?: string;
      overrideAttachments?: Array<{ name: string; mimeType: string; base64: string }>;
    },
  ): Promise<PressDraftRecord> => {
    const resp = await fetch(`/api/press-drafts/${encodeURIComponent(id)}/editor-fact-check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        saveAsNewDraft: options?.saveAsNewDraft ?? true,
        overridePressText: options?.overridePressText ?? '',
        overrideAttachments: options?.overrideAttachments ?? [],
      }),
    });
    const data = await safeReadJson<{
      ok: boolean;
      draft?: PressDraftRecord;
      state?: PublicAppState;
      error?: string;
    }>(resp);
    if (data.state) setAppState(data.state);
    if (!resp.ok || !data.ok || !data.draft) {
      throw new Error(data.error || '편집장 팩트체크 및 수정 기사 생성에 실패했습니다.');
    }
    const score = data.draft.editorFactCheck?.matchScore;
    showNotice(
      'success',
      `신문사 편집장 팩트체크 완료${typeof score === 'number' ? ` (원문 일치율 ${score}%)` : ''} — 수정 기사가 생성되었습니다.`,
    );
    return data.draft;
  };

  const handleSendPressToPipeline = async (id: string) => {
    const resp = await fetch(`/api/press-drafts/${encodeURIComponent(id)}/send-to-pipeline`, {
      method: 'POST',
    });
    const data = await safeReadJson<{
      ok: boolean;
      article?: { uuid: string };
      state?: PublicAppState;
      error?: string;
    }>(resp);
    if (!resp.ok || !data.ok) {
      showNotice('error', data.error || '파이프라인 전송 실패');
      return;
    }
    if (data.state) setAppState(data.state);
    if (data.article?.uuid) {
      setSelectedUuid(data.article.uuid);
      setActiveTab('pipeline');
    }
    showNotice('success', '보도자료 기사가 네이버 카페·유튜브 자동화 파이프라인에 등록되었습니다.');
  };

  const handleDeletePressDraft = async (id: string) => {
    const resp = await fetch(`/api/press-drafts/${encodeURIComponent(id)}`, { method: 'DELETE' });
    const data = await safeReadJson<{ ok: boolean; state?: PublicAppState }>(resp);
    if (data.state) setAppState(data.state);
    showNotice('success', '기사 초안이 삭제되었습니다.');
  };

  const handleConnectMypage = async (email: string, password: string) => {
    const resp = await fetch('/api/mypage/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = await safeReadJson<{
      ok: boolean;
      error?: string;
      unwrittenCount?: number;
      state?: PublicAppState;
    }>(resp);
    if (data.state) setAppState(data.state);
    if (!resp.ok || !data.ok) {
      throw new Error(data.error || '창업보국 마이페이지 로그인에 실패했습니다.');
    }
    showNotice(
      'success',
      `창업보국 마이페이지 연동 완료 — 미작성 기관보도자료 ${data.unwrittenCount ?? 0}건 확인됨`,
    );
  };

  const handleDisconnectMypage = async () => {
    const resp = await fetch('/api/mypage/disconnect', { method: 'POST' });
    const data = await safeReadJson<{ ok: boolean; state?: PublicAppState }>(resp);
    if (data.state) setAppState(data.state);
    showNotice('success', '창업보국 마이페이지 연동이 해제되었습니다.');
  };

  const handleRefreshMypageUnwritten = async (relevance?: 'related' | 'all', silent = false) => {
    const resp = await fetch('/api/mypage/unwritten', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ relevance }),
    });
    const data = await safeReadJson<{
      ok: boolean;
      error?: string;
      items?: MypagePressItem[];
      state?: PublicAppState;
    }>(resp);
    if (data.state) setAppState(data.state);
    if (!resp.ok || !data.ok) {
      throw new Error(data.error || '미작성 기관보도자료 조회에 실패했습니다.');
    }
    if (!silent) {
      showNotice('success', `미작성 기관보도자료 ${data.items?.length ?? 0}건을 선별했습니다.`);
    }
  };

  const handleSaveMypageSchedule = async (
    patch: Partial<MypageScheduleConfig> & { clearRunStatus?: boolean },
  ) => {
    const resp = await fetch('/api/mypage/schedule', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = await safeReadJson<{ ok: boolean; error?: string; state?: PublicAppState }>(resp);
    if (data.state) setAppState(data.state);
    if (!resp.ok || !data.ok) {
      throw new Error(data.error || '예약 설정 저장 실패');
    }
    showNotice(
      'success',
      patch.clearRunStatus
        ? '이전 실행 상태 알림이 초기화되었습니다.'
        : '매일 오후 9시 마이페이지 자동 작성 예약 설정이 저장되었습니다.',
    );
  };

  const handleRunMypageNow = async (seqs?: number[]): Promise<string[]> => {
    const resp = await fetch('/api/mypage/run-now', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(seqs && seqs.length > 0 ? { seqs } : {}),
    });
    const data = await safeReadJson<{
      ok: boolean;
      started?: boolean;
      draftIds?: string[];
      message?: string;
      error?: string;
      state?: PublicAppState;
    }>(resp);
    if (data.state) setAppState(data.state);
    if (!resp.ok || !data.ok) {
      throw new Error(data.error || '미작성 보도자료 자동 작성 실패');
    }
    showNotice('success', data.message || '미작성 기관보도자료 자동 기사 작성이 완료되었습니다.');
    return data.draftIds ?? [];
  };

  const handleSubmitDraftToMypage = async (id: string, status: 'draft' | 'published') => {
    const resp = await fetch(`/api/press-drafts/${encodeURIComponent(id)}/submit-mypage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    const data = await safeReadJson<{ ok: boolean; error?: string; state?: PublicAppState }>(resp);
    if (data.state) setAppState(data.state);
    if (!resp.ok || !data.ok) {
      throw new Error(data.error || '창업보국 마이페이지 저장에 실패했습니다.');
    }
    showNotice(
      'success',
      status === 'published'
        ? '기사를 창업보국 마이페이지에 발행/승인 요청했습니다.'
        : '기사를 창업보국 마이페이지에 임시저장했습니다.',
    );
  };

  const navItems: Array<{ id: NavTab; label: string; icon: typeof Activity }> = [
    { id: 'pipeline', label: '실시간 기사 파이프라인', icon: Activity },
    { id: 'press', label: '보도자료 · 예약작성', icon: Newspaper },
    { id: 'studio', label: '영상 스튜디오', icon: Film },
    { id: 'channels', label: '채널 연동 및 규칙', icon: Settings2 },
    { id: 'logs', label: '실행 로그', icon: ScrollText },
  ];

  const activeNavTitle = navItems.find((n) => n.id === activeTab)?.label ?? '';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col lg:flex-row">
      {/* Left Sidebar (256px) */}
      <aside className="w-full lg:w-64 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col justify-between shrink-0">
        <div>
          <div className="h-16 px-5 border-b border-slate-200 flex items-center">
            <span className="text-base font-bold tracking-tight text-[#1C407D] whitespace-nowrap">
              창업보국 미디어 에이전트
            </span>
          </div>

          <nav className="p-3 flex lg:flex-col gap-1 overflow-x-auto">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              const isPressScheduleTab = item.id === 'press';
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#1C407D]/8 text-[#1C407D] font-semibold'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {isPressScheduleTab && appState?.mypageSchedule?.enabled && (
                    <span className="hidden lg:inline text-[11px] font-mono tabular-nums text-[#1C407D]/80 shrink-0">
                      {appState.mypageSchedule.isRunning
                        ? '실행중'
                        : appState.mypageSchedule.runTimeKst || '21:00'}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Sidebar Connection Summary (Desktop) */}
        {appState && (
          <div className="hidden lg:block p-4 border-t border-slate-200 space-y-2.5 text-xs">
            <div className="font-semibold text-slate-700">연동 채널 상태</div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500">네이버 카페</span>
              <span
                className={`font-medium ${
                  appState.naver.connected ? 'text-emerald-700' : 'text-slate-500'
                }`}
              >
                {appState.naver.connected ? '연동됨' : '미연동'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500">유튜브 채널</span>
              <span
                className={`font-medium ${
                  appState.youtube.connected ? 'text-emerald-700' : 'text-slate-500'
                }`}
              >
                {appState.youtube.connected ? '연동됨' : '미연동'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500">마이페이지 예약</span>
              <span
                className={`font-medium font-mono tabular-nums ${
                  appState.mypageAccount.connected && appState.mypageSchedule.enabled
                    ? 'text-emerald-700'
                    : 'text-slate-500'
                }`}
              >
                {appState.mypageAccount.connected
                  ? appState.mypageSchedule.enabled
                    ? `${appState.mypageSchedule.runTimeKst} 활성`
                    : '일시정지'
                  : '미연동'}
              </span>
            </div>
            <div className="pt-1 border-t border-slate-100 text-[11px] text-slate-400 truncate">
              원본: changupboguk.com
            </div>
          </div>
        )}
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb Left + 1 Primary Action Right */}
        <header className="h-16 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-6 shrink-0">
          <div className="flex items-center gap-2 text-sm min-w-0">
            <span className="text-slate-400 whitespace-nowrap hidden sm:inline">창업보국</span>
            <span className="text-slate-300 hidden sm:inline">/</span>
            <span className="font-semibold text-slate-900 truncate">{activeNavTitle}</span>
          </div>

          <button
            type="button"
            disabled={syncing}
            onClick={handleManualSync}
            className="px-4 py-2 bg-[#1C407D] hover:bg-[#153263] disabled:opacity-60 text-white text-xs font-semibold rounded-lg flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            {syncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            새 기사 동기화
          </button>
        </header>

        {/* Inline Notice Banner */}
        {bannerNotice && (
          <div
            className={`px-6 py-3 border-b text-xs font-medium flex items-center gap-2 ${
              bannerNotice.type === 'error'
                ? 'bg-red-50 border-red-200 text-red-800'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
            }`}
          >
            {bannerNotice.type === 'error' ? (
              <XCircle className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            )}
            <span>{bannerNotice.text}</span>
          </div>
        )}

        {/* Viewport Content */}
        <main className="flex-1 p-6 max-w-[1440px] w-full mx-auto">
          {!appState ? (
            <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
              <Loader2 className="w-6 h-6 animate-spin text-[#1C407D] mx-auto" />
              <p className="mt-3 text-sm text-slate-600">창업보국 최신 기사 데이터를 불러오는 중입니다...</p>
            </div>
          ) : activeTab === 'pipeline' ? (
            <PipelineView
              state={appState}
              selectedUuid={selectedUuid}
              onSelectArticle={setSelectedUuid}
              onRunPipeline={handleRunPipeline}
              onChangeYoutubeAutoPublish={handleSetYoutubeAutoPublish}
              onOpenStudio={(uuid) => {
                setSelectedUuid(uuid);
                setActiveTab('studio');
              }}
              busyUuid={busyUuid}
            />
          ) : activeTab === 'press' ? (
            <PressArticleView
              drafts={appState.pressDrafts ?? []}
              openaiConfigured={appState.oauthEnvStatus.openaiConfigured}
              mypageAccount={appState.mypageAccount}
              mypageSchedule={appState.mypageSchedule}
              mypageUnwrittenItems={appState.mypageUnwrittenItems ?? []}
              onConnectMypage={handleConnectMypage}
              onDisconnectMypage={handleDisconnectMypage}
              onRefreshUnwritten={handleRefreshMypageUnwritten}
              onSaveSchedule={handleSaveMypageSchedule}
              onRunScheduleNow={handleRunMypageNow}
              onSubmitDraftToMypage={handleSubmitDraftToMypage}
              onGenerateDraft={handleGeneratePressDraft}
              onUpdateDraft={handleUpdatePressDraft}
              onRegeneratePhoto={handleRegeneratePressPhoto}
              onUploadPhoto={handleUploadPressPhoto}
              onEditorFactCheckDraft={handleEditorFactCheckPressDraft}
              onSendToPipeline={handleSendPressToPipeline}
              onDeleteDraft={handleDeletePressDraft}
            />
          ) : activeTab === 'studio' ? (
            <StudioView
              articles={appState.articles}
              selectedUuid={selectedUuid}
              onSelectArticle={setSelectedUuid}
              onSaveAssets={handleSaveAssets}
              onRebuildVideo={handleRebuildVideo}
              onRunPipeline={handleRunPipeline}
              youtubeAutoPublish={appState.youtube.autoPublish}
              onChangeYoutubeAutoPublish={handleSetYoutubeAutoPublish}
              busyUuid={busyUuid}
            />
          ) : activeTab === 'channels' ? (
            <ChannelsView
              state={appState}
              onSaveSettings={handleSaveSettings}
              onConnectOAuth={handleConnectOAuth}
              onDisconnectOAuth={handleDisconnectOAuth}
            />
          ) : (
            <LogsView logs={appState.logs} />
          )}
        </main>
      </div>
    </div>
  );
}
