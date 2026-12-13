import { useState } from 'react';
import { actorOf } from '../engine/online';
import { getToken } from '../net';
import { HUB, type OnlineGame } from '../online/useOnline';
import { seatLink, signInUrl } from '../vendor/geebkit/client';

/** Invite link, whose move it is, and account links for an invite-link game. */
export default function OnlineBar({ o }: { o: OnlineGame }) {
  const [copied, setCopied] = useState(false);
  const link = `${location.origin}${location.pathname}#/g/${o.room}`;
  const tok = getToken(o.room);
  const both = o.joined[0] && o.joined[1];
  const oppSeat = (1 - o.seat) as 0 | 1;
  const oppName = o.names[oppSeat] ?? 'Your friend';
  const actor = o.state ? actorOf(o.state) : null;

  const copy = async () => { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { prompt('Invite link', link); } };
  const device = async () => {
    if (!tok) return;
    const url = seatLink(location.origin + location.pathname, o.room, tok);
    if (typeof navigator.share === 'function') { try { await navigator.share({ title: 'Table Battles: my seat', text: 'Private link to continue my game on another device. Do not share with your opponent.', url }); } catch { /* cancelled */ } return; }
    try { await navigator.clipboard.writeText(url); alert('Private seat link copied: open it on your other device (do not share it with your opponent).'); } catch { prompt('Private link: open it on your other device (do not share it with your opponent)', url); }
  };

  let left: React.ReactNode;
  if (o.status === 'replaced') left = <span>You’re now playing this game on another device. <button className="underline" onClick={o.takeBack}>Play here instead</button></span>;
  else if (o.meta?.cancelled) left = <span>This game was cancelled after 7 days without a move.</span>;
  else if (!both) left = (
    <span>
      <b>Send this link to a friend to start:</b>{' '}
      <input readOnly value={link} onClick={(e) => e.currentTarget.select()} style={{ width: 'min(24rem, 60vw)' }} />{' '}
      <button className="underline" onClick={copy}>{copied ? 'Copied' : 'Copy link'}</button>
      <small className="block opacity-70">The game is saved: you can close this page and come back to the same link.</small>
    </span>
  );
  else if (o.status !== 'open') left = <span>Reconnecting…</span>;
  else left = (
    <span>
      {oppName} {o.present[oppSeat] ? 'is here' : 'is away (they will see their turn when they return)'}
      {o.state && actor !== null && o.state.phase !== 'scenario-select' && <> · <b>{actor === o.seat ? 'Your move' : `Waiting for ${oppName === 'Your friend' ? 'your friend' : oppName}`}</b></>}
    </span>
  );

  return (
    <div className="px-4 py-1 text-xs flex flex-wrap items-center gap-x-4 gap-y-1 justify-between" style={{ background: '#fff7d6', borderBottom: '1px solid rgba(38,51,43,0.25)', color: '#26332b' }}>
      {left}
      {o.error && <span style={{ color: '#b8322a' }}>{o.error}</span>}
      {o.status === 'open' && (
        <span>
          {o.account ? (
            <>Signed in as {o.account.name}{o.next?.next && <> · <a className="underline" href={o.next.next.url}>Next game ({o.next.count}) →</a></>}</>
          ) : (
            <>{HUB && <a className="underline" href={signInUrl(HUB, location.href)}>Sign in</a>}{tok && <> <button className="underline" onClick={device}>📱 Other device</button></>}</>
          )}
        </span>
      )}
    </div>
  );
}
