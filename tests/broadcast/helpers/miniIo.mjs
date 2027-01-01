// A few lines of game server for the connection tests: speaks just enough
// engine.io 4 / socket.io 5 over a real WebSocket for the real socket.io-client.
// `conn.silent = true` = the connection is dead without anybody knowing it: it
// stays open, hears everything, and never says a word again.
import { WebSocketServer } from 'ws';

export async function miniIo({ port = 0, onEvent = () => {} } = {}) {
  const wss = new WebSocketServer({ port, host: '127.0.0.1', path: '/socket.io/' });
  await new Promise((ok, no) => { wss.once('listening', ok); wss.once('error', no); });
  const conns = [];
  wss.on('connection', (ws) => {
    const c = { ws, sid: null, auth: null, silent: false, closed: false, got: [], asked: 0, at: Date.now() };
    conns.push(c);
    const raw = (text) => { if (!c.silent && ws.readyState === 1) ws.send(text); };
    c.emit = (ev, ...args) => raw(`42${JSON.stringify([ev, ...args])}`);
    ws.on('close', () => { c.closed = true; });
    ws.on('error', () => { /* a cut connection */ });
    ws.on('message', (buf) => {
      const text = String(buf);
      // A namespace nobody made: socket.io refuses it by itself and the connection goes on (on the
      // real server: poker-server tests/heldSeatProbeReal.test.ts).
      const room = /^40(\/[^,]+),/.exec(text);
      if (room) { c.asked += 1; raw(`44${room[1]},${JSON.stringify({ message: 'Invalid namespace' })}`); return; }
      if (text.startsWith('40')) {
        c.auth = text.length > 2 ? JSON.parse(text.slice(2)) : {};
        c.sid = `s${conns.length}`;
        raw(`40${JSON.stringify({ sid: c.sid })}`);
        return;
      }
      const m = /^42\d*(\[[\s\S]*)$/.exec(text);
      if (!m) return;
      const [ev, ...args] = JSON.parse(m[1]);
      c.got.push([ev, ...args]);
      onEvent(c, ev, ...args);
    });
    raw(`0${JSON.stringify({ sid: `e${conns.length}`, upgrades: [], pingInterval: 20_000, pingTimeout: 45_000, maxPayload: 1_000_000 })}`);
  });
  return {
    port: wss.address().port,
    conns,
    last: () => conns[conns.length - 1],
    close: () => new Promise((ok) => { for (const c of wss.clients) c.terminate(); wss.close(() => ok()); }),
  };
}

export async function until(what, ms = 3_000) {
  const t0 = Date.now();
  while (!what()) {
    if (Date.now() - t0 > ms) return null;
    await new Promise((r) => setTimeout(r, 10));
  }
  return Math.max(1, Date.now() - t0);
}
