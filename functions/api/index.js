// GET /api/ —— 接口说明页，方便直接打开看这个路径活着
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

export async function onRequestGet() {
  const body = {
    name: 'osuweb search api',
    endpoints: {
      '/api/search?q=曲名': '搜索谱面集，返回带原文（unicode）的列表',
    },
    note: '仅供本站前端调用，密钥保存在服务端环境变量中。',
  };
  return new Response(JSON.stringify(body, null, 2), {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS },
  });
}
