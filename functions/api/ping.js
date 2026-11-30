export async function onRequestGet() {
  return new Response(JSON.stringify({ pong: true, ts: Date.now() }), {
    status: 200,
    headers: { 'Content-Type': 'application/json', 'X-Ping': '1' },
  });
}
