import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express from 'express';
import type { Request, Response } from 'express';
import { createServer as createViteServer } from 'vite';
import type {
  GeneratedDistributionAssets,
  MypageSubmitMode,
  NaverConfig,
  PressDraftRecord,
  PressTitleType,
  YoutubeConfig,
} from './shared/types.ts';
import {
  fetchPressReleaseDetailAndAttachments,
  fetchUnwrittenMypagePressReleases,
  loginChangupBogukMypage,
  submitArticleToChangupBogukMypage,
} from './server/changupbogukMypage.ts';
import { runScheduledMypageBatch, startMypageDailyScheduler } from './server/mypageScheduler.ts';
import {
  initializeAgent,
  pollChangupBogukAndDispatch,
  rebuildVideoAssets,
  restartPollingScheduler,
  runArticlePipeline,
} from './server/pipeline.ts';
import type { PipelineMode } from './server/pipeline.ts';
import {
  buildChangupBogukBodyHtml,
  deriveArticlePhotoQueries,
  exportPressDraftToPipeline,
  factCheckAndRevisePressDraft,
  generatePressArticleFromSources,
  generatePressPhoto16x9,
  saveUploadedPressPhoto16x9,
} from './server/pressArticleGenerator.ts';
import {
  getNaverAuthUrl,
  getYoutubeAuthUrl,
  handleNaverCallback,
  handleYoutubeCallback,
} from './server/publishers.ts';
import { store } from './server/store.ts';
import { ensureUniversalMp4Compatibility } from './server/videoRenderer.ts';

const PORT = 3000;

function resolveAppUrl(req?: Request): string {
  if (process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL') {
    return process.env.APP_URL.replace(/\/$/, '');
  }
  if (req) {
    const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
    const host = (req.headers['x-forwarded-host'] as string) || req.get('host') || `localhost:${PORT}`;
    return `${proto}://${host}`;
  }
  return `http://localhost:${PORT}`;
}

