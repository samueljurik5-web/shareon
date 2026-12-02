import { HandCoins, Send } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, get, post } from '../api/client';
import type { ChatMessage, ChatState } from '../api/types';
import { useAuth } from '../context/AuthContext';
import { useUi } from '../context/UiContext';
import { formatDateTime, formatEur } from '../lib/format';

const OFFER_STATUS: Record<NonNullable<ChatMessage['offerStatus']>, string> = {
  PENDING: 'Čaká na odpoveď',
  ACCEPTED: 'Prijatá',
  DECLINED: 'Odmietnutá',
  WITHDRAWN: 'Neplatná',
};

/** Chat between renter and owner with price offers (accept / decline / counter). Polls every 10 s. */
export function Chat({ rentalId, otherName, onPriceChange }: { rentalId: string; otherName: string; onPriceChange: () => void }) {
  const { user } = useAuth();
  const { toast } = useUi();
  const [state, setState] = useState<ChatState | null>(null);
  const [text, setText] = useState('');
  const [offerMode, setOfferMode] = useState(false);
  const [offer, setOffer] = useState('');
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const count = state?.messages.length ?? 0;

  const load = async () => {
    try {
      setState(await get<ChatState>(`/api/rental-requests/${rentalId}/messages`));
    } catch {
      /* keep the last state */
    }
  };

  useEffect(() => {
    void load();
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 10_000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rentalId]);

  useEffect(() => {
    if (count) endRef.current?.scrollIntoView({ block: 'nearest' });
  }, [count]);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const amount = Number(offer.replace(',', '.'));
    if (offerMode && !(amount > 0)) return toast('Zadaj sumu v eurách.', 'error');
    if (!offerMode && !text.trim()) return;
    setBusy(true);
    try {
      await post(`/api/rental-requests/${rentalId}/messages`, { body: text.trim() || null, ...(offerMode ? { offerPrice: amount } : {}) });
      setText('');
      setOffer('');
      setOfferMode(false);
      await load();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Správu sa nepodarilo odoslať.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const respond = async (m: ChatMessage, action: 'ACCEPT' | 'DECLINE' | 'WITHDRAW') => {
    setBusy(true);
    try {
      await post(`/api/rental-requests/${rentalId}/messages/${m.id}/offer`, { action });
      if (action === 'ACCEPT') {
        toast(`Cena ${formatEur(m.offerCents!)} je dohodnutá.`);
        onPriceChange();
      }
      await load();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Nepodarilo sa uložiť.', 'error');
    } finally {
      setBusy(false);
    }
  };

  if (!state) return <section className="card h-40 animate-pulse p-5" aria-label="Správy" />;

  return (
    <section className="card space-y-3 p-4 sm:p-5" aria-labelledby="chat-heading">
      <h2 id="chat-heading" className="text-lg font-bold">Správy</h2>
      <div className="max-h-96 space-y-2 overflow-y-auto pr-1" aria-live="polite">
        {state.messages.length === 0 && <p className="text-sm text-ink-3">Napíš {otherName} – dohodnite sa na čase, mieste alebo cene.</p>}
        {state.messages.map((m) => {
          const mine = m.authorId === user?.id;
          return (
            <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm ${mine ? 'rounded-br-md bg-neon-blue/15' : 'rounded-bl-md bg-elevated'}`}>
                {m.offerCents != null && (
                  <div className="mb-1">
                    <div className="flex items-center gap-1.5 text-xs text-ink-3"><HandCoins className="h-3.5 w-3.5" aria-hidden />{mine ? 'Tvoja ponuka' : 'Ponuka ceny'}</div>
                    <div className={`text-lg font-extrabold ${m.offerStatus === 'WITHDRAWN' || m.offerStatus === 'DECLINED' ? 'text-ink-3 line-through' : 'text-ink'}`}>{formatEur(m.offerCents)}</div>
                    <div className={`text-xs font-semibold ${m.offerStatus === 'ACCEPTED' ? 'text-neon-green' : 'text-ink-3'}`}>{OFFER_STATUS[m.offerStatus!]}</div>
                    {m.offerStatus === 'PENDING' && state.canOffer && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {mine ? (
                          <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void respond(m, 'WITHDRAW')}>Stiahnuť</button>
                        ) : (
                          <>
                            <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void respond(m, 'ACCEPT')}>Prijať</button>
                            <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => { setOfferMode(true); setOffer(''); }}>Iná cena</button>
                            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void respond(m, 'DECLINE')}>Odmietnuť</button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )}
                {m.body && <p className="whitespace-pre-line text-ink">{m.body}</p>}
                <div className="mt-0.5 text-[10px] text-ink-3">{formatDateTime(m.createdAt)}</div>
              </div>
            </div>
          );
        })}
        <div ref={endRef} />
      </div>

      {state.canWrite ? (
        <form onSubmit={send} className="space-y-2">
          {offerMode && (
            <div className="flex items-center gap-2">
              <label htmlFor="chat-offer" className="text-sm font-semibold">Cena za celý prenájom</label>
              <input id="chat-offer" className="input w-28" inputMode="decimal" value={offer} onChange={(e) => setOffer(e.target.value)} placeholder="€" autoFocus />
              <span className="text-xs text-ink-3">{formatEur(state.offerBounds.min)} – {formatEur(state.offerBounds.max)}</span>
            </div>
          )}
          <div className="flex gap-2">
            <label htmlFor="chat-text" className="sr-only">Správa</label>
            <input id="chat-text" className="input rounded-full" value={text} onChange={(e) => setText(e.target.value)} placeholder={offerMode ? 'Pridaj správu (nepovinné)' : 'Napíš správu…'} maxLength={1000} />
            <button type="submit" className="btn btn-primary shrink-0 !px-4" disabled={busy} aria-label="Odoslať"><Send className="h-4 w-4" aria-hidden /></button>
          </div>
          {state.canOffer && (
            <button type="button" className="text-sm font-semibold text-neon-blue hover:underline" onClick={() => setOfferMode((o) => !o)}>
              {offerMode ? 'Zrušiť ponuku' : 'Navrhnúť inú cenu'}
            </button>
          )}
        </form>
      ) : (
        <p className="text-sm text-ink-3">Konverzácia je uzavretá.</p>
      )}
    </section>
  );
}
