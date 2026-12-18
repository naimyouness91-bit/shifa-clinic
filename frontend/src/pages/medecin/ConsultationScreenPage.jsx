import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { CalendarX2, CheckCircle2, ChevronLeft, Download, FileWarning, History, RotateCcw, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import api, { getApiErrorMessage } from '../../api/axios';
import { useAuth } from '../../context/AuthContext';
import { cn } from '../../lib/utils';
import { computeAge, formatDateFr, formatDateShortFr, formatPhone, formatTimeFr } from '../../lib/format';
import { consultationFormSchema } from '../../validators/consultation.validator';
import { downloadOrdonnancePdf } from '../../lib/download';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Skeleton, EmptyState } from '../../components/ui/Feedback';
import { ConsultationFormFields } from '../../components/medecin/ConsultationFormFields';
import { OrdonnanceBuilder, emptyLigne } from '../../components/medecin/OrdonnanceBuilder';

const FALLBACK_FORM_VALUES = {
  symptomes: '', diagnostic: '', traitement: '', tension: '',
  poids_kg: '', taille_cm: '', temperature: '', notes: '',
  ordonnanceToggle: false, remarques: '',
  lignes: [emptyLigne()],
};

function draftKey(rdvId) {
  return `shifa:draft:consultation:${rdvId}`;
}

function cleanText(value) {
  const trimmed = String(value ?? '').trim();
  return trimmed ? trimmed : undefined;
}

