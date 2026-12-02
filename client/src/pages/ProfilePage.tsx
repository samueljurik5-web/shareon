import { Eye, Lock, LogOut, Plus, Settings, UserRound } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ApiError, get, patch } from '../api/client';
import type { ItemCard, Review } from '../api/types';
import { useAuth } from '../context/AuthContext';
import { useUi } from '../context/UiContext';
import { useAsync } from '../lib/useAsync';
import { ItemGrid } from '../components/ItemCard';
import { CardSkeletons, EmptyState, ErrorState } from '../components/States';
import { RatingDistribution } from '../components/Rating';
import { ReviewList } from '../components/ReviewList';
import { TextArea, TextField } from '../components/Field';
import { ProfileHeader } from '../components/ProfileHeader';
import { PlaceSearch } from '../components/LazyMap';
import { EMPTY } from '../lib/format';

const TABS = [
  ['items', 'Predmety'],
  ['reviews', 'Hodnotenia'],
  ['favorites', 'Obľúbené'],
  ['settings', 'Nastavenia'],
] as const;

export function ProfilePage() {
  const { user, logout, refresh } = useAuth();
  const { toast } = useUi();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'items';
  const items = useAsync(() => get<{ items: ItemCard[] }>('/api/users/me/items'), []);
  if (!user) return null;

  const saveAvatar = async (url: string) => {
    await patch('/api/users/me', { avatarUrl: url });
    await refresh();
    toast('Profilová fotka je uložená.');
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {!user.nickname && (
        <button type="button" onClick={() => setParams({ tab: 'settings' })} className="card flex w-full items-center gap-3 border-neon-blue/40 p-4 text-left">
          <UserRound className="h-5 w-5 shrink-0 text-neon-blue" aria-hidden />
          <span className="text-sm">Nastav si <strong>prezývku</strong>. Kým ju nemáš, ostatní ťa vidia ako „{user.displayName}“.</span>
        </button>
      )}
      <ProfileHeader
        name={user.displayName ?? user.name}
        avatarUrl={user.avatarUrl}
        city={user.city}
        bio={user.bio}
        createdAt={user.createdAt}
        rating={user.rating ?? { average: null, count: 0 }}
        stats={user.stats ?? { completedRentals: 0, successfulReturns: 0, cancelledRentals: 0 }}
        itemCount={items.data?.items.filter((i) => i.isActive).length ?? 0}
        onAvatar={saveAvatar}
        actions={
          <>
            <button className="btn btn-secondary btn-sm" onClick={() => setParams({ tab: 'settings' })}><Settings className="h-4 w-4" aria-hidden />Upraviť profil</button>
            <Link to={`/users/${user.id}`} className="btn btn-ghost btn-sm"><Eye className="h-4 w-4" aria-hidden />Ako ma vidia ostatní</Link>
          </>
        }
      />
      <div className="h-scroll" role="tablist" aria-label="Profil">
        {TABS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={`chip ${tab === k ? 'chip-active' : ''}`} onClick={() => setParams({ tab: k })}>
            {label}
            {k === 'items' && items.data ? <span className="ml-1 text-ink-3">{items.data.items.length}</span> : null}
            {k === 'reviews' && user.rating?.count ? <span className="ml-1 text-ink-3">{user.rating.count}</span> : null}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === 'items' && (
          <div className="space-y-4">
            <Link to="/items/new" className="btn btn-primary btn-sm"><Plus className="h-4 w-4" aria-hidden />Pridať vec</Link>
            {items.loading ? <CardSkeletons /> : items.error ? <ErrorState message={items.error.message} onRetry={items.reload} /> : items.data!.items.length ? <ItemGrid items={items.data!.items} /> : <EmptyState message={EMPTY.items} />}
          </div>
        )}
        {tab === 'favorites' && <Favorites />}
        {tab === 'reviews' && <MyReviews userId={user.id} />}
        {tab === 'settings' && (
          <div className="space-y-5">
            <EditProfile onSaved={refresh} />
            <button className="btn btn-secondary w-full sm:w-auto" onClick={async () => { await logout(); navigate('/'); }}><LogOut className="h-4 w-4" aria-hidden />Odhlásiť sa</button>
          </div>
        )}
      </div>
      <p className="text-center text-xs text-ink-3">ShareOn · verzia {__APP_VERSION__}</p>
    </div>
  );
}

