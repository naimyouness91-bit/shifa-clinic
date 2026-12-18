import { Fragment, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Copy, Download, Eye, FolderOpen, Pill, RotateCcw, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import api from '../../api/axios';
import { downloadOrdonnancePdf } from '../../lib/download';
import { formatDisplayName } from '../../lib/roles';
import { computeAge, formatDateFr, formatDateShortFr, formatMoney, formatTimeFr } from '../../lib/format';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card } from '../../components/ui/Card';
import { Badge, StatusBadge } from '../../components/ui/Badge';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { DateField, Select } from '../../components/ui/Form';
import { Drawer } from '../../components/ui/Drawer';
import { DayGroupHeader, groupRowsByDay } from '../../components/ui/DayGroupHeader';
import { Pagination } from '../../components/ui/Pagination';
import { Skeleton, EmptyState } from '../../components/ui/Feedback';
import { ActionsMenu } from '../../components/ui/ActionsMenu';
import { Tabs } from '../../components/ui/Tabs';
import { ImcChip } from '../../components/medecin/ConsultationFormFields';
import { PatientSearchSelect } from '../../components/patients/PatientSearchSelect';
import { Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from '../../components/ui/Table';

const PAGE_SIZES = [20, 50, 100];
const PERIOD_TABS = [
  { id: 'aujourdhui', label: "Aujourd'hui" },
  { id: '7jours', label: '7 jours' },
  { id: 'ce-mois', label: 'Ce mois' },
  { id: 'tous', label: 'Tous' },
];

function todayStr() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function shiftDays(dateStr, days) {
  const d = new Date(`${dateStr}T12:00:00`);
  d.setDate(d.getDate() + days);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// "7 ans", but "8 mois" under 2 years (from date_naissance).
function formatAgeFr(dateNaissance) {
  if (!dateNaissance) return null;
  const birth = new Date(`${String(dateNaissance).slice(0, 10)}T12:00:00`);
  if (Number.isNaN(birth.getTime())) return null;
  const now = new Date();
  let months = (now.getFullYear() - birth.getFullYear()) * 12 + (now.getMonth() - birth.getMonth());
  if (now.getDate() < birth.getDate()) months -= 1;
  if (months < 0) return null;
  if (months < 24) return `${months} mois`;
  const years = computeAge(dateNaissance);
  return years === null ? null : `${years} ans`;
}

function ConsultationViewDrawer({ consultationId, onClose }) {
  const navigate = useNavigate();
  const detailQ = useQuery({
    queryKey: ['consultations', consultationId],
    queryFn: async () => (await api.get(`/consultations/${consultationId}`)).data.data.consultation,
    enabled: Boolean(consultationId),
  });
  const soldeQ = useQuery({
    queryKey: ['consultations', consultationId, 'solde'],
    queryFn: async () => (await api.get(`/consultations/${consultationId}/solde`)).data.data,
    enabled: Boolean(consultationId),
  });
  const consultation = detailQ.data;
  const solde = soldeQ.data;

  const handlePdf = async () => {
    if (!consultation?.ordonnance) return;
    try {
      await downloadOrdonnancePdf(consultation.ordonnance);
    } catch {
      toast.error("Le téléchargement du PDF a échoué.");
    }
  };

  const patient = consultation?.patient;
  const patientName = consultation?.patient_nom ?? '';
  const ageLabel = formatAgeFr(patient?.date_naissance);

  return (
    <Drawer
      open={Boolean(consultationId)}
      onClose={onClose}
      title={consultation ? `Consultation du ${formatDateShortFr(consultation.date_consultation)}` : 'Consultation'}
      className="max-w-2xl"
    >
      {detailQ.isPending ? (
        <div className="space-y-3"><Skeleton className="h-10 w-full" /><Skeleton className="h-24 w-full" /></div>
      ) : detailQ.isError || !consultation ? (
        <EmptyState icon={TriangleAlert} title="Impossible de charger la consultation" description="Cette consultation est introuvable ou inaccessible." action={<Button variant="secondary" onClick={() => detailQ.refetch()}>Réessayer</Button>} />
      ) : (
        <div className="space-y-5">
          {/* Patient header */}
          <div>
            <div className="flex items-start gap-3">
              <Avatar name={patientName} />
              <div className="min-w-0 flex-1 leading-tight">
                <p className="text-base font-medium text-ink">{patientName}</p>
                <p className="mt-0.5 text-sm tabular-nums text-inkmuted">
                  {[ageLabel, patient?.groupe_sanguin ? `Groupe sanguin ${patient.groupe_sanguin}` : null].filter(Boolean).join(' · ')}
                </p>
              </div>
            </div>
            {patient?.allergies ? (
              <div className="mt-3 flex items-start gap-2 rounded-control border border-warning/40 bg-warning-soft px-3 py-2 text-sm text-warning" role="status">
                <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span><span className="font-medium">Allergies :</span> {patient.allergies}</span>
              </div>
            ) : null}
            <Button
              variant="secondary"
              size="sm"
              icon={FolderOpen}
              className="mt-3"
              onClick={() => navigate(`/patients/${consultation.patient_id}`)}
            >
              Voir le dossier
            </Button>
          </div>

          {/* Médecin + date/heure */}
          <dl className="space-y-2.5">
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-sm text-inkmuted">Médecin</dt>
              <dd className="text-right text-sm font-medium text-ink">
                {formatDisplayName({ nom: consultation.medecin?.nom, prenom: consultation.medecin?.prenom, role: 'medecin' })}
                {consultation.specialite ? <span className="block text-xs font-normal text-inkmuted">{consultation.specialite}</span> : null}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-sm text-inkmuted">Date et heure</dt>
              <dd className="text-right text-sm font-medium tabular-nums text-ink">
                {formatDateFr(consultation.date_consultation)} à {formatTimeFr(consultation.date_consultation)}
              </dd>
            </div>
          </dl>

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
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <Pill className="h-4 w-4 text-primary" strokeWidth={1.75} aria-hidden="true" />
                  Ordonnance <span className="font-display tabular-nums">{consultation.ordonnance.numero}</span>
                </p>
                <Button size="sm" variant="secondary" icon={Download} onClick={handlePdf}>PDF</Button>
              </div>
              <ol className="space-y-2">
                {(consultation.ordonnance.lignes ?? []).map((ligne, i) => (
                  <li key={ligne.id ?? i} className="text-sm leading-5 text-inksecondary">
                    <span className="font-medium text-ink">{i + 1}. {ligne.medicament}</span>
                    {[ligne.dosage, ligne.frequence, ligne.duree].filter(Boolean).length ? (
                      <span className="text-inkmuted"> — {[ligne.dosage, ligne.frequence, ligne.duree].filter(Boolean).join(' · ')}</span>
                    ) : null}
                  </li>
                ))}
              </ol>
            </div>
          ) : null}

          {/* Paiement block (solde via the shared endpoint) */}
          {solde ? (
            <div className="rounded-card border border-line bg-surface p-4 shadow-card">
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">Paiement</p>
                <StatusBadge kind="paiement" status={solde.statut_calcule} />
              </div>
              <dl className="space-y-1.5 text-sm">
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="text-inkmuted">Tarif</dt>
                  <dd className="tabular-nums font-medium text-ink">{formatMoney(solde.tarif)}</dd>
                </div>
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="text-inkmuted">Payé</dt>
                  <dd className="tabular-nums font-medium text-ink">{formatMoney(solde.total_paye)}</dd>
                </div>
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="text-inkmuted">Reste à payer</dt>
                  <dd className="tabular-nums font-medium text-warning">{formatMoney(solde.reste_a_payer)}</dd>
                </div>
              </dl>
              <Button
                variant="secondary"
                size="sm"
                className="mt-3"
                onClick={() => navigate(`/paiements?tab=historique&patient_id=${consultation.patient_id}`)}
              >
                Voir les paiements
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </Drawer>
  );
}

export function AdminConsultationsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [selectedPatient, setSelectedPatient] = useState(null);

  const page = Math.max(1, Number(searchParams.get('page')) || 1);
  const patientId = searchParams.get('patient_id') ?? '';
  const medecinId = searchParams.get('medecin_id') ?? '';
  const specialiteId = searchParams.get('specialite_id') ?? '';
  const dateFrom = searchParams.get('date_debut') ?? '';
  const dateTo = searchParams.get('date_fin') ?? '';
  const avecOrdonnance = searchParams.get('avec_ordonnance') ?? '';
  const statutPaiement = searchParams.get('statut_paiement') ?? '';
  const consultationId = Number(searchParams.get('consultation_id')) || null;
  const limitParam = Number(searchParams.get('limit'));
  const limit = PAGE_SIZES.includes(limitParam) ? limitParam : 20;

  const updateParams = (updates) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(updates)) {
      if (value === '' || value === null || value === undefined) next.delete(key);
      else next.set(key, String(value));
    }
    setSearchParams(next, { replace: true });
  };

  const medecinsQ = useQuery({
    queryKey: ['medecins', 'admin-consultations-options'],
    queryFn: async () => (await api.get('/medecins')).data.data,
  });
  const medecins = medecinsQ.data?.medecins ?? [];

  const specialitesQ = useQuery({
    queryKey: ['specialites', 'count'],
    queryFn: async () => (await api.get('/specialites')).data.data,
  });
  const specialites = specialitesQ.data?.specialites ?? [];

  const patientByIdQ = useQuery({
    queryKey: ['patients', patientId],
    queryFn: async () => (await api.get(`/patients/${patientId}`)).data.data,
    enabled: Boolean(patientId && !selectedPatient),
  });
  const filterPatient = selectedPatient ?? patientByIdQ.data?.patient ?? null;

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['consultations', 'admin', page, limit, patientId, medecinId, specialiteId, dateFrom, dateTo, avecOrdonnance, statutPaiement],
    queryFn: async () =>
      (await api.get('/consultations', {
        params: {
          page, limit, ordre: 'desc',
          ...(patientId ? { patient_id: patientId } : {}),
          ...(medecinId ? { medecin_id: medecinId } : {}),
          ...(specialiteId ? { specialite_id: specialiteId } : {}),
          ...(avecOrdonnance ? { avec_ordonnance: avecOrdonnance } : {}),
          ...(statutPaiement ? { statut_paiement: statutPaiement } : {}),
          ...(dateFrom ? { date_debut: `${dateFrom}T00:00:00` } : {}),
          ...(dateTo ? { date_fin: `${dateTo}T23:59:59` } : {}),
        },
      })).data.data,
  });

  const rows = data?.consultations ?? [];
  const total = data?.total ?? 0;
  const totalPages = data?.totalPages ?? 1;
  const groupedRows = groupRowsByDay(rows, new Date(), (c) => c.date_consultation, {
    tomorrowLabel: null,
    yesterdayLabel: 'Hier',
  });

  const hasFilters = Boolean(patientId || medecinId || specialiteId || dateFrom || dateTo || avecOrdonnance || statutPaiement);
  const resetFilters = () => {
    setSelectedPatient(null);
    updateParams({
      patient_id: '', medecin_id: '', specialite_id: '', date_debut: '', date_fin: '',
      avec_ordonnance: '', statut_paiement: '', page: '',
    });
  };

  // Quick period tabs stay in sync with the Du/Au fields.
  const today = todayStr();
  const periodTab = (() => {
    if (!dateFrom && !dateTo) return 'tous';
    if (dateFrom === today && dateTo === today) return 'aujourdhui';
    if (dateFrom === shiftDays(today, -6) && dateTo === today) return '7jours';
    if (dateFrom === `${today.slice(0, 8)}01` && dateTo === today) return 'ce-mois';
    return '';
  })();
  const setPeriodTab = (id) => {
    if (id === 'aujourdhui') updateParams({ date_debut: today, date_fin: today, page: '' });
    else if (id === '7jours') updateParams({ date_debut: shiftDays(today, -6), date_fin: today, page: '' });
    else if (id === 'ce-mois') updateParams({ date_debut: `${today.slice(0, 8)}01`, date_fin: today, page: '' });
    else updateParams({ date_debut: '', date_fin: '', page: '' });
  };

  const openConsultation = (id) => updateParams({ consultation_id: id });
  const closeConsultation = () => updateParams({ consultation_id: '' });
  const rowKeyDown = (id) => (e) => {
    if (e.key === 'Enter' && e.target === e.currentTarget) {
      e.preventDefault();
      openConsultation(id);
    }
  };

  const downloadFor = async (c) => {
    try {
      await downloadOrdonnancePdf({ id: c.ordonnance_id, numero: c.ordonnance_numero });
    } catch {
      toast.error("Le téléchargement du PDF a échoué.");
    }
  };
  const copyNumero = async (numero) => {
    try {
      await navigator.clipboard.writeText(numero);
      toast.success('Numéro copié.');
    } catch {
      toast.error("Copie impossible.");
    }
  };

  const consultationActions = (c) => [
    { label: 'Voir le détail', icon: Eye, onClick: () => openConsultation(c.id) },
    { label: 'Voir le dossier patient', icon: FolderOpen, onClick: () => navigate(`/patients/${c.patient_id}`) },
    ...(c.ordonnance_id
      ? [
          { label: "Télécharger l'ordonnance", icon: Download, onClick: () => downloadFor(c) },
          { label: "Copier le numéro d'ordonnance", icon: Copy, onClick: () => copyNumero(c.ordonnance_numero) },
        ]
      : []),
  ];

  const ordonnanceCell = (c) =>
    c.ordonnance_numero ? (
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-flex items-center rounded-full bg-surfacemuted px-2 py-0.5 text-[11px] font-semibold tabular-nums text-inksecondary">
          {c.ordonnance_numero}
        </span>
        <button
          type="button"
          aria-label={`Télécharger l'ordonnance ${c.ordonnance_numero}`}
          title="Télécharger le PDF"
          onClick={(e) => {
            e.stopPropagation();
            downloadFor(c);
          }}
          className="inline-flex h-7 w-7 items-center justify-center rounded-control text-inksecondary transition-colors duration-150 ease-out hover:bg-surfacemuted hover:text-primary dark:hover:text-teal-300"
        >
          <Download className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
        </button>
      </span>
    ) : (
      <span className="text-inkmuted">Sans ordonnance</span>
    );

  const paiementCell = (c) => (
    <span>
      <StatusBadge kind="paiement" status={c.statut_paiement} />
      {Number(c.reste_a_payer || 0) > 0 ? (
        <span className="mt-0.5 block text-[11px] tabular-nums text-warning">reste {formatMoney(c.reste_a_payer)}</span>
      ) : null}
    </span>
  );

  const actionsWrapperClass =
    '[&>div>button]:h-9 [&>div>button]:w-9 [&>div>button]:text-ink [&>div>button:hover]:text-primary-hover dark:[&>div>button:hover]:text-teal-300';

  const filterLabel = 'mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted';

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        title={
          <>
            Consultations
            {data ? (
              <span className="ml-3 align-middle font-sans text-sm font-medium tabular-nums text-inkmuted">
                {total} consultation{total > 1 ? 's' : ''}
              </span>
            ) : null}
            <Badge variant="slate" className="ml-2 align-middle">
              <Eye className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              Lecture seule
            </Badge>
          </>
        }
        description="Toutes les consultations de la clinique."
      />

      {/* Filters — one responsive grid, all state in the URL */}
      <div className="mb-4 grid grid-cols-2 items-end gap-3 lg:grid-cols-4">
        <div className="col-span-2 min-w-0 lg:col-span-1">
          <PatientSearchSelect
            label="Patient"
            required={false}
            placeholder="Nom, CIN ou téléphone"
            value={filterPatient}
            onChange={(p) => { setSelectedPatient(p); updateParams({ patient_id: p ? p.id : '', page: '' }); }}
          />
        </div>
        <div className="min-w-0">
          <span className={filterLabel}>Médecin</span>
          <Select aria-label="Filtrer par médecin" value={medecinId} onChange={(e) => updateParams({ medecin_id: e.target.value, page: '' })}>
            <option value="">Tous les médecins</option>
            {medecins.map((m) => (
              <option key={m.id} value={m.id}>{formatDisplayName({ ...m, role: 'medecin' })}</option>
            ))}
          </Select>
        </div>
        <div className="min-w-0">
          <span className={filterLabel}>Spécialité</span>
          <Select aria-label="Filtrer par spécialité" value={specialiteId} onChange={(e) => updateParams({ specialite_id: e.target.value, page: '' })}>
            <option value="">Toutes</option>
            {specialites.map((s) => (
              <option key={s.id} value={s.id}>{s.nom}</option>
            ))}
          </Select>
        </div>
        <div className="min-w-0">
          <span className={filterLabel}>Du</span>
          <DateField aria-label="Date de début" value={dateFrom} onChange={(e) => updateParams({ date_debut: e.target.value, page: '' })} />
        </div>
        {/* Row 2: mobile keeps the parent 2-col flow (contents); desktop spreads the
            3 filters across the full width in 3 equal columns. */}
        <div className="contents lg:col-span-4 lg:grid lg:grid-cols-3 lg:gap-3">
          <div className="min-w-0">
            <span className={filterLabel}>Au</span>
            <DateField aria-label="Date de fin" value={dateTo} onChange={(e) => updateParams({ date_fin: e.target.value, page: '' })} />
          </div>
          <div className="min-w-0">
            <span className={filterLabel}>Ordonnance</span>
            <Select aria-label="Filtrer par ordonnance" value={avecOrdonnance} onChange={(e) => updateParams({ avec_ordonnance: e.target.value, page: '' })}>
              <option value="">Toutes</option>
              <option value="oui">Avec</option>
              <option value="non">Sans</option>
            </Select>
          </div>
          <div className="min-w-0">
            <span className={filterLabel}>Paiement</span>
            <Select aria-label="Filtrer par paiement" value={statutPaiement} onChange={(e) => updateParams({ statut_paiement: e.target.value, page: '' })}>
              <option value="">Tous</option>
              <option value="paye">Payé</option>
              <option value="partiel">Partiel</option>
              <option value="impaye">Impayé</option>
            </Select>
          </div>
        </div>
      </div>

      {/* Quick period tabs + reset */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1 [&>div]:flex-wrap sm:[&>div]:flex-nowrap">
          <Tabs tabs={PERIOD_TABS} value={periodTab} onChange={setPeriodTab} />
        </div>
        {hasFilters ? (
          <Button variant="ghost" size="sm" icon={RotateCcw} onClick={resetFilters}>
            Réinitialiser
          </Button>
        ) : null}
      </div>

      <Card className="flex min-h-[320px] flex-1 flex-col">
        {isError ? (
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto p-6">
            <EmptyState icon={TriangleAlert} title="Impossible de charger les consultations" description="Une erreur est survenue. Vérifiez votre connexion, puis réessayez." action={<Button variant="secondary" onClick={() => refetch()}>Réessayer</Button>} />
          </div>
        ) : !isPending && rows.length === 0 ? (
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto p-6">
            <EmptyState
              illustrated
              title="Aucune consultation"
              description="Aucune consultation ne correspond à ces critères."
              action={hasFilters ? <Button variant="secondary" onClick={resetFilters}>Réinitialiser les filtres</Button> : undefined}
            />
          </div>
        ) : (
          <>
            <div className="hidden min-h-0 flex-1 flex-col md:flex">
              <Table wrapperClassName="min-h-0 flex-1 overflow-y-auto">
                <TableHead>
                  <TableRow className="hover:bg-transparent">
                    <TableHeaderCell>Heure</TableHeaderCell>
                    <TableHeaderCell>Patient</TableHeaderCell>
                    <TableHeaderCell>Médecin</TableHeaderCell>
                    <TableHeaderCell>Diagnostic</TableHeaderCell>
                    <TableHeaderCell>Ordonnance</TableHeaderCell>
                    <TableHeaderCell>Paiement</TableHeaderCell>
                    <TableHeaderCell className="w-16 text-right">Actions</TableHeaderCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {isPending ? (
                    Array.from({ length: 6 }).map((_, i) => (
                      <TableRow key={i} className="hover:bg-transparent">
                        <TableCell colSpan={7}><Skeleton className="h-9 w-full" /></TableCell>
                      </TableRow>
                    ))
                  ) : groupedRows.map((group) => (
                    <Fragment key={group.key}>
                      <DayGroupHeader label={group.label} count={group.rows.length} countLabel="consultations" isToday={group.isToday} colSpan={7} />
                      {group.rows.map((c) => (
                        <TableRow
                          key={c.id}
                          tabIndex={0}
                          role="link"
                          aria-label={`Voir le détail de la consultation de ${c.patient_nom}`}
                          className="cursor-pointer"
                          onClick={() => openConsultation(c.id)}
                          onKeyDown={rowKeyDown(c.id)}
                        >
                          <TableCell className="whitespace-nowrap">
                            <span className="block text-sm font-medium tabular-nums text-ink">{formatTimeFr(c.date_consultation)}</span>
                          </TableCell>
                          <TableCell>
                            <span className="inline-flex items-center gap-2.5">
                              <Avatar name={c.patient_nom} size="sm" />
                              <span className="leading-tight">
                                <span className="block text-sm font-medium text-ink">{c.patient_nom}</span>
                                <span className="block text-xs tabular-nums text-inkmuted">{formatAgeFr(c.patient?.date_naissance) ?? 'Âge inconnu'}</span>
                              </span>
                            </span>
                          </TableCell>
                          <TableCell>
                            <span className="block text-sm text-ink">{formatDisplayName({ nom: c.medecin?.nom, prenom: c.medecin?.prenom, role: 'medecin' })}</span>
                            <span className="block text-xs text-inkmuted">{c.specialite ?? ''}</span>
                          </TableCell>
                          <TableCell className="max-w-64">
                            <span className="line-clamp-2 text-sm text-inksecondary" title={c.diagnostic ?? undefined}>{c.diagnostic ?? '—'}</span>
                          </TableCell>
                          <TableCell>{ordonnanceCell(c)}</TableCell>
                          <TableCell>{paiementCell(c)}</TableCell>
                          <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                            <span className={actionsWrapperClass}>
                              <ActionsMenu label={`Actions pour la consultation de ${c.patient_nom}`} items={consultationActions(c)} />
                            </span>
                          </TableCell>
                        </TableRow>
                      ))}
                    </Fragment>
                  ))}
                </TableBody>
              </Table>
            </div>

            {/* Mobile stacked cards, grouped by day */}
            <div className="nice-scroll min-h-0 flex-1 overflow-y-auto md:hidden">
              {isPending ? (
                <div className="space-y-3 p-4"><Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" /></div>
              ) : groupedRows.map((group) => (
                <div key={group.key}>
                  <DayGroupHeader variant="mobile" label={group.label} count={group.rows.length} countLabel="consultations" isToday={group.isToday} />
                  <div className="divide-y divide-line">
                    {group.rows.map((c) => (
                      <div
                        key={c.id}
                        tabIndex={0}
                        role="link"
                        aria-label={`Voir le détail de la consultation de ${c.patient_nom}`}
                        className="flex cursor-pointer items-start gap-3 px-4 py-3.5 transition-colors duration-150 ease-out hover:bg-surfacemuted/70"
                        onClick={() => openConsultation(c.id)}
                        onKeyDown={rowKeyDown(c.id)}
                      >
                        <Avatar name={c.patient_nom} />
                        <div className="min-w-0 flex-1 leading-tight">
                          <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
                            <span>{c.patient_nom}</span>
                            {formatAgeFr(c.patient?.date_naissance) ? (
                              <span className="text-xs font-normal tabular-nums text-inkmuted">{formatAgeFr(c.patient.date_naissance)}</span>
                            ) : null}
                          </p>
                          <p className="mt-0.5 text-xs tabular-nums text-inkmuted">
                            {formatTimeFr(c.date_consultation)} · {formatDisplayName({ nom: c.medecin?.nom, prenom: c.medecin?.prenom, role: 'medecin' })}
                            {c.specialite ? ` · ${c.specialite}` : ''}
                          </p>
                          <p className="mt-0.5 line-clamp-2 text-sm text-inksecondary" title={c.diagnostic ?? undefined}>
                            {c.diagnostic ?? 'Consultation'}
                          </p>
                          <p className="mt-1.5 flex flex-wrap items-center gap-2">
                            {ordonnanceCell(c)}
                            {paiementCell(c)}
                          </p>
                        </div>
                        <span className={actionsWrapperClass} onClick={(e) => e.stopPropagation()}>
                          <ActionsMenu label={`Actions pour la consultation de ${c.patient_nom}`} items={consultationActions(c)} />
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3">
          <span className="text-sm tabular-nums text-inkmuted">
            {total > 0 ? `${(page - 1) * limit + 1}–${Math.min(page * limit, total)} sur ${total}` : '0 consultation'}
          </span>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <label htmlFor="consultations-page-size" className="hidden text-xs text-inkmuted sm:inline">
                Par page
              </label>
              <div className="w-20">
                <Select
                  id="consultations-page-size"
                  aria-label="Consultations par page"
                  value={limit}
                  onChange={(e) => updateParams({ limit: e.target.value, page: '' })}
                >
                  {PAGE_SIZES.map((size) => (
                    <option key={size} value={size}>{size}</option>
                  ))}
                </Select>
              </div>
            </div>
            <Pagination page={page} totalPages={totalPages} onChange={(p) => updateParams({ page: p })} />
          </div>
        </div>
      </Card>

      <ConsultationViewDrawer consultationId={consultationId} onClose={closeConsultation} />
    </div>
  );
}
