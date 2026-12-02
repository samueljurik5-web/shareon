import { AlertTriangle, CalendarClock, Check, Mail, Phone, ShieldCheck } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ApiError, get, patch, post } from '../api/client';
import type { HandoverRecord, Party, RentalDetail, RentalStatus, ReportType } from '../api/types';
import { useAsync } from '../lib/useAsync';
import { useAuth } from '../context/AuthContext';
import { useUi } from '../context/UiContext';
import { ErrorState, Spinner } from '../components/States';
import { PriceBreakdown } from '../components/PriceBreakdown';
import { ProtectionNotice } from '../components/ProtectionNotice';
import { PhotoUploader } from '../components/PhotoUploader';
import { RatingInput } from '../components/Rating';
import { Avatar } from '../components/Avatar';
import { SelectField, TextArea, TextField } from '../components/Field';
import { Modal } from '../components/Modal';
import { Chat } from '../components/Chat';
import { PointMap } from '../components/LazyMap';
import { formatKmShort } from '../lib/geo';
import { MapPin } from 'lucide-react';
import {
  DAILY_RULE_TEXT, DAMAGE_DISCLAIMER, formatDateTime, formatEur, formatDayLong, formatDuration, formatPeriod, HANDOVER_LABELS, imageUrl,
  RENTAL_MODE_TITLES, RENTAL_STATUS_BADGE, RENTAL_STATUS_LABELS, REPORT_FORM_TYPES, REPORT_STATUS_LABELS, REPORT_TYPE_LABELS, REPORT_WINDOW_TEXT,
} from '../lib/format';
import type { RentalMode } from '../api/types';

const STEPS: { key: RentalStatus[]; label: string }[] = [
  { key: ['PENDING'], label: 'Žiadosť' },
  { key: ['ACCEPTED'], label: 'Prijatá' },
  { key: ['ACTIVE', 'RETURN_PENDING'], label: 'Odovzdané' },
  { key: ['RETURNED', 'DISPUTED'], label: 'Vrátené' },
  { key: ['COMPLETED'], label: 'Dokončené' },
];

