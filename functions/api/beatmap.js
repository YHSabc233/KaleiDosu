// GET /api/beatmap?id=谱面ID
// 把「谱面 ID」解析成「谱面集 ID」：镜像站只认谱面集 ID，用户却常贴 /b/ 链接或谱面 ID。
// 单文件自包含：换 token、调官方 API，避免辅助文件打包缺失。

const TOKEN_URL = 'https://osu.ppy.sh/oauth/token';
const BEATMAP_URL = 'https://osu.ppy.sh/api/v2/beatmaps/';
const BUILD = 'v1-singlefile';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

let cachedToken = null;
let tokenExpireAt = 0;

async function getToken(env) {
  const now = Date.now();
  if (cachedToken && now < tokenExpireAt) return cachedToken;

  const clientId = env.OSU_CLIENT_ID;
  const clientSecret = env.OSU_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error('缺少 OSU_CLIENT_ID / OSU_CLIENT_SECRET 环境变量');
  }

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Accept': 'application/json' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: clientId,
      client_secret: clientSecret,
      scope: 'public',
    }),
  });
  if (!res.ok) throw new Error('换取 token 失败: HTTP ' + res.status);

  const j = await res.json();
  cachedToken = j.access_token;
  tokenExpireAt = now + Math.max(60, (j.expires_in || 86400) - 300) * 1000;
  return cachedToken;
}

const MODE_NUM = { osu: 0, std: 0, taiko: 1, fruits: 2, catch: 2, mania: 3 };

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=300' },
  });

const SET_URL = 'https://osu.ppy.sh/api/v2/beatmapsets/';

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const raw = (url.searchParams.get('id') || '').trim();
  const setId = (url.searchParams.get('set') || '').trim();

  // ?set=谱面集ID → 列出该集的全部难度（分享「当前难度」时用来找 BeatmapID）
  if (!raw && setId) {
    if (!/^\d+$/.test(setId)) return json({ error: '需要数字谱面集 ID' }, 400);
    try {
      const token = await getToken(env);
      const res = await fetch(SET_URL + setId, {
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/json', 'User-Agent': 'KaleiDosu/0.10.0 (https://kaleidosu.yhs233.top)' },
      });
      if (res.status === 404) return json({ error: '谱面集不存在' }, 404);
      if (!res.ok) return json({ error: '官方 API 返回 HTTP ' + res.status }, 502);
      const s = await res.json();
      return json({
        SetID: s.id,
        Artist: s.artist_unicode || s.artist || '',
        Title: s.title_unicode || s.title || '',
        Creator: s.creator || '',
        Beatmaps: (s.beatmaps || []).map(b => ({
          BeatmapID: b.id,
          Version: b.version || '',
          Mode: MODE_NUM[b.mode] ?? 0,
          Star: b.difficulty_rating || 0,
        })),
      });
    } catch (e) {
      return json({ error: String(e && e.message || e) }, 500);
    }
  }

  if (!/^\d+$/.test(raw)) return json({ error: '需要数字谱面 ID' }, 400);

  try {
    const token = await getToken(env);
    const res = await fetch(BEATMAP_URL + raw, {
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json', 'User-Agent': 'KaleiDosu/0.10.0 (https://kaleidosu.yhs233.top)' },
    });

    if (res.status === 404) return json({ error: '谱面不存在' }, 404);
    if (!res.ok) return json({ error: '官方 API 返回 HTTP ' + res.status }, 502);

    const b = await res.json();
    const set = b.beatmapset || {};
    return json({
      BeatmapID: b.id,
      SetID: b.beatmapset_id,
      Version: b.version || '',
      Mode: MODE_NUM[b.mode] ?? 0,
      Star: b.difficulty_rating || 0,
      Artist: set.artist || b.beatmapset?.artist || '',
      Title: set.title || '',
      Creator: set.creator || '',
    });
  } catch (e) {
    return json({ error: String(e && e.message || e) }, 500);
  }
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS });
}