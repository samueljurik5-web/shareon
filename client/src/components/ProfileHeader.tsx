import { Camera, CalendarDays, Lock, MapPin, Package, RotateCcw, Handshake } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { ApiError, uploadImage } from '../api/client';
import type { RatingShort, UserStats } from '../api/types';
import { Avatar } from './Avatar';
import { RatingStars } from './Rating';

const since = (iso: string) => new Intl.DateTimeFormat('sk-SK', { month: 'long', year: 'numeric' }).format(new Date(iso));

const reviewsWord = (n: number) => (n === 1 ? 'hodnotenie' : n >= 2 && n <= 4 ? 'hodnotenia' : 'hodnotení');

/** Vinted-like profile header: photo, nickname, stars, city, member since, stats. Same for own and public profile. */
export function ProfileHeader({
  name, avatarUrl, city, bio, createdAt, rating, stats, itemCount, onAvatar, actions,
}: {
  name: string;
  avatarUrl: string | null;
  city: string;
  bio: string | null;
  createdAt: string;
  rating: RatingShort;
  stats: UserStats;
  itemCount: number;
  /** own profile: upload a new photo */
  onAvatar?: (url: string) => Promise<void>;
  actions?: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pick = async (file?: File) => {
    if (!file || !onAvatar) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return setError('Povolené sú obrázky JPG, PNG alebo WEBP.');
    if (file.size > 5 * 1024 * 1024) return setError('Fotka je príliš veľká (max. 5 MB).');
    setBusy(true);
    setError(null);
    try {
      await onAvatar(await uploadImage(file));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Nahrávanie zlyhalo.');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  return (
    <section className="card space-y-4 p-5">
      <div className="flex items-center gap-4">
        <div className="relative shrink-0">
          <Avatar name={name} url={avatarUrl} size={88} />
          {onAvatar && (
            <>
              <button
                type="button"
                onClick={() => input.current?.click()}
                disabled={busy}
                className="absolute -bottom-1 -right-1 grid h-9 w-9 place-items-center rounded-full border-2 border-night bg-neon-blue text-night"
                aria-label={avatarUrl ? 'Zmeniť profilovú fotku' : 'Pridať profilovú fotku'}
              >
                {busy ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-night border-t-transparent" /> : <Camera className="h-4 w-4" aria-hidden />}
              </button>
              <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => void pick(e.target.files?.[0])} aria-label="Vybrať profilovú fotku" />
            </>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl font-extrabold">{name}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-sm">
            <RatingStars value={rating.average} size="md" />
            {rating.count ? (
              <span className="text-ink-2"><strong className="text-ink">{rating.average?.toFixed(1).replace('.', ',')}</strong> ({rating.count} {reviewsWord(rating.count)})</span>
            ) : (
              <span className="text-ink-3">Zatiaľ bez hodnotení</span>
            )}
          </div>
          <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-3">
            <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" aria-hidden />{city}</span>
            <span className="inline-flex items-center gap-1"><CalendarDays className="h-3.5 w-3.5" aria-hidden />Na ShareOn od {since(createdAt)}</span>
          </div>
        </div>
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
      {onAvatar && !avatarUrl && !error && <p className="text-xs text-ink-3">Pridaj si fotku – ľudia si radšej požičajú od niekoho, koho vidia.</p>}
      {bio && <p className="whitespace-pre-line text-sm text-ink-2">{bio}</p>}
      <div className="grid grid-cols-3 gap-2 text-center">
        <Stat icon={<Handshake className="h-4 w-4" aria-hidden />} value={stats.completedRentals} label="Prenájmy" />
        <Stat icon={<RotateCcw className="h-4 w-4" aria-hidden />} value={stats.successfulReturns} label="Vrátené v poriadku" />
        <Stat icon={<Package className="h-4 w-4" aria-hidden />} value={itemCount} label="Predmety" />
      </div>
      <p className="flex items-center gap-1.5 text-xs text-ink-3">
        <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden />E-mail a telefón sú skryté – druhá strana ich uvidí až po prijatí žiadosti.
      </p>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </section>
  );
}

function Stat({ icon, value, label }: { icon: ReactNode; value: number; label: string }) {
  return (
    <div className="card-elevated px-2 py-2.5">
      <div className="flex items-center justify-center gap-1.5 text-lg font-extrabold"><span className="text-neon-blue">{icon}</span>{value}</div>
      <div className="text-[11px] leading-tight text-ink-3">{label}</div>
    </div>
  );
}
