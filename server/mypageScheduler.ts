import type { MypagePressItem, PressDraftRecord } from '../shared/types.ts';
import { isRestrictedLicense } from '../shared/licenseGuard.ts';
import {
  fetchPressReleaseDetailAndAttachments,
  fetchUnwrittenMypagePressReleases,
  isWaitingMypageItem,
  mapToChangupBogukCategory,
  submitArticleToChangupBogukMypage,
  syncConnectedMypageProfile,
} from './changupbogukMypage.ts';
import { runArticlePipeline } from './pipeline.ts';
import type { PipelineMode } from './pipeline.ts';
import { exportPressDraftToPipeline, generatePressArticleFromSources } from './pressArticleGenerator.ts';
import { computeNextRunAtKst, store } from './store.ts';

let mypageTickTimer: NodeJS.Timeout | null = null;

function getKstNowInfo(): { dateStr: string; hhmm: string; totalMinutes: number } {
  const now = new Date();
  const dateStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const hhmm = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Seoul',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(now);
  const [hStr, mStr] = hhmm.split(':');
  const totalMinutes = parseInt(hStr || '0', 10) * 60 + parseInt(mStr || '0', 10);
  return { dateStr, hhmm, totalMinutes };
}

function parseHhmmMinutes(hhmm: string): number {
  const clean = /^\d{2}:\d{2}$/.test(hhmm) ? hhmm : '21:00';
  const [h, m] = clean.split(':').map((v) => parseInt(v, 10));
  return (isNaN(h) ? 21 : h) * 60 + (isNaN(m) ? 0 : m);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function executePreparedMypageBatch(params: {
  trigger: 'scheduled' | 'manual';
  batch: MypagePressItem[];
  skippedCount: number;
  kstNow: { dateStr: string; hhmm: string; totalMinutes: number };
}): Promise<{
  generatedCount: number;
  submittedCount: number;
  skippedCount: number;
  draftIds: string[];
  message: string;
}> {
  const { trigger, batch, skippedCount, kstNow } = params;
  const state = store.getState();
  const schedule = state.mypageSchedule;
  const account = state.mypageAccount;

  const draftIds: string[] = [];
  let generatedCount = 0;
  let submittedCount = 0;
  let lastItemError: string | undefined;

  try {
    const authorName =
      (schedule.defaultAuthor || account.accountName || '창업보국 편집부').trim();
    const officialCat = mapToChangupBogukCategory(schedule.defaultCategory || '정책');

    let consecutiveGeminiOutages = 0;

    for (let i = 0; i < batch.length; i++) {
      const item = batch[i];
      try {
        schedule.lastRunMessage = `(${i + 1}/${batch.length}) "${item.title.slice(0, 28)}" 보도자료 본문 분석 및 기사 작성 중...`;
        store.save();

        const detailData = await fetchPressReleaseDetailAndAttachments(item.seq);
        const effectiveLicense = detailData.item.license || item.license;
        const draft = await generatePressArticleFromSources({
          pressText: detailData.pressText,
          attachments: detailData.attachments,
          category: officialCat,
          author: authorName,
          targetCompanyType: schedule.defaultTargetCompanyType || '스타트업·중소기업',
          preferredTitleType: 'auto',
          sourceLicense: effectiveLicense,
        });
        consecutiveGeminiOutages = 0;

        const enrichedDraft: PressDraftRecord = {
          ...draft,
          sourceSeq: item.seq,
          sourceOrgName: item.sourceName,
          sourceLicense: effectiveLicense,
          generatedBySchedule: trigger === 'scheduled',
          mypageStatus: 'none',
        };
        store.upsertPressDraft(enrichedDraft);
        draftIds.push(enrichedDraft.id);
        generatedCount += 1;

        if (!schedule.processedSourceSeqs.includes(item.seq)) {
          schedule.processedSourceSeqs.unshift(item.seq);
          if (schedule.processedSourceSeqs.length > 500) {
            schedule.processedSourceSeqs = schedule.processedSourceSeqs.slice(0, 500);
          }
        }

        // Optionally submit directly to ChangupBoguk MyPage (/v1/news/upsert or /request)
        if (schedule.submitMode !== 'local-only') {
          try {
            const targetStatus = schedule.submitMode === 'publish' ? 'published' : 'draft';
            const subRes = await submitArticleToChangupBogukMypage(enrichedDraft.id, targetStatus);
            submittedCount += 1;
            store.addLog({
              channel: 'system',
              level: 'success',
              articleTitle: enrichedDraft.mainTitle,
              message: `창업보국 마이페이지 ${targetStatus === 'published' ? '발행/승인요청' : '임시저장'} 완료 (원본 보도자료 #${item.seq}, slug: ${subRes.slug})`,
            });
          } catch (subErr) {
            const subMsg = subErr instanceof Error ? subErr.message : '마이페이지 전송 오류';
            lastItemError = subMsg;
            store.upsertPressDraft({
              ...enrichedDraft,
              mypageStatus: 'failed',
              mypageError: subMsg,
            });
            store.addLog({
              channel: 'system',
              level: 'error',
              articleTitle: enrichedDraft.mainTitle,
              message: `마이페이지 자동 저장 실패 (#${item.seq}): ${subMsg}`,
            });
          }
        }

        // Optionally send to Naver Cafe + YouTube distribution pipeline
        if (schedule.autoSendToPipeline) {
          try {
            const exportedArticle = exportPressDraftToPipeline(enrichedDraft.id);
            const runNaver = state.naver.connected && state.naver.autoPublish;
            const runYoutube = state.youtube.connected && state.youtube.autoPublish;
            if (runNaver || runYoutube) {
              const pipeMode: PipelineMode =
                runNaver && runYoutube ? 'all' : runNaver ? 'naver' : 'youtube';
              void runArticlePipeline(exportedArticle.uuid, pipeMode).catch((err) => {
                console.error(`Scheduled press pipeline error (${exportedArticle.uuid}):`, err);
              });
            }
          } catch (pipeErr) {
            console.warn('Pipeline export skipped:', pipeErr);
          }
        }

        if (i < batch.length - 1) {
          await delay(2500);
        }
      } catch (itemErr) {
        const errMsg = itemErr instanceof Error ? itemErr.message : '보도자료 기사 작성 실패';
        lastItemError = errMsg;
        store.addLog({
          channel: 'gemini',
          level: 'error',
          articleTitle: item.title,
          message: `보도자료 #${item.seq} 자동 작성 실패: ${errMsg}`,
        });
        const isApiOutage =
          errMsg.includes('429') ||
          errMsg.includes('503') ||
          errMsg.includes('할당량') ||
          errMsg.includes('혼잡') ||
          errMsg.includes('시간이 초과');
        if (isApiOutage) {
          consecutiveGeminiOutages += 1;
          if (consecutiveGeminiOutages >= 2) {
            break;
          }
        }
      }
    }

    // Refresh unwritten items cache after batch completes
    try {
      await fetchUnwrittenMypagePressReleases(schedule.relevanceFilter);
    } catch {
      // non-fatal
    }

    const summaryMsg =
      generatedCount > 0
        ? `'대기' 상태 미작성 기관보도자료 ${generatedCount}건 기사 작성 완료${
            schedule.submitMode !== 'local-only'
              ? ` · 마이페이지 ${schedule.submitMode === 'publish' ? '발행요청' : '임시저장'} ${submittedCount}건`
              : ''
          }`
        : `기사 생성에 실패했습니다 (${lastItemError || '오류 확인 필요'})`;

    schedule.lastRunAt = new Date().toISOString();
    schedule.lastRunDateKst = kstNow.dateStr;
    schedule.lastGeneratedCount = generatedCount;
    schedule.lastSubmittedCount = submittedCount;
    schedule.lastRunStatus =
      generatedCount === 0 ? 'failed' : generatedCount < batch.length || lastItemError ? 'partial' : 'success';
    schedule.lastRunMessage = summaryMsg;
    schedule.nextRunAtKst = computeNextRunAtKst(schedule.runTimeKst, schedule.lastRunDateKst);
    store.save();

    store.addLog({
      channel: 'system',
      level: schedule.lastRunStatus === 'failed' ? 'error' : 'success',
      message: `[${trigger === 'scheduled' ? '오후 9시 예약 시스템' : '일괄 자동 작성'}] ${summaryMsg}`,
    });

    return {
      generatedCount,
      submittedCount,
      skippedCount,
      draftIds,
      message: summaryMsg,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '예약 실행 중 오류가 발생했습니다.';
    schedule.lastRunAt = new Date().toISOString();
    if (trigger === 'scheduled') {
      schedule.lastRunDateKst = kstNow.dateStr;
    }
    schedule.lastRunStatus = 'failed';
    schedule.lastRunMessage = msg;
    schedule.nextRunAtKst = computeNextRunAtKst(schedule.runTimeKst, schedule.lastRunDateKst);
    store.save();
    store.addLog({
      channel: 'crawler',
      level: 'error',
      message: `[${trigger === 'scheduled' ? '오후 9시 예약 오류' : '수동 작성 오류'}] ${msg}`,
    });
    throw err;
  } finally {
    schedule.isRunning = false;
    store.save();
  }
}

export async function runScheduledMypageBatch(
  trigger: 'scheduled' | 'manual',
  targetSeqs?: number[],
  options?: { asyncMulti?: boolean },
): Promise<{
  started?: boolean;
  totalPlanned?: number;
  generatedCount: number;
  submittedCount: number;
  skippedCount: number;
  draftIds: string[];
  message: string;
}> {
  const state = store.getState();
  const schedule = state.mypageSchedule;

  if (schedule.isRunning) {
    throw new Error('현재 미작성 기관보도자료 자동 작성 작업이 이미 실행 중입니다.');
  }

  const account = state.mypageAccount;
  if (!account.connected && !(account.email && account.password)) {
    const errMsg = '창업보국 마이페이지 계정이 연동되지 않아 예약 실행을 진행할 수 없습니다.';
    schedule.lastRunAt = new Date().toISOString();
    schedule.lastRunStatus = 'failed';
    schedule.lastRunMessage = errMsg;
    store.save();
    store.addLog({
      channel: 'crawler',
      level: 'error',
      message: `[21시 예약] ${errMsg}`,
    });
    throw new Error(errMsg);
  }

  const prevRunState = {
    lastRunStatus: schedule.lastRunStatus,
    lastRunMessage: schedule.lastRunMessage,
    lastRunAt: schedule.lastRunAt,
    lastRunDateKst: schedule.lastRunDateKst,
  };

  const kstNow = getKstNowInfo();
  schedule.isRunning = true;
  schedule.lastRunStatus = 'running';
  schedule.lastRunMessage =
    trigger === 'scheduled'
      ? `오후 9시(${schedule.runTimeKst}) 예약 작업 시작: 미작성 기관보도자료 조회 중...`
      : '수동 일괄 작성 시작: 미작성 기관보도자료 조회 중...';
  store.save();

  store.addLog({
    channel: 'crawler',
    level: 'info',
    message:
      trigger === 'scheduled'
        ? `[예약 실행 · ${kstNow.hhmm} KST] 창업보국 마이페이지 미작성 기관보도자료 자동 조회를 시작합니다.`
        : '[수동 일괄 실행] 창업보국 마이페이지 미작성 기관보도자료 조회를 시작합니다.',
  });

  let batch: MypagePressItem[] = [];
  let skippedCount = 0;

  try {
    const rawWaitingList = await fetchUnwrittenMypagePressReleases(schedule.relevanceFilter);
    const waitingList = rawWaitingList.filter((item) => isWaitingMypageItem(item));

    const processedSet = new Set(schedule.processedSourceSeqs || []);
    let candidates: MypagePressItem[];

    if (targetSeqs && targetSeqs.length > 0) {
      const targetSet = new Set(targetSeqs);
      const requestedRestricted = rawWaitingList.filter(
        (item) => targetSet.has(item.seq) && isRestrictedLicense(item.license),
      );
      candidates = waitingList.filter((item) => targetSet.has(item.seq));
      if (candidates.length === 0 && requestedRestricted.length > 0) {
        if (trigger === 'manual') {
          schedule.lastRunStatus = prevRunState.lastRunStatus;
          schedule.lastRunMessage = prevRunState.lastRunMessage;
          schedule.lastRunAt = prevRunState.lastRunAt;
          schedule.lastRunDateKst = prevRunState.lastRunDateKst;
          store.save();
        }
        throw new Error(
          '상업이용 금지·변경 금지·무단이용 금지 조건이 걸린 보도자료는 기사 작성이 차단됩니다.',
        );
      }
      skippedCount += requestedRestricted.length;
    } else {
      candidates = waitingList.filter((item) => !processedSet.has(item.seq));
      skippedCount = waitingList.length - candidates.length;
    }

    const maxItems =
      targetSeqs && targetSeqs.length > 0
        ? Math.max(1, Math.min(50, targetSeqs.length))
        : Math.max(1, Math.min(50, schedule.maxPerRun || 5));
    batch = candidates.slice(0, maxItems);

    if (batch.length === 0) {
      const msg =
        waitingList.length === 0
          ? "최근 3일 이내 작성 가능한 '대기' 상태 기관보도자료가 없습니다. (저작권 제한 자료는 자동 제외됨)"
          : `최근 3일 이내 작성 가능한 '대기' 상태 보도자료 ${waitingList.length}건 모두 이미 자동 작성 처리되었습니다.`;
      schedule.isRunning = false;
      schedule.lastRunAt = new Date().toISOString();
      schedule.lastRunDateKst = kstNow.dateStr;
      schedule.lastRunStatus = 'success';
      schedule.lastGeneratedCount = 0;
      schedule.lastSubmittedCount = 0;
      schedule.lastRunMessage = msg;
      schedule.nextRunAtKst = computeNextRunAtKst(schedule.runTimeKst, schedule.lastRunDateKst);
      store.save();
      store.addLog({
        channel: 'crawler',
        level: 'info',
        message: `[마이페이지 자동작성] ${msg}`,
      });
      return {
        started: false,
        generatedCount: 0,
        submittedCount: 0,
        skippedCount,
        draftIds: [],
        message: msg,
      };
    }
  } catch (err) {
    schedule.isRunning = false;
    const msg = err instanceof Error ? err.message : '예약 실행 중 오류가 발생했습니다.';
    const isManualLicenseBlock =
      trigger === 'manual' && msg.includes('상업이용 금지·변경 금지·무단이용 금지');
    if (!isManualLicenseBlock) {
      schedule.lastRunAt = new Date().toISOString();
      if (trigger === 'scheduled') {
        schedule.lastRunDateKst = kstNow.dateStr;
      }
      schedule.lastRunStatus = 'failed';
      schedule.lastRunMessage = msg;
      schedule.nextRunAtKst = computeNextRunAtKst(schedule.runTimeKst, schedule.lastRunDateKst);
    }
    store.save();
    store.addLog({
      channel: 'crawler',
      level: 'error',
      message: `[${trigger === 'scheduled' ? '오후 9시 예약 오류' : '수동 작성 차단/오류'}] ${msg}`,
    });
    throw err;
  }

  if (options?.asyncMulti && batch.length > 1) {
    schedule.lastRunMessage = `(${batch.length}건) 미작성 보도자료 기사 작성을 시작했습니다...`;
    store.save();
    void executePreparedMypageBatch({ trigger, batch, skippedCount, kstNow }).catch((err) => {
      console.error('Background mypage batch failed:', err);
    });
    return {
      started: true,
      totalPlanned: batch.length,
      generatedCount: 0,
      submittedCount: 0,
      skippedCount,
      draftIds: [],
      message: `작성 가능한 대기 보도자료 ${batch.length}건 자동 작성을 시작했습니다. 상단에서 진행 상황을 실시간으로 확인할 수 있습니다.`,
    };
  }

  const res = await executePreparedMypageBatch({ trigger, batch, skippedCount, kstNow });
  return { started: false, totalPlanned: batch.length, ...res };
}

function checkMypageDailyScheduleTick(): void {
  const state = store.getState();
  const schedule = state.mypageSchedule;
  if (!schedule.enabled || schedule.isRunning) return;

  const account = state.mypageAccount;
  if (!account.connected && !(account.email && account.password)) return;

  const kstNow = getKstNowInfo();
  if (schedule.lastRunDateKst === kstNow.dateStr) return;

  const targetMinutes = parseHhmmMinutes(schedule.runTimeKst || '21:00');
  // Trigger when current KST time matches scheduled 21:00 (2-minute safety window)
  if (kstNow.totalMinutes >= targetMinutes && kstNow.totalMinutes <= targetMinutes + 2) {
    void runScheduledMypageBatch('scheduled').catch((err) => {
      console.error('Scheduled 21:00 KST mypage batch failed:', err);
    });
  }
}

let mypageScanTimer: NodeJS.Timeout | null = null;
let mypageBootScanTimer: NodeJS.Timeout | null = null;
let isScanningUnwritten = false;

async function autoScanUnwrittenPressReleases(reason: 'startup' | 'periodic'): Promise<void> {
  if (isScanningUnwritten) return;
  const state = store.getState();
  const schedule = state.mypageSchedule;
  if (schedule.isRunning) return;

  const account = state.mypageAccount;
  if (!account.connected && !(account.email && account.password)) return;

  isScanningUnwritten = true;
  const prevCount = state.mypageUnwrittenItems.length;
  try {
    if (reason === 'startup') {
      await syncConnectedMypageProfile().catch(() => {});
    }
    const items = await fetchUnwrittenMypagePressReleases(schedule.relevanceFilter || 'related');
    const writableCount = items.filter((it) => !isRestrictedLicense(it.license)).length;
    const blockedCount = items.length - writableCount;
    if (reason === 'startup' || items.length !== prevCount) {
      store.addLog({
        channel: 'crawler',
        level: 'info',
        message: `[자동 미작성 탐색] 전체 ${schedule.lastScanTotalChecked ?? items.length}건 스캔 → 최근 3일 이내 작성 가능 ${writableCount}건 선별 완료${blockedCount > 0 ? ` (저작권 제한 ${blockedCount}건 차단)` : ''}`,
      });
    }
  } catch (err) {
    if (reason === 'startup') {
      console.warn('Startup unwritten scan skipped:', err instanceof Error ? err.message : err);
    }
  } finally {
    isScanningUnwritten = false;
  }
}

export function startMypageDailyScheduler(): void {
  if (mypageTickTimer) {
    clearInterval(mypageTickTimer);
    mypageTickTimer = null;
  }
  if (mypageScanTimer) {
    clearInterval(mypageScanTimer);
    mypageScanTimer = null;
  }
  if (mypageBootScanTimer) {
    clearTimeout(mypageBootScanTimer);
    mypageBootScanTimer = null;
  }

  // Check every 30 seconds against Asia/Seoul clock for 21:00 KST run
  mypageTickTimer = setInterval(() => {
    checkMypageDailyScheduleTick();
  }, 30_000);

  // Automatically discover only unwritten institutional press releases every 15 minutes
  mypageScanTimer = setInterval(() => {
    void autoScanUnwrittenPressReleases('periodic');
  }, 15 * 60 * 1000);

  // Initial automatic scan shortly after boot if account credentials are saved
  mypageBootScanTimer = setTimeout(() => {
    void autoScanUnwrittenPressReleases('startup');
  }, 3000);
}
