import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Loader2,
  Lock,
  Play,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { getRestrictedLicenseInfo, isRestrictedLicense } from '../../shared/licenseGuard';
import type {
  MypagePressItem,
  MypageScheduleConfig,
  MypageSubmitMode,
  PressDraftRecord,
  PressTitleType,
  PublicAppState,
} from '../../shared/types';
import { ArticleCover } from './ArticleCover';

interface PressAttachment {
  name: string;
  size: number;
  mimeType: string;
  base64: string;
}

interface PressArticleViewProps {
  drafts: PressDraftRecord[];
  openaiConfigured: boolean;
  mypageAccount: PublicAppState['mypageAccount'];
  mypageSchedule: MypageScheduleConfig;
  mypageUnwrittenItems: MypagePressItem[];
  onConnectMypage: (email: string, password: string) => Promise<void>;
  onDisconnectMypage: () => Promise<void>;
  onRefreshUnwritten: (relevance?: 'related' | 'all', silent?: boolean) => Promise<void>;
  onSaveSchedule: (patch: Partial<MypageScheduleConfig> & { clearRunStatus?: boolean }) => Promise<void>;
  onRunScheduleNow: (seqs?: number[]) => Promise<string[] | void>;
  onSubmitDraftToMypage: (id: string, status: 'draft' | 'published') => Promise<void>;
  onGenerateDraft: (payload: {
    pressText: string;
    attachments: Array<{ name: string; mimeType: string; base64: string }>;
    category: string;
    author: string;
    targetCompanyType: string;
    preferredTitleType: 'auto' | PressTitleType;
  }) => Promise<PressDraftRecord>;
  onUpdateDraft: (id: string, patch: Partial<PressDraftRecord>) => Promise<void>;
  onRegeneratePhoto: (id: string, photoPrompt: string, variation?: number) => Promise<void>;
  onUploadPhoto: (id: string, base64Image: string) => Promise<void>;
  onEditorFactCheckDraft: (
    id: string,
    options?: {
      saveAsNewDraft?: boolean;
      overridePressText?: string;
      overrideAttachments?: Array<{ name: string; mimeType: string; base64: string }>;
    },
  ) => Promise<PressDraftRecord>;
  onSendToPipeline: (id: string) => Promise<void>;
  onDeleteDraft: (id: string) => Promise<void>;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`${file.name} 파일을 읽지 못했습니다.`));
    reader.readAsDataURL(file);
  });
}

function parseSourceLines(sourceNote?: string): string[] {
  if (!sourceNote) return [];
  return sourceNote
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-•*]\s*/, '').trim())
    .filter(Boolean);
}

