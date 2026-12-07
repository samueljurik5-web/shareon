import { MessageCircleQuestion, Send, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, post } from '../api/client';

type Msg = { role: 'user' | 'assistant'; text: string };

const CONTACT = 'shareon.samo@gmail.com';
const GREETING: Msg = { role: 'assistant', text: 'Ahoj! Som Pomocník ShareOn. Opýtaj sa ma, ako si niečo požičať, pridať vec, čo je Ochrana prenájmu alebo ako nahlásiť problém.' };
const SUGGESTIONS = ['Ako si požičiam vec?', 'Ako pridám svoju vec?', 'Čo je Ochrana prenájmu?', 'Vec sa poškodila, čo teraz?'];

/** Floating AI help chat. Only the typed questions are sent – no account data. */
export function SupportChat() {
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([GREETING]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [msgs, busy, open]);

  const send = async (q: string) => {
    const question = q.trim();
    if (!question || busy) return;
    const next = [...msgs, { role: 'user' as const, text: question.slice(0, 1000) }];
    setMsgs(next);
    setText('');
    setBusy(true);
    try {
      // The greeting is local; send only the real conversation (last 12 messages).
      const history = next.slice(1).slice(-12);
      const { reply } = await post<{ reply: string }>('/api/support/chat', { messages: history });
      setMsgs((m) => [...m, { role: 'assistant', text: reply }]);
    } catch (e) {
      setMsgs((m) => [...m, { role: 'assistant', text: e instanceof ApiError ? e.message : `Pomocník teraz neodpovedá. Napíš nám na ${CONTACT}.` }]);
    } finally {
      setBusy(false);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void send(text);
  };

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed right-3 z-[45] inline-flex h-12 w-12 items-center justify-center gap-2 rounded-full bg-neon-blue text-sm font-bold text-night shadow-lg shadow-black/40 bottom-[calc(5rem+env(safe-area-inset-bottom))] md:bottom-6 md:right-6 md:w-auto md:px-4"
          aria-label="Otvoriť pomocníka"
        >
          <MessageCircleQuestion className="h-6 w-6 md:h-5 md:w-5" aria-hidden /><span className="hidden md:inline">Pomoc</span>
        </button>
      )}
      {open && (
        <section
          role="dialog"
          aria-label="Pomocník ShareOn"
          className="fixed inset-x-3 z-[60] flex max-h-[70dvh] flex-col overflow-hidden rounded-2xl border border-line bg-night-2 shadow-2xl shadow-black/60 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:inset-x-auto md:right-6 md:bottom-6 md:w-96"
        >
          <header className="flex items-center gap-2 border-b border-line px-4 py-3">
            <MessageCircleQuestion className="h-5 w-5 text-neon-blue" aria-hidden />
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-bold">Pomocník ShareOn</h2>
              <p className="text-[11px] text-ink-3">AI asistent – môže sa mýliť. Nepíš sem heslá ani osobné údaje.</p>
            </div>
            <button type="button" onClick={() => setOpen(false)} className="grid h-8 w-8 place-items-center rounded-full hover:bg-card" aria-label="Zavrieť pomocníka">
              <X className="h-4 w-4" aria-hidden />
            </button>
          </header>
          <div ref={list} className="flex-1 space-y-2 overflow-y-auto px-4 py-3" aria-live="polite">
            {msgs.map((m, i) => (
              <p
                key={i}
                className={`max-w-[85%] whitespace-pre-line rounded-2xl px-3 py-2 text-sm ${m.role === 'user' ? 'ml-auto bg-neon-blue text-night' : 'bg-card text-ink'}`}
              >
                {m.text.replace(/\*\*(.+?)\*\*/g, '$1')}
              </p>
            ))}
            {busy && <p className="w-fit rounded-2xl bg-card px-3 py-2 text-sm text-ink-3">Píšem…</p>}
            {msgs.length === 1 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {SUGGESTIONS.map((s) => (
                  <button key={s} type="button" className="chip text-xs" onClick={() => void send(s)}>{s}</button>
                ))}
              </div>
            )}
          </div>
          <form onSubmit={onSubmit} className="flex items-center gap-2 border-t border-line p-3">
            <label htmlFor="support-input" className="sr-only">Tvoja otázka</label>
            <input
              id="support-input"
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={1000}
              placeholder="Napíš otázku…"
              className="input h-10 flex-1 rounded-full text-sm"
              autoComplete="off"
            />
            <button type="submit" disabled={busy || !text.trim()} className="btn btn-primary btn-sm h-10 w-10 shrink-0 rounded-full p-0" aria-label="Odoslať">
              <Send className="h-4 w-4" aria-hidden />
            </button>
          </form>
          <p className="px-4 pb-3 text-center text-[11px] text-ink-3">Človek z tímu: <a href={`mailto:${CONTACT}`} className="text-neon-blue hover:underline">{CONTACT}</a></p>
        </section>
      )}
    </>
  );
}
