import fs from 'node:fs';
import type { ArticleRecord, GeneratedDistributionAssets } from '../shared/types.ts';
import { store } from './store.ts';

// ---------------------------------------------------------------------------
// Naver OAuth & Naver Cafe OpenAPI Publisher
// ---------------------------------------------------------------------------

export function getNaverAuthUrl(appUrl: string): string {
  const clientId = process.env.NAVER_CLIENT_ID;
  if (!clientId) {
    throw new Error('NAVER_CLIENT_ID 환경변수가 설정되지 않았습니다.');
  }
  const redirectUri = `${appUrl.replace(/\/$/, '')}/auth/naver/callback`;
  const state = Math.random().toString(36).slice(2, 14);
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    state,
  });
  return `https://nid.naver.com/oauth2.0/authorize?${params.toString()}`;
}

export async function handleNaverCallback(code: string, stateParam: string): Promise<{ nickname: string; email?: string }> {
  const clientId = process.env.NAVER_CLIENT_ID;
  const clientSecret = process.env.NAVER_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error('NAVER_CLIENT_ID / NAVER_CLIENT_SECRET가 설정되지 않았습니다.');
  }

  const tokenParams = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: clientId,
    client_secret: clientSecret,
    code,
    state: stateParam || 'changupboguk',
  });

  const tokenResp = await fetch(`https://nid.naver.com/oauth2.0/token?${tokenParams.toString()}`, {
    method: 'POST',
  });
  const tokenJson = (await tokenResp.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: string;
    error?: string;
    error_description?: string;
  };

  if (!tokenResp.ok || !tokenJson.access_token) {
    throw new Error(tokenJson.error_description || tokenJson.error || '네이버 액세스 토큰 발급 실패');
  }

  const profileResp = await fetch('https://openapi.naver.com/v1/nid/me', {
    headers: { Authorization: `Bearer ${tokenJson.access_token}` },
  });
  const profileJson = (await profileResp.json()) as {
    response?: { nickname?: string; name?: string; email?: string };
  };

  const nickname = profileJson.response?.nickname || profileJson.response?.name || '네이버 사용자';
  const email = profileJson.response?.email;

  const state = store.getState();
  state.naver.connected = true;
  state.naver.accessToken = tokenJson.access_token;
  state.naver.refreshToken = tokenJson.refresh_token;
  state.naver.expiresAt = Date.now() + Number(tokenJson.expires_in || 3600) * 1000;
  state.naver.nickname = nickname;
  state.naver.email = email;
  store.save();

  return { nickname, email };
}

async function refreshNaverTokenIfNeeded(): Promise<string> {
  const state = store.getState();
  if (!state.naver.accessToken) {
    throw new Error('네이버 계정이 연동되어 있지 않습니다.');
  }
  if (state.naver.expiresAt && Date.now() > state.naver.expiresAt - 60_000 && state.naver.refreshToken) {
    const clientId = process.env.NAVER_CLIENT_ID;
    const clientSecret = process.env.NAVER_CLIENT_SECRET;
    if (clientId && clientSecret) {
      const params = new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: state.naver.refreshToken,
      });
      const resp = await fetch(`https://nid.naver.com/oauth2.0/token?${params.toString()}`, { method: 'POST' });
      const json = (await resp.json()) as { access_token?: string; expires_in?: string };
      if (resp.ok && json.access_token) {
        state.naver.accessToken = json.access_token;
        state.naver.expiresAt = Date.now() + Number(json.expires_in || 3600) * 1000;
        store.save();
      }
    }
  }
  return state.naver.accessToken;
}

export async function publishToNaverCafe(
  article: ArticleRecord,
  assets: GeneratedDistributionAssets,
): Promise<{ articleId: string; articleUrl: string }> {
  const state = store.getState();
  const { clubId, menuId } = state.naver;
  if (!clubId || !menuId) {
    throw new Error('네이버 카페 Club ID와 게시판 Menu ID를 먼저 설정해 주세요.');
  }

  const accessToken = await refreshNaverTokenIfNeeded();
  const apiUrl = `https://openapi.naver.com/v1/cafe/${encodeURIComponent(clubId)}/menu/${encodeURIComponent(menuId)}/articles`;

  // Naver Cafe OpenAPI expects UTF-8 percent-encoded subject & content fields
  const formBody = new URLSearchParams({
    subject: encodeURI(assets.cafeTitle),
    content: encodeURI(assets.cafeHtmlBody),
  });

  const resp = await fetch(apiUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
    },
    body: formBody.toString(),
  });

  const respText = await resp.text();
  let parsed: {
    message?: {
      status?: string;
      result?: { articleId?: number; articleUrl?: string; cafeUrl?: string };
      error?: { code?: string; msg?: string };
    };
  } = {};

  try {
    parsed = JSON.parse(respText);
  } catch {
    // Non-JSON response
  }

  if (!resp.ok || !parsed.message?.result?.articleUrl) {
    const errMsg = parsed.message?.error?.msg || respText.slice(0, 200) || `HTTP ${resp.status}`;
    throw new Error(`네이버 카페 게시 오류: ${errMsg}`);
  }

  return {
    articleId: String(parsed.message.result.articleId ?? ''),
    articleUrl: parsed.message.result.articleUrl,
  };
}

// ---------------------------------------------------------------------------
// Google / YouTube Data API v3 OAuth & Resumable Video Uploader
// ---------------------------------------------------------------------------

