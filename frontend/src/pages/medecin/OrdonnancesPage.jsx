import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Download, Eye, Pill, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import api from '../../api/axios';
import { downloadOrdonnancePdf } from '../../lib/download';
import { formatDateFr, formatDateShortFr } from '../../lib/format';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card } from '../../components/ui/Card';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Drawer } from '../../components/ui/Drawer';
import { Pagination } from '../../components/ui/Pagination';
import { Skeleton, EmptyState } from '../../components/ui/Feedback';
import { ActionsMenu } from '../../components/ui/ActionsMenu';

const LIMIT = 10;

function OrdonnancePreviewDrawer({ ordonnanceId, onClose }) {
  const detailQ = useQuery({
    queryKey: ['ordonnances', ordonnanceId],
    queryFn: async () => (await api.get(`/ordonnances/${ordonnanceId}`)).data.data.ordonnance,
    enabled: Boolean(ordonnanceId),
  });
  const ordonnance = detailQ.data;

  const handlePdf = async () => {
    if (!ordonnance) return;
    try {
      await downloadOrdonnancePdf(ordonnance);
    } catch {
      toast.error("Le téléchargement du PDF a échoué.");
    }
  };

  return (
    <Drawer
      open={Boolean(ordonnanceId)}
      onClose={onClose}
      title={ordonnance ? `Ordonnance ${ordonnance.numero}` : 'Ordonnance'}
      className="max-w-xl"
    >
      {detailQ.isPending ? (
        <div className="space-y-3"><Skeleton className="h-10 w-full" /><Skeleton className="h-32 w-full" /><Skeleton className="h-24 w-full" /></div>
      ) : detailQ.isError || !ordonnance ? (
        <EmptyState icon={TriangleAlert} title="Impossible de charger l'ordonnance" description="Cette ordonnance est introuvable ou inaccessible." action={<Button variant="secondary" onClick={() => detailQ.refetch()}>Réessayer</Button>} />
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-display text-xl font-semibold tabular-nums text-ink">{ordonnance.numero}</p>
            <Button size="sm" icon={Download} onClick={handlePdf}>Télécharger le PDF</Button>
          </div>
          <p className="text-sm tabular-nums text-inksecondary">{formatDateFr(ordonnance.date_ordonnance)}</p>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-card border border-line bg-surfacemuted px-4 py-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">Médecin</p>
              <p className="mt-1 text-sm font-medium text-ink">
                Dr {ordonnance.medecin?.prenom} {ordonnance.medecin?.nom}
              </p>
              <p className="text-xs text-inkmuted">
                {ordonnance.medecin?.specialite ?? ''}
                {ordonnance.medecin?.numero_ordre ? ` · N° d'ordre ${ordonnance.medecin.numero_ordre}` : ''}
              </p>
            </div>
            <div className="rounded-card border border-line bg-surfacemuted px-4 py-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">Patient</p>
              <p className="mt-1 text-sm font-medium text-ink">
                {ordonnance.patient?.prenom} {ordonnance.patient?.nom}
              </p>
              <p className="text-xs tabular-nums text-inkmuted">
                {ordonnance.patient?.cin ? `CIN ${ordonnance.patient.cin}` : ''}
                {ordonnance.patient?.age !== null && ordonnance.patient?.age !== undefined ? ` · ${ordonnance.patient.age} ans` : ''}
              </p>
            </div>
          </div>

          <div>
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">Médicaments</p>
            <ol className="space-y-2.5">
              {(ordonnance.lignes ?? []).map((ligne, i) => (
                <li key={ligne.id ?? i} className="rounded-control border border-line px-3.5 py-2.5 text-sm leading-5 text-inksecondary">
                  <span className="font-medium text-ink">{i + 1}. {ligne.medicament}</span>
                  {[ligne.dosage, ligne.frequence, ligne.duree].filter(Boolean).length ? (
                    <span className="text-inkmuted"> — {[ligne.dosage, ligne.frequence, ligne.duree].filter(Boolean).join(' · ')}</span>
                  ) : null}
                  {ligne.instructions ? <span className="block text-xs text-inkmuted">{ligne.instructions}</span> : null}
                </li>
              ))}
            </ol>
          </div>

          {ordonnance.remarques ? (
            <div>
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">Remarques</p>
              <p className="whitespace-pre-line text-sm leading-[22px] text-ink">{ordonnance.remarques}</p>
            </div>
          ) : null}
        </div>
      )}
    </Drawer>
  );
}

