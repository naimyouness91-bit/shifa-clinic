import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarPlus2, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import api, { getApiErrorMessage } from '../../api/axios';
import { formatDateFr, formatTimeFr } from '../../lib/format';
import { formatDisplayName } from '../../lib/roles';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { Avatar } from '../../components/ui/Avatar';
import { Tabs } from '../../components/ui/Tabs';
import { Skeleton, EmptyState } from '../../components/ui/Feedback';
import { ConfirmDialog } from '../../components/ui/Modal';
import { Tooltip } from '../../components/ui/Tooltip';
import { ReporterDialog } from '../../components/rendezvous/BookingDialog';

function AppointmentCard({ rdv, onReport, onCancelRequest, cancelling }) {
  const start = new Date(rdv.date_debut);
  const dayNumber = start.getDate();
  const monthShort = formatDateFr(rdv.date_debut).split(' ').slice(2, 3).join(' ');
  const within2h = start.getTime() - Date.now() < 2 * 60 * 60 * 1000;
  const isUpcoming = start >= new Date(new Date().setHours(0, 0, 0, 0));
  const medecinName = formatDisplayName({
    nom: rdv.medecin?.nom,
    prenom: rdv.medecin?.prenom,
    role: 'medecin',
  });
  const fullName = `${rdv.medecin?.prenom ?? ''} ${rdv.medecin?.nom ?? ''}`.trim() || rdv.medecin_nom || 'Médecin';

  return (
    <Card className="fade-up px-4 py-4 shadow-card sm:px-5">
      <div className="flex items-start gap-3.5">
        <div className="w-[68px] shrink-0 rounded-card bg-primary-soft px-2 py-2.5 text-center dark:bg-teal-900/40">
          <p className="font-display text-2xl font-semibold tabular-nums leading-7 text-primary-hover dark:text-teal-200">{dayNumber}</p>
          <p className="text-[11px] font-medium capitalize text-inksecondary">{monthShort}</p>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-display text-base font-semibold tabular-nums text-ink">
              {formatTimeFr(rdv.date_debut)} – {formatTimeFr(rdv.date_fin)}
            </p>
            <StatusBadge status={rdv.statut} />
          </div>
          <p className="mt-1 flex items-center gap-2 text-sm text-ink">
            <Avatar name={fullName} size="sm" />
            <span className="font-medium">{medecinName}</span>
            {rdv.specialite ? <span className="text-inkmuted">· {rdv.specialite}</span> : null}
          </p>
          <p className="mt-1 text-sm tabular-nums text-inkmuted">
            {formatDateFr(rdv.date_debut)}
            {rdv.motif ? ` · ${rdv.motif}` : ''}
          </p>
        </div>
      </div>

      {isUpcoming && (rdv.statut === 'en_attente' || rdv.statut === 'confirme') ? (
        <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-line pt-3.5">
          <Button variant="secondary" className="min-h-11 flex-1 sm:flex-none" onClick={() => onReport(rdv)}>
            Reporter
          </Button>
          {within2h ? (
            <>
              <Tooltip label="Annulation possible uniquement plus de 2 heures avant le rendez-vous">
                <span>
                  <Button variant="danger" className="min-h-11 flex-1 sm:flex-none" disabled>
                    Annuler
                  </Button>
                </span>
              </Tooltip>
              <p className="w-full text-xs text-inkmuted">
                Annulation possible jusqu'à 2 heures avant le début du rendez-vous.
              </p>
            </>
          ) : (
            <Button variant="danger" className="min-h-11 flex-1 sm:flex-none" onClick={() => onCancelRequest(rdv)} disabled={cancelling}>
              Annuler
            </Button>
          )}
        </div>
      ) : null}
    </Card>
  );
}