function Favorites() {
  const { data, loading, error, reload } = useAsync(() => get<{ items: ItemCard[] }>('/api/users/me/favorites'), []);
  if (loading) return <CardSkeletons />;
  if (error) return <ErrorState message={error.message} onRetry={reload} />;
  return data!.items.length ? <ItemGrid items={data!.items} /> : <EmptyState message="Zatiaľ nemáš žiadne obľúbené veci. Ťukni na srdiečko pri veci, ktorá sa ti páči." />;
}

function MyReviews({ userId }: { userId: string }) {
  const { data, loading, error } = useAsync(() => get<{ reviews: Review[]; summary: Parameters<typeof RatingDistribution>[0]['summary'] }>(`/api/users/${userId}/reviews`), [userId]);
  if (loading) return <CardSkeletons count={2} />;
  if (error) return <ErrorState message={error.message} />;
  if (!data!.reviews.length) return <EmptyState message="Zatiaľ nemáš hodnotenia. Dostaneš ich po prvom dokončenom prenájme." />;
  return (
    <div className="card space-y-5 p-5">
      <RatingDistribution summary={data!.summary} />
      <ReviewList reviews={data!.reviews} />
    </div>
  );
}

function EditProfile({ onSaved }: { onSaved: () => Promise<void> }) {
  const { user } = useAuth();
  const { toast } = useUi();
  const [f, setF] = useState({ nickname: user!.nickname ?? '', name: user!.name, phone: user!.phone, city: user!.city, bio: user!.bio ?? '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [changeAddress, setChangeAddress] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((s) => ({ ...s, [k]: e.target.value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await patch('/api/users/me', { ...f, nickname: f.nickname.trim() || undefined, bio: f.bio.trim() || null });
      await onSaved();
      toast('Profil je uložený.');
      setErrors({});
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors());
        toast(err.message, 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  const saveAddress = async (p: { lat: number; lng: number; label: string } | null) => {
    try {
      await patch('/api/users/me', p ? { address: p.label, latitude: p.lat, longitude: p.lng } : { address: null, latitude: null, longitude: null });
      await onSaved();
      setChangeAddress(false);
      toast(p ? 'Adresa je uložená.' : 'Adresa je odstránená.');
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Adresu sa nepodarilo uložiť.', 'error');
    }
  };

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <section className="card space-y-4 p-5">
        <div>
          <h2 className="text-lg font-bold">Verejný profil</h2>
          <p className="text-xs text-ink-3">Toto vidia ostatní. Fotku zmeníš ťuknutím na fotoaparát hore.</p>
        </div>
        <TextField id="p-nick" label="Prezývka" value={f.nickname} onChange={set('nickname')} error={errors.nickname} hint="3–24 znakov: písmená bez diakritiky, čísla, . _ -" autoComplete="username" />
        <TextField id="p-city" label="Mesto" value={f.city} onChange={set('city')} error={errors.city} />
        <TextArea id="p-bio" label="O mne" value={f.bio} onChange={set('bio')} error={errors.bio} maxLength={500} placeholder="Napr. Bývam na Sídlisku KVP, náradie požičiavam rád, ozvi sa večer." />
      </section>

      <section className="card space-y-4 p-5">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold"><Lock className="h-4 w-4 text-neon-blue" aria-hidden />Súkromné údaje</h2>
          <p className="text-xs text-ink-3">Vidíš ich len ty. Telefón a e-mail dostane druhá strana až po prijatí žiadosti.</p>
        </div>
        <TextField id="p-name" label="Meno a priezvisko" value={f.name} onChange={set('name')} error={errors.name} autoComplete="name" />
        <TextField id="p-email" label="E-mail" value={user!.email} readOnly disabled hint="E-mail sa nedá zmeniť." />
        <TextField id="p-phone" type="tel" label="Telefón" value={f.phone} onChange={set('phone')} error={errors.phone} autoComplete="tel" />
        <div>
          <span className="label">Domáca adresa</span>
          {user!.address && !changeAddress ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <span>📍 {user!.address}</span>
              <button type="button" className="font-semibold text-neon-blue hover:underline" onClick={() => setChangeAddress(true)}>Zmeniť</button>
              <button type="button" className="text-ink-3 hover:underline" onClick={() => void saveAddress(null)}>Odstrániť</button>
            </div>
          ) : (
            <PlaceSearch onPick={(p) => void saveAddress(p)} />
          )}
          <p className="mt-1 text-xs text-ink-3">Podľa nej ti ukážeme najbližšie veci a predvyplníme adresu doručenia.</p>
        </div>
      </section>

      <button className="btn btn-primary w-full sm:w-auto" disabled={busy}>{busy ? 'Ukladám…' : 'Uložiť zmeny'}</button>
    </form>
  );
}
