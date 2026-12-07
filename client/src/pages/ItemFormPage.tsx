import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ApiError, get, patch, post } from '../api/client';
import type { Category, Condition, ItemDetail, PriceBreakdown as Price } from '../api/types';
import { Checkbox, SelectField, TextArea, TextField } from '../components/Field';
import { PhotoUploader } from '../components/PhotoUploader';
import { PriceBreakdown } from '../components/PriceBreakdown';
import { ProtectionNotice } from '../components/ProtectionNotice';
import { ErrorState, Spinner } from '../components/States';
import { ACTIVE_CATEGORIES, addDaysIso, CATEGORY_LABELS, CONDITION_LABELS, daysLabel, formatEur, hoursLabel, todayIso } from '../lib/format';
import { useUi } from '../context/UiContext';
import { useAuth } from '../context/AuthContext';
import { track } from '../lib/track';
import { LocationPicker } from '../components/LazyMap';
import type { Place } from '../lib/geo';
import { ChevronDown } from 'lucide-react';

interface FormState {
  title: string;
  category: Category;
  description: string;
  /** owner choice: daily only / hourly only / both */
  rentalAvailability: 'DAILY' | 'HOURLY' | 'BOTH';
  dailyPrice: string;
  hourlyPrice: string;
  minRentalHours: string;
  maxRentalHours: string;
  minRentalDays: string;
  maxRentalDays: string;
  availableFromTime: string;
  availableToTime: string;
  bufferHours: string;
  city: string;
  /** optional Košice district ('' = not specified) */
  district: string;
  condition: Condition;
  availableFrom: string;
  availableTo: string;
  replacementValue: string;
  serialNote: string;
  images: string[];
  place: Place | null;
  pickupEnabled: boolean;
  deliveryEnabled: boolean;
  deliveryFeePerKm: string;
  deliveryMinFee: string;
  deliveryMaxKm: string;
}

/** One checkbox for the four owner declarations (the server still records each of them). */
const DECLARATION_KEYS = ['rightToOffer', 'accurateDescription', 'damageDisclosed', 'photosCurrent'] as const;
const DECLARATION_TEXT = 'Vec môžem požičiavať, popis a fotky sú pravdivé a aktuálne a uviedol/a som všetky poškodenia.';

