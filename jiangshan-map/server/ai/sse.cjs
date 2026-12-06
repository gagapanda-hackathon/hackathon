'use strict';
// Minimal Server-Sent Events writer with bounded heartbeats. Never buffers the whole answer.
function openSse(res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
    'X-Content-Type-Options': 'nosniff'
  });
  if (typeof res.flushHeaders === 'function') res.flushHeaders();
  return res;
}
function send(res, event, data) {
  if (!res || res.destroyed || res.writableEnded) return false;
  res.write(`event: ${String(event)}\ndata: ${JSON.stringify(data)}\n\n`);
  return true;
}
function heartbeat(res, intervalMs = 10000) {
  const timer = setInterval(() => { if (!res.destroyed && !res.writableEnded) res.write(': ping\n\n'); }, intervalMs);
  if (typeof timer.unref === 'function') timer.unref();
  return () => clearInterval(timer);
}
function endSse(res, stopHeartbeat) {
  if (typeof stopHeartbeat === 'function') stopHeartbeat();
  if (res && !res.writableEnded) res.end();
}
module.exports = { openSse, send, heartbeat, endSse };