export function RequestDetailPage() {
  const { id } = useParams();
  const { data, loading, error, reload } = useAsync(() => get<{ rentalRequest: RentalDetail }>(`/api/rental-requests/${id}`), [id]);
  const { user } = useAuth();
  const { toast, confirm } = useUi();
  const [busy, setBusy] = useState(false);
  const [proposeOpen, setProposeOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);

  if (loading) return <Spinner />;
  if (error || !data) return <ErrorState message={error?.message ?? 'Žiadosť sa nenašla.'} onRetry={reload} />;
  const r = data.rentalRequest;
  const can = (a: string) => r.availableActions.includes(a);
  const isOwner = r.viewerRole === 'OWNER';
  const other = isOwner ? r.renter : r.owner;
  const stepIndex = STEPS.findIndex((s) => s.key.includes(r.status));
  const terminal = ['REJECTED', 'CANCELLED'].includes(r.status);

  const act = async (action: string, opts: { title: string; message?: string; danger?: boolean; confirmLabel?: string }, extra: object = {}) => {
    if (!(await confirm(opts))) return;
    setBusy(true);
    try {
      await patch(`/api/rental-requests/${r.id}/status`, { action, ...extra });
      toast('Uložené.');
      reload();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Akcia zlyhala.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const myHandover = r.handoverRecords.find((h) => h.type === 'HANDOVER' && h.partyRole === r.viewerRole);
  const myReturn = r.handoverRecords.find((h) => h.type === 'RETURN' && h.partyRole === r.viewerRole);

  return (
    <div className="grid grid-cols-1 gap-6 [&>*]:min-w-0 lg:grid-cols-[1.4fr_1fr]">
      <div className="space-y-5">
        <Link to={`/items/${r.item.id}`} className="card flex items-center gap-4 p-4 hover:border-neon-purple/40">
          <img src={imageUrl(r.item.images[0]?.url)} alt="" className="h-20 w-20 rounded-2xl object-cover" />
          <div className="min-w-0">
            <span className={`badge ${RENTAL_STATUS_BADGE[r.status]}`}>{RENTAL_STATUS_LABELS[r.status]}</span>
            <h1 className="mt-1 truncate text-xl font-extrabold">{r.item.title}</h1>
            <p className="mt-1 text-xs font-bold tracking-wide text-neon-blue">{RENTAL_MODE_TITLES[r.rentalMode]}</p>
            <p className="text-sm font-semibold text-ink">{formatPeriod(r)}</p>
            <p className="text-sm text-ink-2">{formatDuration(r)} · {HANDOVER_LABELS[r.handoverMethod]}</p>
          </div>
        </Link>

        {!terminal && (
          <ol className="card grid grid-cols-5 gap-1 p-4 text-center text-[11px] font-semibold sm:text-xs" aria-label="Priebeh prenájmu">
            {STEPS.map((s, i) => (
              <li key={s.label} className="flex flex-col items-center gap-1" aria-current={i === stepIndex ? 'step' : undefined}>
                <span className={`grid h-8 w-8 place-items-center rounded-full ${i < stepIndex ? 'bg-grad-green text-night' : i === stepIndex ? 'bg-grad-primary text-night' : 'bg-elevated text-ink-3'}`}>
                  {i < stepIndex ? <Check className="h-4 w-4" aria-hidden /> : i + 1}
                </span>
                <span className={i <= stepIndex ? 'text-ink' : 'text-ink-3'}>{s.label}</span>
              </li>
            ))}
          </ol>
        )}

        <div className="card grid gap-3 p-4 text-sm sm:grid-cols-2">
          <div>
            <div className="text-xs text-ink-3">{r.rentalMode === 'HOURLY' ? 'Odovzdanie' : 'Začiatok prenájmu'}</div>
            <div className="font-semibold">{formatDayLong(r.startDate)}{r.startTime && `, ${r.startTime}`}</div>
          </div>
          <div>
            <div className="text-xs text-ink-3">{r.rentalMode === 'HOURLY' ? 'Vrátenie najneskôr' : 'Koniec prenájmu (vrátane)'}</div>
            <div className="font-semibold">{formatDayLong(r.endDate)}{r.endTime && `, ${r.endTime}`}</div>
          </div>
          {r.rentalMode === 'DAILY' && <p className="text-xs text-ink-3 sm:col-span-2">{DAILY_RULE_TEXT}</p>}
          <p className="text-xs text-ink-3 sm:col-span-2">Časy sú v časovom pásme Bratislava.</p>
        </div>

        {r.isOverdue && (
          <div className="notice notice-warn" role="alert">
            <div className="flex items-center gap-2 font-semibold text-ink"><AlertTriangle className="h-4 w-4 text-danger" aria-hidden />Dohodnutý čas vrátenia uplynul</div>
            <p className="mt-1">Potvrďte vrátenie. Ak predmet nebol vrátený včas, môžete nahlásiť oneskorené vrátenie.</p>
            {can('REPORT') && <button className="btn btn-danger btn-sm mt-3" onClick={() => setReportOpen(true)}>Nahlásiť oneskorené vrátenie</button>}
          </div>
        )}

        {r.proposedStartDate && (
          <div className="notice notice-warn">
            <div className="flex items-center gap-2 font-semibold text-ink"><CalendarClock className="h-4 w-4" aria-hidden />Majiteľ navrhol iný termín: {formatPeriod({ rentalMode: r.rentalMode, startDate: r.proposedStartDate, endDate: r.proposedEndDate!, startTime: r.proposedStartTime, endTime: r.proposedEndTime })}</div>
            {r.ownerNote && <p className="mt-1">„{r.ownerNote}“</p>}
            {can('ACCEPT_PROPOSAL') && (
              <div className="mt-3 flex flex-wrap gap-2">
                <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => act('ACCEPT_PROPOSAL', { title: 'Prijať nový termín?', message: 'Cena sa prepočíta pre nový termín a žiadosť bude prijatá.' })}>Prijať termín</button>
                <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => act('DECLINE_PROPOSAL', { title: 'Odmietnuť navrhnutý termín?' })}>Odmietnuť</button>
              </div>
            )}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <PartyCard title={isOwner ? 'Nájomca' : 'Majiteľ'} party={other} visible={r.contactVisible} />
          <div className="card p-4 text-sm">
            <div className="label">Správa od nájomcu</div>
            <p className="text-ink-2">{r.message || '—'}</p>
            {r.ownerNote && !r.proposedStartDate && (<><div className="label mt-3">Poznámka majiteľa</div><p className="text-ink-2">{r.ownerNote}</p></>)}
          </div>
        </div>

        <HandoverInfo r={r} />

        {r.viewerRole && <Chat rentalId={r.id} otherName={other.name.split(' ')[0]} onPriceChange={reload} />}

        {/* Actions */}
        {(can('ACCEPT') || can('REJECT') || can('CANCEL') || can('COMPLETE') || can('PROPOSE_DATES')) && (
          <div className="card flex flex-wrap gap-2 p-4">
            {can('ACCEPT') && <button className="btn btn-primary" disabled={busy} onClick={() => act('ACCEPT', { title: 'Prijať žiadosť?', message: 'Nájomcovi sa zobrazia tvoje kontaktné údaje a aktivuje sa Ochrana prenájmu.', confirmLabel: 'Prijať' })}>Prijať</button>}
            {can('PROPOSE_DATES') && <button className="btn btn-secondary" onClick={() => setProposeOpen((o) => !o)}>Navrhnúť iný termín</button>}
            {can('REJECT') && <button className="btn btn-danger" disabled={busy} onClick={() => act('REJECT', { title: 'Zamietnuť žiadosť?', danger: true, confirmLabel: 'Zamietnuť' })}>Zamietnuť</button>}
            {can('COMPLETE') && <button className="btn btn-primary" disabled={busy} onClick={() => act('COMPLETE', { title: 'Dokončiť prenájom?', message: 'Potvrdzuješ, že vec je v poriadku a nemáš ďalšie nároky.' })}>Dokončiť bez nárokov</button>}
            {can('CANCEL') && <button className="btn btn-ghost" disabled={busy} onClick={() => act('CANCEL', { title: 'Zrušiť prenájom?', danger: true, confirmLabel: 'Zrušiť prenájom' })}>Zrušiť</button>}
          </div>
        )}
        {proposeOpen && <ProposeDates rentalId={r.id} mode={r.rentalMode} onDone={() => { setProposeOpen(false); reload(); }} />}

        {can('HANDOVER') && !myHandover && (
          <Checklist
            title={isOwner ? 'Potvrdiť odovzdanie predmetu' : 'Potvrdiť prevzatie predmetu'}
            description={isOwner ? 'Nahraj fotky aktuálneho stavu predmetu pri odovzdaní.' : 'Skontroluj predmet a potvrď, že si ho prevzal/a.'}
            endpoint={`/api/rental-requests/${r.id}/handover`}
            onDone={reload}
          />
        )}
        {can('RETURN') && !myReturn && (
          <Checklist title="Potvrdiť vrátenie predmetu" description="Nahraj fotky stavu pri vrátení." endpoint={`/api/rental-requests/${r.id}/return`} askItemOk={isOwner} onDone={reload} />
        )}

        {r.handoverRecords.length > 0 && (
          <section className="card space-y-3 p-5">
            <h2 className="font-bold">Záznamy odovzdania a vrátenia</h2>
            <ul className="space-y-3">
              {r.handoverRecords.map((h) => <RecordRow key={h.id} h={h} />)}
            </ul>
          </section>
        )}

        {r.status === 'COMPLETED' && r.viewerRole && <Reviews r={r} userId={user!.id} onDone={reload} />}
      </div>

      <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
        <div className="card space-y-4 p-5">
          <h2 className="font-bold">Cena</h2>
          <PriceBreakdown
            rentalMode={r.rentalMode}
            units={r.rentalMode === 'HOURLY' ? (r.durationMinutes ?? 0) / 60 : (r.durationDays ?? 0)}
            {...r.price}
            showPaymentNote
          />
        </div>
        <div className="card space-y-3 p-5">
          <h2 className="flex items-center gap-2 font-bold"><ShieldCheck className="h-5 w-5 text-neon-green" aria-hidden />Ochrana prenájmu</h2>
          <p className="text-sm text-ink-2">
            {r.protection ? <>Stav: <strong>{PROTECTION_STATUS_LABELS[r.protection.status] ?? r.protection.status}</strong></> : 'Aktivuje sa po prijatí žiadosti majiteľom.'}
          </p>
          <ProtectionNotice />
        </div>
        <div className="card space-y-3 p-5">
          <h2 className="font-bold">Problémy a spory</h2>
          {r.reports.length === 0 && <p className="text-sm text-ink-3">Žiadne nahlásené problémy.</p>}
          <ul className="space-y-2">
            {r.reports.map((rep) => (
              <li key={rep.id}>
                <Link to={`/reports/${rep.id}`} className="card-elevated flex items-center justify-between gap-2 p-3 text-sm hover:border-neon-purple/40">
                  <span>{REPORT_TYPE_LABELS[rep.type]}</span>
                  <span className="badge">{REPORT_STATUS_LABELS[rep.status]}</span>
                </Link>
              </li>
            ))}
          </ul>
          {can('REPORT') && <button className="btn btn-danger btn-sm w-full" onClick={() => setReportOpen(true)}><AlertTriangle className="h-4 w-4" aria-hidden />Nahlásiť problém</button>}
        </div>
      </aside>
      {reportOpen && <ReportModal rentalId={r.id} defaultType={r.isOverdue ? 'LATE_RETURN' : 'ITEM_DAMAGED'} onClose={() => setReportOpen(false)} />}
    </div>
  );
}

function PartyCard({ title, party, visible }: { title: string; party: Party; visible: boolean }) {
  return (
    <div className="card p-4">
      <div className="label">{title}</div>
      <Link to={`/users/${party.id}`} className="flex items-center gap-3 hover:underline">
        <Avatar name={party.name} url={party.avatarUrl} size={40} />
        <span className="font-bold">{party.name}</span>
      </Link>
      {visible ? (
        <div className="mt-3 space-y-1 text-sm">
          {party.phone && <a href={`tel:${party.phone.replace(/\s/g, '')}`} className="flex items-center gap-2 text-neon-blue"><Phone className="h-4 w-4" aria-hidden />{party.phone}</a>}
          {party.email && <a href={`mailto:${party.email}`} className="flex items-center gap-2 text-neon-blue"><Mail className="h-4 w-4" aria-hidden />{party.email}</a>}
        </div>
      ) : (
        <p className="mt-3 text-xs text-ink-3">Kontakt sa zobrazí po prijatí žiadosti.</p>
      )}
    </div>
  );
}

function RecordRow({ h }: { h: HandoverRecord }) {
  const label = h.type === 'HANDOVER' ? (h.partyRole === 'OWNER' ? 'Majiteľ odovzdal' : 'Nájomca prevzal') : h.partyRole === 'OWNER' ? 'Majiteľ potvrdil vrátenie' : 'Nájomca vrátil';
  return (
    <li className="card-elevated p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">{label} · {h.user.name}</span>
        <span className="text-xs text-ink-3">{formatDateTime(h.confirmedAt)}</span>
      </div>
      {h.itemOk === false && <span className="badge badge-danger mt-1">Predmet nie je v poriadku</span>}
      {h.itemOk === true && <span className="badge badge-protect mt-1">Predmet v poriadku</span>}
      {h.note && <p className="mt-1 text-ink-2">{h.note}</p>}
      {h.photos.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {h.photos.map((p, i) => <a key={p.id} href={imageUrl(p.url)} target="_blank" rel="noreferrer"><img src={imageUrl(p.url)} alt={`Fotografia stavu ${i + 1}`} className="h-16 w-16 rounded-xl object-cover" /></a>)}
        </div>
      )}
    </li>
  );
}

function Checklist({ title, description, endpoint, askItemOk, onDone }: { title: string; description: string; endpoint: string; askItemOk?: boolean; onDone: () => void }) {
  const { toast } = useUi();
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [itemOk, setItemOk] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await post(endpoint, { note: note || null, photos, ...(askItemOk ? { itemOk } : {}) });
      toast('Potvrdené.');
      onDone();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Chyba', 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="card space-y-4 border-neon-blue/30 p-5">
      <div>
        <h2 className="font-bold">{title}</h2>
        <p className="text-sm text-ink-2">{description}</p>
      </div>
      {askItemOk && (
        <fieldset>
          <legend className="label">Bol predmet vrátený v poriadku?</legend>
          <div className="flex gap-2">
            <button type="button" className={`chip ${itemOk === true ? 'chip-active' : ''}`} aria-pressed={itemOk === true} onClick={() => setItemOk(true)}>Áno, v poriadku</button>
            <button type="button" className={`chip ${itemOk === false ? 'chip-active' : ''}`} aria-pressed={itemOk === false} onClick={() => setItemOk(false)}>Nie, je problém</button>
          </div>
        </fieldset>
      )}
      <TextArea id={`note-${endpoint}`} label="Poznámka" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
      <PhotoUploader value={photos} onChange={setPhotos} label="Fotografie stavu" />
      <button className="btn btn-primary" disabled={busy || (askItemOk && itemOk === null)}>{busy ? 'Ukladám…' : 'Potvrdiť'}</button>
    </form>
  );
}

