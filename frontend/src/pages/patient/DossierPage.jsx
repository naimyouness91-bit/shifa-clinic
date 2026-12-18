import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Pill, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import api from '../../api/axios';
import { computeAge, formatDateFr, formatDateShortFr, formatPhone, formatTimeFr } from '../../lib/format';
import { downloadOrdonnancePdf } from '../../lib/download';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Skeleton, EmptyState } from '../../components/ui/Feedback';
import { ImcChip } from '../../components/medecin/ConsultationFormFields';

function hasAllergies(value) {
  return Boolean(value && !/aucune/i.test(value));
}

export function DossierPage() {
  const dossierQ = useQuery({
    queryKey: ['me', 'dossier'],
    queryFn: async () => (await api.get('/me/dossier')).data.data,
  });
  const ordonnancesQ = useQuery({
    queryKey: ['ordonnances', 'patient-mine'],
    queryFn: async () => (await api.get('/ordonnances', { params: { page: 1, limit: 100 } })).data.data,
  });

  const patient = dossierQ.data?.patient;
  const consultations = dossierQ.data?.consultations ?? [];

  // Deep link from /accueil (#consultation-ID): scroll once data is rendered.
  useEffect(() => {
    const hash = window.location.hash;
    if (!hash.startsWith('#consultation-')) return;
    const target = document.getElementById(hash.slice(1));
    if (target) target.scrollIntoView({ block: 'start' });
  }, [consultations.length]);
  const ordonnanceByConsultation = new Map(
    (ordonnancesQ.data?.ordonnances ?? []).map((o) => [o.consultation_id, o])
  );

  const handlePdf = async (ordonnance) => {
    try {
      const detail = (await api.get(`/ordonnances/${ordonnance.id}`)).data.data.ordonnance;
      await downloadOrdonnancePdf(detail ?? ordonnance);
    } catch {
      toast.error("Le téléchargement du PDF a échoué.");
    }
  };

  if (dossierQ.isPending) {
    return (
      <div className="mx-auto w-full max-w-3xl space-y-4">
        <Skeleton className="h-36 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (dossierQ.isError || !patient) {
    return (
      <EmptyState
        icon={TriangleAlert}
        title="Impossible de charger votre dossier"
        description="Une erreur est survenue. Vérifiez votre connexion, puis réessayez."
        action={<Button variant="secondary" onClick={() => dossierQ.refetch()}>Réessayer</Button>}
      />
    );
  }

  const age = computeAge(patient.date_naissance);
  const fullName = `${patient.prenom} ${patient.nom}`;

  return (
    <div className="mx-auto w-full max-w-3xl">
      <PageHeader title="Mon dossier" description="Vos informations personnelles et l'historique de vos consultations." />

      <Card className="mb-5">
        <CardContent className="pt-5">
          <div className="flex flex-wrap items-center gap-4">
            <Avatar name={fullName} size="lg" />
            <div className="min-w-0 flex-1 leading-tight">
              <h2 className="font-display text-[26px] font-medium leading-8 text-ink">{fullName}</h2>
              <p className="mt-0.5 text-sm tabular-nums text-inksecondary">
                {age !== null ? `${age} ans · ` : ''}
                {patient.cin ? `CIN ${patient.cin}` : 'Sans CIN'}
              </p>
            </div>
            {patient.groupe_sanguin ? <Badge variant="slate">{patient.groupe_sanguin}</Badge> : null}
          </div>

          {hasAllergies(patient.allergies) ? (
            <div role="alert" className="mt-4 rounded-card border border-warning/40 bg-warning-soft px-4 py-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-warning">Allergies</p>
              <p className="mt-0.5 text-sm font-medium leading-5 text-ink">{patient.allergies}</p>
            </div>
          ) : null}

          <dl className="mt-4 grid gap-x-6 gap-y-2.5 text-sm sm:grid-cols-2">
            <div className="flex justify-between gap-3"><dt className="text-inkmuted">Téléphone</dt><dd className="tabular-nums text-ink">{formatPhone(patient.telephone)}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-inkmuted">Mutuelle</dt><dd className="text-ink">{patient.mutuelle ?? '—'}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-inkmuted">Date de naissance</dt><dd className="tabular-nums text-ink">{patient.date_naissance ? formatDateFr(patient.date_naissance) : '—'}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-inkmuted">Groupe sanguin</dt><dd className="tabular-nums text-ink">{patient.groupe_sanguin ?? '—'}</dd></div>
          </dl>

          {patient.antecedents ? (
            <div className="mt-4 border-t border-line pt-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">Antécédents</p>
              <p className="mt-1 whitespace-pre-line text-sm leading-[22px] text-ink">{patient.antecedents}</p>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <h2 className="mb-3 font-display text-xl font-medium text-ink">Historique de mes consultations</h2>
      {consultations.length === 0 ? (
        <EmptyState illustrated title="Aucune consultation" description="Vos consultations apparaîtront ici après votre premier rendez-vous terminé." />
      ) : (
        <ol className="relative space-y-4">
          {consultations.map((consultation, i) => {
            const ordonnance = ordonnanceByConsultation.get(consultation.id);
            return (
              <li key={consultation.id} id={`consultation-${consultation.id}`} className="fade-up relative flex scroll-mt-24 gap-3.5" style={{ animationDelay: `${i * 30}ms` }}>
                <div className="flex flex-col items-center">
                  <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-primary ring-4 ring-primary-soft dark:ring-teal-900/40" aria-hidden="true" />
                  <span className="mt-1 w-px flex-1 bg-line" aria-hidden="true" />
                </div>
                <Card interactive className="min-w-0 flex-1 px-4 py-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm text-ink">
                      <span className="font-medium">{consultation.medecin ?? 'Médecin'}</span>
                      {consultation.specialite ? <span className="text-inkmuted"> · {consultation.specialite}</span> : null}
                    </p>
                    <p className="text-xs tabular-nums text-inkmuted">
                      {formatDateShortFr(consultation.date_consultation)} · {formatTimeFr(consultation.date_consultation)}
                    </p>
                  </div>
                  {consultation.diagnostic ? (
                    <p className="mt-1.5 text-sm leading-[22px] text-ink">{consultation.diagnostic}</p>
                  ) : null}
                  {consultation.traitement ? (
                    <p className="mt-0.5 text-sm leading-[22px] text-inksecondary">{consultation.traitement}</p>
                  ) : null}
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    {consultation.tension ? <Badge variant="slate">Tension {consultation.tension}</Badge> : null}
                    {consultation.poids_kg !== null && consultation.poids_kg !== undefined ? (
                      <Badge variant="slate"><span className="tabular-nums">{consultation.poids_kg} kg</span></Badge>
                    ) : null}
                    {consultation.taille_cm !== null && consultation.taille_cm !== undefined ? (
                      <Badge variant="slate"><span className="tabular-nums">{consultation.taille_cm} cm</span></Badge>
                    ) : null}
                    {consultation.temperature !== null && consultation.temperature !== undefined ? (
                      <Badge variant="slate"><span className="tabular-nums">{consultation.temperature} °C</span></Badge>
                    ) : null}
                    <ImcChip poidsKg={consultation.poids_kg} tailleCm={consultation.taille_cm} />
                  </div>
                  {ordonnance ? (
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
                      <Badge variant="teal">
                        <Pill className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                        Ordonnance {ordonnance.numero}
                      </Badge>
                      <Button size="sm" variant="secondary" icon={Download} className="min-h-11" onClick={() => handlePdf(ordonnance)}>
                        Télécharger le PDF
                      </Button>
                    </div>
                  ) : null}
                </Card>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
