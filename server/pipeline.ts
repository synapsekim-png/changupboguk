import fs from 'node:fs';
import path from 'node:path';
import type { ArticleRecord } from '../shared/types.ts';
import { syncChangupBogukArticles } from './changupboguk.ts';
import { generateDistributionAssets, generateKoreanVoiceover, VOICE_STYLE_VERSION } from './gemini.ts';
import { startMypageDailyScheduler } from './mypageScheduler.ts';
import { publishToNaverCafe, uploadVideoToYoutube } from './publishers.ts';
import { store } from './store.ts';
import { renderArticleVideo } from './videoRenderer.ts';

const activeJobs = new Set<string>();
let pollTimer: NodeJS.Timeout | null = null;

export type PipelineMode = 'all' | 'prepare' | 'naver' | 'youtube';

export async function runArticlePipeline(uuid: string, mode: PipelineMode = 'all'): Promise<ArticleRecord> {
  if (activeJobs.has(uuid)) {
    throw new Error('이 기사는 현재 파이프라인이 실행 중입니다.');
  }
  const initialArticle = store.getArticle(uuid);
  if (!initialArticle) {
    throw new Error('기사를 찾을 수 없습니다.');
  }

  activeJobs.add(uuid);

  try {
    const state = store.getState();
    let article = initialArticle;

    const shouldNaver = mode === 'all' || mode === 'naver';
    const shouldYoutube = mode === 'all' || mode === 'youtube' || mode === 'prepare';

    if (shouldNaver) {
      store.updateArticle(uuid, { naverStatus: 'queued', naverError: undefined });
    }
    if (shouldYoutube) {
      store.updateArticle(uuid, { youtubeStatus: 'scripting', youtubeError: undefined });
    }

    // Step 1: Generate AI assets (Cafe copy + YouTube script + slide storyboard) if missing
    let assets = article.assets;
    if (!assets) {
      store.addLog({
        articleUuid: uuid,
        articleTitle: article.title,
        channel: 'gemini',
        level: 'info',
        message: 'Gemini AI가 네이버 카페 게시글 및 유튜브 뉴스 대본·슬라이드를 생성하고 있습니다.',
      });
      assets = await generateDistributionAssets(article, state.naver);
      article = store.updateArticle(uuid, { assets }) ?? article;
      store.addLog({
        articleUuid: uuid,
        articleTitle: article.title,
        channel: 'gemini',
        level: 'success',
        message: `콘텐츠 생성 완료 (${assets.slides.length}개 장면, 대본 ${assets.narrationScript.length}자)`,
      });
    }

    // Step 2: Run Naver Cafe publishing and YouTube video generation/upload concurrently
    const tasks: Array<Promise<void>> = [];

    if (shouldNaver) {
      tasks.push(
        (async () => {
          try {
            if (!state.naver.connected) {
              throw new Error('네이버 계정이 연동되지 않았습니다. [채널 연동] 탭에서 네이버 로그인을 연결해 주세요.');
            }
            if (!state.naver.clubId || !state.naver.menuId) {
              throw new Error('네이버 카페 Club ID와 게시판 Menu ID를 입력해 주세요.');
            }
            store.updateArticle(uuid, { naverStatus: 'publishing', naverError: undefined });
            store.addLog({
              articleUuid: uuid,
              articleTitle: article.title,
              channel: 'naver',
              level: 'info',
              message: `네이버 카페(${state.naver.clubId} / 게시판 ${state.naver.menuId})에 기사를 게시 중입니다.`,
            });

            const res = await publishToNaverCafe(article, assets!);
            store.updateArticle(uuid, {
              naverStatus: 'published',
              naverArticleId: res.articleId,
              naverPostUrl: res.articleUrl,
              naverPublishedAt: new Date().toISOString(),
            });
            store.addLog({
              articleUuid: uuid,
              articleTitle: article.title,
              channel: 'naver',
              level: 'success',
              message: `네이버 카페 배포 완료: ${res.articleUrl}`,
            });
          } catch (err) {
            const msg = err instanceof Error ? err.message : '네이버 카페 배포 실패';
            store.updateArticle(uuid, { naverStatus: 'failed', naverError: msg });
            store.addLog({
              articleUuid: uuid,
              articleTitle: article.title,
              channel: 'naver',
              level: 'error',
              message: msg,
            });
          }
        })(),
      );
    }

    if (shouldYoutube) {
      tasks.push(
        (async () => {
          try {
            const mediaDir = store.getMediaDir(uuid);
            let audioPath = path.join(mediaDir, 'narration.wav');
            let videoPath = path.join(mediaDir, 'video.mp4');
            let thumbnailPath = path.join(mediaDir, 'thumbnail.jpg');
            let durationSec = article.videoDurationSec ?? 20;

            // Step 2a: Generate Korean TTS Audio if missing or voice config/style changed
            const voiceSigPath = path.join(mediaDir, '.voice_sig');
            const expectedVoiceSig = `${state.youtube.voiceName}:${VOICE_STYLE_VERSION}`;
            const currentVoiceSig = fs.existsSync(voiceSigPath)
              ? fs.readFileSync(voiceSigPath, 'utf-8').trim()
              : '';
            const needsTtsSynthesis =
              !fs.existsSync(audioPath) ||
              fs.statSync(audioPath).size < 1000 ||
              currentVoiceSig !== expectedVoiceSig;

            if (needsTtsSynthesis) {
              store.updateArticle(uuid, { youtubeStatus: 'tts', youtubeError: undefined });
              store.addLog({
                articleUuid: uuid,
                articleTitle: article.title,
                channel: 'gemini',
                level: 'info',
                message: `Gemini TTS(${state.youtube.voiceName}) 앳된 여성 아나운서 뉴스 내레이션 음성을 합성 중입니다.`,
              });
              const ttsRes = await generateKoreanVoiceover(uuid, assets!.narrationScript, state.youtube.voiceName);
              audioPath = ttsRes.audioPath;
              durationSec = ttsRes.durationSec;
              fs.writeFileSync(voiceSigPath, expectedVoiceSig, 'utf-8');
              store.updateArticle(uuid, {
                localAudioUrl: `/api/media/${uuid}/narration.wav?t=${Date.now()}`,
                videoDurationSec: durationSec,
              });
            }

            // Step 2b: Render 1080p MP4 Video & Thumbnail if missing or explicitly triggered via 'prepare'
            if (mode === 'prepare' || !fs.existsSync(videoPath) || fs.statSync(videoPath).size < 5000) {
              store.updateArticle(uuid, { youtubeStatus: 'rendering', youtubeError: undefined });
              store.addLog({
                articleUuid: uuid,
                articleTitle: article.title,
                channel: 'youtube',
                level: 'info',
                message: `FFmpeg로 ${state.youtube.videoFormat} 9시 뉴스 가상 앵커 방송 영상을 렌더링하고 있습니다.`,
              });
              const currentArt = store.getArticle(uuid) ?? article;
              const renderRes = await renderArticleVideo({
                article: currentArt,
                assets: assets!,
                audioPath,
                durationSec,
                format: state.youtube.videoFormat,
                renderCount: currentArt.videoRenderCount ?? 0,
                voiceName: state.youtube.voiceName,
              });
              videoPath = renderRes.videoPath;
              thumbnailPath = renderRes.thumbnailPath;
              store.updateArticle(uuid, {
                localVideoUrl: `/api/media/${uuid}/video.mp4?t=${Date.now()}`,
                localThumbnailUrl: `/api/media/${uuid}/thumbnail.jpg?t=${Date.now()}`,
                scenePhotoUrls: renderRes.scenePhotoUrls,
              });
              store.addLog({
                articleUuid: uuid,
                articleTitle: article.title,
                channel: 'youtube',
                level: 'success',
                message: `9시 뉴스 앵커 방송 MP4 영상 생성 완료 (${durationSec}초, ${state.youtube.videoFormat})`,
              });
            }

            // If mode is 'prepare' only, stop cleanly before uploading
            if (mode === 'prepare') {
              store.updateArticle(uuid, { youtubeStatus: 'idle' });
              return;
            }

            // Step 2c: Upload MP4 to YouTube Data API v3
            if (!state.youtube.connected) {
              throw new Error(
                'MP4 영상은 생성 완료되었으나 유튜브 채널이 연동되지 않았습니다. [채널 연동] 탭에서 유튜브 OAuth를 연결해 주세요.',
              );
            }

            store.updateArticle(uuid, { youtubeStatus: 'uploading', youtubeError: undefined });
            store.addLog({
              articleUuid: uuid,
              articleTitle: article.title,
              channel: 'youtube',
              level: 'info',
              message: `유튜브 채널(${state.youtube.channelTitle ?? '연결된 채널'})로 MP4 영상을 업로드 중입니다.`,
            });

            const uploadRes = await uploadVideoToYoutube({
              assets: assets!,
              videoPath,
              thumbnailPath,
            });

            store.updateArticle(uuid, {
              youtubeStatus: 'published',
              youtubeVideoId: uploadRes.videoId,
              youtubeUrl: uploadRes.videoUrl,
              youtubePublishedAt: new Date().toISOString(),
            });
            store.addLog({
              articleUuid: uuid,
              articleTitle: article.title,
              channel: 'youtube',
              level: 'success',
              message: `유튜브 영상 배포 완료: ${uploadRes.videoUrl}`,
            });
          } catch (err) {
            const msg = err instanceof Error ? err.message : '유튜브 영상 변환/업로드 실패';
            store.updateArticle(uuid, { youtubeStatus: 'failed', youtubeError: msg });
            store.addLog({
              articleUuid: uuid,
              articleTitle: article.title,
              channel: 'youtube',
              level: 'error',
              message: msg,
            });
          }
        })(),
      );
    }

    await Promise.all(tasks);
    return store.getArticle(uuid) ?? article;
  } finally {
    activeJobs.delete(uuid);
  }
}