export function ConsultationScreenPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const rdvId = searchParams.get('rdv');

  const [formError, setFormError] = useState('');
  const [partial, setPartial] = useState(null); // { consultation, ordPayload, message }
  const [result, setResult] = useState(null); // { consultation, ordonnance }
  const [submitting, setSubmitting] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [draftNotice, setDraftNotice] = useState(false);
  const restoredRef = useRef(false);
  const readyRef = useRef(false);
  const saveTimerRef = useRef(null);

  const {
    register,
    handleSubmit,
    control,
    watch,
    setValue,
    reset,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(consultationFormSchema),
    mode: 'onBlur',
    defaultValues: FALLBACK_FORM_VALUES,
  });

  const ordonnanceToggle = watch('ordonnanceToggle');

  // --- Guard data -----------------------------------------------------------
  const rdvQ = useQuery({
    queryKey: ['rendez-vous', rdvId],
    queryFn: async () => (await api.get(`/rendez-vous/${rdvId}`)).data.data.rendez_vous,
    enabled: Boolean(rdvId),
  });
  const rdv = rdvQ.data;

  const patientQ = useQuery({
    queryKey: ['patients', rdv?.patient_id],
    queryFn: async () => (await api.get(`/patients/${rdv.patient_id}`)).data.data,
    enabled: Boolean(rdv?.patient_id),
  });
  const patient = patientQ.data?.patient;
  const existingConsultation = (patientQ.data?.consultations ?? []).find(
    (c) => String(c.rendez_vous_id) === String(rdvId)
  );

  const guardLoading = Boolean(rdvId) && (rdvQ.isPending || (rdv && patientQ.isPending));

  let guardProblem = null;
  if (rdvId && !rdvQ.isPending && rdvQ.isError) {
    guardProblem = {
      title: 'Rendez-vous inaccessible',
      text: getApiErrorMessage(rdvQ.error, "Ce rendez-vous n'existe pas ou ne vous concerne pas."),
    };
  } else if (rdv && existingConsultation) {
    guardProblem = {
      title: 'Consultation déjà créée',
      text: 'Une consultation a déjà été enregistrée pour ce rendez-vous. Vous pouvez la retrouver dans vos consultations.',
    };
  } else if (rdv && rdv.statut !== 'confirme') {
    const labels = {
      en_attente: 'confirmer',
      termine: 'terminer',
      annule: 'annuler',
      absent: 'marquer absent',
    };
    guardProblem = {
      title: 'Rendez-vous non confirmé',
      text: `Seul un rendez-vous au statut « confirmé » peut ouvrir une consultation. Ce rendez-vous est actuellement « ${rdv.statut} »${labels[rdv.statut] ? ` : pensez à le ${labels[rdv.statut]} depuis votre agenda.` : '.'}`,
    };
  }

  // --- Draft restore + autosave --------------------------------------------
  useEffect(() => {
    if (!rdvId || guardLoading || guardProblem || restoredRef.current) return;
    restoredRef.current = true;
    try {
      const raw = localStorage.getItem(draftKey(rdvId));
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.values) {
          reset({ ...FALLBACK_FORM_VALUES, ...parsed.values, lignes: parsed.values.lignes?.length ? parsed.values.lignes : [emptyLigne()] });
          setDraftNotice(true);
        }
      }
    } catch {
      // corrupted draft: ignore
    }
    readyRef.current = true;
  }, [rdvId, guardLoading, guardProblem, reset]);

  useEffect(() => {
    const subscription = watch((values) => {
      if (!readyRef.current || !rdvId) return;
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        try {
          localStorage.setItem(draftKey(rdvId), JSON.stringify({ savedAt: new Date().toISOString(), values }));
        } catch {
          // storage full/unavailable: silently skip autosave
        }
      }, 500);
    });
    return () => {
      subscription.unsubscribe();
      clearTimeout(saveTimerRef.current);
    };
  }, [watch, rdvId]);

  const clearDraft = () => {
    try { localStorage.removeItem(draftKey(rdvId)); } catch { /* ignore */ }
    setDraftNotice(false);
  };

  const discardDraft = () => {
    clearDraft();
    reset(FALLBACK_FORM_VALUES);
    toast.info('Brouillon effacé.');
  };

  // --- Submit flow -----------------------------------------------------------
  const buildConsultationPayload = (values) => ({
    rendez_vous_id: Number(rdvId),
    symptomes: cleanText(values.symptomes),
    diagnostic: cleanText(values.diagnostic),
    traitement: cleanText(values.traitement),
    tension: cleanText(values.tension),
    poids_kg: values.poids_kg,
    taille_cm: values.taille_cm,
    temperature: values.temperature,
    notes: cleanText(values.notes),
  });

  const buildOrdonnancePayload = (values) => ({
    remarques: cleanText(values.remarques),
    lignes: (values.lignes ?? []).map((l) => ({
      medicament: l.medicament,
      dosage: cleanText(l.dosage),
      frequence: cleanText(l.frequence),
      duree: cleanText(l.duree),
      instructions: cleanText(l.instructions),
    })),
  });

  const finishWithOrdonnance = async (consultation, ordPayload) => {
    const res = await api.post(`/consultations/${consultation.id}/ordonnance`, ordPayload);
    clearDraft();
    setResult({ consultation, ordonnance: res.data.data.ordonnance });
  };

  const onSubmit = async (values) => {
    setFormError('');
    setSubmitting(true);
    let consultation;
    try {
      const res = await api.post('/consultations', buildConsultationPayload(values));
      consultation = res.data.data.consultation;
    } catch (error) {
      setSubmitting(false);
      if (error?.response?.status === 409) {
        setFormError("Une consultation existe déjà pour ce rendez-vous.");
        toast.error("Une consultation existe déjà pour ce rendez-vous.");
      } else {
        setFormError(getApiErrorMessage(error, "L'enregistrement de la consultation a échoué."));
      }
      return;
    }

    if (values.ordonnanceToggle) {
      const ordPayload = buildOrdonnancePayload(values);
      try {
        await finishWithOrdonnance(consultation, ordPayload);
        toast.success('Consultation et ordonnance enregistrées.');
      } catch (error) {
        setPartial({
          consultation,
          ordPayload,
          message: getApiErrorMessage(error, "L'ordonnance n'a pas pu être créée."),
        });
      }
    } else {
      clearDraft();
      setResult({ consultation, ordonnance: null });
      toast.success('Consultation enregistrée avec succès.');
    }
    setSubmitting(false);
  };

  const retryOrdonnance = async () => {
    if (!partial) return;
    setRetrying(true);
    try {
      await finishWithOrdonnance(partial.consultation, partial.ordPayload);
      setPartial(null);
      toast.success('Ordonnance créée avec succès.');
    } catch (error) {
      setPartial((p) => ({ ...p, message: getApiErrorMessage(error, "L'ordonnance n'a pas pu être créée.") }));
      toast.error(getApiErrorMessage(error, "L'ordonnance n'a pas pu être créée."));
    } finally {
      setRetrying(false);
    }
  };

  const handlePdfDownload = async () => {
    if (!result?.ordonnance) return;
    try {
      await downloadOrdonnancePdf(result.ordonnance);
    } catch {
      toast.error("Le téléchargement du PDF a échoué.");
    }
  };

  // --- Renders ---------------------------------------------------------------
  if (!rdvId) {
    return (
      <div>
        <PageHeader title="Nouvelle consultation" description="Écran de consultation" />
        <EmptyState
          icon={CalendarX2}
          illustrated
          title="Aucun rendez-vous sélectionné"
          description="Ouvrez la consultation depuis un rendez-vous confirmé de votre agenda."
          action={<Button onClick={() => navigate('/medecin/agenda')}>Aller à mon agenda</Button>}
        />
      </div>
    );
  }

  if (guardLoading) {
    return (
      <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
        <Skeleton className="h-80 w-full" />
        <div className="space-y-4"><Skeleton className="h-40 w-full" /><Skeleton className="h-64 w-full" /></div>
      </div>
    );
  }

  if (guardProblem) {
    return (
      <div>
        <PageHeader title="Nouvelle consultation" description="Écran de consultation" />
        <EmptyState
          icon={CalendarX2}
          illustrated
          title={guardProblem.title}
          description={guardProblem.text}
          action={
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => navigate('/medecin/consultations')}>Mes consultations</Button>
              <Button onClick={() => navigate('/medecin/agenda')}>Retour à l'agenda</Button>
            </div>
          }
        />
      </div>
    );
  }

  const age = patient ? computeAge(patient.date_naissance) : null;
  const lastConsultations = (patientQ.data?.consultations ?? []).slice(0, 3);

  return (
    <div>
      <Link
        to="/medecin/agenda"
        className="mb-4 inline-flex items-center gap-1 rounded-control text-sm font-medium text-inksecondary transition-colors duration-150 ease-out hover:text-ink"
      >
        <ChevronLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        Retour à l'agenda
      </Link>

      <div className="grid items-start gap-6 lg:grid-cols-[340px_1fr]">
        {/* Patient context (sticky on desktop) */}
        <aside className="lg:sticky lg:top-6">
          {patientQ.isPending ? (
            <Skeleton className="h-80 w-full" />
          ) : (
            <Card>
              <CardContent className="pt-5">
                <div className="flex items-center gap-3.5">
                  <Avatar name={`${patient.prenom} ${patient.nom}`} size="lg" />
                  <div className="min-w-0 leading-tight">
                    <p className="font-display text-xl font-semibold text-ink">{patient.prenom} {patient.nom}</p>
                    <p className="text-sm tabular-nums text-inksecondary">
                      {age !== null ? `${age} ans` : 'Âge inconnu'}
                      {patient.date_naissance ? ` · né(e) le ${formatDateShortFr(patient.date_naissance)}` : ''}
                    </p>
                  </div>
                </div>

                {patient.allergies ? (
                  <div role="alert" className="mt-4 rounded-card border border-warning/40 bg-warning-soft px-3.5 py-3">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-warning">Allergies</p>
                    <p className="mt-1 text-sm font-medium leading-5 text-ink">{patient.allergies}</p>
                  </div>
                ) : (
                  <p className="mt-4 text-sm text-inkmuted">Aucune allergie connue.</p>
                )}

                <dl className="mt-4 space-y-2.5 text-sm leading-5">
                  <div className="flex justify-between gap-3">
                    <dt className="text-inkmuted">Groupe sanguin</dt>
                    <dd className="font-medium tabular-nums text-ink">{patient.groupe_sanguin ?? '—'}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-inkmuted">Téléphone</dt>
                    <dd className="tabular-nums text-ink">{formatPhone(patient.telephone)}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-inkmuted">Mutuelle</dt>
                    <dd className="text-ink">{patient.mutuelle ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-inkmuted">Antécédents</dt>
                    <dd className="mt-0.5 text-ink">{patient.antecedents ?? '—'}</dd>
                  </div>
                </dl>

                <div className="mt-5 border-t border-line pt-4">
                  <p className="mb-2.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">
                    <History className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    Consultations récentes
                  </p>
                  {lastConsultations.length === 0 ? (
                    <p className="text-sm text-inkmuted">Aucune consultation précédente.</p>
                  ) : (
                    <ul className="space-y-2.5">
                      {lastConsultations.map((c) => (
                        <li key={c.id} className="leading-tight">
                          <p className="text-sm font-medium tabular-nums text-ink">{formatDateShortFr(c.date_consultation)}</p>
                          <p className="line-clamp-1 text-xs text-inkmuted">{c.diagnostic ?? 'Consultation'}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {rdv ? (
                  <p className="mt-5 border-t border-line pt-3.5 text-xs tabular-nums text-inkmuted">
                    Rendez-vous : {formatDateFr(rdv.date_debut)} à {formatTimeFr(rdv.date_debut)} · {rdv.motif ?? 'Sans motif'}
                  </p>
                ) : null}
              </CardContent>
            </Card>
          )}
        </aside>

        {/* Right column: form / partial / success */}
        <div className="min-w-0">
          {result ? (
            <Card className="fade-up px-6 py-10 text-center">
              <span className="mx-auto mb-4 inline-flex h-14 w-14 items-center justify-center rounded-full bg-primary-soft text-primary dark:bg-teal-900/40 dark:text-teal-300">
                <CheckCircle2 className="h-7 w-7" strokeWidth={1.75} aria-hidden="true" />
              </span>
              <h1 className="font-display text-[28px] font-medium leading-9 text-ink">Consultation enregistrée</h1>
              {result.ordonnance ? (
                <p className="mt-2 text-sm leading-[22px] text-inksecondary">
                  Ordonnance <span className="font-display font-semibold tabular-nums text-ink">{result.ordonnance.numero}</span> créée pour {patient?.prenom} {patient?.nom}.
                </p>
              ) : (
                <p className="mt-2 text-sm leading-[22px] text-inksecondary">
                  La consultation de {patient?.prenom} {patient?.nom} a bien été enregistrée, sans ordonnance.
                </p>
              )}
              <div className="mt-6 flex flex-wrap justify-center gap-2">
                {result.ordonnance ? (
                  <Button icon={Download} onClick={handlePdfDownload}>
                    Télécharger l'ordonnance (PDF)
                  </Button>
                ) : null}
                <Button variant="secondary" onClick={() => navigate('/medecin/agenda')}>
                  Retour à l'agenda
                </Button>
              </div>
            </Card>
          ) : partial ? (
            <Card className="fade-up px-6 py-10 text-center">
              <span className="mx-auto mb-4 inline-flex h-14 w-14 items-center justify-center rounded-full bg-warning-soft text-warning">
                <FileWarning className="h-7 w-7" strokeWidth={1.75} aria-hidden="true" />
              </span>
              <h1 className="font-display text-[26px] font-medium leading-9 text-ink">Consultation enregistrée, ordonnance en échec</h1>
              <p className="mx-auto mt-2 max-w-md text-sm leading-[22px] text-inksecondary">
                La consultation a bien été créée, mais l'ordonnance n'a pas pu être générée : <span className="font-medium text-ink">{partial.message}</span>
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-2">
                <Button icon={RotateCcw} onClick={retryOrdonnance} loading={retrying}>
                  Réessayer l'ordonnance uniquement
                </Button>
                <Button variant="secondary" onClick={() => navigate('/medecin/agenda')}>
                  Retour à l'agenda
                </Button>
              </div>
            </Card>
          ) : (
            <form onSubmit={handleSubmit(onSubmit)} noValidate>
              <PageHeader
                title="Nouvelle consultation"
                description={patient ? `Pour ${patient.prenom} ${patient.nom} — vos constantes et votre examen.` : undefined}
              />

              {draftNotice ? (
                <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-control border border-line bg-primary-soft px-4 py-2.5 text-sm text-primary-hover dark:border-teal-800 dark:text-teal-200">
                  <span>Brouillon restauré automatiquement.</span>
                  <button
                    type="button"
                    onClick={discardDraft}
                    className="rounded font-medium underline-offset-2 transition-colors duration-150 ease-out hover:underline"
                  >
                    Effacer le brouillon
                  </button>
                </div>
              ) : null}

              {formError ? (
                <div role="alert" className="mb-4 flex items-start gap-2 rounded-control border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">
                  <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>{formError}</span>
                </div>
              ) : null}

              <Card>
                <CardContent className="pt-5">
                  <ConsultationFormFields register={register} errors={errors} watch={watch} />

                  <section aria-labelledby="consultation-ordonnance" className="mt-7 border-t border-line pt-6">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                      <h2 id="consultation-ordonnance" className="text-[17px] font-semibold leading-6 text-ink">
                        3 · Ordonnance <span className="text-sm font-normal text-inkmuted">(optionnel)</span>
                      </h2>
                      <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-ink">
                        Ajouter une ordonnance
                        <button
                          type="button"
                          role="switch"
                          aria-checked={Boolean(ordonnanceToggle)}
                          aria-label="Ajouter une ordonnance"
                          onClick={() => setValue('ordonnanceToggle', !ordonnanceToggle, { shouldDirty: true })}
                          className={cn(
                            'relative h-6 w-11 shrink-0 rounded-full transition-colors duration-150 ease-out',
                            ordonnanceToggle ? 'bg-primary' : 'bg-surfacemuted'
                          )}
                        >
                          <span
                            className={cn(
                              'absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-card transition-transform duration-150 ease-out',
                              ordonnanceToggle ? 'translate-x-[22px]' : 'translate-x-0.5'
                            )}
                            aria-hidden="true"
                          />
                        </button>
                      </label>
                    </div>

                    {ordonnanceToggle ? (
                      <OrdonnanceBuilder control={control} register={register} errors={errors} setValue={setValue} />
                    ) : (
                      <p className="text-sm text-inkmuted">
                        Activez l'option pour rédiger une ordonnance dans la même consultation.{' '}
                        <Badge variant="slate" className="ml-1">Sans ordonnance</Badge>
                      </p>
                    )}
                  </section>

                  <div className="mt-7 flex flex-wrap items-center gap-2 border-t border-line pt-4">
                    <p className="mr-auto text-xs text-inkmuted">Brouillon enregistré automatiquement sur cet appareil.</p>
                    <Button variant="secondary" type="button" onClick={() => navigate('/medecin/agenda')} disabled={submitting}>
                      Annuler
                    </Button>
                    <Button type="submit" loading={submitting}>
                      Enregistrer la consultation
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
