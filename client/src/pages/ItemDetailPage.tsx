import { CalendarDays, Clock, Flag, Heart, MapPin, Pencil, RefreshCw, ShieldCheck, Tag } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ApiError, del, get, patch, post } from '../api/client';
import type { ItemDetail, PriceBreakdown as Price, RentalMode, Review } from '../api/types';
import { useAsync } from '../lib/useAsync';
import { track } from '../lib/track';
import {
  addDaysIso, CATEGORY_LABELS, formatKm, CONDITION_LABELS, DAILY_RULE_TEXT, daysLabel, formatDate, formatDateRangeLong, formatDayLong, formatEur,
  formatPeriod, hoursLabel, imageUrl, priceLabels, RENTAL_MODE_LABELS, todayIso,
} from '../lib/format';
import { ErrorState, Spinner } from '../components/States';
import { PriceBreakdown } from '../components/PriceBreakdown';
import { ProtectionNotice } from '../components/ProtectionNotice';
import { NoDepositBadge, SafeRental } from '../components/Trust';
import { RatingDistribution, RatingInline } from '../components/Rating';
import { ReviewList } from '../components/ReviewList';
import { Avatar } from '../components/Avatar';
import { Checkbox, SelectField, TextArea, TextField } from '../components/Field';
import { AreaMap, PlaceSearch } from '../components/LazyMap';
import { formatKmShort, useMyLocation, type Place } from '../lib/geo';
import { Modal } from '../components/Modal';
import { useAuth } from '../context/AuthContext';
import { useUi } from '../context/UiContext';

