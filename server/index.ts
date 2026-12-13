// Authoritative game server: one persisted room per invite link. The dice are rolled here, never on a client.
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { randomBytes, randomInt } from "node:crypto";
import { WebSocket, WebSocketServer } from "ws";
import { defaultState, gameReducer } from "../src/engine/gameReducer";
import { actorOf, applyOnline, cleanGameAction } from "../src/engine/online";
import type { GameState } from "../src/types";
import { C2S, EXPIRE_MS, Meta, ROOM_RE, S2C, SeatNames } from "../src/protocol";
import { SavedRoom, Store } from "./store";
import type { SessionUser } from "../src/vendor/geebkit/session";
import { GeebOpts, accountFor, bindAccount, makeReporter, pickSeat } from "../src/vendor/geebkit/seats";

const KEEP_AFTER_END_MS = 7 * 24 * 3600 * 1000; // finished/cancelled games stay viewable this long

interface Seat { token: string; ws: WebSocket | null; user: SessionUser | null }
interface Room {
  id: string; state: GameState; seats: [Seat | null, Seat | null];
  rematch: Set<number>; created: number; lastMove: number; cancelled: boolean;
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml",
  ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".ico": "image/x-icon", ".json": "application/json", ".map": "application/json",
  ".woff2": "font/woff2", ".txt": "text/plain",
};

export interface RunningServer { port: number; close(): Promise<void>; rooms: Map<string, Room>; sweepNow(): void }

