import { Link } from 'react-router';
import { useMyStatus } from '../../hooks/useQueue';
import { useTurnAlert } from '../../hooks/useTurnAlert';
import { ordinal } from '../../lib/format';

/** The logged-in player's own situation on top of the TV screen, with the way to act on it. */
export function MyTurnStrip() {
  const my = useMyStatus();
  useTurnAlert(my.data ?? null);
  const me = my.data;
  if (!me) return null;
  if (me.status === 'NOT_IN_QUEUE') {
    return (
      <Strip text="You're not in the queue" to="/scan" action="📷 Scan to join" />
    );
  }
  const partner = me.partner ? `with ${me.partner.name}` : null;
  if (me.match) {
    const playing = me.match.status !== 'READY';
    return <Strip strong text={playing ? "You're playing now" : "It's your turn – go to the table!"} detail={partner} to="/" action={playing ? 'Report result' : 'Open'} />;
  }
  if (me.status === 'ON_TABLE' && me.isChampion) return <Strip strong text="👑 You're holding the table" detail={partner} to="/" action="Open" />;
  const sw = me.partnerSwitch;
  const question = sw?.received[0] ? `${sw.received[0].name} wants to be your partner` : sw?.offer ? `Play with ${sw.offer.name}?` : null;
  if (question) return <Strip strong text={`🔄 ${question}`} to="/" action="Answer" />;
  return <Strip text={me.position ? `Your turn: ${ordinal(me.position)}` : 'You are waiting'} detail={partner ?? 'waiting for a partner'} to="/" action="Details" />;
}

function Strip({ text, detail, to, action, strong }: { text: string; detail?: string | null; to: string; action: string; strong?: boolean }) {
  return (
    <section aria-label="Your status" className={`mb-3 flex items-center justify-between gap-3 rounded-2xl p-3 ${strong ? 'bg-amber-300 text-amber-950' : 'bg-white text-brand-950'}`}>
      <p className="min-w-0 text-lg leading-tight font-black [overflow-wrap:anywhere]">
        {text}
        {detail && <span className="block text-sm font-semibold opacity-80">{detail}</span>}
      </p>
      <Link to={to} className="shrink-0 rounded-xl bg-brand-900 px-4 py-2.5 text-sm font-bold text-white hover:bg-brand-800">
        {action}
      </Link>
    </section>
  );
}