export function OrdonnancesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [previewId, setPreviewId] = useState(null);
  const page = Math.max(1, Number(searchParams.get('page')) || 1);

  // List + per-row detail fetch for the médicaments count (list API omits lines).
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['ordonnances', 'medecin', page],
    queryFn: async () => {
      const list = (await api.get('/ordonnances', { params: { page, limit: LIMIT } })).data.data;
      const ordonnances = await Promise.all(
        (list.ordonnances ?? []).map(async (item) => {
          try {
            const detail = (await api.get(`/ordonnances/${item.id}`)).data.data.ordonnance;
            return { ...item, lignesCount: detail?.lignes?.length ?? 0 };
          } catch {
            return { ...item, lignesCount: null };
          }
        })
      );
      return { ...list, ordonnances };
    },
  });

  const rows = data?.ordonnances ?? [];
  const total = data?.total ?? 0;
  const totalPages = data?.totalPages ?? 1;

  const setPage = (p) => {
    const next = new URLSearchParams(searchParams);
    if (p <= 1) next.delete('page');
    else next.set('page', String(p));
    setSearchParams(next, { replace: true });
  };

  const handlePdf = async (ordonnance) => {
    try {
      const detail = (await api.get(`/ordonnances/${ordonnance.id}`)).data.data.ordonnance;
      await downloadOrdonnancePdf(detail ?? ordonnance);
    } catch {
      toast.error("Le téléchargement du PDF a échoué.");
    }
  };

  return (
    <div>
      <PageHeader
        title="Mes ordonnances"
        description="Prescriptions que vous avez rédigées, avec aperçu et téléchargement PDF."
      />

      <Card>
        <div className="hidden md:block">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="sticky top-0 bg-surfacemuted/80">
              <tr className="border-b border-line">
                <th scope="col" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-inksecondary">Numéro</th>
                <th scope="col" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-inksecondary">Date</th>
                <th scope="col" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-inksecondary">Patient</th>
                <th scope="col" className="px-4 py-3 text-right text-[11px] font-semibold uppercase tracking-[0.08em] text-inksecondary">Médicaments</th>
                <th scope="col" className="w-16 px-4 py-3 text-right text-[11px] font-semibold uppercase tracking-[0.08em] text-inksecondary">Actions</th>
              </tr>
            </thead>
            <tbody>
              {isPending ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i} className="border-b border-line last:border-0"><td colSpan={5} className="px-4 py-3"><Skeleton className="h-9 w-full" /></td></tr>
                ))
              ) : rows.map((o) => (
                <tr key={o.id} className="h-14 border-b border-line transition-colors duration-150 ease-out last:border-0 hover:bg-surfacemuted/70">
                  <td className="px-4 py-3.5">
                    <span className="inline-flex items-center gap-2 font-display font-semibold tabular-nums text-ink">
                      <Pill className="h-4 w-4 text-primary" strokeWidth={1.75} aria-hidden="true" />
                      {o.numero}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3.5 tabular-nums text-ink">{formatDateShortFr(o.date_ordonnance)}</td>
                  <td className="px-4 py-3.5">
                    <span className="inline-flex items-center gap-2.5">
                      <Avatar name={`${o.patient?.prenom ?? ''} ${o.patient?.nom ?? ''}`} size="sm" />
                      <Link to={`/patients/${o.patient?.id}`} className="rounded font-medium hover:text-primary dark:hover:text-teal-300">
                        {o.patient?.prenom} {o.patient?.nom}
                      </Link>
                    </span>
                  </td>
                  <td className="px-4 py-3.5 text-right tabular-nums text-ink">{o.lignesCount ?? '—'}</td>
                  <td className="px-4 py-3.5 text-right">
                    <ActionsMenu
                      label={`Actions pour l'ordonnance ${o.numero}`}
                      items={[
                        { label: 'Aperçu', icon: Eye, onClick: () => setPreviewId(o.id) },
                        { label: 'Télécharger le PDF', icon: Download, onClick: () => handlePdf(o) },
                      ]}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="divide-y divide-line md:hidden">
          {isPending ? (
            <div className="space-y-3 p-4"><Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" /></div>
          ) : rows.map((o) => (
            <div key={o.id} className="flex items-start gap-3 px-4 py-3.5">
              <Avatar name={`${o.patient?.prenom ?? ''} ${o.patient?.nom ?? ''}`} />
              <div className="min-w-0 flex-1 leading-tight">
                <p className="font-display text-sm font-semibold tabular-nums text-ink">{o.numero}</p>
                <p className="mt-0.5 text-xs tabular-nums text-inkmuted">
                  {formatDateShortFr(o.date_ordonnance)} · {o.patient?.prenom} {o.patient?.nom}
                  {o.lignesCount !== null && o.lignesCount !== undefined ? ` · ${o.lignesCount} médicament${o.lignesCount > 1 ? 's' : ''}` : ''}
                </p>
              </div>
              <ActionsMenu
                label={`Actions pour l'ordonnance ${o.numero}`}
                items={[
                  { label: 'Aperçu', icon: Eye, onClick: () => setPreviewId(o.id) },
                  { label: 'Télécharger le PDF', icon: Download, onClick: () => handlePdf(o) },
                ]}
              />
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-3">
          <span className="text-sm tabular-nums text-inkmuted">
            {total > 0 ? `${(page - 1) * LIMIT + 1}–${Math.min(page * LIMIT, total)} sur ${total}` : '0 ordonnance'}
          </span>
          <Pagination page={page} totalPages={totalPages} onChange={setPage} />
        </div>
      </Card>

      {!isPending && !isError && rows.length === 0 ? (
        <div className="mt-4">
          <EmptyState illustrated title="Aucune ordonnance" description="Vos ordonnances apparaîtront ici dès que vous en rédigerez une depuis une consultation." />
        </div>
      ) : null}
      {isError ? (
        <div className="mt-4">
          <EmptyState icon={TriangleAlert} title="Impossible de charger les ordonnances" description="Une erreur est survenue. Vérifiez votre connexion, puis réessayez." action={<Button variant="secondary" onClick={() => refetch()}>Réessayer</Button>} />
        </div>
      ) : null}

      <OrdonnancePreviewDrawer ordonnanceId={previewId} onClose={() => setPreviewId(null)} />
    </div>
  );
}