export function ItemFormPage() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  useEffect(() => {
    if (!isEdit) track('add_item_open');
  }, [isEdit]);
  const navigate = useNavigate();
  const { toast } = useUi();
  const { user } = useAuth();
  const [form, setForm] = useState<FormState>({
    title: '', category: 'WORKSHOP', description: '', city: user?.city ?? 'Košice', district: '', condition: 'GOOD',
    rentalAvailability: 'DAILY', dailyPrice: '', hourlyPrice: '', minRentalHours: '1', maxRentalHours: '8', minRentalDays: '1', maxRentalDays: '14',
    availableFromTime: '08:00', availableToTime: '20:00', bufferHours: '0',
    availableFrom: todayIso(), availableTo: addDaysIso(todayIso(), 365), replacementValue: '', serialNote: '', images: [],
    place: null, pickupEnabled: true, deliveryEnabled: false, deliveryFeePerKm: '0,50', deliveryMinFee: '2', deliveryMaxKm: '10',
  });
  const [decl, setDecl] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(isEdit);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [estimate, setEstimate] = useState<Price | null>(null);
  const [estimateHourly, setEstimateHourly] = useState<Price | null>(null);

  useEffect(() => {
    if (!id) return;
    get<{ item: ItemDetail }>(`/api/items/${id}`)
      .then(({ item }) => {
        if (!item.isOwner) {
          setLoadError('Tento predmet môže upravovať len jeho vlastník.');
          return;
        }
        setForm({
          title: item.title, category: item.category, description: item.description, city: item.city, district: item.district ?? '',
          rentalAvailability: item.dailyRentalEnabled && item.hourlyRentalEnabled ? 'BOTH' : item.hourlyRentalEnabled ? 'HOURLY' : 'DAILY',
          dailyPrice: item.dailyPriceCents ? String(item.dailyPriceCents / 100) : '',
          hourlyPrice: item.hourlyPriceCents ? String(item.hourlyPriceCents / 100) : '',
          minRentalHours: String(item.minRentalHours), maxRentalHours: String(item.maxRentalHours),
          minRentalDays: String(item.minRentalDays), maxRentalDays: String(item.maxRentalDays),
          availableFromTime: item.availableFromTime, availableToTime: item.availableToTime, bufferHours: String(item.bufferHours),
          condition: item.condition, availableFrom: item.availableFrom, availableTo: item.availableTo, replacementValue: String(item.replacementValueCents / 100),
          serialNote: item.serialNote ?? '', images: item.images.map((i) => i.url),
          place: item.ownerLocation?.latitude != null && item.ownerLocation.longitude != null
            ? { lat: item.ownerLocation.latitude, lng: item.ownerLocation.longitude, label: item.ownerLocation.address ?? 'Označené miesto' }
            : null,
          pickupEnabled: item.pickupEnabled ?? true,
          deliveryEnabled: item.deliveryEnabled ?? false,
          deliveryFeePerKm: String((item.ownerLocation?.deliveryFeePerKmCents ?? 50) / 100).replace('.', ','),
          deliveryMinFee: String((item.ownerLocation?.deliveryMinFeeCents ?? 200) / 100).replace('.', ','),
          deliveryMaxKm: String(item.ownerLocation?.deliveryMaxKm ?? 10),
        });
      })
      .catch((e) => setLoadError(e instanceof ApiError ? e.message : 'Chyba'))
      .finally(() => setLoading(false));
  }, [id]);

  const daily = form.rentalAvailability !== 'HOURLY';
  const hourly = form.rentalAvailability !== 'DAILY';
  const num = (v: string) => Number(v.replace(',', '.'));

  // Live server-side estimates (3 days / a few hours) – shown to the owner before publishing.
  useEffect(() => {
    const value = num(form.replacementValue);
    const base = { category: form.category, replacementValue: value };
    const t = setTimeout(() => {
      if (daily && num(form.dailyPrice) && value) {
        post<{ price: Price }>('/api/protection/quote', { ...base, rentalMode: 'DAILY', pricePerDay: num(form.dailyPrice), rentalDays: 3 })
          .then((r) => setEstimate(r.price))
          .catch(() => setEstimate(null));
      } else setEstimate(null);
      if (hourly && num(form.hourlyPrice) && value) {
        const h = Math.min(Math.max(num(form.minRentalHours) || 1, 4), num(form.maxRentalHours) || 4);
        post<{ price: Price }>('/api/protection/quote', { ...base, rentalMode: 'HOURLY', pricePerHour: num(form.hourlyPrice), rentalHours: h })
          .then((r) => setEstimateHourly(r.price))
          .catch(() => setEstimateHourly(null));
      } else setEstimateHourly(null);
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.category, form.dailyPrice, form.hourlyPrice, form.replacementValue, form.rentalAvailability, form.minRentalHours, form.maxRentalHours]);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (form.title.trim().length < 3) errs.title = 'Názov musí mať aspoň 3 znaky.';
    if (form.description.trim().length < 20) errs.description = 'Popis musí mať aspoň 20 znakov.';
    if (daily && !(num(form.dailyPrice) >= 0.5)) errs.dailyPrice = 'Pri prenájme na dni je cena za deň povinná (aspoň 0,50 €).';
    if (hourly && !(num(form.hourlyPrice) >= 0.1)) errs.hourlyPrice = 'Pri prenájme na hodiny je cena za hodinu povinná (aspoň 0,10 €).';
    if (num(form.maxRentalHours) < num(form.minRentalHours)) errs.maxRentalHours = 'Maximálny počet hodín musí byť aspoň taký ako minimálny.';
    if (num(form.maxRentalDays) < num(form.minRentalDays)) errs.maxRentalDays = 'Maximálny počet dní musí byť aspoň taký ako minimálny.';
    if (hourly && form.availableToTime <= form.availableFromTime) errs.availableToTime = 'Čas „dostupné do“ musí byť neskôr ako čas „dostupné od“.';
    if (!(Number(form.replacementValue.replace(',', '.')) >= 1)) errs.replacementValue = 'Zadaj odhadovanú hodnotu predmetu.';
    if (!form.images.length) errs.images = 'Pridaj aspoň 1 fotografiu.';
    if (form.availableTo < form.availableFrom) errs.availableTo = 'Dátum „dostupné do“ musí byť po dátume „dostupné od“.';
    if (!form.place) errs.location = 'Označ na mape, kde si vec vyzdvihnúť.';
    if (!form.pickupEnabled && !form.deliveryEnabled) errs.handover = 'Vyber aspoň jeden spôsob odovzdania.';
    if (!isEdit && !decl) errs.declarations = 'Potvrď vyhlásenie pred zverejnením.';
    setErrors(errs);
    if (Object.keys(errs).length) return toast('Skontroluj zadané údaje.', 'error');

    const payload = {
      title: form.title,
      category: form.category,
      description: form.description,
      city: form.city,
      ...(form.place ? { address: form.place.label, latitude: form.place.lat, longitude: form.place.lng } : {}),
      pickupEnabled: form.pickupEnabled,
      deliveryEnabled: form.deliveryEnabled,
      ...(form.deliveryEnabled
        ? { deliveryFeePerKm: num(form.deliveryFeePerKm), deliveryMinFee: num(form.deliveryMinFee), deliveryMaxKm: num(form.deliveryMaxKm) }
        : {}),
      condition: form.condition,
      availableFrom: form.availableFrom,
      availableTo: form.availableTo,
      availableFromTime: form.availableFromTime,
      availableToTime: form.availableToTime,
      images: form.images,
      dailyRentalEnabled: daily,
      hourlyRentalEnabled: hourly,
      dailyPrice: form.dailyPrice ? num(form.dailyPrice) : null,
      hourlyPrice: form.hourlyPrice ? num(form.hourlyPrice) : null,
      minRentalHours: num(form.minRentalHours),
      maxRentalHours: num(form.maxRentalHours),
      minRentalDays: num(form.minRentalDays),
      maxRentalDays: num(form.maxRentalDays),
      bufferHours: num(form.bufferHours),
      replacementValue: num(form.replacementValue),
      serialNote: form.serialNote || null,
    };
    setSubmitting(true);
    try {
      if (isEdit) {
        await patch(`/api/items/${id}`, payload);
        toast('Zmeny boli uložené.');
        navigate(`/items/${id}`);
      } else {
        const res = await post<{ item: { id: string } }>('/api/items', {
          ...payload,
          declarations: Object.fromEntries(DECLARATION_KEYS.map((k) => [k, true])),
        });
        toast('Predmet bol zverejnený.');
        navigate(`/items/${res.item.id}`);
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors());
        toast(err.message, 'error');
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <Spinner />;
  if (loadError) return <ErrorState message={loadError} />;

  return (
    <form onSubmit={submit} noValidate className="mx-auto grid max-w-5xl grid-cols-1 gap-6 [&>*]:min-w-0 lg:grid-cols-[1.4fr_1fr]">
      <div className="space-y-4">
        <h1 className="text-2xl font-extrabold sm:text-3xl">{isEdit ? 'Upraviť vec' : 'Pridať vec'}</h1>

        <section className="card p-5">
          <PhotoUploader value={form.images} onChange={(v) => set('images', v)} label="Fotky (1–5)" />
          {errors.images && <p className="field-error">{errors.images}</p>}
        </section>

        <section className="card space-y-4 p-5">
          <TextField id="title" label="Čo požičiavaš" placeholder="napr. Vŕtačka Bosch" value={form.title} onChange={(e) => set('title', e.target.value)} error={errors.title} maxLength={100} required />
          <div className="grid grid-cols-2 gap-3">
            <SelectField id="category" label="Kategória" value={form.category} onChange={(e) => set('category', e.target.value as Category)} error={errors.category}>
              {!ACTIVE_CATEGORIES.includes(form.category) && <option value={form.category} disabled>{CATEGORY_LABELS[form.category]} – už sa neponúka</option>}
              {ACTIVE_CATEGORIES.map((k) => <option key={k} value={k}>{CATEGORY_LABELS[k]}</option>)}
            </SelectField>
            <SelectField id="condition" label="Stav" value={form.condition} onChange={(e) => set('condition', e.target.value as Condition)} error={errors.condition}>
              {Object.entries(CONDITION_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </SelectField>
          </div>
          <TextArea id="description" label="Popis" placeholder="Príslušenstvo, rozmery, prípadné poškodenia…" value={form.description} onChange={(e) => set('description', e.target.value)} error={errors.description} maxLength={3000} />
        </section>

        <section className="card space-y-4 p-5">
          <h2 className="font-bold">Cena</h2>
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Spôsob prenájmu">
            {([['DAILY', 'Na dni'], ['HOURLY', 'Na hodiny'], ['BOTH', 'Oboje']] as const).map(([k, label]) => (
              <button key={k} type="button" role="radio" aria-checked={form.rentalAvailability === k} onClick={() => set('rentalAvailability', k)}
                className={`chip justify-center ${form.rentalAvailability === k ? 'chip-active' : ''}`}>{label}</button>
            ))}
          </div>
          {errors.rentalModes && <p className="field-error">{errors.rentalModes}</p>}
          <div className="grid grid-cols-2 gap-3">
            {daily && <TextField id="dailyPrice" label="€ za deň" inputMode="decimal" value={form.dailyPrice} onChange={(e) => set('dailyPrice', e.target.value)} error={errors.dailyPrice} />}
            {hourly && <TextField id="hourlyPrice" label="€ za hodinu" inputMode="decimal" value={form.hourlyPrice} onChange={(e) => set('hourlyPrice', e.target.value)} error={errors.hourlyPrice} />}
            <TextField id="replacementValue" label="Hodnota veci (€)" inputMode="decimal" value={form.replacementValue} onChange={(e) => set('replacementValue', e.target.value)} error={errors.replacementValue} hint="Pre prípad škody." />
          </div>
        </section>

        <section className="card space-y-4 p-5">
          <h2 className="font-bold">Kde a ako ju odovzdáš</h2>
          <LocationPicker value={form.place} onChange={(p) => set('place', p)} />
          {errors.location && <p className="field-error">{errors.location}</p>}
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Spôsob odovzdania">
            {([['pickupEnabled', 'Vyzdvihne si u mňa', 'zadarmo'], ['deliveryEnabled', 'Donesiem ju', 'za poplatok']] as const).map(([k, label, sub]) => (
              <button key={k} type="button" aria-pressed={form[k]} onClick={() => set(k, !form[k])}
                className={`rounded-2xl border p-3 text-left transition-colors ${form[k] ? 'border-neon-blue/60 bg-neon-blue/10' : 'border-line bg-night-2 hover:bg-elevated'}`}>
                <span className="block text-sm font-bold">{form[k] ? '✓ ' : ''}{label}</span>
                <span className="text-xs text-ink-3">{sub}</span>
              </button>
            ))}
          </div>
          {errors.handover && <p className="field-error">{errors.handover}</p>}
          {form.deliveryEnabled && (
            <div className="space-y-2">
              <div className="grid grid-cols-3 gap-3">
                <TextField id="deliveryFeePerKm" label="€ za km" inputMode="decimal" value={form.deliveryFeePerKm} onChange={(e) => set('deliveryFeePerKm', e.target.value)} error={errors.deliveryFeePerKm} />
                <TextField id="deliveryMinFee" label="Minimum €" inputMode="decimal" value={form.deliveryMinFee} onChange={(e) => set('deliveryMinFee', e.target.value)} error={errors.deliveryMinFee} />
                <TextField id="deliveryMaxKm" label="Do km" type="number" min={1} max={100} value={form.deliveryMaxKm} onChange={(e) => set('deliveryMaxKm', e.target.value)} error={errors.deliveryMaxKm} />
              </div>
              <p className="text-xs text-ink-3">
                Cenu doručenia vypočítame nájomcovi podľa vzdialenosti, napr. 5 km = {formatEur(Math.max(num(form.deliveryMinFee) * 100 || 0, Math.round(num(form.deliveryFeePerKm) * 5 * 10) * 10 || 0))}.
              </p>
            </div>
          )}
        </section>

        <details className="card group p-5">
          <summary className="flex cursor-pointer list-none items-center justify-between font-bold">
            Ďalšie nastavenia <span className="text-sm font-normal text-ink-3">nepovinné</span>
            <ChevronDown className="h-5 w-5 text-ink-3 transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <div className="mt-4 space-y-4">
            {daily && (
              <div className="grid grid-cols-2 gap-3">
                <TextField id="minRentalDays" label="Min. dní" type="number" min={1} max={90} value={form.minRentalDays} onChange={(e) => set('minRentalDays', e.target.value)} error={errors.minRentalDays} />
                <TextField id="maxRentalDays" label="Max. dní" type="number" min={1} max={90} value={form.maxRentalDays} onChange={(e) => set('maxRentalDays', e.target.value)} error={errors.maxRentalDays} />
              </div>
            )}
            {hourly && (
              <div className="grid grid-cols-2 gap-3">
                <TextField id="minRentalHours" label="Min. hodín" type="number" min={1} max={24} value={form.minRentalHours} onChange={(e) => set('minRentalHours', e.target.value)} error={errors.minRentalHours} />
                <TextField id="maxRentalHours" label="Max. hodín" type="number" min={1} max={24} value={form.maxRentalHours} onChange={(e) => set('maxRentalHours', e.target.value)} error={errors.maxRentalHours} />
                <TextField id="availableFromTime" label="Denne od" type="time" step={900} value={form.availableFromTime} onChange={(e) => set('availableFromTime', e.target.value)} error={errors.availableFromTime} />
                <TextField id="availableToTime" label="Denne do" type="time" step={900} value={form.availableToTime} onChange={(e) => set('availableToTime', e.target.value)} error={errors.availableToTime} />
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <TextField id="availableFrom" type="date" label="Dostupné od" value={form.availableFrom} onChange={(e) => set('availableFrom', e.target.value)} error={errors.availableFrom} />
              <TextField id="availableTo" type="date" label="Dostupné do" value={form.availableTo} onChange={(e) => set('availableTo', e.target.value)} error={errors.availableTo} />
            </div>
            <TextField id="bufferHours" label="Prestávka medzi prenájmami (hodiny)" type="number" min={0} max={72} value={form.bufferHours} onChange={(e) => set('bufferHours', e.target.value)} error={errors.bufferHours} />
            <TextField id="serialNote" label="Sériové číslo (vidíš len ty)" value={form.serialNote} onChange={(e) => set('serialNote', e.target.value)} maxLength={200} />
          </div>
        </details>

        {!isEdit && (
          <div className="card p-5">
            <Checkbox id="declarations" checked={decl} onChange={setDecl} error={errors.declarations}>{DECLARATION_TEXT}</Checkbox>
          </div>
        )}
      </div>

      <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
        <div className="card space-y-4 p-5">
          <h2 className="font-bold">Kalkulačka pre nájomcu</h2>
          {estimateHourly && (
            <>
              <h3 className="text-sm font-semibold text-ink-2">Na hodiny ({hoursLabel(estimateHourly.units)})</h3>
              <PriceBreakdown {...estimateHourly} />
            </>
          )}
          {estimate && (
            <>
              <h3 className="text-sm font-semibold text-ink-2">Na dni ({daysLabel(estimate.units)})</h3>
              <PriceBreakdown {...estimate} />
            </>
          )}
          {!estimate && !estimateHourly && <p className="text-sm text-ink-3">Zadaj cenu a hodnotu predmetu.</p>}
          {(estimate || estimateHourly) && <ProtectionNotice />}
          <p className="text-xs text-ink-3">Bez kaucie. Ochranu prenájmu (10 %, 0,50 – 5 €) platí nájomca.</p>
          <button type="submit" className="btn btn-primary w-full" disabled={submitting}>
            {submitting ? 'Ukladám…' : isEdit ? 'Uložiť zmeny' : 'Zverejniť'}
          </button>
        </div>
      </aside>
    </form>
  );
}