function ProposeDates({ rentalId, mode, onDone }: { rentalId: string; mode: RentalMode; onDone: () => void }) {
  const { toast } = useUi();
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const hourly = mode === 'HOURLY';
  const ready = hourly ? start && startTime && endTime : start && end;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await patch(`/api/rental-requests/${rentalId}/status`, {
        action: 'PROPOSE_DATES',
        startDate: start,
        ...(hourly ? { startTime, endTime } : { endDate: end }),
        note: note || undefined,
      });
      toast('Návrh termínu bol odoslaný.');
      onDone();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Chyba', 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="card grid gap-3 p-5 sm:grid-cols-2">
      {hourly ? (
        <>
          <div className="sm:col-span-2"><TextField id="p-start" type="date" label="Dátum" value={start} onChange={(e) => setStart(e.target.value)} required /></div>
          <TextField id="p-from" type="time" step={900} label="Začiatok" value={startTime} onChange={(e) => setStartTime(e.target.value)} required />
          <TextField id="p-to" type="time" step={900} label="Koniec" value={endTime} onChange={(e) => setEndTime(e.target.value)} required />
        </>
      ) : (
        <>
          <TextField id="p-start" type="date" label="Nový začiatok" value={start} onChange={(e) => setStart(e.target.value)} required />
          <TextField id="p-end" type="date" label="Nový koniec" value={end} onChange={(e) => setEnd(e.target.value)} required />
        </>
      )}
      <div className="sm:col-span-2"><TextField id="p-note" label="Poznámka" value={note} onChange={(e) => setNote(e.target.value)} /></div>
      <button className="btn btn-primary sm:col-span-2" disabled={busy || !ready}>Odoslať návrh</button>
    </form>
  );
}