export function startServer(opts: {
  geeb?: GeebOpts; port: number; dataDir: string; staticDir?: string; host?: string; maxMsgPerSec?: number;
  now?: () => number; sweepMs?: number;
}): Promise<RunningServer> {
  const now = opts.now ?? Date.now;
  const store = new Store(opts.dataDir);
  const rooms = new Map<string, Room>();
  const staticDir = opts.staticDir ? path.resolve(opts.staticDir) : null;

  for (const r of store.loadAll()) {
    rooms.set(r.id, {
      id: r.id, state: r.state as unknown as GameState, created: r.created, lastMove: r.lastMove, cancelled: r.cancelled, rematch: new Set(),
      seats: r.tokens.map((t, i) => (t ? { token: t, ws: null, user: r.users?.[i] ?? null } : null)) as Room["seats"],
    });
  }

  const persist = (r: Room) => {
    store.save({
      id: r.id, state: r.state as never, created: r.created, lastMove: r.lastMove, cancelled: r.cancelled,
      tokens: [r.seats[0]?.token ?? null, r.seats[1]?.token ?? null],
      users: [r.seats[0]?.user ?? null, r.seats[1]?.user ?? null],
    } as SavedRoom);
  };
  const geeb = opts.geeb;
  const reportTo = makeReporter(geeb, "tablebattles", "Table Battles");
  const report = (r: Room) => reportTo({
    id: r.id, lastMove: r.lastMove, cancelled: r.cancelled, over: r.state.phase === "game-over", seats: r.seats,
    result: () => ({ winners: r.state.winner !== undefined ? [r.state.winner] : [] }),
    turns: () => { const a = actorOf(r.state); return a === null ? [] : [a]; },
  });
  const meta = (r: Room): Meta => ({ lastMove: r.lastMove, cancelled: r.cancelled, expiresAt: r.lastMove + EXPIRE_MS });
  const names = (r: Room): SeatNames => [r.seats[0]?.user?.name ?? null, r.seats[1]?.user?.name ?? null];

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://x");
      if (url.pathname === "/healthz") { res.writeHead(200); res.end("ok"); return; }
      if (!staticDir) { res.writeHead(404); res.end(); return; }
      let rel = decodeURIComponent(url.pathname);
      if (rel.endsWith("/")) rel += "index.html";
      let file = path.join(staticDir, path.normalize(rel));
      if (!file.startsWith(staticDir)) { res.writeHead(403); res.end(); return; }
      let data: Buffer;
      try { data = await readFile(file); } catch { file = path.join(staticDir, "index.html"); data = await readFile(file); }
      const ext = path.extname(file);
      res.writeHead(200, {
        "content-type": MIME[ext] ?? "application/octet-stream",
        "cache-control": ext === ".html" ? "no-cache" : "public, max-age=31536000, immutable",
      });
      res.end(data);
    } catch { res.writeHead(500); res.end(); }
  });

  const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 4096 });
  const send = (ws: WebSocket | null, m: S2C) => { if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); };
  const presence = (r: Room): [boolean, boolean] => [0, 1].map((i) => r.seats[i]?.ws?.readyState === WebSocket.OPEN) as [boolean, boolean];
  const joined = (r: Room): [boolean, boolean] => [!!r.seats[0], !!r.seats[1]];
  const broadcast = (r: Room, m: S2C) => r.seats.forEach((s) => send(s?.ws ?? null, m));
  const sendPresence = (r: Room) => broadcast(r, { t: "presence", present: presence(r), joined: joined(r), names: names(r) });

  function checkExpiry(r: Room): boolean {
    if (r.cancelled) return true;
    if (r.state.phase !== "game-over" && now() - r.lastMove > EXPIRE_MS) {
      r.cancelled = true; persist(r); report(r);
      broadcast(r, { t: "cancelled", meta: meta(r) });
      return true;
    }
    return false;
  }

  wss.on("connection", (ws, req) => {
    const acct = accountFor(geeb, req, now());
    let room: Room | null = null;
    let seat: 0 | 1 | null = null;
    let burst = 0;
    const tick = setInterval(() => (burst = 0), 1000);
    (ws as WebSocket & { alive?: boolean }).alive = true;
    ws.on("pong", () => ((ws as WebSocket & { alive?: boolean }).alive = true));

    ws.on("message", (raw) => { try {
      if (++burst > (opts.maxMsgPerSec ?? 20)) { ws.close(1008, "slow down"); return; }
      let m: C2S;
      try { m = JSON.parse(raw.toString()); } catch { return; }
      if (!m || typeof m !== "object") return;

      if (m.t === "hello") {
        if (room || typeof m.room !== "string" || !ROOM_RE.test(m.room)) { send(ws, { t: "err", msg: "bad room" }); return; }
        let r = rooms.get(m.room);
        if (!r) {
          if (rooms.size >= 5000) { send(ws, { t: "err", msg: "server busy" }); return; }
          const t = now();
          r = { id: m.room, state: defaultState, seats: [null, null], rematch: new Set(), created: t, lastMove: t, cancelled: false };
          rooms.set(r.id, r);
        }
        checkExpiry(r);
        let s = pickSeat(r.seats, acct, m.token) as 0 | 1 | null;
        if (s === null) {
          const free = r.seats.findIndex((x) => x === null);
          if (free < 0) { send(ws, { t: "full" }); ws.close(); return; }
          s = free as 0 | 1;
          r.seats[s] = { token: randomBytes(16).toString("hex"), ws: null, user: null };
          if (s === 1 && !r.cancelled) r.lastMove = now(); // the clock starts when the game starts
        }
        bindAccount(r.seats, s, acct);
        r.seats[s]!.ws = ws; room = r; seat = s;
        persist(r); report(r);
        send(ws, { t: "welcome", seat: s, token: r.seats[s]!.token, state: r.state, present: presence(r), joined: joined(r), names: names(r), meta: meta(r),
          account: r.seats[s]!.user ? { name: r.seats[s]!.user!.name } : null });
        sendPresence(r);
        return;
      }
      if (!room || seat === null) return;

      if (m.t === "act") {
        if (checkExpiry(room)) { send(ws, { t: "err", msg: "This game was cancelled after 7 days without a move." }); return; }
        if (!room.seats[0] || !room.seats[1]) { send(ws, { t: "err", msg: "Waiting for your friend to join." }); return; }
        const action = cleanGameAction(m.action);
        if (!action) { send(ws, { t: "err", msg: "Not a move." }); return; }
        try { room.state = applyOnline(room.state, seat, action); } // the reducer is pure: a rejected move leaves the game untouched
        catch (e) { send(ws, { t: "err", msg: (e as Error).message }); return; }
        room.lastMove = now();
        persist(room); report(room);
        broadcast(room, { t: "update", state: room.state, meta: meta(room) });
      } else if (m.t === "rematch") {
        if (room.state.phase !== "game-over" || room.cancelled) return;
        room.rematch.add(seat);
        if (room.rematch.size === 2) {
          const r = room;
          r.rematch.clear();
          r.state = gameReducer(defaultState, { type: "SELECT_SCENARIO", scenarioId: r.state.scenarioId }); // same battle again
          r.lastMove = now(); persist(r); report(r);
          broadcast(r, { t: "reset", state: r.state, meta: meta(r) });
        } else {
          room.seats.forEach((x, i) => { if (i !== seat) send(x?.ws ?? null, { t: "rematch", from: seat as 0 | 1 }); });
        }
      }
    } catch (e) { if (process.env.DBG) console.error("handler error", e); ws.close(1011); } });

    ws.on("close", () => {
      clearInterval(tick);
      if (room && seat !== null && room.seats[seat]?.ws === ws) {
        room.seats[seat]!.ws = null;
        sendPresence(room);
      }
    });
    ws.on("error", () => ws.terminate());
  });

  function heartbeat() {
    wss.clients.forEach((c) => {
      const w = c as WebSocket & { alive?: boolean };
      if (w.alive === false) { w.terminate(); return; }
      w.alive = false; w.ping();
    });
  }
  function sweep() {
    for (const [id, r] of rooms) {
      checkExpiry(r);
      const ended = r.cancelled || r.state.phase === "game-over";
      if (ended && now() - r.lastMove > EXPIRE_MS + KEEP_AFTER_END_MS && presence(r).every((x) => !x)) { rooms.delete(id); store.remove(id); }
    }
  }
  const timer = setInterval(() => { heartbeat(); sweep(); }, opts.sweepMs ?? 30000);

  return new Promise((resolve) => {
    server.listen(opts.port, opts.host ?? "0.0.0.0", () => {
      const port = (server.address() as { port: number }).port;
      resolve({
        port, rooms, sweepNow: sweep,
        close: () => new Promise<void>((done) => {
          clearInterval(timer);
          wss.clients.forEach((c) => c.terminate());
          wss.close(() => server.close(() => done()));
        }),
      });
    });
  });
}