export function MyAppointmentsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [toCancel, setToCancel] = useState(null);
  const [toReport, setToReport] = useState(null);

  const tab = searchParams.get('tab') === 'passes' ? 'passes' : 'a-venir';
  const setTab = (next) => {
    const params = new URLSearchParams(searchParams);
    if (next === 'a-venir') params.delete('tab');
    else params.set('tab', next);
    setSearchParams(params, { replace: true });
  };

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['rendez-vous', 'patient-mine'],
    queryFn: async () => (await api.get('/rendez-vous', { params: { page: 1, limit: 100 } })).data.data,
  });

  const cancelMutation = useMutation({
    mutationFn: (id) => api.patch(`/rendez-vous/${id}/statut`, { statut: 'annule' }),
    onSuccess: () => {
      toast.success('Rendez-vous annulé.');
      queryClient.invalidateQueries({ queryKey: ['rendez-vous'] });
      queryClient.invalidateQueries({ queryKey: ['me', 'dossier'] });
    },
    onError: (error) => toast.error(getApiErrorMessage(error, "L'annulation a échoué.")),
  });

  const all = data?.rendez_vous ?? [];
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const upcoming = all.filter((r) => new Date(r.date_debut) >= startOfToday);
  const past = all.filter((r) => new Date(r.date_debut) < startOfToday).reverse();
  const visible = tab === 'a-venir' ? upcoming : past;

  return (
    <div className="mx-auto w-full max-w-3xl">
      <PageHeader
        title="Mes rendez-vous"
        description="Vos rendez-vous à venir et passés."
        actions={
          <Button icon={CalendarPlus2} className="min-h-11" onClick={() => navigate('/patient/rendez-vous/nouveau')}>
            Prendre rendez-vous
          </Button>
        }
      />

      <Tabs
        tabs={[
          { id: 'a-venir', label: 'À venir' },
          { id: 'passes', label: 'Passés' },
        ]}
        value={tab}
        onChange={setTab}
        className="mb-5"
      />

      {isPending ? (
        <div className="space-y-3">
          <Skeleton className="h-28 w-full" /><Skeleton className="h-28 w-full" /><Skeleton className="h-28 w-full" />
        </div>
      ) : isError ? (
        <EmptyState
          icon={TriangleAlert}
          title="Impossible de charger vos rendez-vous"
          description="Une erreur est survenue. Vérifiez votre connexion, puis réessayez."
          action={<Button variant="secondary" onClick={() => refetch()}>Réessayer</Button>}
        />
      ) : visible.length === 0 ? (
        <EmptyState
          illustrated
          title={tab === 'a-venir' ? 'Aucun rendez-vous à venir' : 'Aucun rendez-vous passé'}
          description={tab === 'a-venir' ? 'Vous n’avez pas encore de rendez-vous prévu. Prenez votre premier rendez-vous en quelques secondes.' : 'Vos rendez-vous passés apparaîtront ici.'}
          action={tab === 'a-venir' ? <Button className="min-h-11" onClick={() => navigate('/patient/rendez-vous/nouveau')}>Prendre rendez-vous</Button> : undefined}
        />
      ) : (
        <div className="space-y-3">
          {visible.map((rdv) => (
            <AppointmentCard
              key={rdv.id}
              rdv={rdv}
              onReport={setToReport}
              onCancelRequest={setToCancel}
              cancelling={cancelMutation.isPending}
            />
          ))}
        </div>
      )}

      <p className="mt-5 text-center text-sm text-inkmuted">
        Besoin d'aide pour un rendez-vous ? <Link to="/patient/profil" className="rounded font-medium text-primary underline-offset-2 hover:underline dark:text-teal-300">Voir mon profil</Link>
      </p>

      <ReporterDialog open={Boolean(toReport)} onClose={() => setToReport(null)} rendezVous={toReport} />

      <ConfirmDialog
        open={Boolean(toCancel)}
        onClose={() => setToCancel(null)}
        title="Annuler ce rendez-vous ?"
        description={
          toCancel
            ? `Le rendez-vous du ${formatDateFr(toCancel.date_debut)} à ${formatTimeFr(toCancel.date_debut)} avec ${formatDisplayName({ nom: toCancel.medecin?.nom, prenom: toCancel.medecin?.prenom, role: 'medecin' })} sera annulé.`
            : ''
        }
        confirmLabel="Oui, annuler"
        danger
        loading={cancelMutation.isPending}
        onConfirm={() => {
          if (!toCancel) return;
          cancelMutation.mutate(toCancel.id);
          setToCancel(null);
        }}
      />
    </div>
  );
}
