import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Eye, Pill, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import api from '../../api/axios';
import { downloadOrdonnancePdf } from '../../lib/download';
import { formatDisplayName } from '../../lib/roles';
import { formatDateFr, formatDateShortFr } from '../../lib/format';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card } from '../../components/ui/Card';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Drawer } from '../../components/ui/Drawer';
import { Skeleton, EmptyState } from '../../components/ui/Feedback';

export function OrdonnancePreviewDrawer({ ordonnanceId, onClose }) {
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
        <div className="space-y-3"><Skeleton className="h-10 w-full" /><Skeleton className="h-32 w-full" /></div>
      ) : detailQ.isError || !ordonnance ? (
        <EmptyState icon={TriangleAlert} title="Impossible de charger l'ordonnance" description="Cette ordonnance est introuvable ou inaccessible." action={<Button variant="secondary" onClick={() => detailQ.refetch()}>Réessayer</Button>} />
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-display text-xl font-semibold tabular-nums text-ink">{ordonnance.numero}</p>
            <Button size="sm" icon={Download} className="min-h-11" onClick={handlePdf}>
              Télécharger le PDF
            </Button>
          </div>
          <p className="text-sm tabular-nums text-inksecondary">{formatDateFr(ordonnance.date_ordonnance)}</p>

          <div className="rounded-card border border-line bg-surfacemuted px-4 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">Médecin prescripteur</p>
            <p className="mt-1 text-sm font-medium text-ink">
              {formatDisplayName({ ...ordonnance.medecin, role: 'medecin' })}
            </p>
            <p className="text-xs text-inkmuted">
              {ordonnance.medecin?.specialite ?? ''}
              {ordonnance.medecin?.numero_ordre ? ` · N° d'ordre ${ordonnance.medecin.numero_ordre}` : ''}
            </p>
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
  const [previewId, setPreviewId] = useState(null);

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['ordonnances', 'patient-mine'],
    queryFn: async () => {
      const list = (await api.get('/ordonnances', { params: { page: 1, limit: 100 } })).data.data;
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

  const handlePdf = async (ordonnance) => {
    try {
      const detail = (await api.get(`/ordonnances/${ordonnance.id}`)).data.data.ordonnance;
      await downloadOrdonnancePdf(detail ?? ordonnance);
    } catch {
      toast.error("Le téléchargement du PDF a échoué.");
    }
  };

  return (
    <div className="mx-auto w-full max-w-4xl">
      <PageHeader
        title="Mes ordonnances"
        description="Vos prescriptions, avec aperçu des médicaments et téléchargement PDF."
      />

      {isPending ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28 w-full" />)}
        </div>
      ) : isError ? (
        <EmptyState icon={TriangleAlert} title="Impossible de charger vos ordonnances" description="Une erreur est survenue. Vérifiez votre connexion, puis réessayez." action={<Button variant="secondary" onClick={() => refetch()}>Réessayer</Button>} />
      ) : rows.length === 0 ? (
        <EmptyState illustrated title="Aucune ordonnance" description="Vos ordonnances apparaîtront ici après vos consultations." />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {rows.map((o, i) => (
            <Card key={o.id} interactive className="fade-up p-4" style={{ animationDelay: `${i * 30}ms` }}>
              <div className="flex items-start gap-3">
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent-strong">
                  <Pill className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1 leading-tight">
                  <p className="font-display text-lg font-semibold tabular-nums text-ink">{o.numero}</p>
                  <p className="text-xs tabular-nums text-inkmuted">{formatDateShortFr(o.date_ordonnance)}</p>
                </div>
              </div>
              <p className="mt-3 flex items-center gap-2 text-sm text-inksecondary">
                <Avatar name={`${o.medecin?.prenom ?? ''} ${o.medecin?.nom ?? ''}`} size="sm" />
                <span className="truncate">
                  {formatDisplayName({ ...o.medecin, role: 'medecin' })}
                  {o.medecin?.specialite ? ` · ${o.medecin.specialite}` : ''}
                </span>
              </p>
              <p className="mt-1 text-xs tabular-nums text-inkmuted">
                {o.lignesCount !== null && o.lignesCount !== undefined
                  ? `${o.lignesCount} médicament${o.lignesCount > 1 ? 's' : ''}`
                  : 'Médicaments'}
              </p>
              <div className="mt-3.5 flex gap-2 border-t border-line pt-3.5">
                <Button size="sm" variant="secondary" className="min-h-11 flex-1" icon={Eye} onClick={() => setPreviewId(o.id)}>
                  Voir
                </Button>
                <Button size="sm" className="min-h-11 flex-1" icon={Download} onClick={() => handlePdf(o)}>
                  Télécharger le PDF
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <OrdonnancePreviewDrawer ordonnanceId={previewId} onClose={() => setPreviewId(null)} />
    </div>
  );
}