export function getYoutubeAuthUrl(appUrl: string): string {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) {
    throw new Error('GOOGLE_CLIENT_ID 환경변수가 설정되지 않았습니다.');
  }
  const redirectUri = `${appUrl.replace(/\/$/, '')}/auth/youtube/callback`;
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    access_type: 'offline',
    prompt: 'consent',
    scope: [
      'https://www.googleapis.com/auth/youtube.upload',
      'https://www.googleapis.com/auth/youtube.readonly',
    ].join(' '),
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function handleYoutubeCallback(
  code: string,
  appUrl: string,
): Promise<{ channelId: string; channelTitle: string }> {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error('GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET가 설정되지 않았습니다.');
  }

  const redirectUri = `${appUrl.replace(/\/$/, '')}/auth/youtube/callback`;
  const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }).toString(),
  });

  const tokenJson = (await tokenResp.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error_description?: string;
    error?: string;
  };

  if (!tokenResp.ok || !tokenJson.access_token) {
    throw new Error(tokenJson.error_description || tokenJson.error || '유튜브 OAuth 토큰 교환 실패');
  }

  const chanResp = await fetch('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', {
    headers: { Authorization: `Bearer ${tokenJson.access_token}` },
  });
  const chanJson = (await chanResp.json()) as {
    items?: Array<{
      id: string;
      snippet?: { title?: string; thumbnails?: { default?: { url?: string } } };
    }>;
  };

  const firstChannel = chanJson.items?.[0];
  if (!firstChannel) {
    throw new Error('연결된 유튜브 채널을 찾을 수 없습니다. 채널 생성 후 다시 시도하세요.');
  }

  const channelId = firstChannel.id;
  const channelTitle = firstChannel.snippet?.title || 'YouTube 채널';
  const channelThumbnail = firstChannel.snippet?.thumbnails?.default?.url;

  const state = store.getState();
  state.youtube.connected = true;
  state.youtube.accessToken = tokenJson.access_token;
  if (tokenJson.refresh_token) {
    state.youtube.refreshToken = tokenJson.refresh_token;
  }
  state.youtube.expiresAt = Date.now() + Number(tokenJson.expires_in || 3600) * 1000;
  state.youtube.channelId = channelId;
  state.youtube.channelTitle = channelTitle;
  state.youtube.channelThumbnail = channelThumbnail;
  store.save();

  return { channelId, channelTitle };
}

async function refreshYoutubeTokenIfNeeded(): Promise<string> {
  const state = store.getState();
  if (!state.youtube.accessToken) {
    throw new Error('유튜브 채널이 연동되어 있지 않습니다.');
  }

  if (state.youtube.expiresAt && Date.now() > state.youtube.expiresAt - 60_000) {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    if (!state.youtube.refreshToken || !clientId || !clientSecret) {
      throw new Error('유튜브 토큰이 만료되었습니다. 채널 연동을 다시 진행해 주세요.');
    }

    const resp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: state.youtube.refreshToken,
        grant_type: 'refresh_token',
      }).toString(),
    });
    const json = (await resp.json()) as { access_token?: string; expires_in?: number; error_description?: string };
    if (!resp.ok || !json.access_token) {
      throw new Error(json.error_description || '유튜브 액세스 토큰 갱신 실패');
    }
    state.youtube.accessToken = json.access_token;
    state.youtube.expiresAt = Date.now() + Number(json.expires_in || 3600) * 1000;
    store.save();
  }

  return state.youtube.accessToken;
}

export async function uploadVideoToYoutube(params: {
  assets: GeneratedDistributionAssets;
  videoPath: string;
  thumbnailPath?: string;
}): Promise<{ videoId: string; videoUrl: string }> {
  const { assets, videoPath, thumbnailPath } = params;
  const state = store.getState();
  const accessToken = await refreshYoutubeTokenIfNeeded();

  const videoStat = fs.statSync(videoPath);
  const metadata = {
    snippet: {
      title: assets.youtubeTitle.slice(0, 100),
      description: assets.youtubeDescription,
      tags: assets.youtubeTags.slice(0, 15),
      categoryId: state.youtube.categoryId || '25',
      defaultLanguage: 'ko',
    },
    status: {
      privacyStatus: state.youtube.privacyStatus || 'unlisted',
      selfDeclaredMadeForKids: false,
    },
  };

  // Step 1: Initiate resumable upload session
  const initResp = await fetch(
    'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Length': String(videoStat.size),
        'X-Upload-Content-Type': 'video/mp4',
      },
      body: JSON.stringify(metadata),
    },
  );

  if (!initResp.ok) {
    const errText = await initResp.text();
    throw new Error(`유튜브 업로드 세션 초기화 실패 (HTTP ${initResp.status}): ${errText.slice(0, 200)}`);
  }

  const uploadUrl = initResp.headers.get('location');
  if (!uploadUrl) {
    throw new Error('유튜브 업로드 Location URL을 받지 못했습니다.');
  }

  // Step 2: Upload MP4 binary
  const videoBuffer = fs.readFileSync(videoPath);
  const uploadResp = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Length': String(videoBuffer.length),
      'Content-Type': 'video/mp4',
    },
    body: videoBuffer,
  });

  const uploadJson = (await uploadResp.json()) as { id?: string; error?: { message?: string } };
  if (!uploadResp.ok || !uploadJson.id) {
    throw new Error(uploadJson.error?.message || `유튜브 영상 업로드 실패 (HTTP ${uploadResp.status})`);
  }

  const videoId = uploadJson.id;

  // Step 3: Set custom thumbnail if available (best effort; non-verified channels may decline custom thumbnails)
  if (thumbnailPath && fs.existsSync(thumbnailPath)) {
    try {
      const thumbBuf = fs.readFileSync(thumbnailPath);
      await fetch(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(videoId)}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'image/jpeg',
        },
        body: thumbBuf,
      });
    } catch {
      // Ignore thumbnail permission limitations on unverified channels
    }
  }

  return {
    videoId,
    videoUrl: `https://www.youtube.com/watch?v=${videoId}`,
  };
}
