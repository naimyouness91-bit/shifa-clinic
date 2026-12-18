import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeftRight, Banknote, Check, CircleDollarSign, Copy, CreditCard, Download,
  FolderOpen, Phone, Printer, ReceiptText, RotateCcw, ScrollText, ShieldCheck,
  TriangleAlert, Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import api, { getApiErrorMessage } from '../../api/axios';
import { useAuth } from '../../context/AuthContext';
import { cn } from '../../lib/utils';
import { formatDateFr, formatDateShortFr, formatMoney, formatTimeFr } from '../../lib/format';
import { formatDisplayName } from '../../lib/roles';
import { encaisserSchema, MODE_PAIEMENT_LABELS, statutCalculePourMontant } from '../../validators/paiement.validator';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card, CardContent } from '../../components/ui/Card';
import { Badge, StatusBadge } from '../../components/ui/Badge';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { DateField, FormField, Input, Select } from '../../components/ui/Form';
import { Drawer } from '../../components/ui/Drawer';
import { Modal } from '../../components/ui/Modal';
import { Pagination } from '../../components/ui/Pagination';
import { Skeleton, EmptyState } from '../../components/ui/Feedback';
import { StatCard } from '../../components/ui/StatCard';
import { SearchInput } from '../../components/ui/SearchInput';
import { ActionsMenu } from '../../components/ui/ActionsMenu';
import { Tabs } from '../../components/ui/Tabs';
import { DayGroupHeader, groupRowsByDay } from '../../components/ui/DayGroupHeader';
import { Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from '../../components/ui/Table';
import { PatientSearchSelect } from '../../components/patients/PatientSearchSelect';
import { LogoMark } from '../../components/layout/Logo';

const LIMIT = 10;

function pad2(n) { return String(n).padStart(2, '0'); }
function todayString() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
function monthStartString() {
  return `${todayString().slice(0, 8)}01`;
}

const MODES = [
  { value: 'especes', label: 'Espèces', icon: Banknote },
  { value: 'carte', label: 'Carte', icon: CreditCard },
  { value: 'cheque', label: 'Chèque', icon: ScrollText },
  { value: 'virement', label: 'Virement', icon: ArrowLeftRight },
  { value: 'mutuelle', label: 'Mutuelle', icon: ShieldCheck },
];

// Fetch every page of a paginated API list (limit=100 per call).
async function fetchAllPages(path, params) {
  const first = (await api.get(path, { params: { ...params, page: 1, limit: 100 } })).data.data;
  const key = Object.keys(first).find((k) => Array.isArray(first[k]));
  const rows = [...(first[key] ?? [])];
  const totalPages = first.totalPages ?? 1;
  for (let p = 2; p <= totalPages; p++) {
    const pageData = (await api.get(path, { params: { ...params, page: p, limit: 100 } })).data.data;
    rows.push(...(pageData[key] ?? []));
  }
  return { rows, total: first.total ?? rows.length };
}

// ---------------------------------------------------------------------------
// Encaisser drawer
// ---------------------------------------------------------------------------

export function EncaisserDrawer({ item, onClose, onPaid }) {
  const [serverError, setServerError] = useState('');
  const reste = item ? Number(item.reste_a_payer) : 0;

  const schema = useMemo(() => encaisserSchema(reste), [reste]);
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    reset,
    watch,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(schema),
    mode: 'onBlur',
    defaultValues: { montant: '', mode_paiement: 'especes', reference: '' },
  });

  useEffect(() => {
    if (item) {
      reset({ montant: String(item.reste_a_payer), mode_paiement: 'especes', reference: '' });
      setServerError('');
    }
  }, [item, reset]);

  const montantWatch = watch('montant');
  const modeWatch = watch('mode_paiement');
  const statutCalcule = statutCalculePourMontant(montantWatch, reste);
  const montantNum = Number(String(montantWatch ?? '').replace(',', '.'));
  const resteAfter = Number.isFinite(montantNum) ? Math.round((reste - montantNum) * 100) / 100 : reste;

  const mutation = useMutation({
    mutationFn: async (values) =>
      (await api.post('/paiements', {
        consultation_id: item.consultation_id,
        montant: values.montant,
        mode_paiement: values.mode_paiement,
        statut: statutCalculePourMontant(values.montant, reste) ?? 'partiel',
        reference: values.reference?.trim() ? values.reference.trim() : undefined,
      })).data.data.paiement,
    onSuccess: (paiement) => {
      onPaid(paiement, item);
    },
    onError: (error) => {
      const message = getApiErrorMessage(error, "L'encaissement a échoué.");
      if (error?.response?.status === 409) {
        // Overpayment (race): inline on the amount field.
        setError('montant', { type: 'manual', message });
      } else {
        setServerError(message);
      }
    },
  });

  if (!item) return null;

  const patientName = `${item.patient?.prenom ?? ''} ${item.patient?.nom ?? ''}`.trim();

  return (
    <Drawer open={Boolean(item)} onClose={onClose} title="Encaisser un paiement" className="max-w-md">
      <form onSubmit={handleSubmit((v) => mutation.mutate(v))} noValidate>
        {/* Recap */}
        <div className="mb-5 rounded-card border border-line bg-surfacemuted px-4 py-3.5">
          <div className="flex items-center gap-3">
            <Avatar name={patientName} />
            <div className="min-w-0 leading-tight">
              <p className="truncate text-sm font-medium text-ink">{patientName}</p>
              <p className="text-xs tabular-nums text-inkmuted">
                {item.patient?.cin ? `CIN ${item.patient.cin} · ` : ''}
                Consultation du {formatDateShortFr(item.date_consultation)}
              </p>
              <p className="truncate text-xs text-inkmuted">
                {formatDisplayName({ ...item.medecin, role: 'medecin' })}
                {item.medecin?.specialite ? ` · ${item.medecin.specialite}` : ''}
              </p>
            </div>
          </div>
          <dl className="mt-3.5 space-y-1.5 border-t border-line pt-3 text-sm">
            <div className="flex justify-between"><dt className="text-inkmuted">Tarif</dt><dd className="tabular-nums text-ink">{formatMoney(item.tarif)}</dd></div>
            <div className="flex justify-between"><dt className="text-inkmuted">Déjà payé</dt><dd className="tabular-nums text-ink">{formatMoney(item.total_paye)}</dd></div>
            <div className="flex justify-between font-semibold"><dt className="text-ink">Reste à payer</dt><dd className="tabular-nums text-warning">{formatMoney(reste)}</dd></div>
          </dl>
        </div>

        {serverError ? (
          <div role="alert" className="mb-4 rounded-control border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">
            {serverError}
          </div>
        ) : null}

        <FormField label="Montant encaissé" htmlFor="encaissement-montant" error={errors.montant?.message} required>
          <div className="flex gap-2">
            <Input
              id="encaissement-montant"
              inputMode="decimal"
              placeholder={String(reste)}
              hasError={Boolean(errors.montant)}
              {...register('montant')}
            />
            <Button
              type="button"
              variant="secondary"
              className="shrink-0"
              onClick={() => setValue('montant', String(reste), { shouldDirty: true, shouldValidate: true })}
            >
              Solder
            </Button>
          </div>
        </FormField>

        <div className="mt-4">
          <span className="mb-1.5 block text-sm font-medium text-ink" id="encaissement-mode-label">
            Mode de paiement <span className="text-danger" aria-hidden="true">*</span>
          </span>
          <div role="radiogroup" aria-labelledby="encaissement-mode-label" className="flex flex-wrap gap-1.5">
            {MODES.map((mode) => {
              const selected = modeWatch === mode.value;
              return (
                <button
                  key={mode.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setValue('mode_paiement', mode.value, { shouldDirty: true })}
                  className={cn(
                    'inline-flex h-10 items-center gap-1.5 rounded-control border px-3 text-sm font-medium transition-colors duration-150 ease-out',
                    selected
                      ? 'border-primary bg-primary text-white shadow-buttonprimary'
                      : 'border-line bg-surface text-inksecondary hover:border-primary/50 hover:bg-primary-soft hover:text-primary-hover'
                  )}
                >
                  <mode.icon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  {mode.label}
                </button>
              );
            })}
          </div>
          {errors.mode_paiement?.message ? (
            <p role="alert" className="mt-1.5 text-[13px] text-danger">{errors.mode_paiement.message}</p>
          ) : null}
        </div>

        <div className="mt-4">
          <FormField label="Référence (optionnel)" htmlFor="encaissement-reference" error={errors.reference?.message}>
            <Input id="encaissement-reference" placeholder="N° de chèque, référence carte…" {...register('reference')} />
          </FormField>
        </div>

        {/* Computed status preview */}
        <div className="mt-5 flex items-center justify-between rounded-control border border-line bg-surfacemuted px-3.5 py-2.5" role="status">
          <span className="text-sm text-inksecondary">Statut calculé</span>
          {statutCalcule ? (
            <span className="flex items-center gap-2">
              <StatusBadge kind="paiement" status={statutCalcule} />
              <span className="text-xs tabular-nums text-inkmuted">
                Reste après : {formatMoney(Math.max(resteAfter, 0))}
              </span>
            </span>
          ) : (
            <span className="text-sm text-inkmuted">—</span>
          )}
        </div>

        <div className="mt-6 flex gap-2 border-t border-line pt-4">
          <Button variant="secondary" className="flex-1" type="button" onClick={onClose} disabled={isSubmitting || mutation.isPending}>
            Annuler
          </Button>
          <Button type="submit" className="flex-1" loading={isSubmitting || mutation.isPending} disabled={!statutCalcule}>
            Encaisser {montantNum > 0 ? formatMoney(montantNum) : ''}
          </Button>
        </div>
      </form>
    </Drawer>
  );
}

