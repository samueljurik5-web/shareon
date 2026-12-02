import { useParams, useSearchParams } from 'react-router-dom';
import { get } from '../api/client';
import type { ItemCard, RatingSummary, Review, UserStats } from '../api/types';
import { useAuth } from '../context/AuthContext';
import { useAsync } from '../lib/useAsync';
import { ItemGrid } from '../components/ItemCard';
import { EmptyState, ErrorState, Spinner } from '../components/States';
import { RatingDistribution } from '../components/Rating';
import { ReviewList } from '../components/ReviewList';
import { ProfileHeader } from '../components/ProfileHeader';

interface PublicUser { id: string; name: string; city: string; bio: string | null; avatarUrl: string | null; createdAt: string; rating: RatingSummary; stats: UserStats }

export function PublicProfilePage() {
  const { id } = useParams();
  const { user: me } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'reviews' ? 'reviews' : 'items';
  const profile = useAsync(() => get<{ user: PublicUser; items: ItemCard[] }>(`/api/users/${id}`), [id]);
  const reviews = useAsync(() => get<{ reviews: Review[] }>(`/api/users/${id}/reviews`), [id]);
  if (profile.loading) return <Spinner />;
  if (profile.error || !profile.data) return <ErrorState message={profile.error?.message ?? 'Používateľ sa nenašiel.'} />;
  const { user, items } = profile.data;
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {me?.id === user.id && <p className="text-center text-xs text-ink-3">Takto vidia tvoj profil ostatní.</p>}
      <ProfileHeader name={user.name} avatarUrl={user.avatarUrl} city={user.city} bio={user.bio} createdAt={user.createdAt} rating={user.rating} stats={user.stats} itemCount={items.length} />
      <div className="h-scroll" role="tablist" aria-label="Profil">
        <button role="tab" aria-selected={tab === 'items'} className={`chip ${tab === 'items' ? 'chip-active' : ''}`} onClick={() => setParams({})}>Predmety <span className="ml-1 text-ink-3">{items.length}</span></button>
        <button role="tab" aria-selected={tab === 'reviews'} className={`chip ${tab === 'reviews' ? 'chip-active' : ''}`} onClick={() => setParams({ tab: 'reviews' })}>Hodnotenia <span className="ml-1 text-ink-3">{user.rating.count}</span></button>
      </div>
      <div role="tabpanel">
        {tab === 'items' ? (
          items.length ? <ItemGrid items={items} /> : <EmptyState message="Zatiaľ tu nie sú žiadne veci na požičanie." />
        ) : user.rating.count ? (
          <section className="card space-y-5 p-5">
            <RatingDistribution summary={user.rating} />
            {reviews.data && <ReviewList reviews={reviews.data.reviews} emptyText="Používateľ zatiaľ nemá hodnotenia." />}
          </section>
        ) : (
          <EmptyState message="Používateľ zatiaľ nemá hodnotenia." />
        )}
      </div>
    </div>
  );
}