export async function rebuildVideoAssets(uuid: string): Promise<ArticleRecord> {
  const existing = store.getArticle(uuid);
  const mediaDir = store.getMediaDir(uuid);
  for (const fname of fs.readdirSync(mediaDir)) {
    if (
      fname === 'narration.wav' ||
      fname === '.voice_sig' ||
      fname === 'video.mp4' ||
      fname === 'thumbnail.jpg' ||
      fname.startsWith('scene_')
    ) {
      const fpath = path.join(mediaDir, fname);
      if (fs.existsSync(fpath)) fs.unlinkSync(fpath);
    }
  }
  store.updateArticle(uuid, {
    localAudioUrl: undefined,
    localVideoUrl: undefined,
    localThumbnailUrl: undefined,
    videoRenderCount: (existing?.videoRenderCount ?? 0) + 1,
  });
  return runArticlePipeline(uuid, 'prepare');
}

export async function pollChangupBogukAndDispatch(isManual = false): Promise<{
  fetchedCount: number;
  newlyDetectedCount: number;
}> {
  const state = store.getState();
  try {
    const { fetchedCount, newlyDetected } = await syncChangupBogukArticles(12);
    if (isManual || newlyDetected.length > 0) {
      store.addLog({
        channel: 'crawler',
        level: newlyDetected.length > 0 ? 'success' : 'info',
        message:
          newlyDetected.length > 0
            ? `창업보국에서 신규 기사 ${newlyDetected.length}건을 감지했습니다.`
            : `창업보국 최신 기사 ${fetchedCount}건을 동기화했습니다.`,
      });
    }

    if (newlyDetected.length > 0 && state.settings.autoRunOnNewArticle) {
      for (const art of newlyDetected) {
        const runNaver = state.naver.connected && state.naver.autoPublish;
        const runYoutube = state.youtube.connected && state.youtube.autoPublish;
        if (!runNaver && !runYoutube) continue;
        const mode: PipelineMode =
          runNaver && runYoutube ? 'all' : runNaver ? 'naver' : 'youtube';
        // Fire and track asynchronously so poller loop doesn't stall
        void runArticlePipeline(art.uuid, mode).catch((err) => {
          console.error(`Auto pipeline error for ${art.uuid}:`, err);
        });
      }
    }

    return { fetchedCount, newlyDetectedCount: newlyDetected.length };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '크롤링 오류';
    state.settings.lastPolledAt = new Date().toISOString();
    state.settings.lastPollError = msg;
    store.save();
    store.addLog({
      channel: 'crawler',
      level: 'error',
      message: `창업보국 기사 감지 오류: ${msg}`,
    });
    throw err;
  }
}

export function restartPollingScheduler(): void {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  const state = store.getState();
  if (!state.settings.pollingEnabled) return;
  const intervalMs = Math.max(15, state.settings.pollIntervalSec || 60) * 1000;
  pollTimer = setInterval(() => {
    void pollChangupBogukAndDispatch(false).catch(() => {});
  }, intervalMs);
}

export function initializeAgent(): void {
  void pollChangupBogukAndDispatch(false).catch((err) => {
    console.warn('Initial changupboguk sync failed:', err);
  });
  restartPollingScheduler();
  startMypageDailyScheduler();
}