// ---------------------------------------------------------------------------
// Receipt dialog (printable)
// ---------------------------------------------------------------------------

function ReceiptDialog({ paiement, contexte, onClose }) {
  if (!paiement) return null;
  const resteAfter = contexte
    ? Math.round((Number(contexte.reste_a_payer) - Number(paiement.montant)) * 100) / 100
    : null;

  return (
    <Modal
      open={Boolean(paiement)}
      onClose={onClose}
      title="Reçu de paiement"
      className="max-w-lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Fermer</Button>
          <Button icon={Printer} onClick={() => window.print()}>Imprimer</Button>
        </>
      }
    >
      <div id="recu-paiement" className="rounded-card border border-line bg-surface p-6 shadow-card">
        <div className="flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2.5">
            <LogoMark className="h-8 w-8" />
            <span className="leading-tight">
              <span className="block font-display text-base font-bold text-ink">Shifa</span>
              <span className="block text-[11px] text-inkmuted">Votre santé, simplifiée</span>
            </span>
          </span>
          <span className="text-right text-xs leading-4 text-inkmuted">
            Reçu n° {paiement.id}
            <span className="block tabular-nums">{formatDateFr(paiement.date_paiement ?? new Date())} à {formatTimeFr(paiement.date_paiement ?? new Date())}</span>
          </span>
        </div>

        <h3 className="mt-5 font-display text-xl font-medium text-ink">Reçu de paiement</h3>

        <dl className="mt-4 space-y-2.5 text-sm leading-6">
          <div className="flex justify-between gap-4">
            <dt className="text-inkmuted">Patient</dt>
            <dd className="font-medium text-ink">{paiement.patient_nom ?? contexte?.patient?.prenom + ' ' + contexte?.patient?.nom}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-inkmuted">Consultation</dt>
            <dd className="tabular-nums text-ink">{formatDateFr(paiement.consultation_date ?? contexte?.date_consultation)}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-inkmuted">Médecin</dt>
            <dd className="text-ink">{paiement.medecin_nom ?? ''}{paiement.specialite ? ` · ${paiement.specialite}` : ''}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-inkmuted">Mode de paiement</dt>
            <dd className="text-ink">{MODE_PAIEMENT_LABELS[paiement.mode_paiement] ?? paiement.mode_paiement}</dd>
          </div>
          {paiement.reference ? (
            <div className="flex justify-between gap-4">
              <dt className="text-inkmuted">Référence</dt>
              <dd className="tabular-nums text-ink">{paiement.reference}</dd>
            </div>
          ) : null}
          <div className="flex justify-between gap-4 border-t border-line pt-2.5">
            <dt className="font-medium text-ink">Montant encaissé</dt>
            <dd className="font-display text-lg font-semibold tabular-nums text-ink">{formatMoney(paiement.montant)}</dd>
          </div>
          {resteAfter !== null ? (
            <div className="flex justify-between gap-4">
              <dt className="text-inkmuted">Reste à payer après ce paiement</dt>
              <dd className={cn('font-medium tabular-nums', resteAfter > 0 ? 'text-warning' : 'text-success')}>
                {formatMoney(Math.max(resteAfter, 0))}
              </dd>
            </div>
          ) : null}
          <div className="flex items-center justify-between gap-4">
            <dt className="text-inkmuted">Statut</dt>
            <dd><StatusBadge kind="paiement" status={paiement.statut} /></dd>
          </div>
        </dl>

        <p className="mt-5 border-t border-line pt-3 text-center text-xs text-inkmuted">
          Merci de votre confiance. Ce reçu fait foi de l'encaissement — Shifa.
        </p>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Corriger le statut (admin)
// ---------------------------------------------------------------------------

function CorrigerStatutDialog({ paiement, onClose, onCorrected }) {
  const queryClient = useQueryClient();
  const [statut, setStatut] = useState('paye');
  const [serverError, setServerError] = useState('');

  useEffect(() => {
    if (paiement) {
      setStatut(paiement.statut);
      setServerError('');
    }
  }, [paiement]);

  const mutation = useMutation({
    mutationFn: async () => (await api.patch(`/paiements/${paiement.id}/statut`, { statut })).data.data.paiement,
    onSuccess: () => {
      toast.success('Statut du paiement corrigé.');
      queryClient.invalidateQueries({ queryKey: ['paiements'] });
      onClose?.();
      onCorrected?.();
    },
    onError: (error) => setServerError(getApiErrorMessage(error, 'La correction a échoué.')),
  });

  return (
    <Modal
      open={Boolean(paiement)}
      onClose={onClose}
      title="Corriger le statut"
      description={
        paiement
          ? `Paiement de ${formatMoney(paiement.montant)} (${paiement.patient_nom ?? ''}) — statut actuel : ${paiement.statut}.`
          : undefined
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={mutation.isPending}>Annuler</Button>
          <Button onClick={() => mutation.mutate()} loading={mutation.isPending}>Confirmer la correction</Button>
        </>
      }
    >
      {serverError ? (
        <div role="alert" className="mb-4 rounded-control border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">{serverError}</div>
      ) : null}
      <FormField label="Nouveau statut" htmlFor="corriger-statut" required>
        <Select id="corriger-statut" value={statut} onChange={(e) => setStatut(e.target.value)}>
          <option value="paye">Payé</option>
          <option value="partiel">Partiel</option>
          <option value="impaye">Impayé</option>
        </Select>
      </FormField>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export function PaiementsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [encaissementItem, setEncaissementItem] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const [toCorrect, setToCorrect] = useState(null);
  const [exporting, setExporting] = useState(false);

  const tab = searchParams.get('tab') === 'historique' ? 'historique' : 'a-encaisser';
  const page = Math.max(1, Number(searchParams.get('page')) || 1);
  const isAdmin = user?.role === 'admin';

  // À encaisser filters
  const search = searchParams.get('search') ?? '';
  const medecinId = searchParams.get('medecin_id') ?? '';
  const dateFrom = searchParams.get('date_from') ?? '';
  const dateTo = searchParams.get('date_to') ?? '';
  // Historique filters
  const histStatut = searchParams.get('statut') ?? '';
  const histMode = searchParams.get('mode_paiement') ?? '';
  const histPatientId = searchParams.get('patient_id') ?? '';
  const histFrom = searchParams.get('hist_from') ?? '';
  const histTo = searchParams.get('hist_to') ?? '';
  const [selectedPatient, setSelectedPatient] = useState(null);

  const updateParams = (updates) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(updates)) {
      if (value === '' || value === null || value === undefined) next.delete(key);
      else next.set(key, String(value));
    }
    setSearchParams(next, { replace: true });
  };

  // --- Summary derivations (all from API data, paginated through) ----------
  const resumeAEncQ = useQuery({
    queryKey: ['paiements', 'resume', 'a-encaisser'],
    queryFn: () => fetchAllPages('/paiements/a-encaisser', {}),
  });
  const totalAEncaisser = (resumeAEncQ.data?.rows ?? []).reduce((acc, r) => acc + Number(r.reste_a_payer || 0), 0);
  const nbDossiers = resumeAEncQ.data?.total ?? 0;

  const encaisseRangeQ = useQuery({
    queryKey: ['paiements', 'resume', 'periode', 'mois'],
    queryFn: async () => {
      const month = await fetchAllPages('/paiements', {
        date_debut: `${monthStartString()}T00:00:00`,
        date_fin: `${todayString()}T23:59:59`,
      });
      const today = await fetchAllPages('/paiements', {
        date_debut: `${todayString()}T00:00:00`,
        date_fin: `${todayString()}T23:59:59`,
      });
      const sum = (rows) => rows.filter((r) => r.statut === 'paye' || r.statut === 'partiel').reduce((a, r) => a + Number(r.montant || 0), 0);
      return { mois: sum(month.rows), jour: sum(today.rows) };
    },
  });

  // --- À encaisser list ------------------------------------------------------
  const aEncQ = useQuery({
    queryKey: ['paiements', 'a-encaisser', page, search, medecinId, dateFrom, dateTo],
    queryFn: async () =>
      (await api.get('/paiements/a-encaisser', {
        params: {
          page, limit: LIMIT,
          ...(search ? { search } : {}),
          ...(medecinId ? { medecin_id: medecinId } : {}),
          ...(dateFrom ? { date_debut: `${dateFrom}T00:00:00` } : {}),
          ...(dateTo ? { date_fin: `${dateTo}T23:59:59` } : {}),
        },
      })).data.data,
    enabled: tab === 'a-encaisser',
  });

  // --- Historique list -------------------------------------------------------
  const patientByIdQ = useQuery({
    queryKey: ['patients', histPatientId],
    queryFn: async () => (await api.get(`/patients/${histPatientId}`)).data.data,
    enabled: Boolean(histPatientId && !selectedPatient),
  });
  const filterPatient = selectedPatient ?? patientByIdQ.data?.patient ?? null;

  const histQ = useQuery({
    queryKey: ['paiements', 'historique', page, histPatientId, histStatut, histMode, histFrom, histTo],
    queryFn: async () =>
      (await api.get('/paiements', {
        params: {
          page, limit: LIMIT,
          ...(histPatientId ? { patient_id: histPatientId } : {}),
          ...(histStatut ? { statut: histStatut } : {}),
          ...(histMode ? { mode_paiement: histMode } : {}),
          ...(histFrom ? { date_debut: `${histFrom}T00:00:00` } : {}),
          ...(histTo ? { date_fin: `${histTo}T23:59:59` } : {}),
        },
      })).data.data,
    enabled: tab === 'historique',
  });

  const medecinsQ = useQuery({
    queryKey: ['medecins', 'paiements-options'],
    queryFn: async () => (await api.get('/medecins')).data.data,
    enabled: tab === 'a-encaisser',
  });
  const medecins = medecinsQ.data?.medecins ?? [];

  const handlePaid = (paiement, contexte) => {
    setEncaissementItem(null);
    queryClient.invalidateQueries({ queryKey: ['paiements'] });
    toast.success('Paiement enregistré avec succès.');
    setReceipt({ paiement, contexte });
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const { rows } = await fetchAllPages('/paiements', {
        ...(histPatientId ? { patient_id: histPatientId } : {}),
        ...(histStatut ? { statut: histStatut } : {}),
        ...(histMode ? { mode_paiement: histMode } : {}),
        ...(histFrom ? { date_debut: `${histFrom}T00:00:00` } : {}),
        ...(histTo ? { date_fin: `${histTo}T23:59:59` } : {}),
      });
      const escape = (v) => `"${String(v ?? '').replaceAll('"', '""')}"`;
      const header = ['Date', 'Patient', 'Médecin', 'Montant (MAD)', 'Mode', 'Statut', 'Encaissé par', 'Référence'];
      const lines = rows.map((r) => [
        r.date_paiement ? `${formatDateShortFr(r.date_paiement)} ${formatTimeFr(r.date_paiement)}` : '',
        r.patient_nom ?? '',
        r.medecin_nom ?? '',
        String(Number(r.montant).toFixed(2)).replace('.', ','),
        MODE_PAIEMENT_LABELS[r.mode_paiement] ?? r.mode_paiement ?? '',
        r.statut ?? '',
        r.encaisse_par_nom ?? '',
        r.reference ?? '',
      ].map(escape).join(';'));
      const csv = `﻿${[header.map(escape).join(';'), ...lines].join('\n')}`;
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `paiements-${todayString()}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`Export CSV : ${rows.length} paiement(s).`);
    } catch {
      toast.error("L'export CSV a échoué.");
    } finally {
      setExporting(false);
    }
  };

  const aEncRows = aEncQ.data?.a_encaisser ?? [];
  const histRows = histQ.data?.paiements ?? [];

  return (
    <div>
      <PageHeader
        title="Paiements"
        description="Encaissez les soldes restants et consultez l'historique des paiements."
      />

      {/* Summary cards */}
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total à encaisser" value={resumeAEncQ.data ? totalAEncaisser : undefined} formatValue={formatMoney} icon={Wallet} loading={resumeAEncQ.isPending} />
        <StatCard label="Encaissé aujourd'hui" value={encaisseRangeQ.data?.jour} formatValue={formatMoney} icon={Banknote} loading={encaisseRangeQ.isPending} />
        <StatCard label="Encaissé ce mois" value={encaisseRangeQ.data?.mois} formatValue={formatMoney} icon={CircleDollarSign} loading={encaisseRangeQ.isPending} />
        <StatCard label="Dossiers impayés" value={resumeAEncQ.data?.total} icon={ReceiptText} loading={resumeAEncQ.isPending} />
      </div>

      <Tabs
        tabs={[
          { id: 'a-encaisser', label: 'À encaisser' },
          { id: 'historique', label: 'Historique' },
        ]}
        value={tab}
        onChange={(next) => updateParams({ tab: next === 'historique' ? 'historique' : '', page: '' })}
        className="mb-4"
      />

      {tab === 'a-encaisser' ? (
        <>
          <div className="mb-4 grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1.25fr)_minmax(150px,1fr)_minmax(150px,1fr)]">
            <SearchInput
              value={search}
              onChange={(v) => updateParams({ search: v, page: '' })}
              placeholder="Rechercher (nom, CIN, téléphone)…"
              label="Rechercher un patient"
              className="min-w-0"
            />
            <div className="min-w-0">
              <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">Médecin</span>
              <Select aria-label="Filtrer par médecin" value={medecinId} onChange={(e) => updateParams({ medecin_id: e.target.value, page: '' })}>
                <option value="">Tous les médecins</option>
                {medecins.map((m) => (
                  <option key={m.id} value={m.id}>{formatDisplayName({ ...m, role: 'medecin' })}</option>
                ))}
              </Select>
            </div>
            <div className="min-w-0">
              <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">Du</span>
              <DateField aria-label="Date de début" value={dateFrom} onChange={(e) => updateParams({ date_from: e.target.value, page: '' })} />
            </div>
            <div className="min-w-0">
              <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">Au</span>
              <DateField aria-label="Date de fin" value={dateTo} onChange={(e) => updateParams({ date_to: e.target.value, page: '' })} />
            </div>
          </div>

          <Card>
            <div className="hidden md:block">
              <table className="w-full border-collapse text-left text-sm">
                <thead className="sticky top-0 bg-surfacemuted/80">
                  <tr className="border-b border-line">
                    <th scope="col" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-inksecondary">Patient</th>
                    <th scope="col" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-inksecondary">Consultation</th>
                    <th scope="col" className="px-4 py-3 text-right text-[11px] font-semibold uppercase tracking-[0.08em] text-inksecondary">Tarif</th>
                    <th scope="col" className="px-4 py-3 text-right text-[11px] font-semibold uppercase tracking-[0.08em] text-inksecondary">Déjà payé</th>
                    <th scope="col" className="px-4 py-3 text-right text-[11px] font-semibold uppercase tracking-[0.08em] text-inksecondary">Reste</th>
                    <th scope="col" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-inksecondary">Statut</th>
                    <th scope="col" className="w-36 px-4 py-3 text-right text-[11px] font-semibold uppercase tracking-[0.08em] text-inksecondary">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {aEncQ.isPending ? (
                    Array.from({ length: 6 }).map((_, i) => (
                      <tr key={i} className="border-b border-line last:border-0"><td colSpan={7} className="px-4 py-3"><Skeleton className="h-9 w-full" /></td></tr>
                    ))
                  ) : aEncRows.map((item) => (
                    <tr key={item.consultation_id} className="h-14 border-b border-line transition-colors duration-150 ease-out last:border-0 hover:bg-surfacemuted/70">
                      <td className="px-4 py-3.5">
                        <span className="inline-flex items-center gap-2.5">
                          <Avatar name={`${item.patient.prenom} ${item.patient.nom}`} size="sm" />
                          <span className="leading-tight">
                            <span className="block text-sm font-medium text-ink">{item.patient.prenom} {item.patient.nom}</span>
                            <span className="block text-xs tabular-nums text-inkmuted">{item.patient.cin ?? 'Sans CIN'}</span>
                          </span>
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="block tabular-nums text-ink">{formatDateShortFr(item.date_consultation)}</span>
                        <span className="block text-xs text-inkmuted">
                          {formatDisplayName({ ...item.medecin, role: 'medecin' })}
                          {item.medecin.specialite ? ` · ${item.medecin.specialite}` : ''}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums text-ink">{formatMoney(item.tarif)}</td>
                      <td className="px-4 py-3.5 text-right tabular-nums text-inksecondary">{formatMoney(item.total_paye)}</td>
                      <td className="px-4 py-3.5 text-right font-semibold tabular-nums text-warning">{formatMoney(item.reste_a_payer)}</td>
                      <td className="px-4 py-3.5"><StatusBadge kind="paiement" status={item.statut_calcule} /></td>
                      <td className="px-4 py-3.5 text-right">
                        <Button size="sm" icon={Banknote} onClick={() => setEncaissementItem(item)}>Encaisser</Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="divide-y divide-line md:hidden">
              {aEncQ.isPending ? (
                <div className="space-y-3 p-4"><Skeleton className="h-20 w-full" /><Skeleton className="h-20 w-full" /></div>
              ) : aEncRows.map((item) => (
                <div key={item.consultation_id} className="px-4 py-3.5">
                  <div className="flex items-start gap-3">
                    <Avatar name={`${item.patient.prenom} ${item.patient.nom}`} />
                    <div className="min-w-0 flex-1 leading-tight">
                      <p className="text-sm font-medium text-ink">{item.patient.prenom} {item.patient.nom}</p>
                      <p className="mt-0.5 text-xs tabular-nums text-inkmuted">
                        {item.patient.cin ? `CIN ${item.patient.cin} · ` : ''}
                        {formatDateShortFr(item.date_consultation)} · {formatDisplayName({ ...item.medecin, role: 'medecin' })}
                      </p>
                      <p className="mt-1.5 flex flex-wrap items-center gap-2 text-sm">
                        <span className="tabular-nums text-inkmuted">Tarif {formatMoney(item.tarif)}</span>
                        <span className="tabular-nums text-inkmuted">Payé {formatMoney(item.total_paye)}</span>
                        <span className="font-semibold tabular-nums text-warning">Reste {formatMoney(item.reste_a_payer)}</span>
                      </p>
                    </div>
                    <StatusBadge kind="paiement" status={item.statut_calcule} />
                  </div>
                  <Button className="mt-3 w-full" icon={Banknote} onClick={() => setEncaissementItem(item)}>Encaisser</Button>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-3">
              <span className="text-sm tabular-nums text-inkmuted">
                {(aEncQ.data?.total ?? 0) > 0
                  ? `${(page - 1) * LIMIT + 1}–${Math.min(page * LIMIT, aEncQ.data.total)} sur ${aEncQ.data.total}`
                  : '0 dossier'}
              </span>
              <Pagination page={page} totalPages={aEncQ.data?.totalPages ?? 1} onChange={(p) => updateParams({ page: p })} />
            </div>
          </Card>

          {!aEncQ.isPending && !aEncQ.isError && aEncRows.length === 0 ? (
            <div className="mt-4">
              <EmptyState illustrated title="Aucun solde en attente" description="Toutes les consultations affichées sont soldées pour ces critères." />
            </div>
          ) : null}
          {aEncQ.isError ? (
            <div className="mt-4">
              <EmptyState icon={TriangleAlert} title="Impossible de charger les soldes" description="Une erreur est survenue. Vérifiez votre connexion, puis réessayez." action={<Button variant="secondary" onClick={() => aEncQ.refetch()}>Réessayer</Button>} />
            </div>
          ) : null}
        </>
      ) : (
        <>
          <div className="mb-4 grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,0.95fr)_minmax(0,0.95fr)_minmax(0,1.1fr)_minmax(0,1.1fr)_auto] xl:grid-cols-[minmax(0,2fr)_minmax(140px,1.1fr)_minmax(140px,1.1fr)_minmax(150px,1fr)_minmax(150px,1fr)_auto]">
            <div className="min-w-0 sm:col-span-2 lg:col-span-1">
              <PatientSearchSelect
                label="Patient"
                value={filterPatient}
                onChange={(p) => {
                  setSelectedPatient(p);
                  updateParams({ patient_id: p ? p.id : '', page: '' });
                }}
              />
            </div>
            <div className="min-w-0">
              <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">Mode</span>
              <Select aria-label="Filtrer par mode de paiement" value={histMode} onChange={(e) => updateParams({ mode_paiement: e.target.value, page: '' })}>
                <option value="">Tous les modes</option>
                {Object.entries(MODE_PAIEMENT_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </Select>
            </div>
            <div className="min-w-0">
              <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">Statut</span>
              <Select aria-label="Filtrer par statut" value={histStatut} onChange={(e) => updateParams({ statut: e.target.value, page: '' })}>
                <option value="">Tous les statuts</option>
                <option value="paye">Payé</option>
                <option value="partiel">Partiel</option>
                <option value="impaye">Impayé</option>
              </Select>
            </div>
            <div className="min-w-0">
              <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">Du</span>
              <DateField aria-label="Date de début" value={histFrom} onChange={(e) => updateParams({ hist_from: e.target.value, page: '' })} />
            </div>
            <div className="min-w-0">
              <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">Au</span>
              <DateField aria-label="Date de fin" value={histTo} onChange={(e) => updateParams({ hist_to: e.target.value, page: '' })} />
            </div>
            <Button variant="secondary" icon={Download} className="justify-self-end whitespace-nowrap sm:col-span-2 lg:col-span-1" onClick={exportCsv} loading={exporting}>
              Exporter CSV
            </Button>
          </div>

          <Card>
            <div className="hidden md:block">
              <table className="w-full border-collapse text-left text-sm">
                <thead className="sticky top-0 bg-surfacemuted/80">
                  <tr className="border-b border-line">
                    <th scope="col" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-inksecondary">Date</th>
                    <th scope="col" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-inksecondary">Patient</th>
                    <th scope="col" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-inksecondary">Médecin</th>
                    <th scope="col" className="px-4 py-3 text-right text-[11px] font-semibold uppercase tracking-[0.08em] text-inksecondary">Montant</th>
                    <th scope="col" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-inksecondary">Mode</th>
                    <th scope="col" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-inksecondary">Statut</th>
                    <th scope="col" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-inksecondary">Encaissé par</th>
                    {isAdmin ? (
                      <th scope="col" className="w-16 px-4 py-3 text-right text-[11px] font-semibold uppercase tracking-[0.08em] text-inksecondary">Actions</th>
                    ) : null}
                  </tr>
                </thead>
                <tbody>
                  {histQ.isPending ? (
                    Array.from({ length: 6 }).map((_, i) => (
                      <tr key={i} className="border-b border-line last:border-0"><td colSpan={isAdmin ? 8 : 7} className="px-4 py-3"><Skeleton className="h-9 w-full" /></td></tr>
                    ))
                  ) : histRows.map((p) => (
                    <tr key={p.id} className="h-14 border-b border-line transition-colors duration-150 ease-out last:border-0 hover:bg-surfacemuted/70">
                      <td className="whitespace-nowrap px-4 py-3.5 tabular-nums text-ink">
                        {p.date_paiement ? formatDateShortFr(p.date_paiement) : '—'}
                        {p.date_paiement ? <span className="block text-xs text-inkmuted">{formatTimeFr(p.date_paiement)}</span> : null}
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="inline-flex items-center gap-2.5">
                          <Avatar name={p.patient_nom} size="sm" />
                          <span className="font-medium text-ink">{p.patient_nom}</span>
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="block text-ink">{formatDisplayName({ nom: p.medecin?.nom, prenom: p.medecin?.prenom, role: 'medecin' })}</span>
                        <span className="block text-xs text-inkmuted">{p.specialite ?? ''}</span>
                      </td>
                      <td className="px-4 py-3.5 text-right font-medium tabular-nums text-ink">{formatMoney(p.montant)}</td>
                      <td className="px-4 py-3.5 text-inksecondary">{MODE_PAIEMENT_LABELS[p.mode_paiement] ?? p.mode_paiement}</td>
                      <td className="px-4 py-3.5"><StatusBadge kind="paiement" status={p.statut} /></td>
                      <td className="px-4 py-3.5 text-inksecondary">{p.encaisse_par_nom ?? '—'}</td>
                      {isAdmin ? (
                        <td className="px-4 py-3.5 text-right">
                          <ActionsMenu
                            label="Corriger le statut"
                            items={[{ label: 'Corriger le statut', icon: ReceiptText, onClick: () => setToCorrect(p) }]}
                          />
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="divide-y divide-line md:hidden">
              {histQ.isPending ? (
                <div className="space-y-3 p-4"><Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" /></div>
              ) : histRows.map((p) => (
                <div key={p.id} className="flex items-start gap-3 px-4 py-3.5">
                  <Avatar name={p.patient_nom} />
                  <div className="min-w-0 flex-1 leading-tight">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
                      {p.patient_nom}
                      <StatusBadge kind="paiement" status={p.statut} />
                    </p>
                    <p className="mt-0.5 text-xs tabular-nums text-inkmuted">
                      {p.date_paiement ? `${formatDateShortFr(p.date_paiement)} · ${formatTimeFr(p.date_paiement)} · ` : ''}
                      {MODE_PAIEMENT_LABELS[p.mode_paiement] ?? p.mode_paiement}
                      {p.encaisse_par_nom ? ` · ${p.encaisse_par_nom}` : ''}
                    </p>
                    <p className="mt-1 text-sm font-medium tabular-nums text-ink">{formatMoney(p.montant)}</p>
                  </div>
                  {isAdmin ? (
                    <ActionsMenu label="Corriger le statut" items={[{ label: 'Corriger le statut', icon: ReceiptText, onClick: () => setToCorrect(p) }]} />
                  ) : null}
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-3">
              <span className="text-sm tabular-nums text-inkmuted">
                {(histQ.data?.total ?? 0) > 0
                  ? `${(page - 1) * LIMIT + 1}–${Math.min(page * LIMIT, histQ.data.total)} sur ${histQ.data.total}`
                  : '0 paiement'}
              </span>
              <Pagination page={page} totalPages={histQ.data?.totalPages ?? 1} onChange={(p) => updateParams({ page: p })} />
            </div>
          </Card>

          {!histQ.isPending && !histQ.isError && histRows.length === 0 ? (
            <div className="mt-4">
              <EmptyState illustrated title="Aucun paiement" description="Aucun paiement ne correspond à ces critères." />
            </div>
          ) : null}
          {histQ.isError ? (
            <div className="mt-4">
              <EmptyState icon={TriangleAlert} title="Impossible de charger l'historique" description="Une erreur est survenue. Vérifiez votre connexion, puis réessayez." action={<Button variant="secondary" onClick={() => histQ.refetch()}>Réessayer</Button>} />
            </div>
          ) : null}
        </>
      )}

      <EncaisserDrawer
        item={encaissementItem}
        onClose={() => setEncaissementItem(null)}
        onPaid={handlePaid}
      />
      <ReceiptDialog
        paiement={receipt?.paiement ?? null}
        contexte={receipt?.contexte ?? null}
        onClose={() => setReceipt(null)}
      />
      <CorrigerStatutDialog
        paiement={toCorrect}
        onClose={() => setToCorrect(null)}
        onCorrected={() => setToCorrect(null)}
      />
    </div>
  );
}
