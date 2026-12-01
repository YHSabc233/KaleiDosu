// GET /api/search?q=曲名
// 单文件自包含：换 token、调官方 API、映射成前端既有字段（原文优先）。
// 不 import 任何本地文件，避免辅助文件打包缺失。

const TOKEN_URL = 'https://osu.ppy.sh/oauth/token';
const SEARCH_URL = 'https://osu.ppy.sh/api/v2/beatmapsets/search';
const BUILD = 'v3-singlefile';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

// token 缓存（同一实例内复用，提前 5 分钟过期）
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
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Accept': 'application/json',
    },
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

// 官方 mode 是 osu / taiko / fruits / mania，前端用 0/1/2/3
const MODE_NUM = { osu: 0, std: 0, taiko: 1, fruits: 2, catch: 2, mania: 3 };

function mapSet(s) {
  return {
    SetID: s.id,
    Artist: s.artist_unicode || s.artist || '',
    Title: s.title_unicode || s.title || '',
    ArtistRoman: s.artist || '',
    TitleRoman: s.title || '',
    Creator: s.creator || '',
    ChildrenBeatmaps: (s.beatmaps || []).map(function (b) {
      return {
        Mode: MODE_NUM[b.mode] !== undefined ? MODE_NUM[b.mode] : 0,
        DifficultyRating: b.difficulty_rating,
      };
    }),
    Favourites: typeof s.favourite_count === 'number' ? s.favourite_count : 0,
    LastUpdate: s.last_updated || '',
    ApprovedDate: s.ranked_date || s.approved_date || '',
  };
}

function json(data, status, extra) {
  const h = {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Osuweb-Build': BUILD,
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
  if (extra) { for (const k in extra) h[k] = extra[k]; }
  return new Response(JSON.stringify(data), { status: status, headers: h });
}

export async function onRequestOptions() {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'X-Osuweb-Build': BUILD,
    },
  });
}

export async function onRequestGet(context) {
  let q = '';
  try {
    q = (new URL(context.request.url).searchParams.get('q') || '').trim();
  } catch (e) {
    return json({ error: '无法解析请求', build: BUILD }, 400);
  }
  if (!q) return json({ error: '缺少 q 参数', build: BUILD }, 400);

  try {
    const token = await getToken(context.env);
    const u = SEARCH_URL + '?q=' + encodeURIComponent(q) + '&s=relevance';
    const res = await fetch(u, {
      headers: {
        'Authorization': 'Bearer ' + token,
        'Accept': 'application/json',
        'User-Agent': 'KaleiDosu/0.10.0 (https://kaleidosu.yhs233.top)',
      },
    });
    if (!res.ok) return json({ error: '官方搜索失败: HTTP ' + res.status, build: BUILD }, 502);

    const data = await res.json();
    const hits = (data.beatmapsets || []).map(mapSet);
    return json(hits, 200, { 'Cache-Control': 'public, max-age=60' });
  } catch (e) {
    return json({ error: String((e && e.message) || e), build: BUILD }, 502);
  }
}