export function ItemDetailPage() {
  const { id } = useParams();
  const { data, loading, error, reload, setData } = useAsync(() => get<{ item: ItemDetail }>(`/api/items/${id}`), [id]);
  const reviews = useAsync(() => get<{ reviews: Review[] }>(`/api/items/${id}/reviews`), [id]);
  const [img, setImg] = useState(0);
  const { user } = useAuth();
  const { toast, confirm } = useUi();
  const navigate = useNavigate();
  const [reportOpen, setReportOpen] = useState(false);
  const viewEvent = data?.item ? (data.item.isDemo ? 'view_sample_item' : 'view_item') : null;
  const viewedId = data?.item.id;
  useEffect(() => {
    if (viewEvent) track(viewEvent);
  }, [viewEvent, viewedId]);

  if (loading) return <Spinner />;
  if (error || !data) return <ErrorState message={error?.message ?? 'Predmet sa nenašiel.'} onRetry={reload} />;
  const item = data.item;

  const toggleFav = async () => {
    if (!user) return navigate('/login');
    const next = !item.isFavorite;
    setData({ item: { ...item, isFavorite: next } });
    try {
      if (next) await post(`/api/items/${item.id}/favorite`);
      else await del(`/api/items/${item.id}/favorite`);
    } catch {
      setData({ item: { ...item, isFavorite: !next } });
    }
  };

  const toggleActive = async () => {
    const ok = await confirm({ title: item.isActive ? 'Skryť inzerát?' : 'Zverejniť inzerát?', message: item.isActive ? 'Predmet sa prestane zobrazovať vo vyhľadávaní.' : undefined });
    if (!ok) return;
    try {
      await patch(`/api/items/${item.id}`, { isActive: !item.isActive });
      toast(item.isActive ? 'Inzerát je skrytý.' : 'Inzerát je zverejnený.');
      reload();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Nepodarilo sa uložiť.', 'error');
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 [&>*]:min-w-0 lg:grid-cols-[1.2fr_1fr]">
      <div className="space-y-5">
        <div className="card overflow-hidden p-0">
          <img src={imageUrl(item.images[img]?.url)} alt={`${item.title} – fotografia ${img + 1}`} className="aspect-[4/3] w-full object-cover" />
          {item.images.length > 1 && (
            <div className="flex gap-2 p-3">
              {item.images.map((im, i) => (
                <button key={im.id} onClick={() => setImg(i)} className={`h-16 w-16 overflow-hidden rounded-xl border-2 ${i === img ? 'border-neon-blue' : 'border-transparent'}`} aria-label={`Zobraziť fotografiu ${i + 1}`}>
                  <img src={imageUrl(im.url)} alt="" className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="card space-y-4 p-5">
          <div className="flex flex-wrap gap-2">
            <span className="badge"><Tag className="h-3 w-3" aria-hidden />{CATEGORY_LABELS[item.category]}</span>
            <span className="badge">Stav: {CONDITION_LABELS[item.condition]}</span>
            <NoDepositBadge />
            <span className="badge badge-protect"><ShieldCheck className="h-3 w-3" aria-hidden />Ochrana prenájmu v cene</span>
            {item.isDemo && <span className="badge badge-warn">Ukážka</span>}
            {!item.isActive && <span className="badge badge-danger">Neaktívny</span>}
          </div>
          <div className="flex items-start justify-between gap-3">
            <h1 className="text-2xl font-extrabold sm:text-3xl">{item.title}</h1>
            <button onClick={toggleFav} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-elevated" aria-pressed={item.isFavorite} aria-label={item.isFavorite ? 'Odstrániť z obľúbených' : 'Pridať do obľúbených'}>
              <Heart className={`h-5 w-5 ${item.isFavorite ? 'fill-neon-pink text-neon-pink' : ''}`} aria-hidden />
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-sm text-ink-2">
            {priceLabels(item).map((p, i) => (
              <span key={p.mode} className={i === 0 ? 'text-2xl font-extrabold text-neon-blue' : 'text-lg font-bold text-ink'}>{p.text}</span>
            ))}
            <span className="inline-flex items-center gap-1"><MapPin className="h-4 w-4" aria-hidden />{item.city}{item.district && ` – ${item.district}`}{item.distanceKm != null && <span className="text-ink-3">&nbsp;(cca {formatKm(item.distanceKm)} {item.distanceFrom === 'YOU' ? 'od teba' : 'od centra'})</span>}</span>
            <RatingInline average={item.rating.average} count={item.rating.count} />
          </div>
          {!item.isOwner && !item.isDemo && (
            <a href="#request-form" className="btn btn-primary w-full lg:hidden">Požičať si</a>
          )}
          {item.isDemo && (
            <p className="notice notice-warn" role="note">Toto je ukážková ponuka – ukazuje, ako bude vyzerať skutočná vec na prenájom. Požičať si ju nie je možné.</p>
          )}
          <p className="whitespace-pre-line text-ink-2">{item.description}</p>
          <div className="grid gap-2 text-sm sm:grid-cols-2">
            <div className="card-elevated p-3">
              <CalendarDays className="mb-1 h-4 w-4 text-neon-blue" aria-hidden />
              <strong>Dostupnosť:</strong> {formatDate(item.availableFrom)} – {formatDate(item.availableTo)}
              {item.hourlyRentalEnabled && <div className="text-xs text-ink-2">Na hodiny denne {item.availableFromTime} – {item.availableToTime}</div>}
              {item.bufferHours > 0 && <div className="text-xs text-ink-3">Rezerva medzi prenájmami: {hoursLabel(item.bufferHours)}</div>}
            </div>
            <div className="card-elevated p-3">Odhadovaná hodnota: <strong>{formatEur(item.replacementValueCents)}</strong></div>
          </div>
          {item.blockedRanges.length > 0 && (
            <div className="text-sm">
              <div className="label">Obsadené termíny</div>
              <div className="flex flex-wrap gap-2">
                {item.blockedRanges.map((r) => (
                  <span key={`${r.start}-${r.startTime}`} className="badge badge-warn">
                    {formatPeriod({ rentalMode: r.mode, startDate: r.start, endDate: r.end, startTime: r.startTime, endTime: r.endTime })}
                  </span>
                ))}
              </div>
            </div>
          )}
          {item.location && (
            <div className="space-y-1.5">
              <AreaMap point={item.location} />
              <p className="text-xs text-ink-3">
                Približné miesto. Presnú adresu uvidíš po prijatí žiadosti.
                {' '}{[item.pickupEnabled && 'Osobné vyzdvihnutie', item.delivery && `Doručenie do ${item.delivery.maxKm} km (${formatEur(item.delivery.feePerKmCents)}/km, min. ${formatEur(item.delivery.minFeeCents)})`].filter(Boolean).join(' · ')}
              </p>
            </div>
          )}
          {item.isOwner && item.serialNote && <p className="text-xs text-ink-3">Identifikačná poznámka (vidíš len ty): {item.serialNote}</p>}
        </div>

        <SafeRental />

        <Link to={`/users/${item.owner.id}`} className="card flex items-center gap-4 p-5 hover:border-neon-purple/40">
          <Avatar name={item.owner.name} url={item.owner.avatarUrl} size={52} />
          <div className="min-w-0">
            <div className="text-xs text-ink-3">Majiteľ</div>
            <div className="font-bold">{item.owner.name}</div>
            <RatingInline average={item.owner.rating.average} count={item.owner.rating.count} />
          </div>
        </Link>

        <section className="card space-y-4 p-5">
          <h2 className="text-lg font-bold">Hodnotenia predmetu</h2>
          <RatingDistribution summary={item.rating} />
          {reviews.data && <ReviewList reviews={reviews.data.reviews} emptyText="Predmet zatiaľ nemá hodnotenia." />}
        </section>
      </div>

      <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
        {item.isOwner ? (
          <div className="card space-y-3 p-5">
            <h2 className="text-lg font-bold">Tvoj predmet</h2>
            {item.deactivatedByAdmin && <p className="notice notice-warn">Inzerát deaktivoval administrátor.</p>}
            <Link to={`/items/${item.id}/edit`} className="btn btn-primary w-full"><Pencil className="h-4 w-4" aria-hidden />Upraviť</Link>
            {!item.deactivatedByAdmin && <button className="btn btn-secondary w-full" onClick={toggleActive}>{item.isActive ? 'Skryť inzerát' : 'Zverejniť inzerát'}</button>}
            <Link to="/requests?tab=received" className="btn btn-ghost w-full">Prijaté žiadosti</Link>
          </div>
        ) : item.isDemo ? (
          <SampleNotice />
        ) : (
          <RentalRequestForm item={item} />
        )}
        {!item.isOwner && user && (
          <button className="btn btn-ghost btn-sm" onClick={() => setReportOpen(true)}><Flag className="h-4 w-4" aria-hidden />Nahlásiť inzerát</button>
        )}
        {reportOpen && <ListingReportModal itemId={item.id} onClose={() => setReportOpen(false)} />}
      </aside>
    </div>
  );
}

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

function RentalRequestForm({ item }: { item: ItemDetail }) {
  const { user } = useAuth();
  const { toast } = useUi();
  const navigate = useNavigate();
  const modes: RentalMode[] = [...(item.hourlyRentalEnabled ? (['HOURLY'] as const) : []), ...(item.dailyRentalEnabled ? (['DAILY'] as const) : [])];
  // The renter chooses the mode first; with a single offered mode it is preselected.
  const [mode, setMode] = useState<RentalMode | null>(modes.length === 1 ? modes[0] : null);
  const minStart = item.availableFrom > todayIso() ? item.availableFrom : todayIso();
  const firstDay = addDaysIso(minStart, 1) <= item.availableTo ? addDaysIso(minStart, 1) : minStart;
  const [start, setStart] = useState(firstDay);
  const [end, setEnd] = useState(addDaysIso(firstDay, Math.max(item.minRentalDays, 3) - 1));
  const defaultStart = Math.max(toMin(item.availableFromTime), 10 * 60);
  const [startTime, setStartTime] = useState(toTime(Math.min(defaultStart, toMin(item.availableToTime) - item.minRentalHours * 60)));
  const [endTime, setEndTime] = useState(
    toTime(Math.min(toMin(item.availableToTime), Math.min(defaultStart, toMin(item.availableToTime) - item.minRentalHours * 60) + Math.max(item.minRentalHours, 2) * 60)),
  );
  const [message, setMessage] = useState('');
  const canPickup = item.pickupEnabled !== false;
  const [handover, setHandover] = useState<'PERSONAL_PICKUP' | 'OWNER_DELIVERY'>(canPickup ? 'PERSONAL_PICKUP' : 'OWNER_DELIVERY');
  const { location } = useMyLocation();
  const [deliveryPlace, setDeliveryPlace] = useState<Place | null>(location);
  const [offerOpen, setOfferOpen] = useState(false);
  const [offer, setOffer] = useState('');
  const [rules, setRules] = useState(false);
  const [disclaimer, setDisclaimer] = useState(false);
  const [price, setPrice] = useState<Price | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [nonce, setNonce] = useState(0);

  const period = mode === 'HOURLY'
    ? { rentalMode: mode, startDate: start, startTime, endTime }
    : { rentalMode: 'DAILY' as const, startDate: start, endDate: end };

  useEffect(() => {
    if (!mode) return;
    setQuoting(true);
    const t = setTimeout(async () => {
      try {
        // Price is ALWAYS calculated by the server – the client only displays it.
        const res = await post<{ quote: { price: Price } }>('/api/pricing/quote', {
          itemId: item.id, ...period, handoverMethod: handover,
          ...(handover === 'OWNER_DELIVERY' && deliveryPlace ? { deliveryLatitude: deliveryPlace.lat, deliveryLongitude: deliveryPlace.lng } : {}),
        });
        setPrice(res.quote.price);
        setQuoteError(null);
      } catch (e) {
        setPrice(null);
        setQuoteError(e instanceof ApiError ? e.message : 'Cenu sa nepodarilo vypočítať.');
      } finally {
        setQuoting(false);
      }
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, start, end, startTime, endTime, item.id, nonce, handover, deliveryPlace]);


  const submit = async (e: FormEvent) => {
    e.preventDefault();
    track('rent_click');
    if (!user) return navigate('/login', { state: { from: `/items/${item.id}` } });
    if (!mode) return setErrors({ mode: 'Najprv vyber, či si chceš predmet požičať na hodiny alebo na dni.' });
    const errs: Record<string, string> = {};
    if (!rules) errs.acceptRules = 'Musíš súhlasiť s pravidlami ShareOn.';
    if (!disclaimer) errs.disclaimer = 'Potvrď, že súhlasíš s pravidlami Ochrany prenájmu.';
    if (handover === 'OWNER_DELIVERY' && !deliveryPlace) errs.deliveryAddress = 'Zadaj adresu, kam ti má majiteľ vec priniesť.';
    const offerNum = Number(offer.replace(',', '.'));
    if (offerOpen && offer && !(offerNum > 0)) errs.offerPrice = 'Zadaj sumu v eurách.';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSubmitting(true);
    try {
      const res = await post<{ rentalRequest: { id: string } }>('/api/rental-requests', {
        itemId: item.id, ...period, message: message || null, handoverMethod: handover, acceptRules: true, acceptProtectionDisclaimer: disclaimer,
        ...(handover === 'OWNER_DELIVERY' && deliveryPlace
          ? { deliveryAddress: deliveryPlace.label, deliveryLatitude: deliveryPlace.lat, deliveryLongitude: deliveryPlace.lng }
          : {}),
        ...(offerOpen && offerNum > 0 ? { offerPrice: offerNum } : {}),
      });
      toast('Žiadosť bola odoslaná majiteľovi.');
      navigate(`/requests/${res.rentalRequest.id}`);
    } catch (e) {
      if (e instanceof ApiError) {
        setErrors(e.fieldErrors());
        toast(e.message, 'error');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const unitPrice = mode === 'HOURLY' ? item.hourlyPriceCents : item.dailyPriceCents;

  return (
    <form id="request-form" onSubmit={submit} className="card scroll-mt-20 space-y-4 p-5" noValidate>
      <h2 className="text-lg font-bold">Vybrať termín</h2>

      <fieldset>
        <legend className="label">Ako dlho si chceš predmet požičať?</legend>
        <p className="mb-2 text-xs text-ink-3">Spôsob prenájmu</p>
        <div className="grid grid-cols-2 gap-2" role="radiogroup">
          {modes.map((m) => {
            const active = mode === m;
            const p = m === 'HOURLY' ? `${formatEur(item.hourlyPriceCents!)} / hod.` : `${formatEur(item.dailyPriceCents!)} / deň`;
            return (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => { setMode(m); setErrors({}); }}
                className={`rounded-2xl border p-3 text-left transition ${active ? 'border-transparent bg-grad-primary text-night' : 'border-line bg-night-2 text-ink hover:border-neon-blue/50'}`}
              >
                <span className="flex items-center gap-1.5 font-bold">
                  {m === 'HOURLY' ? <Clock className="h-4 w-4" aria-hidden /> : <CalendarDays className="h-4 w-4" aria-hidden />}
                  {RENTAL_MODE_LABELS[m]}
                </span>
                <span className={`text-sm ${active ? 'text-night/80' : 'text-ink-2'}`}>{p}</span>
              </button>
            );
          })}
        </div>
        {errors.mode && <p className="field-error">{errors.mode}</p>}
      </fieldset>

      {!mode && <p className="text-sm text-ink-3">Vyber spôsob prenájmu, potom zvolíš termín.</p>}

      {mode === 'HOURLY' && (
        <div className="space-y-3">
          <div>
            <label htmlFor="r-date" className="label">Dátum</label>
            <input id="r-date" type="date" className="input" min={minStart} max={item.availableTo} value={start} onChange={(e) => setStart(e.target.value)} required />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="r-from" className="label">Začiatok</label>
              <input id="r-from" type="time" step={900} className="input" min={item.availableFromTime} max={item.availableToTime} value={startTime} onChange={(e) => setStartTime(e.target.value)} required />
            </div>
            <div>
              <label htmlFor="r-to" className="label">Koniec</label>
              <input id="r-to" type="time" step={900} className="input" min={item.availableFromTime} max={item.availableToTime} value={endTime} onChange={(e) => setEndTime(e.target.value)} required />
            </div>
          </div>
          <p className="text-xs text-ink-3">
            Dostupnosť {item.availableFromTime} – {item.availableToTime} · min. {hoursLabel(item.minRentalHours)}, max. {hoursLabel(item.maxRentalHours)} · v rámci jedného dňa, po 15 minútach
          </p>
        </div>
      )}

      {mode === 'DAILY' && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="r-start" className="label">Začiatok</label>
              <input id="r-start" type="date" className="input" min={minStart} max={item.availableTo} value={start} onChange={(e) => { setStart(e.target.value); if (end < e.target.value) setEnd(e.target.value); }} required />
            </div>
            <div>
              <label htmlFor="r-end" className="label">Koniec</label>
              <input id="r-end" type="date" className="input" min={start} max={item.availableTo} value={end} onChange={(e) => setEnd(e.target.value)} required />
            </div>
          </div>
          <p className="text-xs text-ink-3">{DAILY_RULE_TEXT} Min. {daysLabel(item.minRentalDays)}, max. {daysLabel(item.maxRentalDays)}.</p>
        </div>
      )}

      {mode && (
        <>
          <div className="card-elevated space-y-1 p-4 text-sm" aria-live="polite">
            {mode === 'HOURLY' ? (
              <>
                <SummaryRow k="Dátum" v={formatDayLong(start)} />
                <SummaryRow k="Čas" v={`${startTime} – ${endTime}`} />
              </>
            ) : (
              <SummaryRow k="Dátum" v={formatDateRangeLong(start, end)} />
            )}
            {price && (
              <>
                <SummaryRow k="Trvanie" v={mode === 'HOURLY' ? hoursLabel(price.units) : daysLabel(price.units)} />
                <SummaryRow k={mode === 'HOURLY' ? 'Počet hodín' : 'Počet dní'} v={price.units.toLocaleString('sk-SK')} />
                <SummaryRow k={mode === 'HOURLY' ? 'Cena za hodinu' : 'Cena za deň'} v={unitPrice ? formatEur(unitPrice) : '–'} />
              </>
            )}
          </div>
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-ink-2">Cena</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setNonce((n) => n + 1)} disabled={quoting}>
              <RefreshCw className={`h-4 w-4 ${quoting ? 'animate-spin' : ''}`} aria-hidden />Prepočítať cenu
            </button>
          </div>
          {quoteError ? (
            <p className="notice notice-warn" role="alert">{quoteError}</p>
          ) : price ? (
            <PriceBreakdown {...price} showPaymentNote />
          ) : (
            <Spinner label="Počítam cenu…" />
          )}
          <ProtectionNotice />
          <fieldset className="space-y-2">
            <legend className="label">Odovzdanie</legend>
            <div className="grid grid-cols-2 gap-2" role="radiogroup">
              {canPickup && (
                <button type="button" role="radio" aria-checked={handover === 'PERSONAL_PICKUP'} onClick={() => setHandover('PERSONAL_PICKUP')}
                  className={`rounded-2xl border p-3 text-left ${handover === 'PERSONAL_PICKUP' ? 'border-neon-blue/60 bg-neon-blue/10' : 'border-line bg-night-2'}`}>
                  <span className="block text-sm font-bold">Vyzdvihnem si</span>
                  <span className="text-xs text-ink-3">zadarmo{item.distanceKm != null && item.distanceFrom === 'YOU' ? ` · ${formatKmShort(item.distanceKm)}` : ''}</span>
                </button>
              )}
              {item.delivery && (
                <button type="button" role="radio" aria-checked={handover === 'OWNER_DELIVERY'} onClick={() => setHandover('OWNER_DELIVERY')}
                  className={`rounded-2xl border p-3 text-left ${handover === 'OWNER_DELIVERY' ? 'border-neon-blue/60 bg-neon-blue/10' : 'border-line bg-night-2'}`}>
                  <span className="block text-sm font-bold">Doneste mi ju</span>
                  <span className="text-xs text-ink-3">{price?.deliveryFeeCents ? `+ ${formatEur(price.deliveryFeeCents)}` : `od ${formatEur(item.delivery.minFeeCents)}`}</span>
                </button>
              )}
            </div>
            {handover === 'OWNER_DELIVERY' && (
              deliveryPlace ? (
                <p className="text-sm text-ink-2">Kam: <span className="font-semibold text-ink">{deliveryPlace.label}</span> <button type="button" className="font-semibold text-neon-blue hover:underline" onClick={() => setDeliveryPlace(null)}>Zmeniť</button></p>
              ) : (
                <PlaceSearch onPick={setDeliveryPlace} placeholder="Kam doniesť, napr. Hlavná 1, Košice" />
              )
            )}
            {errors.deliveryAddress && <p className="field-error">{errors.deliveryAddress}</p>}
          </fieldset>
          {offerOpen ? (
            <TextField id="r-offer" label="Tvoja ponuka za celý prenájom (€)" inputMode="decimal" value={offer} onChange={(e) => setOffer(e.target.value)} error={errors.offerPrice}
              hint="Majiteľ ju môže prijať, odmietnuť alebo navrhnúť inú cenu." />
          ) : (
            <button type="button" className="text-sm font-semibold text-neon-blue hover:underline" onClick={() => setOfferOpen(true)}>Navrhnúť inú cenu</button>
          )}
          <TextArea id="r-msg" label="Správa pre majiteľa" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={1000} placeholder="Na čo predmet potrebuješ, kedy ho vyzdvihneš…" error={errors.message} />
          <Checkbox id="r-rules" checked={rules} onChange={setRules} error={errors.acceptRules}>
            Súhlasím s <Link to="/protection" className="text-neon-blue underline">pravidlami ShareOn</Link> a zaväzujem sa predmet vrátiť včas a v rovnakom stave.
          </Checkbox>
          <Checkbox id="r-disc" checked={disclaimer} onChange={setDisclaimer} error={errors.disclaimer}>
            Súhlasím s <Link to="/protection" className="text-neon-blue underline">pravidlami Ochrany prenájmu</Link> – prípadnú škodu posúdi ShareOn, náhrada nie je automatická.
          </Checkbox>
          <button type="submit" className="btn btn-primary w-full" disabled={submitting || !price || quoting}>
            {submitting ? 'Odosielam…' : user ? 'Požiadať o prenájom' : 'Prihlás sa a požiadaj o prenájom'}
          </button>
        </>
      )}
      <p className="text-xs text-ink-3">Bez kaucie. Kontaktné údaje sa zobrazia až po prijatí žiadosti. Časy sú v časovom pásme Bratislava.</p>
    </form>
  );
}

/** Shown instead of the booking form on sample listings. */
function SampleNotice() {
  return (
    <div className="card space-y-3 p-5">
      <h2 className="text-lg font-bold">Ukážková ponuka</h2>
      <p className="text-sm text-ink-2">
        ShareOn práve spúšťame. Táto vec slúži len ako ukážka, aby si videl, ako bude prenájom fungovať – cena, Ochrana prenájmu a podmienky sú však skutočné.
      </p>
      <Link to="/search" className="btn btn-primary w-full">Pozrieť ďalšie veci</Link>
      <Link to="/items/new" className="btn btn-secondary w-full">Pridať vlastnú vec na prenájom</Link>
    </div>
  );
}

function SummaryRow({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-ink-3">{k}</span>
      <span className="text-right font-semibold">{v}</span>
    </div>
  );
}

function ListingReportModal({ itemId, onClose }: { itemId: string; onClose: () => void }) {
  const { toast } = useUi();
  const [type, setType] = useState('ITEM_DIFFERENT_THAN_DESCRIPTION');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const closeModal = useRef<() => void>(onClose);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await post(`/api/items/${itemId}/report`, { type, description });
      toast('Ďakujeme, nahlásenie posúdi administrátor.');
      closeModal.current();
    } catch (err) {
      setError(err instanceof ApiError ? (err.fieldErrors().description ?? err.message) : 'Chyba');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal label="Nahlásiť inzerát" onClose={onClose} className="max-w-md p-6">
      {(close) => {
        closeModal.current = close;
        return (
      <form onSubmit={submit} className="space-y-4">
        <h2 className="text-lg font-bold">Nahlásiť inzerát</h2>
        <SelectField id="lr-type" label="Dôvod" value={type} onChange={(e) => setType(e.target.value)}>
          <option value="ITEM_DIFFERENT_THAN_DESCRIPTION">Predmet nezodpovedá popisu</option>
          <option value="USER_BEHAVIOR">Správanie používateľa</option>
          <option value="OTHER">Iné</option>
        </SelectField>
        <TextArea id="lr-desc" label="Popis" value={description} onChange={(e) => setDescription(e.target.value)} error={error} required minLength={10} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-secondary" onClick={close}>Zrušiť</button>
          <button className="btn btn-primary" disabled={busy || description.trim().length < 10}>Odoslať</button>
        </div>
      </form>
        );
      }}
    </Modal>
  );
}