const PROTECTION_STATUS_LABELS: Record<string, string> = {
  QUOTED: 'Pripravená',
  ACTIVE: 'Aktívna',
  CLAIM_UNDER_REVIEW: 'Hlásenie sa posudzuje',
  EXPIRED: 'Ukončená – prenájom skončil',
  CANCELLED: 'Zrušená',
};

function ReportModal({ rentalId, defaultType, onClose }: { rentalId: string; defaultType: ReportType; onClose: () => void }) {
  const navigate = useNavigate();
  const { toast } = useUi();
  const [type, setType] = useState<ReportType>(defaultType);
  const [description, setDescription] = useState('');
  const [contactNote, setContactNote] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await post<{ report: { id: string } }>(`/api/rental-requests/${rentalId}/dispute`, { type, description, photos, contactNote: contactNote.trim() || null });
      toast('Problém bol nahlásený. Posúdi ho administrátor.');
      navigate(`/reports/${res.report.id}`);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors());
        toast(err.message, 'error');
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal label="Nahlásiť problém" onClose={onClose} className="max-w-lg p-6">
      {(close) => (
      <form onSubmit={submit} className="space-y-4">
        <h2 className="text-lg font-bold">Nahlásiť problém</h2>
        <p className="text-sm text-ink-2">{REPORT_WINDOW_TEXT} {DAMAGE_DISCLAIMER}</p>
        <SelectField id="rep-type" label="Typ problému" value={type} onChange={(e) => setType(e.target.value as ReportType)} error={errors.type}>
          {[...REPORT_FORM_TYPES, ...(REPORT_FORM_TYPES.includes(defaultType) ? [] : [defaultType])].map((k) => <option key={k} value={k}>{REPORT_TYPE_LABELS[k]}</option>)}
        </SelectField>
        <TextArea id="rep-desc" label="Popis" value={description} onChange={(e) => setDescription(e.target.value)} error={errors.description} maxLength={3000} hint="Čo sa stalo, kedy a ako to vieš doložiť (min. 20 znakov)." />
        <PhotoUploader value={photos} onChange={setPhotos} label="Fotografie (nepovinné, max. 5)" />
        <TextField id="rep-contact" label="Poznámka ku kontaktu (nepovinné)" value={contactNote} onChange={(e) => setContactNote(e.target.value)} error={errors.contactNote} maxLength={500} hint="Napr. kedy a ako ťa môžeme zastihnúť." />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-secondary" onClick={close}>Zrušiť</button>
          <button className="btn btn-danger" disabled={busy || description.trim().length < 20}>Odoslať hlásenie</button>
        </div>
      </form>
      )}
    </Modal>
  );
}

