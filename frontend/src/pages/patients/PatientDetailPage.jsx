import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarPlus2, ChevronLeft, Download, Pill, ShieldCheck, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import api, { getApiErrorMessage } from '../../api/axios';
import { useAuth } from '../../context/AuthContext';
import { computeAge, formatDateFr, formatDateShortFr, formatPhone, formatTimeFr } from '../../lib/format';
import { patientFormSchema, toPatientPayload } from '../../validators/patient.validator';
import { PatientFormFields, MedicalHiddenNote, IDENTITY_FIELDS, MEDICAL_FIELDS } from '../../components/patients/PatientFormFields';
import { BookingDialog } from '../../components/rendezvous/BookingDialog';
import { Card, CardContent } from '../../components/ui/Card';
import { Badge, StatusBadge } from '../../components/ui/Badge';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Tabs } from '../../components/ui/Tabs';
import { Skeleton, EmptyState } from '../../components/ui/Feedback';

export function PatientDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [bookingOpen, setBookingOpen] = useState(false);

  const tab = searchParams.get('tab') ?? 'informations';
  const setTab = (next) => {
    const params = new URLSearchParams(searchParams);
    if (next === 'informations') params.delete('tab');
    else params.set('tab', next);
    setSearchParams(params, { replace: true });
  };

  const role = user?.role;
  const canWrite = role === 'admin' || role === 'secretaire';
  const isMedecin = role === 'medecin';
  const isSecretaire = role === 'secretaire';

  const disabledFields = useMemo(() => {
    if (role === 'admin') return [];
    if (isMedecin) return IDENTITY_FIELDS;
    return MEDICAL_FIELDS; // secretaire
  }, [role, isMedecin]);

  const detailQ = useQuery({
    queryKey: ['patients', id],
    queryFn: async () => (await api.get(`/patients/${id}`)).data.data,
  });
  const patient = detailQ.data?.patient;

  const rdvQ = useQuery({
    queryKey: ['rendez-vous', 'patient', id],
    queryFn: async () => (await api.get('/rendez-vous', { params: { patient_id: id, page: 1, limit: 100 } })).data.data,
    enabled: Boolean(patient),
  });

  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(patientFormSchema), mode: 'onBlur' });

  useEffect(() => {
    if (!patient) return;
    reset({
      nom: patient.nom ?? '',
      prenom: patient.prenom ?? '',
      telephone: patient.telephone ?? '',
      cin: patient.cin ?? '',
      date_naissance: patient.date_naissance ?? '',
      sexe: patient.sexe ?? '',
      adresse: patient.adresse ?? '',
      groupe_sanguin: patient.groupe_sanguin ?? '',
      allergies: patient.allergies ?? '',
      antecedents: patient.antecedents ?? '',
      mutuelle: patient.mutuelle ?? '',
    });
  }, [patient, reset]);

  const updateMutation = useMutation({
    mutationFn: async (values) => {
      // Only send fields this role may actually change (backend also strips).
      const payload = toPatientPayload(values);
      for (const key of Object.keys(payload)) {
        if (disabledFields.includes(key)) delete payload[key];
      }
      return (await api.put(`/patients/${id}`, payload)).data.data;
    },
    onSuccess: () => {
      toast.success('Patient mis à jour avec succès.');
      queryClient.invalidateQueries({ queryKey: ['patients', id] });
      queryClient.invalidateQueries({ queryKey: ['patients'] });
    },
    onError: (error) => {
      if (error?.response?.status === 409) {
        setError('cin', { type: 'manual', message: getApiErrorMessage(error, 'Un patient avec ce CIN existe déjà.') });
      }
    },
  });

  const downloadPdf = async (ordonnance) => {
    try {
      const res = await api.get(`/ordonnances/${ordonnance.id}/pdf`, { responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `${ordonnance.numero}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Le téléchargement du PDF a échoué.");
    }
  };

  const allRdvs = rdvQ.data?.rendez_vous ?? [];
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const upcomingRdvs = allRdvs
    .filter((r) => new Date(r.date_debut) >= startOfToday)
    .sort((a, b) => a.date_debut.localeCompare(b.date_debut));
  const pastRdvs = allRdvs
    .filter((r) => new Date(r.date_debut) < startOfToday)
    .sort((a, b) => b.date_debut.localeCompare(a.date_debut));

  const wizardPatient = patient
    ? { id: patient.id, nom: patient.nom, prenom: patient.prenom, cin: patient.cin, telephone: patient.telephone }
    : null;

  return (
    <div>
      <Link
        to="/patients"
        className="mb-4 inline-flex items-center gap-1 rounded-control text-sm font-medium text-inksecondary transition-colors duration-150 ease-out hover:text-ink"
      >
        <ChevronLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        Retour aux patients
      </Link>

      {detailQ.isPending ? (
        <div className="space-y-4">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : detailQ.isError || !patient ? (
        <EmptyState
          icon={TriangleAlert}
          title="Patient introuvable"
          description={getApiErrorMessage(detailQ.error, "Ce patient n'existe pas ou n'est plus accessible.")}
          action={
            <Button variant="secondary" onClick={() => detailQ.refetch()} loading={detailQ.isFetching}>
              Réessayer
            </Button>
          }
        />
      ) : (
        <>
          {/* Header */}
          <Card className="mb-5">
            <div className="flex flex-wrap items-center gap-4 p-5">
              <Avatar name={`${patient.prenom} ${patient.nom}`} size="lg" />
              <div className="min-w-0 flex-1">
                <h1 className="font-display text-[26px] font-medium leading-8 text-ink">
                  {patient.prenom} {patient.nom}
                </h1>
                <p className="mt-0.5 text-sm tabular-nums text-inksecondary">
                  {computeAge(patient.date_naissance) !== null ? `${computeAge(patient.date_naissance)} ans · ` : ''}
                  {patient.cin ? `CIN ${patient.cin} · ` : 'Sans CIN · '}
                  {formatPhone(patient.telephone)}
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {patient.groupe_sanguin ? <Badge variant="slate">{patient.groupe_sanguin}</Badge> : null}
                  {patient.mutuelle ? <Badge variant="sky">{patient.mutuelle}</Badge> : null}
                  {patient.has_account ? <Badge variant="teal">Compte actif</Badge> : <Badge variant="slate">Sans compte</Badge>}
                </div>
              </div>
              {canWrite ? (
                <Button icon={CalendarPlus2} onClick={() => setBookingOpen(true)}>
                  Prendre rendez-vous
                </Button>
              ) : null}
            </div>
          </Card>

          <Card>
            <div className="border-b border-line px-5 pt-3">
              <Tabs
                tabs={[
                  { id: 'informations', label: 'Informations' },
                  { id: 'historique', label: 'Historique' },
                  { id: 'rendez-vous', label: 'Rendez-vous' },
                ]}
                value={tab}
                onChange={setTab}
              />
            </div>
            <CardContent>
              {tab === 'informations' ? (
                <form onSubmit={handleSubmit((v) => updateMutation.mutate(v))} noValidate>
                  {isSecretaire ? (
                    <div className="mb-4"><MedicalHiddenNote /></div>
                  ) : null}
                  <PatientFormFields register={register} errors={errors} disabledFields={disabledFields} />
                  <div className="mt-6 flex justify-end border-t border-line pt-4">
                    <Button type="submit" loading={isSubmitting || updateMutation.isPending}>
                      Enregistrer les modifications
                    </Button>
                  </div>
                </form>
              ) : null}

              {tab === 'historique' ? (
                <div>
                  {isSecretaire ? (
                    <div className="mb-4">
                      <p className="flex items-center gap-2 rounded-control border border-line bg-surfacemuted px-3.5 py-2.5 text-sm text-inksecondary">
                        <ShieldCheck className="h-4 w-4 shrink-0 text-primary" strokeWidth={1.75} aria-hidden="true" />
                        Informations médicales réservées aux médecins.
                      </p>
                    </div>
                  ) : null}
                  {(detailQ.data?.consultations ?? []).length === 0 ? (
                    <EmptyState illustrated title="Aucune consultation" description="L'historique des consultations de ce patient apparaîtra ici." />
                  ) : (
                    <ol className="relative space-y-4">
                      {(detailQ.data?.consultations ?? []).map((consultation, i) => (
                        <li key={consultation.id} className="fade-up relative flex gap-4" style={{ animationDelay: `${i * 30}ms` }}>
                          <div className="flex w-24 shrink-0 flex-col pt-0.5 text-right">
                            <span className="text-sm font-medium tabular-nums text-ink">{formatDateShortFr(consultation.date_consultation)}</span>
                            <span className="text-xs tabular-nums text-inkmuted">{formatTimeFr(consultation.date_consultation)}</span>
                          </div>
                          <div className="flex flex-col items-center">
                            <span className="mt-1.5 h-2.5 w-2.5 rounded-full bg-primary ring-4 ring-primary-soft dark:ring-teal-900/40" aria-hidden="true" />
                            <span className="mt-1 w-px flex-1 bg-line" aria-hidden="true" />
                          </div>
                          <Card interactive className="min-w-0 flex-1 px-4 py-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="text-sm font-medium text-ink">
                                {consultation.medecin_nom ?? consultation.medecin ?? 'Médecin'}
                                {consultation.specialite ? <span className="font-normal text-inkmuted"> · {consultation.specialite}</span> : null}
                              </p>
                              <span className="text-xs tabular-nums text-inkmuted">{formatDateFr(consultation.date_consultation)}</span>
                            </div>
                            {consultation.diagnostic ? (
                              <p className="mt-1 text-sm leading-5 text-inksecondary">{consultation.diagnostic}</p>
                            ) : null}
                            {consultation.symptomes ? (
                              <p className="mt-0.5 line-clamp-2 text-sm leading-5 text-inkmuted">{consultation.symptomes}</p>
                            ) : null}
                            {consultation.ordonnance ? (
                              <div className="mt-2 flex flex-wrap items-center gap-2">
                                <Badge variant="teal">
                                  <Pill className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                                  Ordonnance {consultation.ordonnance.numero}
                                </Badge>
                                <Button size="sm" variant="secondary" icon={Download} onClick={() => downloadPdf(consultation.ordonnance)}>
                                  PDF
                                </Button>
                              </div>
                            ) : consultation.has_ordonnance ? (
                              <span className="mt-2 inline-block"><Badge variant="teal">Ordonnance</Badge></span>
                            ) : null}
                          </Card>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              ) : null}

              {tab === 'rendez-vous' ? (
                <div className="space-y-6">
                  <div>
                    <h3 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">À venir</h3>
                    {rdvQ.isPending ? (
                      <div className="space-y-2"><Skeleton className="h-14 w-full" /><Skeleton className="h-14 w-full" /></div>
                    ) : upcomingRdvs.length === 0 ? (
                      <EmptyState illustrated title="Aucun rendez-vous à venir" description="Aucun rendez-vous n'est prévu pour ce patient." />
                    ) : (
                      <ul className="space-y-2">
                        {upcomingRdvs.map((rdv, i) => (
                          <li key={rdv.id} className="fade-up flex flex-wrap items-center gap-3 rounded-card border border-line bg-surface px-4 py-3 shadow-card" style={{ animationDelay: `${i * 30}ms` }}>
                            <div className="w-36 shrink-0 leading-tight">
                              <p className="text-sm font-medium tabular-nums text-ink">{formatDateShortFr(rdv.date_debut)}</p>
                              <p className="text-xs tabular-nums text-inkmuted">{formatTimeFr(rdv.date_debut)} – {formatTimeFr(rdv.date_fin)}</p>
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-medium text-ink">{rdv.medecin_nom}</p>
                              <p className="truncate text-xs text-inkmuted">{rdv.specialite ?? ''}{rdv.motif ? ` · ${rdv.motif}` : ''}</p>
                            </div>
                            <StatusBadge status={rdv.statut} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div>
                    <h3 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">Passés</h3>
                    {rdvQ.isPending ? (
                      <Skeleton className="h-14 w-full" />
                    ) : pastRdvs.length === 0 ? (
                      <p className="text-sm text-inkmuted">Aucun rendez-vous passé.</p>
                    ) : (
                      <ul className="space-y-2">
                        {pastRdvs.map((rdv, i) => (
                          <li key={rdv.id} className="fade-up flex flex-wrap items-center gap-3 rounded-card border border-line bg-surface px-4 py-3" style={{ animationDelay: `${i * 30}ms` }}>
                            <div className="w-36 shrink-0 leading-tight">
                              <p className="text-sm font-medium tabular-nums text-ink">{formatDateShortFr(rdv.date_debut)}</p>
                              <p className="text-xs tabular-nums text-inkmuted">{formatTimeFr(rdv.date_debut)} – {formatTimeFr(rdv.date_fin)}</p>
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-medium text-ink">{rdv.medecin_nom}</p>
                              <p className="truncate text-xs text-inkmuted">{rdv.specialite ?? ''}{rdv.motif ? ` · ${rdv.motif}` : ''}</p>
                            </div>
                            <StatusBadge status={rdv.statut} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <BookingDialog open={bookingOpen} onClose={() => setBookingOpen(false)} initialPatient={wizardPatient} />
        </>
      )}
    </div>
  );
}
