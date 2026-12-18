import { useQuery } from '@tanstack/react-query';
import { Info, TriangleAlert, Wallet } from 'lucide-react';
import api from '../../api/axios';
import { formatDateFr, formatDateShortFr, formatMoney, formatTimeFr } from '../../lib/format';
import { MODE_PAIEMENT_LABELS } from '../../validators/paiement.validator';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { StatusBadge } from '../../components/ui/Badge';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Skeleton, EmptyState } from '../../components/ui/Feedback';
import { StatCard } from '../../components/ui/StatCard';

async function fetchAllMine() {
  const first = (await api.get('/me/paiements', { params: { page: 1, limit: 100 } })).data.data;
  const rows = [...(first.paiements ?? [])];
  for (let p = 2; p <= (first.totalPages ?? 1); p++) {
    const pageData = (await api.get('/me/paiements', { params: { page: p, limit: 100 } })).data.data;
    rows.push(...(pageData.paiements ?? []));
  }
  return rows;
}

export function PaiementsPage() {
  const paiementsQ = useQuery({
    queryKey: ['me', 'paiements', 'all'],
    queryFn: fetchAllMine,
  });

  const dossierQ = useQuery({
    queryKey: ['me', 'dossier'],
    queryFn: async () => (await api.get('/me/dossier')).data.data,
  });
  const consultations = dossierQ.data?.consultations ?? [];

  // Solde per own consultation (patient endpoint authorized for own data).
  const soldesQ = useQuery({
    queryKey: ['patient', 'soldes', consultations.map((c) => c.id).join(',')],
    queryFn: async () => {
      const entries = await Promise.all(
        consultations.map(async (consultation) => {
          try {
            const solde = (await api.get(`/consultations/${consultation.id}/solde`)).data.data;
            return { consultation, solde };
          } catch {
            return null;
          }
        })
      );
      return entries.filter(Boolean);
    },
    enabled: consultations.length > 0,
  });

  const paiements = paiementsQ.data ?? [];
  const totalPaye = paiements
    .filter((p) => p.statut === 'paye' || p.statut === 'partiel')
    .reduce((acc, p) => acc + Number(p.montant || 0), 0);
  const soldes = soldesQ.data ?? [];
  const resteTotal = soldes.reduce((acc, s) => acc + Number(s.solde?.reste_a_payer || 0), 0);
  const aRegler = soldes.filter((s) => Number(s.solde?.reste_a_payer || 0) > 0);

  return (
    <div className="mx-auto w-full max-w-4xl">
      <PageHeader
        title="Mes paiements"
        description="Suivez vos paiements et les soldes restant à régler à la clinique."
      />

      <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Total payé" value={paiementsQ.data ? totalPaye : undefined} formatValue={formatMoney} icon={Wallet} loading={paiementsQ.isPending} />
        <StatCard label="Reste à payer" value={soldesQ.data ? resteTotal : undefined} formatValue={formatMoney} icon={Wallet} loading={dossierQ.isPending || soldesQ.isPending} />
        <StatCard label="Consultations à régler" value={soldesQ.data ? aRegler.length : undefined} icon={Wallet} loading={dossierQ.isPending || soldesQ.isPending} />
      </div>

      <p className="mb-5 flex items-center gap-2 rounded-control border border-line bg-surfacemuted px-4 py-2.5 text-sm text-inksecondary" role="note">
        <Info className="h-4 w-4 shrink-0 text-primary" strokeWidth={1.75} aria-hidden="true" />
        Le règlement s'effectue à l'accueil de la clinique.
      </p>

      <h2 className="mb-3 font-display text-xl font-medium text-ink">Consultations à régler</h2>
      {soldesQ.isPending || dossierQ.isPending ? (
        <div className="mb-6 space-y-3"><Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" /></div>
      ) : aRegler.length === 0 ? (
        <div className="mb-6">
          <EmptyState illustrated title="Aucun solde en attente" description="Toutes vos consultations sont soldées. Merci !" />
        </div>
      ) : (
        <div className="mb-6 space-y-2.5">
          {aRegler.map(({ consultation, solde }, i) => (
            <Card key={consultation.id} className="fade-up px-4 py-3.5" style={{ animationDelay: `${i * 30}ms` }}>
              <div className="flex flex-wrap items-center gap-3">
                <Avatar name={consultation.medecin ?? ''} size="sm" />
                <div className="min-w-0 flex-1 leading-tight">
                  <p className="truncate text-sm font-medium text-ink">{consultation.medecin ?? 'Médecin'}</p>
                  <p className="text-xs tabular-nums text-inkmuted">
                    {formatDateShortFr(consultation.date_consultation)}
                    {consultation.specialite ? ` · ${consultation.specialite}` : ''}
                  </p>
                </div>
                <div className="text-right leading-tight">
                  <p className="text-sm font-semibold tabular-nums text-warning">{formatMoney(solde.reste_a_payer)}</p>
                  <p className="text-xs tabular-nums text-inkmuted">
                    Tarif {formatMoney(solde.tarif)} · Payé {formatMoney(solde.total_paye)}
                  </p>
                </div>
                <StatusBadge kind="paiement" status={solde.statut_calcule} />
              </div>
            </Card>
          ))}
        </div>
      )}

      <h2 className="mb-3 font-display text-xl font-medium text-ink">Historique de mes paiements</h2>
      {paiementsQ.isPending ? (
        <div className="space-y-3"><Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" /></div>
      ) : paiementsQ.isError ? (
        <EmptyState icon={TriangleAlert} title="Impossible de charger vos paiements" description="Une erreur est survenue. Vérifiez votre connexion, puis réessayez." action={<Button variant="secondary" onClick={() => paiementsQ.refetch()}>Réessayer</Button>} />
      ) : paiements.length === 0 ? (
        <EmptyState illustrated title="Aucun paiement" description="Vos paiements effectués à la clinique apparaîtront ici." />
      ) : (
        <Card>
          <div className="hidden md:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="sticky top-0 bg-surfacemuted/80">
                <tr className="border-b border-line">
                  <th scope="col" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-inksecondary">Date</th>
                  <th scope="col" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-inksecondary">Consultation</th>
                  <th scope="col" className="px-4 py-3 text-right text-[11px] font-semibold uppercase tracking-[0.08em] text-inksecondary">Montant</th>
                  <th scope="col" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-inksecondary">Mode</th>
                  <th scope="col" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-inksecondary">Statut</th>
                </tr>
              </thead>
              <tbody>
                {paiements.map((p) => (
                  <tr key={p.id} className="h-14 border-b border-line transition-colors duration-150 ease-out last:border-0 hover:bg-surfacemuted/70">
                    <td className="whitespace-nowrap px-4 py-3.5 tabular-nums text-ink">
                      {p.date_paiement ? formatDateShortFr(p.date_paiement) : '—'}
                      {p.date_paiement ? <span className="block text-xs text-inkmuted">{formatTimeFr(p.date_paiement)}</span> : null}
                    </td>
                    <td className="px-4 py-3.5">
                      <span className="block text-ink">{p.medecin_nom ?? 'Médecin'}{p.specialite ? ` · ${p.specialite}` : ''}</span>
                      <span className="block text-xs tabular-nums text-inkmuted">{p.consultation_date ? formatDateFr(p.consultation_date) : ''}</span>
                    </td>
                    <td className="px-4 py-3.5 text-right font-medium tabular-nums text-ink">{formatMoney(p.montant)}</td>
                    <td className="px-4 py-3.5 text-inksecondary">{MODE_PAIEMENT_LABELS[p.mode_paiement] ?? p.mode_paiement}</td>
                    <td className="px-4 py-3.5"><StatusBadge kind="paiement" status={p.statut} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="divide-y divide-line md:hidden">
            {paiements.map((p) => (
              <div key={p.id} className="flex items-start gap-3 px-4 py-3.5">
                <div className="min-w-0 flex-1 leading-tight">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
                    {formatMoney(p.montant)}
                    <StatusBadge kind="paiement" status={p.statut} />
                  </p>
                  <p className="mt-0.5 text-xs tabular-nums text-inkmuted">
                    {p.date_paiement ? `${formatDateShortFr(p.date_paiement)} · ` : ''}
                    {MODE_PAIEMENT_LABELS[p.mode_paiement] ?? p.mode_paiement}
                  </p>
                  <p className="truncate text-xs text-inksecondary">
                    {p.medecin_nom ?? 'Médecin'}{p.consultation_date ? ` · ${formatDateShortFr(p.consultation_date)}` : ''}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