function Reviews({ r, userId, onDone }: { r: RentalDetail; userId: string; onDone: () => void }) {
  const isOwner = r.viewerRole === 'OWNER';
  const myUserReview = r.reviews.find((rv) => rv.authorId === userId);
  const theirReview = r.reviews.find((rv) => rv.authorId !== userId);
  return (
    <section className="space-y-4">
      {myUserReview ? (
        <div className="card p-5 text-sm"><Check className="mr-1 inline h-4 w-4 text-neon-green" aria-hidden />Tvoje hodnotenie bolo uložené ({myUserReview.overall}/5).</div>
      ) : (
        <UserReviewForm r={r} isOwner={isOwner} onDone={onDone} />
      )}
      {!isOwner && (r.itemReview ? <div className="card p-5 text-sm"><Check className="mr-1 inline h-4 w-4 text-neon-green" aria-hidden />Predmet si ohodnotil/a.</div> : <ItemReviewForm rentalId={r.id} onDone={onDone} />)}
      {theirReview && <div className="card p-5 text-sm text-ink-2">Druhá strana ťa ohodnotila: <strong className="text-ink">{theirReview.overall}/5</strong>{theirReview.comment && ` – „${theirReview.comment}“`}</div>}
    </section>
  );
}

function UserReviewForm({ r, isOwner, onDone }: { r: RentalDetail; isOwner: boolean; onDone: () => void }) {
  const { toast } = useUi();
  const fields = isOwner
    ? ([['respectfulUse', 'Šetrné zaobchádzanie'], ['onTimeReturn', 'Včasné vrátenie'], ['communication', 'Komunikácia'], ['overall', 'Celkový dojem z nájomcu']] as const)
    : ([['punctuality', 'Dochvíľnosť'], ['communication', 'Komunikácia'], ['reliability', 'Spoľahlivosť'], ['overall', 'Celkové hodnotenie majiteľa']] as const);
  const [vals, setVals] = useState<Record<string, number>>({});
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const complete = fields.every(([k]) => vals[k]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await post('/api/reviews/user', { rentalRequestId: r.id, ...vals, comment: comment || null });
      toast('Ďakujeme za hodnotenie!');
      onDone();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Chyba', 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="card space-y-4 p-5">
      <h2 className="font-bold">Ohodnoť {isOwner ? 'nájomcu' : 'majiteľa'}: {isOwner ? r.renter.name : r.owner.name}</h2>
      {fields.map(([k, label]) => <RatingInput key={k} name={`u-${k}`} label={label} value={vals[k] ?? 0} onChange={(v) => setVals((s) => ({ ...s, [k]: v }))} />)}
      <TextArea id="u-comment" label="Komentár" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={1000} />
      <button className="btn btn-primary" disabled={busy || !complete}>Odoslať hodnotenie</button>
    </form>
  );
}

