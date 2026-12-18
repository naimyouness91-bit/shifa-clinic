import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Eye, Lock, Pencil, Pill, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import api, { getApiErrorMessage } from '../../api/axios';
import { updateConsultationSchema } from '../../validators/consultation.validator';
import { downloadOrdonnancePdf } from '../../lib/download';
import { formatDateFr, formatDateShortFr, formatTimeFr } from '../../lib/format';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { DateField } from '../../components/ui/Form';
import { Drawer } from '../../components/ui/Drawer';
import { Pagination } from '../../components/ui/Pagination';
import { Skeleton, EmptyState } from '../../components/ui/Feedback';
import { ActionsMenu } from '../../components/ui/ActionsMenu';
import { Tooltip } from '../../components/ui/Tooltip';
import { PatientSearchSelect } from '../../components/patients/PatientSearchSelect';
import { ConsultationFormFields, ImcChip } from '../../components/medecin/ConsultationFormFields';

const LIMIT = 10;

function isWithin24h(consultation) {
  if (!consultation?.created_at) return false;
  return Date.now() - new Date(consultation.created_at).getTime() < 24 * 60 * 60 * 1000;
}

function ConsultationDetailDrawer({ consultationId, onClose }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);

  const detailQ = useQuery({
    queryKey: ['consultations', consultationId],
    queryFn: async () => (await api.get(`/consultations/${consultationId}`)).data.data.consultation,
    enabled: Boolean(consultationId),
  });
  const consultation = detailQ.data;

  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(updateConsultationSchema), mode: 'onBlur' });

  useEffect(() => {
    if (consultation && editing) {
      reset({
        symptomes: consultation.symptomes ?? '',
        diagnostic: consultation.diagnostic ?? '',
        traitement: consultation.traitement ?? '',
        tension: consultation.tension ?? '',
        poids_kg: consultation.poids_kg ?? '',
        taille_cm: consultation.taille_cm ?? '',
        temperature: consultation.temperature ?? '',
        notes: consultation.notes ?? '',
      });
    }
  }, [consultation, editing, reset]);

  useEffect(() => {
    if (!consultationId) setEditing(false);
  }, [consultationId]);

  const updateMutation = useMutation({
    mutationFn: async (values) => {
      const payload = {};
      for (const [k, v] of Object.entries(values)) {
        payload[k] = typeof v === 'string' && v.trim() === '' ? null : v;
      }
      return (await api.put(`/consultations/${consultationId}`, payload)).data.data;
    },
    onSuccess: () => {
      toast.success('Consultation mise à jour avec succès.');
      setEditing(false);
      queryClient.invalidateQueries({ queryKey: ['consultations'] });
    },
    onError: (error) => toast.error(getApiErrorMessage(error, 'La modification a échoué.')),
  });

  const canEdit = consultation ? isWithin24h(consultation) : false;

  const handlePdf = async () => {
    if (!consultation?.ordonnance) return;
    try {
      await downloadOrdonnancePdf(consultation.ordonnance);
    } catch {
      toast.error("Le téléchargement du PDF a échoué.");
    }
  };

  return (
    <Drawer
      open={Boolean(consultationId)}
      onClose={onClose}
      title={consultation ? `Consultation du ${formatDateShortFr(consultation.date_consultation)}` : 'Consultation'}
      className="max-w-2xl"
    >
      {detailQ.isPending ? (
        <div className="space-y-3">
          <Skeleton className="h-10 w-full" /><Skeleton className="h-24 w-full" /><Skeleton className="h-24 w-full" />
        </div>
      ) : detailQ.isError || !consultation ? (
        <EmptyState icon={TriangleAlert} title="Impossible de charger la consultation" description={getApiErrorMessage(detailQ.error, 'Cette consultation est introuvable.')} action={<Button variant="secondary" onClick={() => detailQ.refetch()}>Réessayer</Button>} />
      ) : editing ? (
        <form onSubmit={handleSubmit((v) => updateMutation.mutate(v))} noValidate>
          <ConsultationFormFields register={register} errors={errors} watch={watch} />
          <div className="mt-6 flex gap-2 border-t border-line pt-4">
            <Button variant="secondary" className="flex-1" type="button" onClick={() => setEditing(false)} disabled={isSubmitting}>
              Annuler
            </Button>
            <Button type="submit" className="flex-1" loading={isSubmitting || updateMutation.isPending}>
              Enregistrer les modifications
            </Button>
          </div>
        </form>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm tabular-nums text-inksecondary">
              {formatDateFr(consultation.date_consultation)} à {formatTimeFr(consultation.date_consultation)}
            </p>
            {canEdit ? (
              <Button size="sm" variant="secondary" icon={Pencil} onClick={() => setEditing(true)}>
                Modifier
              </Button>
            ) : (
              <Tooltip label="Modification possible uniquement dans les 24 heures suivant la création">
                <span>
                  <Button size="sm" variant="secondary" icon={Lock} disabled>
                    Modification fermée
                  </Button>
                </span>
              </Tooltip>
            )}
          </div>

          <div>
            <p className="mb-2 flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">
              Constantes
              <ImcChip poidsKg={consultation.poids_kg} tailleCm={consultation.taille_cm} />
            </p>
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              {[
                ['Tension', consultation.tension],
                ['Poids', consultation.poids_kg !== null && consultation.poids_kg !== undefined ? `${consultation.poids_kg} kg` : null],
                ['Taille', consultation.taille_cm !== null && consultation.taille_cm !== undefined ? `${consultation.taille_cm} cm` : null],
                ['Température', consultation.temperature !== null && consultation.temperature !== undefined ? `${consultation.temperature} °C` : null],
              ].map(([label, value]) => (
                <div key={label} className="rounded-control bg-surfacemuted px-3 py-2.5">
                  <dt className="text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">{label}</dt>
                  <dd className="mt-0.5 font-medium tabular-nums text-ink">{value ?? '—'}</dd>
                </div>
              ))}
            </dl>
          </div>

          {[
            ['Symptômes', consultation.symptomes],
            ['Diagnostic', consultation.diagnostic],
            ['Traitement', consultation.traitement],
            ['Notes', consultation.notes],
          ].map(([label, value]) =>
            value ? (
              <div key={label}>
                <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">{label}</p>
                <p className="whitespace-pre-line text-sm leading-[22px] text-ink">{value}</p>
              </div>
            ) : null
          )}

          {consultation.ordonnance ? (
            <div className="rounded-card border border-line bg-surface p-4 shadow-card">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <Pill className="h-4 w-4 text-primary" strokeWidth={1.75} aria-hidden="true" />
                  Ordonnance <span className="font-display font-semibold tabular-nums">{consultation.ordonnance.numero}</span>
                </p>
                <Button size="sm" variant="secondary" icon={Download} onClick={handlePdf}>
                  PDF
                </Button>
              </div>
              <ol className="space-y-2.5">
                {(consultation.ordonnance.lignes ?? []).map((ligne, i) => (
                  <li key={ligne.id ?? i} className="text-sm leading-5 text-inksecondary">
                    <span className="font-medium text-ink">{i + 1}. {ligne.medicament}</span>
                    {[ligne.dosage, ligne.frequence, ligne.duree].filter(Boolean).length ? (
                      <span className="text-inkmuted"> — {[ligne.dosage, ligne.frequence, ligne.duree].filter(Boolean).join(' · ')}</span>
                    ) : null}
                    {ligne.instructions ? <span className="block text-xs text-inkmuted">{ligne.instructions}</span> : null}
                  </li>
                ))}
              </ol>
              {consultation.ordonnance.remarques ? (
                <p className="mt-3 border-t border-line pt-2.5 text-sm text-inksecondary">{consultation.ordonnance.remarques}</p>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </Drawer>
  );
}

export function ConsultationsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [selectedId, setSelectedId] = useState(null);
  const [selectedPatient, setSelectedPatient] = useState(null);

  const page = Math.max(1, Number(searchParams.get('page')) || 1);
  const patientId = searchParams.get('patient_id') ?? '';
  const dateFrom = searchParams.get('date_debut') ?? '';
  const dateTo = searchParams.get('date_fin') ?? '';

  const updateParams = (updates) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(updates)) {
      if (value === '' || value === null || value === undefined) next.delete(key);
      else next.set(key, String(value));
    }
    setSearchParams(next, { replace: true });
  };

  const patientByIdQ = useQuery({
    queryKey: ['patients', patientId],
    queryFn: async () => (await api.get(`/patients/${patientId}`)).data.data,
    enabled: Boolean(patientId && !selectedPatient),
  });
  const filterPatient = selectedPatient ?? patientByIdQ.data?.patient ?? null;

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['consultations', 'medecin', page, patientId, dateFrom, dateTo],
    queryFn: async () =>
      (await api.get('/consultations', {
        params: {
          page, limit: LIMIT,
          ...(patientId ? { patient_id: patientId } : {}),
          ...(dateFrom ? { date_debut: `${dateFrom}T00:00:00` } : {}),
          ...(dateTo ? { date_fin: `${dateTo}T23:59:59` } : {}),
        },
      })).data.data,
  });

  const rows = data?.consultations ?? [];
  const total = data?.total ?? 0;
  const totalPages = data?.totalPages ?? 1;

  const downloadForConsultation = async (consultation) => {
    try {
      const detail = (await api.get(`/consultations/${consultation.id}`)).data.data.consultation;
      if (!detail?.ordonnance) {
        toast.info('Aucune ordonnance pour cette consultation.');
        return;
      }
      await downloadOrdonnancePdf(detail.ordonnance);
    } catch {
      toast.error("Le téléchargement du PDF a échoué.");
    }
  };

  const actionsFor = (c) => [
    { label: 'Voir', icon: Eye, onClick: () => setSelectedId(c.id) },
    ...(c.has_ordonnance
      ? [{ label: 'Télécharger le PDF', icon: Download, onClick: () => downloadForConsultation(c) }]
      : []),
  ];

  return (
    <div>
      <PageHeader
        title="Mes consultations"
        description="L'ensemble de vos consultations, avec ordonnances associées."
      />

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-72">
          <PatientSearchSelect
            label="Patient"
            value={filterPatient}
            onChange={(p) => {
              setSelectedPatient(p);
              updateParams({ patient_id: p ? p.id : '', page: '' });
            }}
          />
        </div>
        <div className="w-40">
          <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">Du</span>
          <DateField aria-label="Date de début" value={dateFrom} onChange={(e) => updateParams({ date_debut: e.target.value, page: '' })} />
        </div>
        <div className="w-40">
          <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">Au</span>
          <DateField aria-label="Date de fin" value={dateTo} onChange={(e) => updateParams({ date_fin: e.target.value, page: '' })} />
        </div>
        {(patientId || dateFrom || dateTo) ? (
          <Button variant="ghost" size="sm" onClick={() => { setSelectedPatient(null); updateParams({ patient_id: '', date_debut: '', date_fin: '', page: '' }); }}>
            Effacer les filtres
          </Button>
        ) : null}
        <span className="ml-auto text-sm tabular-nums text-inkmuted" role="status">
          {isPending ? '…' : `${total} consultation${total > 1 ? 's' : ''}`}
        </span>
      </div>

      <Card>
        <div className="hidden md:block">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="sticky top-0 bg-surfacemuted/80">
              <tr className="border-b border-line">
                <th scope="col" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-inksecondary">Date</th>
                <th scope="col" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-inksecondary">Patient</th>
                <th scope="col" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-inksecondary">Diagnostic</th>
                <th scope="col" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-inksecondary">Ordonnance</th>
                <th scope="col" className="w-16 px-4 py-3 text-right text-[11px] font-semibold uppercase tracking-[0.08em] text-inksecondary">Actions</th>
              </tr>
            </thead>
            <tbody>
              {isPending ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i} className="border-b border-line last:border-0"><td colSpan={5} className="px-4 py-3"><Skeleton className="h-9 w-full" /></td></tr>
                ))
              ) : rows.map((c) => (
                <tr key={c.id} className="h-14 border-b border-line transition-colors duration-150 ease-out last:border-0 hover:bg-surfacemuted/70">
                  <td className="whitespace-nowrap px-4 py-3.5 tabular-nums text-ink">
                    {formatDateShortFr(c.date_consultation)}
                    <span className="block text-xs text-inkmuted">{formatTimeFr(c.date_consultation)}</span>
                  </td>
                  <td className="px-4 py-3.5">
                    <span className="inline-flex items-center gap-2.5">
                      <Avatar name={c.patient_nom} size="sm" />
                      <Link to={`/patients/${c.patient_id}`} className="rounded font-medium hover:text-primary dark:hover:text-teal-300">{c.patient_nom}</Link>
                    </span>
                  </td>
                  <td className="max-w-72 px-4 py-3.5"><span className="line-clamp-2 text-inksecondary">{c.diagnostic ?? '—'}</span></td>
                  <td className="px-4 py-3.5">
                    {c.has_ordonnance ? <Badge variant="teal">Ordonnance</Badge> : <span className="text-inkmuted">—</span>}
                  </td>
                  <td className="px-4 py-3.5 text-right">
                    <ActionsMenu label={`Actions pour la consultation du ${formatDateShortFr(c.date_consultation)}`} items={actionsFor(c)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="divide-y divide-line md:hidden">
          {isPending ? (
            <div className="space-y-3 p-4"><Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" /></div>
          ) : rows.map((c) => (
            <div key={c.id} className="flex items-start gap-3 px-4 py-3.5">
              <Avatar name={c.patient_nom} />
              <div className="min-w-0 flex-1 leading-tight">
                <p className="truncate text-sm font-medium text-ink">{c.patient_nom}</p>
                <p className="mt-0.5 line-clamp-1 text-xs text-inkmuted">{c.diagnostic ?? 'Consultation'} · {formatDateShortFr(c.date_consultation)}</p>
                {c.has_ordonnance ? <span className="mt-1.5 inline-block"><Badge variant="teal">Ordonnance</Badge></span> : null}
              </div>
              <ActionsMenu label={`Actions pour la consultation du ${formatDateShortFr(c.date_consultation)}`} items={actionsFor(c)} />
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-3">
          <span className="text-sm tabular-nums text-inkmuted">
            {total > 0 ? `${(page - 1) * LIMIT + 1}–${Math.min(page * LIMIT, total)} sur ${total}` : '0 consultation'}
          </span>
          <Pagination page={page} totalPages={totalPages} onChange={(p) => updateParams({ page: p })} />
        </div>
      </Card>

      {!isPending && !isError && rows.length === 0 ? (
        <div className="mt-4">
          <EmptyState illustrated title="Aucune consultation" description="Aucune consultation ne correspond à ces critères pour le moment." />
        </div>
      ) : null}
      {isError ? (
        <div className="mt-4">
          <EmptyState icon={TriangleAlert} title="Impossible de charger les consultations" description="Une erreur est survenue. Vérifiez votre connexion, puis réessayez." action={<Button variant="secondary" onClick={() => refetch()}>Réessayer</Button>} />
        </div>
      ) : null}

      <ConsultationDetailDrawer consultationId={selectedId} onClose={() => setSelectedId(null)} />
    </div>
  );
}