function escapeHtmlAttr(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getBodyHtmlWithSources(draft: PressDraftRecord): string {
  if (draft.bodyHtml.includes('[참고문헌 및 출처]')) {
    return draft.bodyHtml;
  }
  const sourceLines = parseSourceLines(draft.nonCopyableSourceNote);
  if (sourceLines.length === 0) {
    return draft.bodyHtml;
  }
  const listHtml =
    sourceLines.length > 1
      ? `<ul>${sourceLines
          .map(
            (line) =>
              `<li><p><span style="font-weight: normal; text-align: inherit;">${escapeHtmlAttr(line)}</span></p></li>`,
          )
          .join('')}</ul>`
      : `<p>${escapeHtmlAttr(sourceLines[0])}</p>`;
  return `${draft.bodyHtml}<h3><b><br>[참고문헌 및 출처]</b></h3>${listHtml}`;
}

function htmlToPlainArticleText(draft: PressDraftRecord): string {
  const sourceLines = parseSourceLines(draft.nonCopyableSourceNote);
  const lines: string[] = [
    draft.subtitle1 || '',
    '',
    draft.subtitle2 || '',
    '',
    ...(draft.leadParagraphs ?? []).flatMap((p) => [p, '']),
    draft.section1Title || '',
    ...(draft.section1Paragraphs ?? []).flatMap((p) => [p, '']),
    draft.section2Title || '',
    ...(draft.section2Paragraphs ?? []).flatMap((p) => [p, '']),
    draft.section3Title || '',
    ...(draft.section3Paragraphs ?? []).flatMap((p) => [p, '']),
    '▶ [스타트업 실전 팁]',
    ...(draft.startupTips ?? []).flatMap((t) => [`• ${t.title}`, t.detail, '']),
    '▶ [지자체 시사점]',
    ...(draft.localImplications ?? []).flatMap((t) => [`• ${t.title}`, t.detail, '']),
    '[결론 및 전망]',
    draft.conclusion || '',
    ...(sourceLines.length > 0
      ? ['', '[참고문헌 및 출처]', ...sourceLines.map((s) => (sourceLines.length > 1 ? `• ${s}` : s))]
      : []),
  ];
  return lines.join('\n').trim();
}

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

function isWithinRecentDaysKst(publishedDate?: string, daysAgo = 3): boolean {
  const clean = String(publishedDate ?? '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return false;
  return clean >= getKstRecentCutoff(daysAgo);
}

function getRestrictedLicenseTag(license?: string): { label: string; colorClass: string } | null {
  const info = getRestrictedLicenseInfo(license);
  return info ? { label: info.shortLabel, colorClass: info.colorClass } : null;
}

export function PressArticleView({
  drafts,
  openaiConfigured,
  mypageAccount,
  mypageSchedule,
  mypageUnwrittenItems,
  onConnectMypage,
  onDisconnectMypage,
  onRefreshUnwritten,
  onSaveSchedule,
  onRunScheduleNow,
  onSubmitDraftToMypage,
  onGenerateDraft,
  onUpdateDraft,
  onRegeneratePhoto,
  onUploadPhoto,
  onEditorFactCheckDraft,
  onSendToPipeline,
  onDeleteDraft,
}: PressArticleViewProps) {
  const [mypageEmail, setMypageEmail] = useState(mypageAccount.email || '');
  const [mypagePassword, setMypagePassword] = useState('');
  const [connectingMypage, setConnectingMypage] = useState(false);
  const [refreshingQueue, setRefreshingQueue] = useState(false);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [runningBatchNow, setRunningBatchNow] = useState(false);
  const [submittingMypageId, setSubmittingMypageId] = useState<string | null>(null);
  const [mypageBannerError, setMypageBannerError] = useState<string | null>(null);
  const [selectedSourceSeqs, setSelectedSourceSeqs] = useState<number[]>([]);

  const [schedEnabled, setSchedEnabled] = useState(mypageSchedule.enabled);
  const [schedTime, setSchedTime] = useState(mypageSchedule.runTimeKst || '21:00');
  const [schedRelevance, setSchedRelevance] = useState<'related' | 'all'>(
    mypageSchedule.relevanceFilter || 'related',
  );
  const [schedMaxPerRun, setSchedMaxPerRun] = useState(mypageSchedule.maxPerRun || 5);
  const [schedSubmitMode, setSchedSubmitMode] = useState<MypageSubmitMode>(
    mypageSchedule.submitMode || 'draft',
  );
  const [schedCategory, setSchedCategory] = useState(mypageSchedule.defaultCategory || '정책');
  const [schedAuthor, setSchedAuthor] = useState(
    mypageSchedule.defaultAuthor || mypageAccount.accountName || '창업보국 편집부',
  );
  const [schedAutoPipeline, setSchedAutoPipeline] = useState(
    Boolean(mypageSchedule.autoSendToPipeline),
  );

  useEffect(() => {
    setSchedEnabled(mypageSchedule.enabled);
    setSchedTime(mypageSchedule.runTimeKst || '21:00');
    setSchedRelevance(mypageSchedule.relevanceFilter || 'related');
    setSchedMaxPerRun(mypageSchedule.maxPerRun || 5);
    setSchedSubmitMode(mypageSchedule.submitMode || 'draft');
    setSchedCategory(mypageSchedule.defaultCategory || '정책');
    setSchedAuthor(mypageSchedule.defaultAuthor || mypageAccount.accountName || '창업보국 편집부');
    setSchedAutoPipeline(Boolean(mypageSchedule.autoSendToPipeline));
  }, [
    mypageSchedule.enabled,
    mypageSchedule.runTimeKst,
    mypageSchedule.relevanceFilter,
    mypageSchedule.maxPerRun,
    mypageSchedule.submitMode,
    mypageSchedule.defaultCategory,
    mypageSchedule.defaultAuthor,
    mypageSchedule.autoSendToPipeline,
    mypageAccount.accountName,
  ]);

  const autoScannedOnConnectRef = useRef(false);

  // Automatically scan unwritten-only press releases once on open/connect if scan is stale (> 5 min) or missing
  useEffect(() => {
    if (!mypageAccount.connected) {
      autoScannedOnConnectRef.current = false;
      return;
    }
    if (autoScannedOnConnectRef.current) return;
    const lastScanMs = mypageSchedule.lastUnwrittenScanAt
      ? new Date(mypageSchedule.lastUnwrittenScanAt).getTime()
      : 0;
    const stale = !lastScanMs || Date.now() - lastScanMs > 5 * 60 * 1000;
    autoScannedOnConnectRef.current = true;
    if (!stale) return;
    let cancelled = false;
    setRefreshingQueue(true);
    void onRefreshUnwritten(mypageSchedule.relevanceFilter || 'related', true)
      .then(() => {
        if (!cancelled) setMypageBannerError(null);
      })
      .catch((err) => {
        if (!cancelled) {
          setMypageBannerError(err instanceof Error ? err.message : '미작성 자동 탐색 실패');
        }
      })
      .finally(() => {
        if (!cancelled) setRefreshingQueue(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mypageAccount.connected, mypageSchedule.lastUnwrittenScanAt, mypageSchedule.relevanceFilter, onRefreshUnwritten]);

  const [pressText, setPressText] = useState('');
  const [attachments, setAttachments] = useState<PressAttachment[]>([]);
  const [category, setCategory] = useState('정책');
  const [author, setAuthor] = useState('창업보국 편집부');
  const [targetCompanyType, setTargetCompanyType] = useState('스타트업·중소기업');
  const [preferredTitleType, setPreferredTitleType] = useState<'auto' | PressTitleType>('auto');

  const [selectedDraftId, setSelectedDraftId] = useState<string | null>(drafts[0]?.id ?? null);
  const [generating, setGenerating] = useState(false);
  const [regenPhotoBusy, setRegenPhotoBusy] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoVariation, setPhotoVariation] = useState(0);
  const [photoDropActive, setPhotoDropActive] = useState(false);
  const [sendingPipeline, setSendingPipeline] = useState(false);
  const [factChecking, setFactChecking] = useState(false);
  const [saveRevisedAsNew, setSaveRevisedAsNew] = useState(true);
  const [useLeftInputAsSource, setUseLeftInputAsSource] = useState(false);
  const [factCheckError, setFactCheckError] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState<'formatted' | 'html'>('formatted');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const selectedDraft = drafts.find((d) => d.id === selectedDraftId) ?? drafts[0] ?? null;

  const [photoPromptEdit, setPhotoPromptEdit] = useState('');
  const [chatgptKoPromptEdit, setChatgptKoPromptEdit] = useState('');

  useEffect(() => {
    setPhotoVariation(0);
  }, [selectedDraft?.id]);

  const prevBatchRunningRef = useRef(mypageSchedule.isRunning);
  useEffect(() => {
    if (prevBatchRunningRef.current && !mypageSchedule.isRunning && drafts[0]?.id) {
      setSelectedDraftId(drafts[0].id);
    }
    prevBatchRunningRef.current = mypageSchedule.isRunning;
  }, [mypageSchedule.isRunning, drafts]);

  useEffect(() => {
    if (selectedDraft) {
      setPhotoPromptEdit(selectedDraft.photoPrompt);
      setChatgptKoPromptEdit(
        selectedDraft.chatgptKoPrompt ||
          `다음 기사 내용에 딱 맞는 16:9 가로 비율의 고화질 실제 보도사진(실사판)을 텍스트·로고·워터마크 없이 그려주세요: ${selectedDraft.mainTitle} — ${selectedDraft.subtitle1}`,
      );
    }
  }, [selectedDraft?.id, selectedDraft?.photoPrompt, selectedDraft?.chatgptKoPrompt, selectedDraft?.mainTitle, selectedDraft?.subtitle1]);

  const inferMimeType = (file: File): string => {
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.hwpx')) return 'application/vnd.hancom.hwpx';
    if (lower.endsWith('.hwp')) return 'application/x-hwp';
    if (file.type && file.type !== 'application/octet-stream') return file.type;
    if (lower.endsWith('.pdf')) return 'application/pdf';
    if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
    if (lower.endsWith('.png')) return 'image/png';
    if (lower.endsWith('.webp')) return 'image/webp';
    if (lower.endsWith('.gif')) return 'image/gif';
    if (lower.endsWith('.bmp')) return 'image/bmp';
    if (lower.endsWith('.tif') || lower.endsWith('.tiff')) return 'image/tiff';
    if (lower.endsWith('.heic') || lower.endsWith('.heif')) return 'image/heic';
    if (lower.endsWith('.avif')) return 'image/avif';
    if (lower.endsWith('.svg')) return 'image/svg+xml';
    return '';
  };

  const handleAttachmentUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setErrorMsg(null);
    const added: PressAttachment[] = [];
    for (const file of Array.from(files)) {
      const lowerName = file.name.toLowerCase();
      const mimeType = inferMimeType(file);
      const isHwp =
        lowerName.endsWith('.hwp') ||
        lowerName.endsWith('.hwpx') ||
        mimeType.includes('hwp') ||
        mimeType.includes('hancom');
      const isPdf = mimeType === 'application/pdf';
      const isImage = mimeType.startsWith('image/');
      if (!isHwp && !isPdf && !isImage) {
        setErrorMsg(`지원하지 않는 파일 형식입니다: ${file.name} (HWP·HWPX·PDF 및 JPEG, PNG, WEBP 등 모든 이미지 허용)`);
        continue;
      }
      if (file.size > 18 * 1024 * 1024) {
        setErrorMsg(`${file.name} 파일이 너무 큽니다 (최대 18MB).`);
        continue;
      }
      const base64 = await readFileAsBase64(file);
      added.push({ name: file.name, size: file.size, mimeType, base64 });
    }
    setAttachments((prev) => [...prev, ...added]);
  };

  const handleGenerate = async () => {
    setErrorMsg(null);
    setGenerating(true);
    try {
      const created = await onGenerateDraft({
        pressText,
        attachments: attachments.map((f) => ({
          name: f.name,
          mimeType: f.mimeType,
          base64: f.base64,
        })),
        category,
        author,
        targetCompanyType,
        preferredTitleType,
      });
      setSelectedDraftId(created.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '기사 생성 중 오류가 발생했습니다.');
    } finally {
      setGenerating(false);
    }
  };

  const handleCopyRichHtml = async (draft: PressDraftRecord) => {
    const plain = htmlToPlainArticleText(draft);
    const fullHtml = getBodyHtmlWithSources(draft);
    try {
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        const htmlBlob = new Blob([fullHtml], { type: 'text/html' });
        const textBlob = new Blob([plain], { type: 'text/plain' });
        await navigator.clipboard.write([
          new ClipboardItem({ 'text/html': htmlBlob, 'text/plain': textBlob }),
        ]);
      } else {
        await navigator.clipboard.writeText(plain);
      }
      setCopiedKey('body');
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      await navigator.clipboard.writeText(plain);
      setCopiedKey('body');
      setTimeout(() => setCopiedKey(null), 2000);
    }
  };

  const handleCopyText = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleSwapMainTitle = async (draft: PressDraftRecord, candidateIndex: number) => {
    const chosen = draft.alternativeTitles[candidateIndex];
    if (!chosen) return;
    const typeLabels: Record<PressTitleType, string> = {
      A: '유형 A · 범위 확장형',
      B: '유형 B · 인프라 활용형',
      C: '유형 C · 질문 강조형',
      D: '유형 D · 성과 강조형',
    };
    const nextAlternatives = [...draft.alternativeTitles];
    nextAlternatives[candidateIndex] = {
      type: draft.selectedTitleType,
      typeLabel: typeLabels[draft.selectedTitleType] ?? `유형 ${draft.selectedTitleType}`,
      title: draft.mainTitle,
    };
    await onUpdateDraft(draft.id, {
      selectedTitleType: chosen.type,
      mainTitle: chosen.title,
      alternativeTitles: nextAlternatives,
    });
  };

  const handleRegenPhoto = async () => {
    if (!selectedDraft) return;
    const nextVariation = photoVariation + 1;
    setPhotoVariation(nextVariation);
    setRegenPhotoBusy(true);
    try {
      await onRegeneratePhoto(selectedDraft.id, photoPromptEdit, nextVariation);
    } finally {
      setRegenPhotoBusy(false);
    }
  };

  const applyPhotoFile = async (file: File | undefined) => {
    if (!selectedDraft || !file) return;
    const mime = inferMimeType(file);
    if (!mime.startsWith('image/')) {
      setErrorMsg('이미지 파일(JPEG, PNG, WEBP 등)만 적용할 수 있습니다.');
      return;
    }
    setErrorMsg(null);
    setUploadingPhoto(true);
    try {
      const base64Image = await readFileAsBase64(file);
      await onUploadPhoto(selectedDraft.id, base64Image);
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSendPipeline = async () => {
    if (!selectedDraft) return;
    setSendingPipeline(true);
    try {
      await onSendToPipeline(selectedDraft.id);
    } finally {
      setSendingPipeline(false);
    }
  };

  const handleEditorFactCheck = async () => {
    if (!selectedDraft) return;
    setFactCheckError(null);
    setFactChecking(true);
    try {
      const hasLeftInput = Boolean(pressText.trim()) || attachments.length > 0;
      const shouldUseLeft = useLeftInputAsSource && hasLeftInput;
      const revised = await onEditorFactCheckDraft(selectedDraft.id, {
        saveAsNewDraft: saveRevisedAsNew,
        overridePressText: shouldUseLeft ? pressText : '',
        overrideAttachments: shouldUseLeft
          ? attachments.map((f) => ({
              name: f.name,
              mimeType: f.mimeType,
              base64: f.base64,
            }))
          : [],
      });
      setSelectedDraftId(revised.id);
    } catch (err) {
      setFactCheckError(
        err instanceof Error ? err.message : '편집장 팩트체크 및 수정 기사 생성 중 오류가 발생했습니다.',
      );
    } finally {
      setFactChecking(false);
    }
  };

  const titleTypeLabel = (t: PressTitleType | string) => {
    switch (t) {
      case 'A':
        return '유형 A · 범위 확장형';
      case 'B':
        return '유형 B · 인프라 활용형';
      case 'C':
        return '유형 C · 질문 강조형';
      case 'D':
        return '유형 D · 성과 강조형';
      default:
        return String(t);
    }
  };

  const handleConnectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMypageBannerError(null);
    setConnectingMypage(true);
    try {
      await onConnectMypage(mypageEmail, mypagePassword);
      setMypagePassword('');
    } catch (err) {
      setMypageBannerError(err instanceof Error ? err.message : '로그인 연동 실패');
    } finally {
      setConnectingMypage(false);
    }
  };

  const handleRefreshQueueClick = async () => {
    setMypageBannerError(null);
    setRefreshingQueue(true);
    try {
      await onRefreshUnwritten(schedRelevance);
    } catch (err) {
      setMypageBannerError(err instanceof Error ? err.message : '목록 새로고침 실패');
    } finally {
      setRefreshingQueue(false);
    }
  };

  const handleSaveScheduleClick = async () => {
    setMypageBannerError(null);
    setSavingSchedule(true);
    try {
      await onSaveSchedule({
        enabled: schedEnabled,
        runTimeKst: schedTime,
        relevanceFilter: schedRelevance,
        maxPerRun: schedMaxPerRun,
        submitMode: schedSubmitMode,
        defaultCategory: schedCategory,
        defaultAuthor: schedAuthor,
        autoSendToPipeline: schedAutoPipeline,
      });
    } catch (err) {
      setMypageBannerError(err instanceof Error ? err.message : '예약 설정 저장 실패');
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleRunBatchClick = async (overrideSeqs?: number[]) => {
    setMypageBannerError(null);
    setRunningBatchNow(true);
    try {
      const seqsToUse =
        overrideSeqs && overrideSeqs.length > 0
          ? overrideSeqs
          : selectedSourceSeqs.length > 0
            ? selectedSourceSeqs
            : undefined;
      const createdIds = await onRunScheduleNow(seqsToUse);
      if (Array.isArray(createdIds) && createdIds.length > 0) {
        setSelectedDraftId(createdIds[0]);
      }
      setSelectedSourceSeqs([]);
    } catch (err) {
      setMypageBannerError(err instanceof Error ? err.message : '자동 작성 실행 실패');
    } finally {
      setRunningBatchNow(false);
    }
  };

  const handleSubmitSingleDraft = async (draftId: string, status: 'draft' | 'published') => {
    setMypageBannerError(null);
    setSubmittingMypageId(draftId);
    try {
      await onSubmitDraftToMypage(draftId, status);
    } catch (err) {
      setMypageBannerError(err instanceof Error ? err.message : '마이페이지 저장 실패');
    } finally {
      setSubmittingMypageId(null);
    }
  };

  const toggleSourceSeq = (seq: number) => {
    setSelectedSourceSeqs((prev) =>
      prev.includes(seq) ? prev.filter((item) => item !== seq) : [...prev, seq],
    );
  };

  const processedSeqSet = new Set(mypageSchedule.processedSourceSeqs || []);
  const recentCutoffDate = getKstRecentCutoff(3);
  let oldClientFiltered = 0;
  let writtenClientFiltered = 0;
  const waitingOnlyItems = mypageUnwrittenItems.filter((item) => {
    if (!isWithinRecentDaysKst(item.publishedDate, 3)) {
      oldClientFiltered += 1;
      return false;
    }
    if (processedSeqSet.has(item.seq)) {
      writtenClientFiltered += 1;
      return false;
    }
    const rel = String(item.relevance ?? '').trim();
    const crawl = String(item.crawlStatus ?? '').trim();
    if (item.publishedSlug || item.doneMark) {
      writtenClientFiltered += 1;
      return false;
    }
    if (rel === '' || rel === 'unrelated' || rel === 'unsure') return false;
    if (crawl === 'failed') return false;
    return true;
  });
  const writableWaitingItems = waitingOnlyItems.filter((item) => !isRestrictedLicense(item.license));
  const blockedLicenseItems = waitingOnlyItems.filter((item) => isRestrictedLicense(item.license));
  const writableSeqSet = new Set(writableWaitingItems.map((i) => i.seq));
  const activeSelectedSeqs = selectedSourceSeqs.filter((seq) => writableSeqSet.has(seq));
  const manualLicenseBlock = getRestrictedLicenseInfo(undefined, pressText);
  const batchBusy = runningBatchNow || mypageSchedule.isRunning;

  return (
    <div className="space-y-6">
      {/* Daily 21:00 KST ChangupBoguk MyPage Auto-Writer Reservation System */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-[#1C407D] shrink-0" />
              <h2 className="text-base font-bold text-slate-900">
                창업보국 마이페이지 미작성 기관보도자료 · 매일 오후 9시 자동 예약 작성
              </h2>
            </div>
            <div className="mt-1 text-xs text-slate-500 flex flex-wrap items-center gap-2">
              <span
                className={`font-semibold ${
                  mypageAccount.connected ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {mypageAccount.connected
                  ? `연동됨 (${mypageAccount.accountName || mypageAccount.email})`
                  : '계정 연동 필요'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                다음 예약: {mypageSchedule.enabled ? mypageSchedule.nextRunAtKst || `${schedTime} (KST)` : '일시정지'}
              </span>
              {(() => {
                const isStaleStatusError =
                  mypageSchedule.lastRunStatus === 'failed' &&
                  ((mypageAccount.connected &&
                    Boolean(mypageSchedule.lastRunMessage?.includes('연동되지 않아'))) ||
                    Boolean(
                      mypageSchedule.lastRunMessage?.includes(
                        '상업이용 금지·변경 금지·무단이용 금지',
                      ),
                    ));
                if (isStaleStatusError) return null;
                return (
                  <>
                    {mypageSchedule.lastRunAt && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          최근 실행: {new Date(mypageSchedule.lastRunAt).toLocaleString('ko-KR')}
                        </span>
                      </>
                    )}
                    {mypageSchedule.lastRunMessage && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            mypageSchedule.lastRunStatus === 'failed'
                              ? 'text-red-700 font-medium inline-flex items-center gap-1.5'
                              : 'text-slate-700'
                          }
                        >
                          {mypageSchedule.lastRunMessage}
                          {mypageSchedule.lastRunStatus === 'failed' && !mypageSchedule.isRunning && (
                            <button
                              type="button"
                              onClick={() => void onSaveSchedule({ clearRunStatus: true })}
                              className="px-1.5 py-0.5 rounded border border-red-200 bg-red-50 hover:bg-red-100 text-[11px] font-medium text-red-700 cursor-pointer"
                            >
                              초기화
                            </button>
                          )}
                        </span>
                      </>
                    )}
                  </>
                );
              })()}
            </div>
          </div>

          <a
            href="https://changupboguk.com/mypage"
            target="_blank"
            rel="noreferrer"
            className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 self-start lg:self-auto"
          >
            창업보국 마이페이지 열기
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>

        {mypageBannerError && (
          <div className="px-5 py-2.5 bg-red-50 border-b border-red-200 text-xs text-red-700 font-medium">
            {mypageBannerError}
          </div>
        )}

        <div className="grid grid-cols-1 xl:grid-cols-12 divide-y xl:divide-y-0 xl:divide-x divide-slate-200">
          {/* Left: MyPage Account Connection */}
          <div className="xl:col-span-5 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">1. 창업보국 마이페이지 계정 연동</h3>
              {mypageAccount.connected && (
                <button
                  type="button"
                  onClick={() => void onDisconnectMypage()}
                  className="text-xs font-medium text-slate-500 hover:text-red-600 cursor-pointer"
                >
                  연동 해제
                </button>
              )}
            </div>

            {!mypageAccount.connected ? (
              <form onSubmit={handleConnectSubmit} className="space-y-3">
                <p className="text-xs text-slate-500 leading-relaxed">
                  오후 9시에 <strong className="text-slate-700">changupboguk.com/mypage</strong>의 미작성 기관보도자료를 자동 조회·작성하려면 기자/편집자 계정으로 로그인 연동해 주세요.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="mypage-email" className="block text-xs font-medium text-slate-600 mb-1">
                      창업보국 이메일
                    </label>
                    <input
                      id="mypage-email"
                      type="email"
                      required
                      value={mypageEmail}
                      onChange={(e) => setMypageEmail(e.target.value)}
                      placeholder="name@example.com"
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
                    />
                  </div>
                  <div>
                    <label htmlFor="mypage-password" className="block text-xs font-medium text-slate-600 mb-1">
                      비밀번호
                    </label>
                    <input
                      id="mypage-password"
                      type="password"
                      required
                      value={mypagePassword}
                      onChange={(e) => setMypagePassword(e.target.value)}
                      placeholder="비밀번호 입력"
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={connectingMypage}
                  className="px-4 py-2 bg-[#1C407D] hover:bg-[#153263] disabled:opacity-60 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  {connectingMypage && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {connectingMypage ? '로그인 확인 중...' : '창업보국 마이페이지 연동하기'}
                </button>
              </form>
            ) : (
              <div className="space-y-3">
                <div className="text-xs text-slate-600 space-y-1.5">
                  <div className="flex items-center justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-500">연동 계정</span>
                    <span className="font-semibold text-slate-900">
                      {mypageAccount.accountName} ({mypageAccount.email})
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-500">저장 권한</span>
                    <span className="font-medium text-slate-800">
                      {mypageAccount.isStaff ? '편집국(직접 저장/발행)' : '기자(초안·승인요청)'}
                    </span>
                  </div>
                  <div className="flex items-start justify-between gap-3 py-1.5">
                    <div>
                      <div className="text-slate-600 font-medium">
                        미작성 · &lsquo;대기&rsquo; 상태 보도자료 (최근 3일 이내 · {recentCutoffDate}~)
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5 font-mono tabular-nums">
                        {refreshingQueue
                          ? '최근 3일 이내 대기 자료만 찾는 중...'
                          : mypageSchedule.lastScanTotalChecked !== undefined
                            ? `총 ${mypageSchedule.lastScanTotalChecked}건 중 작성 가능 ${writableWaitingItems.length}건 · 차단(저작권 제한 ${blockedLicenseItems.length}) · 제외(3일 초과 ${
                                (mypageSchedule.lastScanExcludedOld ?? 0) + oldClientFiltered
                              } · 기작성 ${
                                (mypageSchedule.lastScanExcludedWritten ?? 0) + writtenClientFiltered
                              } · 무관 ${mypageSchedule.lastScanExcludedUnrelated ?? 0} · 미정 ${mypageSchedule.lastScanExcludedUndecided ?? 0})`
                            : '최근 3일 이내 · 상업이용/변경/무단이용 금지 및 완료/작성중/무관/미정 자동 차단'}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono tabular-nums font-semibold text-[#1C407D]">
                        {writableWaitingItems.length}건 작성 가능
                      </div>
                      {blockedLicenseItems.length > 0 && (
                        <div className="text-[11px] font-mono tabular-nums text-red-600">
                          {blockedLicenseItems.length}건 작성 차단
                        </div>
                      )}
                      <button
                        type="button"
                        disabled={refreshingQueue}
                        onClick={handleRefreshQueueClick}
                        className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#1C407D] hover:underline disabled:opacity-50 cursor-pointer"
                      >
                        {refreshingQueue ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3 h-3" />
                        )}
                        최근 3일 대기 목록 다시 찾기
                      </button>
                    </div>
                  </div>
                </div>

                <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={batchBusy || writableWaitingItems.length === 0}
                    onClick={() => void handleRunBatchClick(writableWaitingItems.map((i) => i.seq))}
                    className="px-3.5 py-2 bg-[#1C407D] hover:bg-[#153263] disabled:opacity-50 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    {batchBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Play className="w-3.5 h-3.5" />
                    )}
                    {batchBusy
                      ? '대기 보도자료 기사 작성 중...'
                      : `작성 가능 ${writableWaitingItems.length}건 바로 기사로 쓰기`}
                  </button>
                  {mypageSchedule.lastUnwrittenScanAt && (
                    <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                      최근 탐색 {new Date(mypageSchedule.lastUnwrittenScanAt).toLocaleTimeString('ko-KR')}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Right: 21:00 KST Daily Reservation Rules */}
          <div className="xl:col-span-7 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                2. 매일 오후 9시(21:00 KST) 자동 작성 예약 규칙
              </h3>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={schedEnabled}
                  onChange={(e) => {
                    const nextChecked = e.target.checked;
                    setSchedEnabled(nextChecked);
                    void onSaveSchedule({ enabled: nextChecked }).catch((err) => {
                      setSchedEnabled(!nextChecked);
                      setMypageBannerError(
                        err instanceof Error ? err.message : '예약 활성화 상태 저장 실패',
                      );
                    });
                  }}
                  className="rounded border-slate-300 text-[#1C407D]"
                />
                매일 예약 실행 활성화
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="sched-time" className="block text-xs font-medium text-slate-600 mb-1">
                  매일 실행 시각 (KST)
                </label>
                <input
                  id="sched-time"
                  type="time"
                  value={schedTime}
                  onChange={(e) => setSchedTime(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
                />
              </div>

              <div>
                <label htmlFor="sched-rel" className="block text-xs font-medium text-slate-600 mb-1">
                  보도자료 추출 대상
                </label>
                <select
                  id="sched-rel"
                  value={schedRelevance}
                  onChange={(e) => setSchedRelevance(e.target.value as 'related' | 'all')}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
                >
                  <option value="related">창업 관련 · 대기 상태만</option>
                  <option value="all">전체 기관 · 대기 상태만</option>
                </select>
              </div>

              <div>
                <label htmlFor="sched-max" className="block text-xs font-medium text-slate-600 mb-1">
                  1회 최대 작성 건수
                </label>
                <select
                  id="sched-max"
                  value={schedMaxPerRun}
                  onChange={(e) => setSchedMaxPerRun(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
                >
                  <option value={3}>최대 3건</option>
                  <option value={5}>최대 5건</option>
                  <option value={10}>최대 10건</option>
                  <option value={20}>최대 20건</option>
                  <option value={50}>대기 전체 (최대 50건)</option>
                </select>
              </div>

              <div>
                <label htmlFor="sched-submit" className="block text-xs font-medium text-slate-600 mb-1">
                  마이페이지 반영 방식
                </label>
                <select
                  id="sched-submit"
                  value={schedSubmitMode}
                  onChange={(e) => setSchedSubmitMode(e.target.value as MypageSubmitMode)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
                >
                  <option value="draft">마이페이지 임시저장</option>
                  <option value="publish">즉시 발행/승인요청</option>
                  <option value="local-only">로컬 초안만 저장</option>
                </select>
              </div>

              <div>
                <label htmlFor="sched-cat" className="block text-xs font-medium text-slate-600 mb-1">
                  기본 카테고리
                </label>
                <select
                  id="sched-cat"
                  value={schedCategory}
                  onChange={(e) => setSchedCategory(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
                >
                  <option value="정책">정책</option>
                  <option value="스타트업">스타트업</option>
                  <option value="투자">투자</option>
                  <option value="글로벌">글로벌</option>
                  <option value="심층보도">심층보도</option>
                </select>
              </div>

              <div>
                <label htmlFor="sched-author" className="block text-xs font-medium text-slate-600 mb-1">
                  기본 작성 기자명
                </label>
                <input
                  id="sched-author"
                  type="text"
                  value={schedAuthor}
                  onChange={(e) => setSchedAuthor(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={schedAutoPipeline}
                  onChange={(e) => setSchedAutoPipeline(e.target.checked)}
                  className="rounded border-slate-300 text-[#1C407D]"
                />
                작성 완료 후 네이버 카페 · 유튜브 영상 파이프라인까지 자동 연계
              </label>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={savingSchedule}
                  onClick={handleSaveScheduleClick}
                  className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 text-slate-800 text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
                >
                  {savingSchedule ? '저장 중...' : '예약 설정 저장'}
                </button>
                <button
                  type="button"
                  disabled={batchBusy || !mypageAccount.connected || writableWaitingItems.length === 0}
                  onClick={() =>
                    void handleRunBatchClick(
                      activeSelectedSeqs.length > 0 ? activeSelectedSeqs : undefined,
                    )
                  }
                  className="px-4 py-2 bg-[#1C407D] hover:bg-[#153263] disabled:opacity-50 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  {batchBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Play className="w-3.5 h-3.5" />
                  )}
                  {batchBusy
                    ? '미작성 보도자료 자동 작성 중...'
                    : activeSelectedSeqs.length > 0
                      ? `선택한 ${activeSelectedSeqs.length}건 즉시 기사 작성`
                      : '지금 바로 작성 가능 기사 자동 작성'}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Waiting ('대기') Press Releases Queue Table */}
        {mypageAccount.connected && (() => {
          const allSelected =
            writableWaitingItems.length > 0 &&
            writableWaitingItems.every((item) => activeSelectedSeqs.includes(item.seq));
          const oldEx = (mypageSchedule.lastScanExcludedOld ?? 0) + oldClientFiltered;
          const writtenEx = (mypageSchedule.lastScanExcludedWritten ?? 0) + writtenClientFiltered;
          const unrelatedEx = mypageSchedule.lastScanExcludedUnrelated ?? 0;
          const undecidedEx = mypageSchedule.lastScanExcludedUndecided ?? 0;
          const excludedCount = oldEx + writtenEx + unrelatedEx + undecidedEx;
          return (
            <div className="border-t border-slate-200">
              <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-800">
                  창업보국 마이페이지 &lsquo;대기&rsquo; 기관보도자료 (최근 3일 이내 · {recentCutoffDate}~ · 상업이용/변경/무단이용 금지 차단)
                </span>
                <span className="text-slate-500 font-mono tabular-nums">
                  작성 가능 {writableWaitingItems.length}건
                  {blockedLicenseItems.length > 0
                    ? ` · 저작권 차단 ${blockedLicenseItems.length}건`
                    : ''}
                  {excludedCount > 0
                    ? ` · 제외(3일 초과 ${oldEx} · 무관 ${unrelatedEx} · 미정 ${undecidedEx} · 기작성 ${writtenEx})`
                    : ''}
                  {activeSelectedSeqs.length > 0 ? ` · ${activeSelectedSeqs.length}건 선택됨` : ''}
                </span>
              </div>

              {waitingOnlyItems.length === 0 ? (
                <div className="px-5 py-6 text-center text-xs text-slate-500">
                  {refreshingQueue
                    ? "최근 3일 이내 기관보도자료 중 '대기' 상태로 표기된 항목만 자동으로 찾고 있습니다..."
                    : "최근 3일 이내 창업보국 마이페이지에 '대기' 표기된 미작성 기관보도자료가 없습니다. (3일 초과·무관·미정·작성중·완료 자동 제외됨)"}
                </div>
              ) : (
                <div className="max-h-72 overflow-y-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-white sticky top-0 border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-2 pl-5 pr-2 w-8">
                          <input
                            type="checkbox"
                            disabled={writableWaitingItems.length === 0}
                            checked={allSelected}
                            onChange={() => {
                              if (allSelected) {
                                setSelectedSourceSeqs([]);
                              } else {
                                setSelectedSourceSeqs(writableWaitingItems.map((i) => i.seq));
                              }
                            }}
                            aria-label="작성 가능한 대기 보도자료 전체 선택"
                          />
                        </th>
                        <th className="py-2 px-2 w-20 font-semibold text-center">상태</th>
                        <th className="py-2 px-2 font-semibold">제목</th>
                        <th className="py-2 px-2 w-36 font-semibold">기관</th>
                        <th className="py-2 px-2 w-28 font-semibold">게시일</th>
                        <th className="py-2 pl-2 pr-5 w-20 text-right font-semibold">번호</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {waitingOnlyItems.map((item) => {
                        const licenseInfo = getRestrictedLicenseInfo(item.license);
                        const isBlocked = Boolean(licenseInfo);
                        const checked = !isBlocked && activeSelectedSeqs.includes(item.seq);
                        const licenseTag = getRestrictedLicenseTag(item.license);
                        return (
                          <tr
                            key={item.seq}
                            title={licenseInfo ? licenseInfo.reason : undefined}
                            onClick={() => {
                              if (isBlocked) {
                                setMypageBannerError(
                                  `#${item.seq} [${licenseInfo?.shortLabel}] 보도는 저작권 제한으로 기사 작성이 차단되었습니다.`,
                                );
                                return;
                              }
                              toggleSourceSeq(item.seq);
                            }}
                            className={
                              isBlocked
                                ? 'bg-slate-50/70 opacity-65 cursor-not-allowed'
                                : 'hover:bg-slate-50 cursor-pointer'
                            }
                          >
                            <td className="py-2.5 pl-5 pr-2">
                              <input
                                type="checkbox"
                                disabled={isBlocked}
                                checked={checked}
                                onChange={() => {}}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (isBlocked) return;
                                  toggleSourceSeq(item.seq);
                                }}
                                aria-label={
                                  isBlocked
                                    ? `${item.title} (${licenseInfo?.shortLabel} 작성 차단)`
                                    : `${item.title} 선택`
                                }
                              />
                            </td>
                            <td className="py-2.5 px-2 text-center whitespace-nowrap">
                              {isBlocked ? (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-red-50 border border-red-200 text-[11px] font-semibold text-red-700">
                                  <Lock className="w-2.5 h-2.5" />
                                  작성불가
                                </span>
                              ) : (
                                <span className="font-semibold text-[#1C407D]">대기</span>
                              )}
                            </td>
                            <td className="py-2.5 px-2 text-slate-900 font-medium">
                              <span className="line-clamp-1">
                                {licenseTag && (
                                  <span className={`${licenseTag.colorClass} font-semibold mr-1.5`}>
                                    [{licenseTag.label} · 작성차단]
                                  </span>
                                )}
                                <span className={isBlocked ? 'line-through text-slate-400' : ''}>
                                  {item.title}
                                </span>
                              </span>
                            </td>
                            <td className="py-2.5 px-2 font-medium text-slate-600 truncate max-w-[144px]">
                              {item.sourceName}
                            </td>
                            <td className="py-2.5 px-2 font-mono tabular-nums text-slate-500">
                              {item.publishedDate || '-'}
                            </td>
                            <td className="py-2.5 pl-2 pr-5 text-right font-mono tabular-nums text-slate-400">
                              #{item.seq}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })()}
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Left Column: Press Release + PDF Input & Draft History */}
      <div className="xl:col-span-5 space-y-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="text-base font-bold text-slate-900">기관 보도자료 · HWP · PDF 수동 즉시 작성</h2>
            <p className="text-xs text-slate-500 mt-1">
              보도자료 텍스트와 첨부 HWP·HWPX·PDF를 교차 분석해 창업보국 고정 양식 기사와 16:9 보도 사진을 함께 생성합니다.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="press-category" className="block text-xs font-semibold text-slate-700 mb-1">
                기사 카테고리
              </label>
              <select
                id="press-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
              >
                <option value="정책">정책</option>
                <option value="스타트업">스타트업</option>
                <option value="투자">투자</option>
                <option value="글로벌">글로벌</option>
                <option value="심층보도">심층보도</option>
              </select>
            </div>

            <div>
              <label htmlFor="press-author" className="block text-xs font-semibold text-slate-700 mb-1">
                작성 기자명
              </label>
              <input
                id="press-author"
                type="text"
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="press-target" className="block text-xs font-semibold text-slate-700 mb-1">
                핵심 타깃 기업군
              </label>
              <select
                id="press-target"
                value={targetCompanyType}
                onChange={(e) => setTargetCompanyType(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
              >
                <option value="스타트업·중소기업">스타트업 · 중소기업</option>
                <option value="벤처기업·테크기업">벤처기업 · 테크기업</option>
                <option value="AI 기업·스타트업">AI 기업 · 스타트업</option>
                <option value="소상공인·소기업">소상공인 · 소기업</option>
                <option value="창업기업·예비창업자">창업기업 · 예비창업자</option>
              </select>
            </div>

            <div>
              <label htmlFor="press-title-type" className="block text-xs font-semibold text-slate-700 mb-1">
                메인 제목 유형
              </label>
              <select
                id="press-title-type"
                value={preferredTitleType}
                onChange={(e) => setPreferredTitleType(e.target.value as 'auto' | PressTitleType)}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
              >
                <option value="auto">AI 최적 유형 자동 선택</option>
                <option value="A">유형 A (범위 확장형)</option>
                <option value="B">유형 B (인프라 활용형)</option>
                <option value="C">유형 C (질문 강조형)</option>
                <option value="D">유형 D (성과 강조형)</option>
              </select>
            </div>
          </div>

          {/* HWP, PDF & Image Attachment Input */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              보도자료 첨부 파일 (HWP · HWPX · PDF · JPEG 등 모든 이미지 허용)
            </label>
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                void handleAttachmentUpload(e.dataTransfer.files);
              }}
              className={`flex flex-col items-center justify-center p-4 border border-dashed rounded-lg cursor-pointer transition-colors ${
                isDragging
                  ? 'border-[#1C407D] bg-[#1C407D]/5'
                  : 'border-slate-300 hover:border-[#1C407D] bg-slate-50 hover:bg-slate-100/70'
              }`}
            >
              <Upload className="w-5 h-5 text-slate-500 mb-1" />
              <span className="text-xs font-medium text-slate-700 text-center">
                클릭하거나 파일을 끌어다 놓아 HWP · HWPX · PDF · 이미지(JPEG, PNG 등)를 첨부하세요
              </span>
              <span className="text-[11px] text-slate-400 mt-0.5 text-center">
                한글(HWP·HWPX), PDF 및 이미지 내 본문·표·통계·일정을 교차 분석하며 출처는 기사 하단 [참고문헌 및 출처]로 정리됩니다.
              </span>
              <input
                type="file"
                accept=".hwp,.hwpx,application/x-hwp,application/haansofthwp,application/vnd.hancom.hwp,application/vnd.hancom.hwpx,application/pdf,.pdf,image/*,.jpg,.jpeg,.png,.webp,.gif,.bmp,.tif,.tiff,.heic,.avif"
                multiple
                onChange={(e) => void handleAttachmentUpload(e.target.files)}
                className="hidden"
              />
            </label>

            {attachments.length > 0 && (
              <div className="mt-2 space-y-1.5">
                {attachments.map((file, idx) => (
                  <div
                    key={`${file.name}-${idx}`}
                    className="flex items-center justify-between px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-md text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {file.mimeType.startsWith('image/') ? (
                        <img
                          src={file.base64}
                          alt={file.name}
                          className="w-6 h-6 rounded object-cover border border-slate-200 shrink-0"
                        />
                      ) : (
                        <FileText className="w-3.5 h-3.5 text-[#1C407D] shrink-0" />
                      )}
                      <span className="truncate font-medium text-slate-800">{file.name}</span>
                      <span className="text-slate-400 font-mono tabular-nums shrink-0">
                        {(file.size / 1024).toFixed(0)}KB
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-slate-400 hover:text-red-600 p-0.5 cursor-pointer"
                      aria-label="첨부 파일 제거"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Press Release Body Text */}
          <div>
            <label htmlFor="press-body-text" className="block text-xs font-semibold text-slate-700 mb-1.5">
              기관 보도자료 원문 텍스트
            </label>
            <textarea
              id="press-body-text"
              rows={9}
              value={pressText}
              onChange={(e) => setPressText(e.target.value)}
              placeholder="중소벤처기업부, 지자체, 창업진흥원, 관세청 등의 보도자료 원문을 붙여넣으세요. (HWP·HWPX·PDF 또는 이미지만 첨부하고 비워두셔도 생성됩니다)"
              className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1C407D]/20 leading-relaxed"
            />
          </div>

          {manualLicenseBlock && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 font-semibold flex items-center gap-2">
              <Lock className="w-4 h-4 shrink-0" />
              <span>{manualLicenseBlock.reason}</span>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 font-medium">
              {errorMsg}
            </div>
          )}

          <button
            type="button"
            disabled={generating || Boolean(manualLicenseBlock)}
            onClick={handleGenerate}
            className="w-full py-2.5 px-4 bg-[#1C407D] hover:bg-[#153263] disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold rounded-lg flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            {generating ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : manualLicenseBlock ? (
              <Lock className="w-4 h-4" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            {manualLicenseBlock
              ? `기사 생성 차단됨 (${manualLicenseBlock.shortLabel})`
              : generating
                ? '보도자료 분석 · 기사 및 ChatGPT 16:9 실사 프롬프트 생성 중...'
                : '창업보국 양식 기사 + ChatGPT 16:9 실사 프롬프트 생성'}
          </button>

          {/* Newspaper Editor-in-Chief Fact-Check & Revised Article Generator */}
          <div className="pt-3 border-t border-slate-200 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                <ShieldCheck className="w-4 h-4 text-[#1C407D] shrink-0" />
                <span>신문사 편집장 팩트체크 · 수정 기사 생성</span>
              </div>
              {selectedDraft?.editorFactCheck && (
                <span className="text-[11px] font-mono tabular-nums font-semibold text-emerald-700">
                  일치율 {selectedDraft.editorFactCheck.matchScore}%
                </span>
              )}
            </div>

            {selectedDraft ? (
              <>
                <p className="text-[11px] text-slate-600 leading-relaxed line-clamp-1">
                  검수 대상 기사: <strong className="text-slate-900">{selectedDraft.mainTitle}</strong>
                </p>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  원문과 대조해 과장 표현·허위·가상 인용·수치 오류를 2단계로 정밀 검증하고 사실에 맞춘 새 수정 기사를 생성합니다.
                </p>

                <div className="space-y-1.5 text-xs text-slate-700">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={saveRevisedAsNew}
                      onChange={(e) => setSaveRevisedAsNew(e.target.checked)}
                      className="rounded border-slate-300 text-[#1C407D]"
                    />
                    <span>원본 초안을 유지하고 [수정 기사] 새 초안으로 생성</span>
                  </label>

                  {(pressText.trim().length > 0 || attachments.length > 0) && (
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={useLeftInputAsSource}
                        onChange={(e) => setUseLeftInputAsSource(e.target.checked)}
                        className="rounded border-slate-300 text-[#1C407D]"
                      />
                      <span>현재 위 입력란의 원문·첨부 파일 기준으로 대조</span>
                    </label>
                  )}
                </div>

                {factCheckError && (
                  <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 font-medium">
                    {factCheckError}
                  </div>
                )}

                <button
                  type="button"
                  disabled={factChecking || generating || Boolean(manualLicenseBlock)}
                  onClick={() => void handleEditorFactCheck()}
                  className="w-full py-2 px-3.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-lg flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  {factChecking ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ShieldCheck className="w-3.5 h-3.5" />
                  )}
                  {factChecking
                    ? '원문 대조 과장·허위 정밀 검증 및 수정 기사 생성 중...'
                    : '원문 대조 팩트체크 (과장·허위 검증) · 수정 기사 만들기'}
                </button>
              </>
            ) : (
              <p className="text-[11px] text-slate-500 leading-relaxed">
                기사를 먼저 생성하거나 아래 초안 목록에서 기사를 선택하면 보도자료 원본과 정보를 대조해 과장·허위사실을 검증한 수정 기사를 만들 수 있습니다.
              </p>
            )}
          </div>
        </div>

        {/* Draft History */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">작성된 기사 초안 목록</h3>
            <span className="text-xs text-slate-500 font-mono tabular-nums">{drafts.length}건</span>
          </div>

          {drafts.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              보도자료 또는 PDF를 입력해 첫 창업보국 기사를 생성해 보세요.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[380px] overflow-y-auto">
              {drafts.map((d) => {
                const active = selectedDraft?.id === d.id;
                return (
                  <div
                    key={d.id}
                    onClick={() => setSelectedDraftId(d.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedDraftId(d.id);
                      }
                    }}
                    className={`p-3.5 flex items-start justify-between gap-3 cursor-pointer transition-colors ${
                      active ? 'bg-slate-50' : 'hover:bg-slate-50/70'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-[#1C407D]">{d.category}</span>
                        <span aria-hidden="true">·</span>
                        <span>유형 {d.selectedTitleType}</span>
                        {d.isRevisedDraft && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-semibold text-emerald-700">
                              편집장 수정본{d.editorFactCheck ? ` ${d.editorFactCheck.matchScore}%` : ''}
                            </span>
                          </>
                        )}
                        {d.sourceSeq && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">#{d.sourceSeq}</span>
                          </>
                        )}
                        {d.mypageStatus === 'draft' && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-emerald-700 font-medium">마이페이지 임시저장됨</span>
                          </>
                        )}
                        {d.mypageStatus === 'published' && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-emerald-700 font-medium">마이페이지 발행요청됨</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {new Date(d.createdAt).toLocaleDateString('ko-KR')}
                        </span>
                      </div>
                      <div className="mt-1 text-sm font-semibold text-slate-900 line-clamp-2">
                        {d.mainTitle}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void onDeleteDraft(d.id);
                      }}
                      className="p-1.5 text-slate-400 hover:text-red-600 rounded cursor-pointer shrink-0"
                      aria-label="초안 삭제"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Right Column: Generated Article Preview, 16:9 Photo, Copy & Export */}
      <div className="xl:col-span-7 space-y-6">
        {!selectedDraft ? (
          <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
            <FileText className="w-8 h-8 text-slate-400 mx-auto" />
            <h3 className="mt-3 text-sm font-semibold text-slate-800">생성된 기사가 여기에 표시됩니다</h3>
            <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
              좌측에서 보도자료 텍스트나 PDF를 입력하고 생성을 누르면 창업보국 고정 양식(대제목·부제·리드·3개 섹션·스타트업 실전 팁·지자체 시사점·결론)과 16:9 보도 사진이 완성됩니다.
            </p>
          </div>
        ) : (
          <>
            {/* Top Action Bar for ChangupBoguk MyPage & Pipeline Export */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopyText('title', selectedDraft.mainTitle)}
                  className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  {copiedKey === 'title' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedKey === 'title' ? '제목 복사됨' : '제목 복사'}
                </button>

                <button
                  type="button"
                  onClick={() => handleCopyRichHtml(selectedDraft)}
                  className="px-3.5 py-2 bg-[#1C407D] hover:bg-[#153263] text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  {copiedKey === 'body' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedKey === 'body' ? '서식 본문 복사됨' : '창업보국 마이페이지용 본문 복사 (서식 유지)'}
                </button>

                {mypageAccount.connected && (
                  <button
                    type="button"
                    disabled={submittingMypageId === selectedDraft.id}
                    onClick={() => void handleSubmitSingleDraft(selectedDraft.id, 'draft')}
                    className="px-3 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    {submittingMypageId === selectedDraft.id && (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    )}
                    {selectedDraft.mypageStatus === 'draft'
                      ? '마이페이지 임시저장 갱신'
                      : '마이페이지에 임시저장'}
                  </button>
                )}

                <a
                  href="https://changupboguk.com/mypage"
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap"
                >
                  마이페이지 열기
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>

                <button
                  type="button"
                  disabled={factChecking || generating}
                  onClick={() => void handleEditorFactCheck()}
                  className="px-3 py-2 bg-amber-50 border border-amber-300 hover:bg-amber-100 disabled:opacity-60 text-amber-900 text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  {factChecking ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ShieldCheck className="w-3.5 h-3.5 text-amber-700" />
                  )}
                  {factChecking ? '편집장 팩트체크 중...' : '편집장 팩트체크 · 수정 기사 생성'}
                </button>
              </div>

              <button
                type="button"
                disabled={sendingPipeline}
                onClick={handleSendPipeline}
                className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                {sendingPipeline ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                네이버 카페 · 유튜브 파이프라인으로 보내기
              </button>
            </div>

            {factCheckError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 font-medium">
                {factCheckError}
              </div>
            )}

            {/* 16:9 Photorealistic News Image Card */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <ImageIcon className="w-4 h-4 text-[#1C407D]" />
                  <span className="font-semibold text-slate-900">16:9 기사 보도 사진 (실사판)</span>
                  <span className="text-slate-400">·</span>
                  <span className="text-slate-500">
                    {selectedDraft.photoEngine === 'chatgpt-upload'
                      ? 'ChatGPT 16:9 실사 이미지 적용됨 (1920×1080)'
                      : selectedDraft.photoEngine === 'openai'
                        ? 'OpenAI API 기사 맞춤 16:9 실사 생성 완료'
                        : selectedDraft.photoEngine === 'openverse' || selectedDraft.photoEngine === 'wikimedia'
                          ? '기사 내용 맞춤 16:9 실사 보도사진 적용됨 (1920×1080)'
                          : '16:9 실사 기본 이미지 (갱신 버튼으로 기사 맞춤 교체 가능)'}
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    disabled={regenPhotoBusy}
                    onClick={handleRegenPhoto}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1C407D] hover:underline disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${regenPhotoBusy ? 'animate-spin' : ''}`} />
                    기사 맞춤 사진 갱신
                  </button>
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-[#1C407D] cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    ChatGPT 이미지 적용
                    <input
                      type="file"
                      accept="image/*,.jpg,.jpeg,.png,.webp,.gif,.bmp,.tif,.tiff,.heic,.avif"
                      onChange={(e) => {
                        void applyPhotoFile(e.target.files?.[0]);
                        e.currentTarget.value = '';
                      }}
                      className="hidden"
                    />
                  </label>

                  {selectedDraft.photoUrl && (
                    <a
                      href={selectedDraft.photoUrl}
                      download={`changupboguk-press-${selectedDraft.id}.jpg`}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1C407D] hover:underline"
                    >
                      <Download className="w-3.5 h-3.5" />
                      16:9 사진 다운로드
                    </a>
                  )}
                </div>
              </div>

              <div
                tabIndex={0}
                onDragOver={(e) => {
                  e.preventDefault();
                  setPhotoDropActive(true);
                }}
                onDragLeave={() => setPhotoDropActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setPhotoDropActive(false);
                  void applyPhotoFile(e.dataTransfer.files?.[0]);
                }}
                onPaste={(e) => {
                  const items = Array.from(e.clipboardData?.items ?? []);
                  const imgItem = items.find((it) => it.type.startsWith('image/'));
                  const file = imgItem?.getAsFile();
                  if (file) {
                    e.preventDefault();
                    void applyPhotoFile(file);
                  }
                }}
                className={`aspect-video w-full bg-slate-900 overflow-hidden relative focus:outline-none ${
                  photoDropActive ? 'ring-2 ring-inset ring-[#1C407D]' : ''
                }`}
                title="ChatGPT에서 만든 이미지를 여기에 드래그하거나 클릭 후 Ctrl+V로 바로 붙여넣을 수 있습니다."
              >
                <ArticleCover
                  key={selectedDraft.photoUrl}
                  src={selectedDraft.photoUrl}
                  alt={selectedDraft.mainTitle}
                  className="w-full h-full"
                />
                {(uploadingPhoto || regenPhotoBusy) && (
                  <div className="absolute inset-0 bg-slate-950/60 flex items-center justify-center text-white text-xs font-semibold gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {uploadingPhoto
                      ? 'ChatGPT 이미지 16:9(1920×1080) 최적화 적용 중...'
                      : '기사 내용에 맞는 16:9 실사 보도사진 새로 생성·갱신 중...'}
                  </div>
                )}
              </div>

              <div className="p-4 bg-slate-50 border-t border-slate-200 space-y-3">
                {/* Free ChatGPT 16:9 Photorealistic Generator Workflow */}
                <div className="p-3 bg-white border border-slate-200 rounded-lg space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">
                      ChatGPT 무료 16:9 실사 보도사진 만들기 (기관 보도자료 기반)
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleCopyText('chatgpt', chatgptKoPromptEdit)}
                        className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-md flex items-center gap-1 cursor-pointer"
                      >
                        {copiedKey === 'chatgpt' ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                        {copiedKey === 'chatgpt' ? '프롬프트 복사됨' : '프롬프트 복사'}
                      </button>
                      <a
                        href={`https://chatgpt.com/?q=${encodeURIComponent(chatgptKoPromptEdit)}`}
                        target="_blank"
                        rel="noreferrer"
                        onClick={() => {
                          void navigator.clipboard?.writeText(chatgptKoPromptEdit);
                          setCopiedKey('chatgpt');
                          setTimeout(() => setCopiedKey(null), 2500);
                        }}
                        className="px-3 py-1 bg-[#1C407D] hover:bg-[#153263] text-white text-xs font-semibold rounded-md inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        ChatGPT에서 무료 16:9 실사 생성
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>

                  <textarea
                    rows={2}
                    value={chatgptKoPromptEdit}
                    onChange={(e) => setChatgptKoPromptEdit(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-md text-slate-800 leading-relaxed"
                  />

                  <p className="text-[11px] text-slate-500">
                    버튼을 누르면 보도자료 맞춤 실사 프롬프트가 ChatGPT로 전달됩니다. 생성된 사진을 복사해 위 이미지 영역을 클릭 후 <strong className="text-slate-700">Ctrl+V</strong> 하거나 <strong className="text-slate-700">ChatGPT 이미지 적용</strong>으로 올리면 자동으로 16:9(1920×1080) JPG로 맞춰집니다.
                  </p>
                </div>

                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span>이미지 크레딧 표기: <strong className="text-slate-800">{selectedDraft.imageCredit}</strong></span>
                  <button
                    type="button"
                    onClick={() => handleCopyText('credit', selectedDraft.imageCredit)}
                    className="text-[#1C407D] hover:underline font-medium cursor-pointer"
                  >
                    {copiedKey === 'credit' ? '복사됨' : '크레딧 복사'}
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={photoPromptEdit}
                    onChange={(e) => setPhotoPromptEdit(e.target.value)}
                    placeholder="16:9 보도 사진 장면 프롬프트..."
                    className="flex-1 px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800"
                  />
                  <button
                    type="button"
                    disabled={regenPhotoBusy}
                    onClick={handleRegenPhoto}
                    className="px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-60 text-slate-800 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    {regenPhotoBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                    {openaiConfigured ? 'OpenAI 16:9 사진 새로 생성' : '기사 내용에 맞게 사진 갱신'}
                  </button>
                </div>
              </div>
            </div>

            {/* Newspaper Editor-in-Chief Fact-Check Audit Report */}
            {selectedDraft.editorFactCheck && (() => {
              const report = selectedDraft.editorFactCheck;
              const verdictMeta =
                report.verdict === 'matched'
                  ? {
                      label: '원문 정보 일치 검증 완료',
                      badgeClass: 'bg-emerald-50 border-emerald-200 text-emerald-800',
                    }
                  : report.verdict === 'minor_mismatch'
                    ? {
                        label: '일부 불일치 · 과장 표현 수정 완료',
                        badgeClass: 'bg-amber-50 border-amber-200 text-amber-800',
                      }
                    : {
                        label: '중대 사실 불일치 전면 교정 완료',
                        badgeClass: 'bg-red-50 border-red-200 text-red-800',
                      };
              const hasOriginalInList =
                report.originalDraftId &&
                report.originalDraftId !== selectedDraft.id &&
                drafts.some((d) => d.id === report.originalDraftId);

              return (
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-[#1C407D] shrink-0" />
                      <h3 className="text-sm font-bold text-slate-900">
                        신문사 편집장 팩트체크 검수 리포트
                      </h3>
                      <span
                        className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${verdictMeta.badgeClass}`}
                      >
                        {verdictMeta.label}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[11px] font-mono tabular-nums font-semibold text-slate-800">
                        원문 일치율 {report.matchScore}%
                      </span>
                    </div>

                    <div className="flex items-center gap-2 text-[11px] text-slate-500">
                      {hasOriginalInList && report.originalDraftId && (
                        <button
                          type="button"
                          onClick={() => setSelectedDraftId(report.originalDraftId!)}
                          className="px-2.5 py-1 rounded bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-semibold cursor-pointer"
                        >
                          수정 전 원본 기사 보기
                        </button>
                      )}
                      <span className="font-mono tabular-nums">
                        {new Date(report.checkedAt).toLocaleString('ko-KR')}
                      </span>
                    </div>
                  </div>

                  <div className="p-5 space-y-4">
                    <p className="text-xs leading-relaxed text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-3">
                      <strong className="text-slate-900">편집장 총평:</strong> {report.editorSummary}
                    </p>

                    {(typeof report.exaggerationsCount === 'number' ||
                      typeof report.falsehoodsCount === 'number' ||
                      typeof report.correctionsCount === 'number') && (
                      <div className="grid grid-cols-3 gap-2 text-xs">
                        <div className="px-3 py-2 rounded-lg bg-orange-50/70 border border-orange-200 flex items-center justify-between">
                          <span className="text-orange-900 font-medium">과장·비약 교정</span>
                          <span className="font-mono tabular-nums font-bold text-orange-800">
                            {report.exaggerationsCount ?? 0}건
                          </span>
                        </div>
                        <div className="px-3 py-2 rounded-lg bg-red-50/70 border border-red-200 flex items-center justify-between">
                          <span className="text-red-900 font-medium">허위·추측 삭제</span>
                          <span className="font-mono tabular-nums font-bold text-red-800">
                            {report.falsehoodsCount ?? 0}건
                          </span>
                        </div>
                        <div className="px-3 py-2 rounded-lg bg-amber-50/70 border border-amber-200 flex items-center justify-between">
                          <span className="text-amber-900 font-medium">수치·사실 교정</span>
                          <span className="font-mono tabular-nums font-bold text-amber-800">
                            {report.correctionsCount ?? 0}건
                          </span>
                        </div>
                      </div>
                    )}

                    {report.findings.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-xs font-semibold text-slate-800">
                          보도자료 원본 대조 · 수정 내역 ({report.findings.length}건)
                        </div>
                        <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                          {report.findings.map((finding, idx) => {
                            const statusStyle =
                              finding.status === 'verified'
                                ? {
                                    text: '원문 일치',
                                    cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
                                    icon: <CheckCircle2 className="w-3 h-3 shrink-0" />,
                                  }
                                : finding.status === 'exaggerated'
                                  ? {
                                      text: '과장·비약 수정',
                                      cls: 'bg-orange-50 text-orange-800 border-orange-200',
                                      icon: <AlertTriangle className="w-3 h-3 shrink-0" />,
                                    }
                                  : finding.status === 'removed'
                                    ? {
                                        text: '허위·추측 삭제',
                                        cls: 'bg-red-50 text-red-700 border-red-200',
                                        icon: <AlertTriangle className="w-3 h-3 shrink-0" />,
                                      }
                                    : finding.status === 'added'
                                      ? {
                                          text: '누락·단서 보완',
                                          cls: 'bg-blue-50 text-blue-700 border-blue-200',
                                          icon: <ShieldCheck className="w-3 h-3 shrink-0" />,
                                        }
                                      : {
                                          text: '사실 오류 수정',
                                          cls: 'bg-amber-50 text-amber-800 border-amber-200',
                                          icon: <AlertTriangle className="w-3 h-3 shrink-0" />,
                                        };

                            return (
                              <div key={idx} className="p-3 bg-white text-xs space-y-1.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span
                                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[11px] font-semibold ${statusStyle.cls}`}
                                  >
                                    {statusStyle.icon}
                                    {statusStyle.text}
                                  </span>
                                  <span className="font-semibold text-slate-900">
                                    [{finding.category}]
                                  </span>
                                  <span className="text-slate-700">{finding.correctionNote}</span>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1 text-[11px]">
                                  <div className="p-2 rounded bg-slate-50 border border-slate-200">
                                    <div className="font-semibold text-slate-500 mb-0.5">
                                      보도자료 원문 정보
                                    </div>
                                    <div className="text-slate-800 leading-relaxed">
                                      {finding.originalFact}
                                    </div>
                                  </div>
                                  <div className="p-2 rounded bg-slate-50 border border-slate-200">
                                    <div className="font-semibold text-slate-500 mb-0.5">
                                      기존 생성 기사 표현
                                    </div>
                                    <div className="text-slate-700 leading-relaxed">
                                      {finding.draftStatement}
                                    </div>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* Article Fixed Format Preview & HTML Editor */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between gap-4">
                <div className="text-xs text-slate-500 flex items-center gap-2">
                  <span className="font-semibold text-[#1C407D]">{titleTypeLabel(selectedDraft.selectedTitleType)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{selectedDraft.category}</span>
                  <span aria-hidden="true">·</span>
                  <span>{selectedDraft.author}</span>
                </div>

                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setPreviewMode('formatted')}
                    className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer ${
                      previewMode === 'formatted' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    기사 양식 미리보기
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewMode('html')}
                    className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer ${
                      previewMode === 'html' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    HTML 코드 확인
                  </button>
                </div>
              </div>

              {previewMode === 'formatted' ? (
                <article className="p-6 sm:p-8 space-y-5 text-slate-900">
                  <h1 className="text-2xl font-bold leading-snug text-slate-950">
                    {selectedDraft.mainTitle}
                  </h1>

                  <h3 className="text-base font-bold text-slate-800 leading-relaxed">
                    {selectedDraft.subtitle1}
                  </h3>
                  <h3 className="text-base font-bold text-slate-800 leading-relaxed">
                    {selectedDraft.subtitle2}
                  </h3>

                  <div className="space-y-3 text-[15px] leading-7 text-slate-800">
                    {(selectedDraft.leadParagraphs ?? []).map((p, i) => (
                      <p key={i}>{p}</p>
                    ))}
                  </div>

                  <hr className="border-slate-200" />

                  <section className="space-y-3">
                    <h3 className="text-lg font-bold text-slate-950">{selectedDraft.section1Title}</h3>
                    {(selectedDraft.section1Paragraphs ?? []).map((p, i) => (
                      <p key={i} className="text-[15px] leading-7 text-slate-800">
                        {p}
                      </p>
                    ))}
                  </section>

                  <hr className="border-slate-200" />

                  <section className="space-y-3">
                    <h3 className="text-lg font-bold text-slate-950">{selectedDraft.section2Title}</h3>
                    {(selectedDraft.section2Paragraphs ?? []).map((p, i) => (
                      <p key={i} className="text-[15px] leading-7 text-slate-800">
                        {p}
                      </p>
                    ))}
                  </section>

                  <hr className="border-slate-200" />

                  <section className="space-y-3">
                    <h3 className="text-lg font-bold text-slate-950">{selectedDraft.section3Title}</h3>
                    {(selectedDraft.section3Paragraphs ?? []).map((p, i) => (
                      <p key={i} className="text-[15px] leading-7 text-slate-800">
                        {p}
                      </p>
                    ))}
                  </section>

                  <hr className="border-slate-200" />

                  <section className="space-y-3">
                    <h3 className="text-lg font-bold text-slate-950">▶ [스타트업 실전 팁]</h3>
                    <ul className="list-disc pl-5 space-y-3 text-[15px] leading-7 text-slate-800">
                      {(selectedDraft.startupTips ?? []).map((tip, i) => (
                        <li key={i}>
                          <strong className="block font-bold text-slate-900">{tip.title}</strong>
                          <span>{tip.detail}</span>
                        </li>
                      ))}
                    </ul>
                  </section>

                  <hr className="border-slate-200" />

                  <section className="space-y-3">
                    <h3 className="text-lg font-bold text-slate-950">▶ [지자체 시사점]</h3>
                    <ul className="list-disc pl-5 space-y-3 text-[15px] leading-7 text-slate-800">
                      {(selectedDraft.localImplications ?? []).map((imp, i) => (
                        <li key={i}>
                          <strong className="block font-bold text-slate-900">{imp.title}</strong>
                          <span>{imp.detail}</span>
                        </li>
                      ))}
                    </ul>
                  </section>

                  <hr className="border-slate-200" />

                  <section className="space-y-2">
                    <h3 className="text-lg font-bold text-slate-950">[결론 및 전망]</h3>
                    <p className="text-[15px] leading-7 font-semibold text-slate-900">
                      {selectedDraft.conclusion}
                    </p>
                  </section>

                  {parseSourceLines(selectedDraft.nonCopyableSourceNote).length > 0 && (
                    <>
                      <hr className="border-slate-200" />
                      <section className="space-y-2">
                        <h3 className="text-lg font-bold text-slate-950">[참고문헌 및 출처]</h3>
                        {parseSourceLines(selectedDraft.nonCopyableSourceNote).length > 1 ? (
                          <ul className="list-disc pl-5 space-y-1.5 text-[15px] leading-7 text-slate-800">
                            {parseSourceLines(selectedDraft.nonCopyableSourceNote).map((src, i) => (
                              <li key={i}>{src}</li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-[15px] leading-7 text-slate-800">
                            {parseSourceLines(selectedDraft.nonCopyableSourceNote)[0]}
                          </p>
                        )}
                      </section>
                    </>
                  )}
                </article>
              ) : (
                <div className="p-5">
                  <textarea
                    readOnly
                    rows={20}
                    value={getBodyHtmlWithSources(selectedDraft)}
                    className="w-full p-3 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-800 leading-relaxed"
                  />
                </div>
              )}

              {/* Alternative Title Candidates (Other 3 Types) */}
              <div className="px-6 py-5 bg-slate-50 border-t border-slate-200 space-y-3">
                <div className="text-xs font-bold text-slate-800">[대체 제목 후보]</div>
                <div className="space-y-2">
                  {(selectedDraft.alternativeTitles ?? []).map((cand, idx) => (
                    <div
                      key={`${cand.type}-${idx}`}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 bg-white border border-slate-200 rounded-lg"
                    >
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold text-[#1C407D]">
                          {cand.typeLabel || titleTypeLabel(cand.type)}
                        </div>
                        <div className="text-sm font-medium text-slate-900 mt-0.5">{cand.title}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSwapMainTitle(selectedDraft, idx)}
                        className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-md flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <ArrowRightLeft className="w-3 h-3" />
                        메인 제목으로 교체
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
    </div>
  );
}