function ItemReviewForm({ rentalId, onDone }: { rentalId: string; onDone: () => void }) {
  const { toast } = useUi();
  const fields = [['descriptionAccuracy', 'Presnosť popisu'], ['itemCondition', 'Stav predmetu'], ['valueForMoney', 'Pomer cena/výkon'], ['handoverExperience', 'Odovzdanie'], ['overall', 'Celkové hodnotenie predmetu']] as const;
  const [vals, setVals] = useState<Record<string, number>>({});
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await post('/api/reviews/item', { rentalRequestId: rentalId, ...vals, comment: comment || null });
      toast('Hodnotenie predmetu uložené.');
      onDone();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Chyba', 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="card space-y-4 p-5">
      <h2 className="font-bold">Ohodnoť predmet a prenájom</h2>
      {fields.map(([k, label]) => <RatingInput key={k} name={`i-${k}`} label={label} value={vals[k] ?? 0} onChange={(v) => setVals((s) => ({ ...s, [k]: v }))} />)}
      <TextArea id="i-comment" label="Komentár" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={1000} />
      <button className="btn btn-primary" disabled={busy || !fields.every(([k]) => vals[k])}>Odoslať hodnotenie</button>
    </form>
  );
}

/** Where the item changes hands: pick-up address (after acceptance) or delivery address + fee. */
function HandoverInfo({ r }: { r: RentalDetail }) {
  const d = r.delivery;
  const delivery = r.handoverMethod === 'OWNER_DELIVERY';
  return (
    <section className="card space-y-3 p-4 text-sm">
      <div className="flex items-center gap-2 font-bold"><MapPin className="h-4 w-4 text-neon-blue" aria-hidden />{delivery ? 'Doručenie majiteľom' : 'Osobné vyzdvihnutie'}</div>
      {delivery ? (
        <p className="text-ink-2">
          Kam: <span className="font-semibold text-ink">{d.deliveryAddress ?? '—'}</span>
          {d.distanceKm != null && <> · cca {formatKmShort(d.distanceKm)}</>} · poplatok <span className="font-semibold text-ink">{formatEur(d.feeCents)}</span>
        </p>
      ) : d.pickupAddress || d.pickupPoint ? (
        <>
          <p className="text-ink-2">Adresa: <span className="font-semibold text-ink">{d.pickupAddress ?? 'podľa mapy'}</span></p>
          {d.pickupPoint && <PointMap point={d.pickupPoint} className="h-40" />}
        </>
      ) : (
        <p className="text-ink-3">Presnú adresu uvidíš po prijatí žiadosti.</p>
      )}
    </section>
  );
}
