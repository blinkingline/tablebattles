import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
import { RunningServer, startServer } from './index';
import { EXPIRE_MS, type C2S, type S2C } from '../src/protocol';
import { cleanGameAction } from '../src/engine/online';
import { COOKIE, signSession } from '../src/vendor/geebkit/session';
import type { GameEvent } from '../src/vendor/geebkit/hub-client';

const dirs: string[] = []; const servers: RunningServer[] = [];
afterEach(async () => { for (const s of servers.splice(0)) await s.close(); for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

async function boot(o: { dir?: string; now?: () => number; geeb?: Parameters<typeof startServer>[0]['geeb'] } = {}) {
  const d = o.dir ?? mkdtempSync(path.join(tmpdir(), 'tb-')); if (!o.dir) dirs.push(d);
  const s = await startServer({ port: 0, dataDir: d, host: '127.0.0.1', now: o.now, geeb: o.geeb }); servers.push(s);
  return { s, d };
}
function client(port: number, headers?: Record<string, string>) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers }); const inbox: S2C[] = [];
  const waiters: ((m: S2C) => boolean)[] = [];
  ws.on('message', (raw) => { const m = JSON.parse(raw.toString()) as S2C; inbox.push(m); for (let i = waiters.length - 1; i >= 0; i--) if (waiters[i](m)) waiters.splice(i, 1); });
  const open = new Promise<void>((r) => ws.on('open', () => r()));
  return {
    ws, inbox, open,
    send: (m: C2S) => ws.send(JSON.stringify(m)),
    next: <T extends S2C['t']>(t: T) => new Promise<Extract<S2C, { t: T }>>((res) => {
      const hit = inbox.find((m) => m.t === t); if (hit) { inbox.splice(inbox.indexOf(hit), 1); res(hit as never); return; }
      waiters.push((m) => { if (m.t !== t) return false; inbox.splice(inbox.indexOf(m), 1); res(m as never); return true; });
    }),
  };
}
const room = 'abcdefgh12';

describe('server', () => {
  it('lets the creator pick the battle, then enforces turns, one roll per phase, and survives a restart', async () => {
    const sent: GameEvent[] = [];
    const geeb = { secret: 'sekrit', send: (e: GameEvent) => sent.push(e) };
    const cookie = (n: string) => ({ cookie: `${COOKIE}=${signSession('sekrit', { sub: 'u:' + n, name: n })}` });
    let { s, d } = await boot({ geeb });
    const a = client(s.port, cookie('Ann')), b = client(s.port, cookie('Bob')); await a.open; await b.open;
    a.send({ t: 'hello', room }); const wa = await a.next('welcome');
    b.send({ t: 'hello', room }); const wb = await b.next('welcome');
    expect([wa.seat, wb.seat]).toEqual([0, 1]); expect(wb.names).toEqual(['Ann', 'Bob']);
    expect(wa.state.phase).toBe('scenario-select');

    b.send({ t: 'act', action: { type: 'SELECT_SCENARIO', scenarioId: 's01' } });
    expect((await b.next('err')).msg).toMatch(/not your move/i);
    a.send({ t: 'act', action: { type: 'SELECT_SCENARIO', scenarioId: 'nope' } });
    expect((await a.next('err')).msg).toMatch(/unknown/i);
    a.send({ t: 'act', action: { type: 'SELECT_SCENARIO', scenarioId: 's01' } });
    expect((await a.next('update')).state.phase).toBe('action-phase'); await b.next('update');

    b.send({ t: 'act', action: { type: 'PASS_ACTION' } });
    expect((await b.next('err')).msg).toMatch(/not your move/i);
    a.send({ t: 'act', action: { type: 'PASS_ACTION' } });
    expect((await a.next('update')).state.phase).toBe('roll-phase'); await b.next('update');
    a.send({ t: 'act', action: { type: 'END_ROLL_PHASE' } });
    expect((await a.next('err')).msg).toMatch(/roll your dice/i);
    a.send({ t: 'act', action: { type: 'ROLL_DICE' } });
    const rolled = await a.next('update'); await b.next('update');
    expect(rolled.state.players[0].dicePool).toHaveLength(6);
    a.send({ t: 'act', action: { type: 'ROLL_DICE' } }); // no re-rolls
    expect((await a.next('err')).msg).toMatch(/cannot roll/i);
    a.send({ t: 'act', action: { type: 'END_ROLL_PHASE' } });
    const turn2 = await b.next('update'); await a.next('update');
    expect(turn2.state.currentPlayerIndex).toBe(1);
    expect(sent.at(-1)!).toMatchObject({ game: 'tablebattles', status: 'active', turns: [1] });

    await s.close(); servers.length = 0;
    ({ s } = await boot({ dir: d, geeb }));
    const b2 = client(s.port, cookie('Bob')); await b2.open;
    b2.send({ t: 'hello', room, token: wb.token });
    const back = await b2.next('welcome');
    expect(back.seat).toBe(1); expect(back.state.currentPlayerIndex).toBe(1);
  });

  it('refuses junk and the client-only RESTART action', () => {
    for (const bad of [null, 4, {}, { type: 'RESTART' }, { type: 'NOPE' }, { type: 'ASSIGN_DICE', diePoolIndices: [], formationId: 'x' }, { type: 'ASSIGN_DICE', diePoolIndices: [99], formationId: 'x' }, { type: 'TAKE_ACTION', formationId: 'x', actionIndex: -1 }]) expect(cleanGameAction(bad)).toBeNull();
    expect(cleanGameAction({ type: 'TAKE_ACTION', formationId: '07A', actionIndex: 0 })).toEqual({ type: 'TAKE_ACTION', formationId: '07A', actionIndex: 0 });
  });

  it('cancels an idle game and tells both players', async () => {
    let t = 1_000_000;
    const { s } = await boot({ now: () => t });
    const a = client(s.port), b = client(s.port); await a.open; await b.open;
    a.send({ t: 'hello', room }); await a.next('welcome'); b.send({ t: 'hello', room }); await b.next('welcome');
    t += EXPIRE_MS + 1000; s.sweepNow();
    expect((await a.next('cancelled')).meta.cancelled).toBe(true); await b.next('cancelled');
  });
});