function renderPopupResultHtml(ok: boolean, provider: 'naver' | 'youtube', message: string): string {
  const safeMsg = message.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<!doctype html>
<html lang="ko">
<head><meta charset="utf-8"><title>연동 완료</title></head>
<body style="font-family: -apple-system, BlinkMacSystemFont, sans-serif; padding: 32px; background: #f8fafc; color: #0f172a;">
  <div style="max-width: 420px; margin: 40px auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 24px;">
    <h2 style="margin: 0 0 8px; font-size: 18px;">${ok ? '계정 연동이 완료되었습니다' : '연동 중 오류가 발생했습니다'}</h2>
    <p style="margin: 0 0 16px; color: #475569; font-size: 14px; line-height: 1.5;">${safeMsg}</p>
    <script>
      if (window.opener) {
        window.opener.postMessage({ type: '${ok ? 'OAUTH_AUTH_SUCCESS' : 'OAUTH_AUTH_ERROR'}', provider: '${provider}', message: ${JSON.stringify(message)} }, '*');
        ${ok ? 'setTimeout(() => window.close(), 400);' : ''}
      }
    </script>
  </div>
</body>
</html>`;
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '35mb' }));
  app.use(cookieParser());

  // -------------------------------------------------------------------------
  // State & Configuration Endpoints
  // -------------------------------------------------------------------------
  app.get('/api/state', (req: Request, res: Response) => {
    res.json(store.getPublicState(resolveAppUrl(req)));
  });

  app.post('/api/sync', async (req: Request, res: Response) => {
    try {
      const result = await pollChangupBogukAndDispatch(true);
      res.json({ ok: true, ...result, state: store.getPublicState(resolveAppUrl(req)) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '동기화 실패';
      res.status(500).json({ ok: false, error: msg });
    }
  });

  app.post('/api/settings', (req: Request, res: Response) => {
    const state = store.getState();
    const { settings, naver, youtube } = req.body as {
      settings?: Partial<typeof state.settings>;
      naver?: Partial<NaverConfig>;
      youtube?: Partial<YoutubeConfig>;
    };

    if (settings) {
      if (typeof settings.pollingEnabled === 'boolean') state.settings.pollingEnabled = settings.pollingEnabled;
      if (typeof settings.pollIntervalSec === 'number') {
        state.settings.pollIntervalSec = Math.max(15, Math.min(3600, settings.pollIntervalSec));
      }
      if (typeof settings.autoRunOnNewArticle === 'boolean') {
        state.settings.autoRunOnNewArticle = settings.autoRunOnNewArticle;
      }
      restartPollingScheduler();
    }

    if (naver) {
      if (typeof naver.clubId === 'string') state.naver.clubId = naver.clubId.trim();
      if (typeof naver.menuId === 'string') state.naver.menuId = naver.menuId.trim();
      if (typeof naver.autoPublish === 'boolean') state.naver.autoPublish = naver.autoPublish;
      if (typeof naver.titlePrefix === 'string') state.naver.titlePrefix = naver.titlePrefix;
      if (typeof naver.includeOriginalLink === 'boolean') state.naver.includeOriginalLink = naver.includeOriginalLink;
    }

    if (youtube) {
      if (youtube.privacyStatus) state.youtube.privacyStatus = youtube.privacyStatus;
      if (typeof youtube.categoryId === 'string') state.youtube.categoryId = youtube.categoryId;
      if (typeof youtube.autoPublish === 'boolean') state.youtube.autoPublish = youtube.autoPublish;
      if (youtube.voiceName) state.youtube.voiceName = youtube.voiceName;
      if (youtube.videoFormat) state.youtube.videoFormat = youtube.videoFormat;
    }

    store.save();
    store.addLog({
      channel: 'system',
      level: 'info',
      message: '자동화 채널 설정이 업데이트되었습니다.',
    });

    res.json({ ok: true, state: store.getPublicState(resolveAppUrl(req)) });
  });

  // -------------------------------------------------------------------------
  // Pipeline Execution & Content Editing Endpoints
  // -------------------------------------------------------------------------
  app.post('/api/articles/:uuid/run', async (req: Request, res: Response) => {
    const uuid = String(req.params.uuid);
    const mode = (req.body?.mode as PipelineMode) || 'all';
    try {
      const updated = await runArticlePipeline(uuid, mode);
      res.json({ ok: true, article: updated, state: store.getPublicState(resolveAppUrl(req)) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '파이프라인 실행 오류';
      res.status(500).json({ ok: false, error: msg, state: store.getPublicState(resolveAppUrl(req)) });
    }
  });

  app.put('/api/articles/:uuid/assets', (req: Request, res: Response) => {
    const uuid = String(req.params.uuid);
    const existing = store.getArticle(uuid);
    if (!existing) {
      res.status(404).json({ ok: false, error: '기사를 찾을 수 없습니다.' });
      return;
    }
    const patch = req.body as Partial<GeneratedDistributionAssets>;
    const nextAssets: GeneratedDistributionAssets = {
      cafeTitle: patch.cafeTitle ?? existing.assets?.cafeTitle ?? existing.title,
      cafeHtmlBody: patch.cafeHtmlBody ?? existing.assets?.cafeHtmlBody ?? `<p>${existing.summary}</p>`,
      youtubeTitle: patch.youtubeTitle ?? existing.assets?.youtubeTitle ?? existing.title,
      youtubeDescription: patch.youtubeDescription ?? existing.assets?.youtubeDescription ?? existing.summary,
      youtubeTags: patch.youtubeTags ?? existing.assets?.youtubeTags ?? existing.tags,
      narrationScript: patch.narrationScript ?? existing.assets?.narrationScript ?? existing.summary,
      slides: patch.slides ?? existing.assets?.slides ?? [],
      generatedAt: new Date().toISOString(),
    };

    const updated = store.updateArticle(uuid, { assets: nextAssets });
    res.json({ ok: true, article: updated, state: store.getPublicState(resolveAppUrl(req)) });
  });

  app.post('/api/articles/:uuid/rebuild-video', async (req: Request, res: Response) => {
    const uuid = String(req.params.uuid);
    try {
      const updated = await rebuildVideoAssets(uuid);
      res.json({ ok: true, article: updated, state: store.getPublicState(resolveAppUrl(req)) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '영상 재생성 오류';
      res.status(500).json({ ok: false, error: msg });
    }
  });

  // -------------------------------------------------------------------------
  // Press Release + PDF Article Generator Endpoints
  // -------------------------------------------------------------------------
  app.post('/api/press-drafts/generate', async (req: Request, res: Response) => {
    try {
      const {
        pressText = '',
        pdfFiles = [],
        attachments = [],
        category = '스타트업',
        author = '창업보국 편집부',
        targetCompanyType = '스타트업·중소기업',
        preferredTitleType = 'auto',
        sourceLicense,
      } = req.body as {
        pressText?: string;
        pdfFiles?: Array<{ name: string; mimeType?: string; base64: string }>;
        attachments?: Array<{ name: string; mimeType?: string; base64: string }>;
        category?: string;
        author?: string;
        targetCompanyType?: string;
        preferredTitleType?: 'auto' | PressTitleType;
        sourceLicense?: string;
      };

      const draft = await generatePressArticleFromSources({
        pressText,
        pdfFiles,
        attachments,
        category,
        author,
        targetCompanyType,
        preferredTitleType,
        sourceLicense,
      });

      res.json({ ok: true, draft, state: store.getPublicState(resolveAppUrl(req)) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '기사 자동 생성 중 오류가 발생했습니다.';
      const status = msg.includes('차단됩니다') ? 403 : 500;
      res.status(status).json({ ok: false, error: msg });
    }
  });

  app.put('/api/press-drafts/:id', (req: Request, res: Response) => {
    const id = String(req.params.id);
    const existing = store.getPressDraft(id);
    if (!existing) {
      res.status(404).json({ ok: false, error: '초안을 찾을 수 없습니다.' });
      return;
    }

    const patch = req.body as Partial<PressDraftRecord>;
    const merged: PressDraftRecord = {
      ...existing,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    merged.bodyHtml = buildChangupBogukBodyHtml(merged);
    store.upsertPressDraft(merged);

    res.json({ ok: true, draft: merged, state: store.getPublicState(resolveAppUrl(req)) });
  });

  app.post('/api/press-drafts/:id/regenerate-photo', async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const existing = store.getPressDraft(id);
    if (!existing) {
      res.status(404).json({ ok: false, error: '초안을 찾을 수 없습니다.' });
      return;
    }

    try {
      const prompt = String(req.body?.photoPrompt || existing.photoPrompt || existing.mainTitle).trim();
      const variation = Math.max(1, Number(req.body?.variation || 1));
      const promptChanged = prompt !== (existing.photoPrompt || '').trim();
      const searchQueries =
        promptChanged || !existing.photoSearchQueries || existing.photoSearchQueries.length === 0
          ? await deriveArticlePhotoQueries({
              headline: existing.mainTitle,
              subtitle: existing.subtitle1,
              sectionTitle: existing.section1Title,
              category: existing.category,
              photoPrompt: prompt,
            })
          : existing.photoSearchQueries;

      const photoRes = await generatePressPhoto16x9({
        draftId: existing.id,
        photoPrompt: prompt,
        headline: existing.mainTitle,
        subtitle: existing.subtitle1,
        sectionTitle: existing.section1Title,
        category: existing.category,
        photoSearchQueries: searchQueries,
        variation,
      });

      const updated: PressDraftRecord = {
        ...existing,
        photoPrompt: prompt,
        photoSearchQueries: photoRes.photoSearchQueries,
        photoSourceUrl: photoRes.photoSourceUrl,
        photoUrl: photoRes.photoUrl,
        photoEngine: photoRes.photoEngine,
        updatedAt: new Date().toISOString(),
      };
      store.upsertPressDraft(updated);
      store.addLog({
        channel: 'gemini',
        level: 'success',
        articleTitle: existing.mainTitle,
        message: '기사 내용에 맞춘 새로운 16:9 실사 보도 사진으로 갱신했습니다.',
      });
      res.json({ ok: true, draft: updated, state: store.getPublicState(resolveAppUrl(req)) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '사진 재생성 오류';
      res.status(500).json({ ok: false, error: msg });
    }
  });

  app.post('/api/press-drafts/:id/upload-photo', async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const existing = store.getPressDraft(id);
    if (!existing) {
      res.status(404).json({ ok: false, error: '초안을 찾을 수 없습니다.' });
      return;
    }

    try {
      const base64Image = String(req.body?.base64Image || '');
      if (!base64Image) {
        res.status(400).json({ ok: false, error: '이미지 데이터가 없습니다.' });
        return;
      }
      const photoRes = await saveUploadedPressPhoto16x9(existing.id, base64Image);
      const updated: PressDraftRecord = {
        ...existing,
        photoUrl: photoRes.photoUrl,
        photoEngine: photoRes.photoEngine,
        updatedAt: new Date().toISOString(),
      };
      store.upsertPressDraft(updated);
      store.addLog({
        channel: 'system',
        level: 'success',
        articleTitle: existing.mainTitle,
        message: 'ChatGPT로 생성한 16:9 실사 이미지를 기사에 적용했습니다.',
      });
      res.json({ ok: true, draft: updated, state: store.getPublicState(resolveAppUrl(req)) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '이미지 적용 오류';
      res.status(500).json({ ok: false, error: msg });
    }
  });

  app.post('/api/press-drafts/:id/editor-fact-check', async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const existing = store.getPressDraft(id);
    if (!existing) {
      res.status(404).json({ ok: false, error: '팩트체크할 기사 초안을 찾을 수 없습니다.' });
      return;
    }

    try {
      const {
        saveAsNewDraft = true,
        overridePressText = '',
        overrideAttachments = [],
      } = (req.body || {}) as {
        saveAsNewDraft?: boolean;
        overridePressText?: string;
        overrideAttachments?: Array<{ name: string; mimeType?: string; base64: string }>;
      };

      let extraSourceAttachments: Array<{ name: string; mimeType?: string; base64: string }> = [];
      if (
        existing.sourceSeq &&
        !String(overridePressText || '').trim() &&
        (!Array.isArray(overrideAttachments) || overrideAttachments.length === 0) &&
        store.getState().mypageAccount.connected &&
        (existing.pdfFileNames?.length > 0 || (existing.sourcePressText || '').trim().length < 500)
      ) {
        try {
          const detail = await fetchPressReleaseDetailAndAttachments(existing.sourceSeq);
          extraSourceAttachments = detail.attachments;
        } catch {
          // Fall back seamlessly to stored sourcePressText
        }
      }

      const result = await factCheckAndRevisePressDraft({
        draftId: id,
        saveAsNewDraft: Boolean(saveAsNewDraft),
        overridePressText: String(overridePressText || ''),
        overrideAttachments: Array.isArray(overrideAttachments) ? overrideAttachments : [],
        extraSourceAttachments,
      });

      res.json({
        ok: true,
        draft: result.draft,
        originalDraft: result.originalDraft,
        state: store.getPublicState(resolveAppUrl(req)),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '편집장 팩트체크 처리 중 오류가 발생했습니다.';
      const status = msg.includes('차단됩니다')
        ? 403
        : msg.includes('원문이나 첨부 파일이 없습니다')
          ? 400
          : 500;
      res.status(status).json({ ok: false, error: msg });
    }
  });

  app.post('/api/press-drafts/:id/send-to-pipeline', (req: Request, res: Response) => {
    const id = String(req.params.id);
    try {
      const article = exportPressDraftToPipeline(id);
      res.json({ ok: true, article, state: store.getPublicState(resolveAppUrl(req)) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '파이프라인 전송 오류';
      res.status(400).json({ ok: false, error: msg });
    }
  });

  app.delete('/api/press-drafts/:id', (req: Request, res: Response) => {
    const id = String(req.params.id);
    store.deletePressDraft(id);
    res.json({ ok: true, state: store.getPublicState(resolveAppUrl(req)) });
  });

  app.post('/api/press-drafts/:id/submit-mypage', async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const status = req.body?.status === 'published' ? 'published' : 'draft';
    try {
      const result = await submitArticleToChangupBogukMypage(id, status);
      store.addLog({
        channel: 'system',
        level: 'success',
        articleTitle: store.getPressDraft(id)?.mainTitle,
        message: `보도자료 기사를 창업보국 마이페이지에 ${status === 'published' ? '발행/승인요청' : '임시저장'}했습니다. (slug: ${result.slug})`,
      });
      res.json({ ok: true, result, state: store.getPublicState(resolveAppUrl(req)) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '마이페이지 전송 실패';
      res.status(400).json({ ok: false, error: msg, state: store.getPublicState(resolveAppUrl(req)) });
    }
  });

  // -------------------------------------------------------------------------
  // ChangupBoguk MyPage Unwritten Press Release & 21:00 KST Scheduler Endpoints
  // -------------------------------------------------------------------------
  app.post('/api/mypage/connect', async (req: Request, res: Response) => {
    const email = String(req.body?.email || '').trim();
    const password = String(req.body?.password || '');
    try {
      const profile = await loginChangupBogukMypage(email, password);
      const relevance = store.getState().mypageSchedule.relevanceFilter || 'related';
      let unwrittenCount = 0;
      try {
        const items = await fetchUnwrittenMypagePressReleases(relevance);
        unwrittenCount = items.length;
      } catch {
        // Login still succeeds even if crawler list is temporarily empty or restricted
      }
      store.addLog({
        channel: 'system',
        level: 'success',
        message: `창업보국 마이페이지(${profile.accountName} · ${email}) 연동 완료 — 미작성 기관보도자료 ${unwrittenCount}건 확인`,
      });
      res.json({
        ok: true,
        profile,
        unwrittenCount,
        state: store.getPublicState(resolveAppUrl(req)),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '창업보국 마이페이지 로그인 실패';
      res.status(401).json({ ok: false, error: msg, state: store.getPublicState(resolveAppUrl(req)) });
    }
  });

  app.post('/api/mypage/disconnect', (req: Request, res: Response) => {
    const state = store.getState();
    state.mypageAccount = {
      connected: false,
      email: state.mypageAccount.email || '',
    };
    state.mypageUnwrittenItems = [];
    store.save();
    store.addLog({
      channel: 'system',
      level: 'info',
      message: '창업보국 마이페이지 계정 연동이 해제되었습니다.',
    });
    res.json({ ok: true, state: store.getPublicState(resolveAppUrl(req)) });
  });

  app.post('/api/mypage/unwritten', async (req: Request, res: Response) => {
    try {
      const relevance =
        req.body?.relevance === 'all'
          ? 'all'
          : req.body?.relevance === 'related'
            ? 'related'
            : store.getState().mypageSchedule.relevanceFilter;
      const items = await fetchUnwrittenMypagePressReleases(relevance);
      res.json({ ok: true, items, state: store.getPublicState(resolveAppUrl(req)) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '미작성 보도자료 목록 조회 실패';
      res.status(400).json({ ok: false, error: msg, state: store.getPublicState(resolveAppUrl(req)) });
    }
  });

  app.post('/api/mypage/schedule', (req: Request, res: Response) => {
    const state = store.getState();
    const s = state.mypageSchedule;
    const body = req.body as Partial<typeof s> & { clearRunStatus?: boolean };

    if (body.clearRunStatus) {
      s.lastRunStatus = 'idle';
      s.lastRunMessage = undefined;
      s.lastRunAt = undefined;
      s.lastRunDateKst = undefined;
      s.nextRunAtKst = undefined;
    }

    if (typeof body.enabled === 'boolean') s.enabled = body.enabled;
    if (typeof body.runTimeKst === 'string' && /^\d{2}:\d{2}$/.test(body.runTimeKst)) {
      s.runTimeKst = body.runTimeKst;
    }
    if (body.relevanceFilter === 'related' || body.relevanceFilter === 'all') {
      s.relevanceFilter = body.relevanceFilter;
    }
    if (typeof body.maxPerRun === 'number') {
      s.maxPerRun = Math.max(1, Math.min(50, Math.round(body.maxPerRun)));
    }
    if (
      body.submitMode === 'draft' ||
      body.submitMode === 'publish' ||
      body.submitMode === 'local-only'
    ) {
      s.submitMode = body.submitMode as MypageSubmitMode;
    }
    if (typeof body.defaultCategory === 'string' && body.defaultCategory.trim()) {
      s.defaultCategory = body.defaultCategory.trim();
    }
    if (typeof body.defaultAuthor === 'string') {
      s.defaultAuthor = body.defaultAuthor.trim() || state.mypageAccount.accountName || '창업보국 편집부';
    }
    if (typeof body.defaultTargetCompanyType === 'string' && body.defaultTargetCompanyType.trim()) {
      s.defaultTargetCompanyType = body.defaultTargetCompanyType.trim();
    }
    if (typeof body.autoSendToPipeline === 'boolean') {
      s.autoSendToPipeline = body.autoSendToPipeline;
    }

    startMypageDailyScheduler();
    store.save();
    store.addLog({
      channel: 'system',
      level: 'info',
      message: body.clearRunStatus
        ? '마이페이지 예약 실행 상태 알림을 초기화했습니다.'
        : `마이페이지 자동 기사 작성 예약 설정이 저장되었습니다. (${
            s.enabled ? `매일 ${s.runTimeKst} KST 자동 실행` : '예약 일시 정지'
          })`,
    });

    res.json({ ok: true, state: store.getPublicState(resolveAppUrl(req)) });
  });

  app.post('/api/mypage/run-now', async (req: Request, res: Response) => {
    const seqs = Array.isArray(req.body?.seqs)
      ? req.body.seqs.map((n: unknown) => Number(n)).filter((n: number) => n > 0)
      : undefined;
    try {
      const result = await runScheduledMypageBatch('manual', seqs, { asyncMulti: true });
      res.json({ ok: true, ...result, state: store.getPublicState(resolveAppUrl(req)) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '미작성 보도자료 자동 작성 실패';
      res.status(400).json({ ok: false, error: msg, state: store.getPublicState(resolveAppUrl(req)) });
    }
  });

  // -------------------------------------------------------------------------
  // Media Streaming (MP4 Video with Range support, WAV Audio, JPG Thumbnails)
  // -------------------------------------------------------------------------
  app.get('/api/media/:uuid/:filename', async (req: Request, res: Response) => {
    const uuid = path.basename(String(req.params.uuid));
    const filename = path.basename(String(req.params.filename));
    const filePath = path.join(store.getMediaRoot(), uuid, filename);

    if (!fs.existsSync(filePath)) {
      res.status(404).send('Not found');
      return;
    }

    const ext = path.extname(filename).toLowerCase();
    const isDownload = req.query.download === '1' || req.query.download === 'true';

    if (ext === '.mp4' && isDownload) {
      await ensureUniversalMp4Compatibility(filePath);
    }

    const contentType =
      ext === '.mp4'
        ? 'video/mp4'
        : ext === '.wav'
          ? 'audio/wav'
          : ext === '.jpg' || ext === '.jpeg'
            ? 'image/jpeg'
            : ext === '.png'
              ? 'image/png'
              : 'application/octet-stream';

    const stat = fs.statSync(filePath);
    const range = req.headers.range;

    if (range && ext === '.mp4' && !isDownload) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
      const chunksize = end - start + 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunksize,
        'Content-Type': contentType,
      });
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }

    const requestedName = String(req.query.name || filename).replace(/[\r\n"\\/]/g, '_');
    const headers: Record<string, string | number> = {
      'Content-Length': stat.size,
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes',
      'X-Content-Type-Options': 'nosniff',
    };
    if (isDownload) {
      headers['Content-Disposition'] =
        `attachment; filename="${requestedName.replace(/[^\x20-\x7E]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(requestedName)}`;
      headers['Cache-Control'] = 'no-store';
    }

    res.writeHead(200, headers);
    fs.createReadStream(filePath).pipe(res);
  });

  // -------------------------------------------------------------------------
  // OAuth Routes (Naver Cafe + YouTube)
  // -------------------------------------------------------------------------
  app.get('/api/oauth/naver/url', (req: Request, res: Response) => {
    try {
      const url = getNaverAuthUrl(resolveAppUrl(req));
      res.json({ ok: true, url });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '네이버 OAuth URL 생성 실패';
      res.status(400).json({ ok: false, error: msg });
    }
  });

  app.get(['/auth/naver/callback', '/auth/naver/callback/'], async (req: Request, res: Response) => {
    const code = String(req.query.code ?? '');
    const stateParam = String(req.query.state ?? '');
    const errParam = String(req.query.error_description ?? req.query.error ?? '');
    if (errParam || !code) {
      res.send(renderPopupResultHtml(false, 'naver', errParam || '인증 코드가 전달되지 않았습니다.'));
      return;
    }
    try {
      const profile = await handleNaverCallback(code, stateParam);
      store.addLog({
        channel: 'naver',
        level: 'success',
        message: `네이버 계정(${profile.nickname}) 연동이 완료되었습니다.`,
      });
      res.send(renderPopupResultHtml(true, 'naver', `${profile.nickname} 계정이 성공적으로 연동되었습니다.`));
    } catch (err) {
      const msg = err instanceof Error ? err.message : '네이버 연동 오류';
      res.send(renderPopupResultHtml(false, 'naver', msg));
    }
  });

  app.post('/api/oauth/naver/disconnect', (req: Request, res: Response) => {
    const state = store.getState();
    state.naver.connected = false;
    state.naver.accessToken = undefined;
    state.naver.refreshToken = undefined;
    state.naver.expiresAt = undefined;
    state.naver.nickname = undefined;
    state.naver.email = undefined;
    store.save();
    res.json({ ok: true, state: store.getPublicState(resolveAppUrl(req)) });
  });

  app.get('/api/oauth/youtube/url', (req: Request, res: Response) => {
    try {
      const url = getYoutubeAuthUrl(resolveAppUrl(req));
      res.json({ ok: true, url });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '유튜브 OAuth URL 생성 실패';
      res.status(400).json({ ok: false, error: msg });
    }
  });

  app.get(['/auth/youtube/callback', '/auth/youtube/callback/'], async (req: Request, res: Response) => {
    const code = String(req.query.code ?? '');
    const errParam = String(req.query.error ?? '');
    if (errParam || !code) {
      res.send(renderPopupResultHtml(false, 'youtube', errParam || '구글 인증 코드가 전달되지 않았습니다.'));
      return;
    }
    try {
      const channel = await handleYoutubeCallback(code, resolveAppUrl(req));
      store.addLog({
        channel: 'youtube',
        level: 'success',
        message: `유튜브 채널(${channel.channelTitle}) 연동이 완료되었습니다.`,
      });
      res.send(
        renderPopupResultHtml(true, 'youtube', `유튜브 채널 "${channel.channelTitle}"이(가) 연동되었습니다.`),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '유튜브 연동 오류';
      res.send(renderPopupResultHtml(false, 'youtube', msg));
    }
  });

  app.post('/api/oauth/youtube/disconnect', (req: Request, res: Response) => {
    const state = store.getState();
    state.youtube.connected = false;
    state.youtube.accessToken = undefined;
    state.youtube.refreshToken = undefined;
    state.youtube.expiresAt = undefined;
    state.youtube.channelId = undefined;
    state.youtube.channelTitle = undefined;
    state.youtube.channelThumbnail = undefined;
    store.save();
    res.json({ ok: true, state: store.getPublicState(resolveAppUrl(req)) });
  });

  // -------------------------------------------------------------------------
  // Vite Dev Middleware or Production Static Serving
  // -------------------------------------------------------------------------
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ChangupBoguk Automation Agent running on http://0.0.0.0:${PORT}`);
    initializeAgent();
  });
}

void startServer();
