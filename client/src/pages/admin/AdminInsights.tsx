import { useState } from 'react';
import { get } from '../../api/client';
import { AdminNav } from '../../components/Layout';
import { EmptyState, ErrorState, Spinner } from '../../components/States';
import { useAsync } from '../../lib/useAsync';
import { Table, Td } from './AdminDashboard';

interface Insights {
  days: number;
  funnel: { name: string; label: string; count: number }[];
  daily: { day: string; name: string; count: number }[];
  searches: { query: string; count: number; maxResults: number }[];
  zeroResultSearches: { query: string; count: number }[];
}

const DAILY_EVENTS = ['visit_home', 'view_item', 'rent_click', 'rental_request', 'register', 'item_created'];

export function AdminInsights() {
  const [days, setDays] = useState(30);
  const { data, loading, error, reload } = useAsync(() => get<Insights>(`/api/admin/insights?days=${days}`), [days]);

  return (
    <div>
      <h1 className="mb-4 text-2xl font-extrabold">Štatistiky spustenia</h1>
      <AdminNav />
      <p className="notice mb-4 text-sm">Anonymné denné počty bez cookies a bez identifikácie návštevníkov. Pri malých číslach ich ber orientačne (rátajú sa aj opakované návštevy).</p>
      <div className="h-scroll mb-5" role="group" aria-label="Obdobie">
        {[7, 30, 90].map((d) => (
          <button key={d} className={`chip ${days === d ? 'chip-active' : ''}`} aria-pressed={days === d} onClick={() => setDays(d)}>Posledných {d} dní</button>
        ))}
      </div>
      {loading ? <Spinner /> : error ? <ErrorState message={error.message} onRetry={reload} /> : <Content data={data!} />}
    </div>
  );
}

function Content({ data }: { data: Insights }) {
  const byDay = new Map<string, Record<string, number>>();
  for (const d of data.daily) byDay.set(d.day, { ...(byDay.get(d.day) ?? {}), [d.name]: d.count });
  const labelOf = (name: string) => data.funnel.find((f) => f.name === name)?.label ?? name;
  const count = (name: string) => data.funnel.find((f) => f.name === name)?.count ?? 0;
  const pct = (a: string, b: string) => (count(b) ? `${Math.round((count(a) / count(b)) * 100)} %` : '–');

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-3 gap-3">
        {[
          ['Návštevy', count('visit_home')],
          ['Žiadosti o prenájom', count('rental_request')],
          ['Registrácie', count('register')],
        ].map(([l, v]) => (
          <div key={l} className="card p-4">
            <div className="text-2xl font-extrabold">{v}</div>
            <div className="text-xs text-ink-3">{l}</div>
          </div>
        ))}
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold">Lievik</h2>
        <p className="text-sm text-ink-2">
          Detail → klik „Požiadať“: <strong className="text-ink">{pct('rent_click', 'view_item')}</strong> · klik → odoslaná žiadosť:{' '}
          <strong className="text-ink">{pct('rental_request', 'rent_click')}</strong> · formulár „Pridať vec“ → pridaná vec:{' '}
          <strong className="text-ink">{pct('item_created', 'add_item_open')}</strong>
        </p>
        <Table head={['Udalosť', `Počet za ${data.days} dní`]}>
          {data.funnel.map((f) => (
            <tr key={f.name}><Td>{f.label}</Td><Td><strong>{f.count}</strong></Td></tr>
          ))}
        </Table>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold">Po dňoch</h2>
        {byDay.size === 0 ? <EmptyState message="Zatiaľ žiadne dáta." /> : (
          <Table head={['Deň', ...DAILY_EVENTS.map(labelOf)]}>
            {[...byDay.entries()].map(([day, c]) => (
              <tr key={day}><Td><span className="whitespace-nowrap">{day.split('-').reverse().join('. ')}</span></Td>{DAILY_EVENTS.map((e) => <Td key={e}>{c[e] ?? 0}</Td>)}</tr>
            ))}
          </Table>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        <section className="space-y-2">
          <h2 className="text-lg font-bold">Hľadania bez výsledku</h2>
          <p className="text-sm text-ink-2">Toto ľudia chcú, ale nikto to zatiaľ neponúka – oslov ľudí, ktorí to vlastnia.</p>
          {data.zeroResultSearches.length === 0 ? <EmptyState message="Zatiaľ žiadne." /> : (
            <Table head={['Hľadaný text', 'Koľkokrát']}>
              {data.zeroResultSearches.map((s) => <tr key={s.query}><Td>{s.query}</Td><Td>{s.count}</Td></tr>)}
            </Table>
          )}
        </section>
        <section className="space-y-2">
          <h2 className="text-lg font-bold">Najčastejšie hľadania</h2>
          {data.searches.length === 0 ? <EmptyState message="Zatiaľ žiadne." /> : (
            <Table head={['Hľadaný text', 'Koľkokrát', 'Max. výsledkov']}>
              {data.searches.map((s) => <tr key={s.query}><Td>{s.query}</Td><Td>{s.count}</Td><Td>{s.maxResults}</Td></tr>)}
            </Table>
          )}
        </section>
      </div>
    </div>
  );
}
