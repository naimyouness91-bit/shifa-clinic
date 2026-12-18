import { Fragment, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarPlus2, Check, ChevronLeft, ChevronRight, Eye, FolderOpen, Plus, RotateCcw, TriangleAlert, X,
} from 'lucide-react';
import { toast } from 'sonner';
import api, { getApiErrorMessage } from '../../api/axios';
import { cn } from '../../lib/utils';
import { computeAge, formatDateFr, formatDateShortFr, formatDateTimeFr, formatMoney, formatPhone, formatTimeFr } from '../../lib/format';
import { formatDisplayName } from '../../lib/roles';
import { RDV_STATUS_COLORS } from '../../lib/chartPalette';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card } from '../../components/ui/Card';
import { Badge, StatusBadge } from '../../components/ui/Badge';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { DateField, Select } from '../../components/ui/Form';
import { Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from '../../components/ui/Table';
import { Pagination } from '../../components/ui/Pagination';
import { Skeleton, EmptyState } from '../../components/ui/Feedback';
import { ActionsMenu } from '../../components/ui/ActionsMenu';
import { ConfirmDialog } from '../../components/ui/Modal';
import { PatientSearchSelect } from '../../components/patients/PatientSearchSelect';
import { BookingDialog, ReporterDialog } from '../../components/rendezvous/BookingDialog';
import { Drawer } from '../../components/ui/Drawer';
import { DayGroupHeader, groupRowsByDay } from '../../components/ui/DayGroupHeader';
import { Tabs } from '../../components/ui/Tabs';
import { useAuth } from '../../context/AuthContext';

const PAGE_SIZES = [20, 50, 100];
const QUICK_TABS = [
  { id: 'aujourdhui', label: 'Aujourd’hui' },
  { id: 'a-venir', label: 'À venir' },
  { id: 'en-attente', label: 'En attente' },
  { id: 'tous', label: 'Tous' },
];
const STATUTS = ['en_attente', 'confirme', 'termine', 'annule', 'absent'];
const STATUT_LABELS = {
  en_attente: 'En attente', confirme: 'Confirmé', termine: 'Terminé', annule: 'Annulé', absent: 'Absent',
};

function todayString() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function shiftDate(dateStr, days) {
  const d = new Date(`${dateStr}T12:00:00`);
  d.setDate(d.getDate() + days);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
// Minute precision on purpose: stable within a render burst (query key).
function nowWallString() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${todayString()}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
}
function timeToMinutes(t) {
  const [h, m] = String(t).split(':').map(Number);
  return h * 60 + m;
}
function minutesToTime(total) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

function durationLabel(rdv) {
  const mins = Math.round((new Date(rdv.date_fin) - new Date(rdv.date_debut)) / 60000);
  if (!Number.isFinite(mins) || mins < 0) return '';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0 && m > 0) return `${h} h ${m}`;
  if (h > 0) return `${h} h`;
  return `${m} min`;
}

// Relative hint for today's rows: "en cours", "dans 2 h", "il y a 1 h"…
function todayHint(rdv, now) {
  const day = String(rdv.date_debut).slice(0, 10);
  if (day !== todayStringFrom(now)) return null;
  const start = new Date(rdv.date_debut);
  const end = new Date(rdv.date_fin);
  if (now >= start && now < end) return 'en cours';
  if (now < start) {
    const mins = Math.round((start - now) / 60000);
    return mins < 60 ? `dans ${mins} min` : `dans ${Math.floor(mins / 60)} h`;
  }
  const mins = Math.round((now - end) / 60000);
  return mins < 60 ? `il y a ${mins} min` : `il y a ${Math.floor(mins / 60)} h`;
}

function todayStringFrom(d) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// "7 ans", "8 mois" under 2 years (drawer patient age).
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

const AGENDA_STEP = 30;

// Segmented control (Liste | Agenda du jour)
function SegmentedControl({ value, onChange }) {
  return (
    <div className="inline-flex rounded-control border border-line bg-surfacemuted p-1" role="tablist" aria-label="Vue des rendez-vous">
      {[
        { id: 'liste', label: 'Liste' },
        { id: 'agenda', label: 'Agenda du jour' },
      ].map((option) => (
        <button
          key={option.id}
          type="button"
          role="tab"
          aria-selected={value === option.id}
          onClick={() => onChange(option.id)}
          className={cn(
            'h-8 rounded-control px-3.5 text-sm font-medium transition-colors duration-150 ease-out',
            value === option.id
              ? 'bg-surface text-ink shadow-card'
              : 'text-inksecondary hover:text-ink'
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

const AGENDA_HATCH =
  'repeating-linear-gradient(45deg, rgba(127,127,127,0.16) 0px, rgba(127,127,127,0.16) 1px, transparent 1px, transparent 8px)';

function AgendaDoctorHeader({ medecin, style }) {
  const fullName = formatDisplayName({ nom: medecin.nom, prenom: medecin.prenom, role: 'medecin' });
  const occ = medecin.occupation ?? { reservees: 0, total: 0 };
  const pct = occ.total > 0 ? Math.round((occ.reservees / occ.total) * 100) : 0;
  return (
    <div className="sticky top-0 z-20 border-b border-l border-line bg-surface" style={style} title={fullName}>
      <div className="flex items-start gap-2 px-2.5 pb-1 pt-2.5">
        <Avatar name={`${medecin.prenom} ${medecin.nom}`} size="sm" />
        <div className="min-w-0 flex-1 leading-tight">
          <p className="text-sm font-medium leading-4 text-ink">{fullName}</p>
          <p className="text-xs leading-4 text-inkmuted">{medecin.specialite ?? ''}</p>
        </div>
        <span
          className="shrink-0 rounded-full bg-surfacemuted px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-inksecondary"
          aria-label={`Occupation : ${occ.reservees} sur ${occ.total} créneaux réservés`}
        >
          {occ.reservees}/{occ.total}
        </span>
      </div>
      <div className="mx-2.5 mb-2.5 h-1 overflow-hidden rounded-full bg-surfacemuted" aria-hidden="true">
        <div
          className={cn('h-full rounded-full transition-[width] duration-150 ease-out', pct > 80 ? 'bg-warning' : 'bg-primary')}
          style={{ width: `${Math.min(100, pct)}%` }}
        />
      </div>
    </div>
  );
}

function AgendaColumnBody({ medecin, dateStr, rangeStartMin, slots, isTodayView, nowTick, onSlotClick, onRdvClick, onConfirmRdv, confirmPendingFor }) {
  const nowMinutes = nowTick.getHours() * 60 + nowTick.getMinutes() + nowTick.getSeconds() / 60;
  const slotEndDate = (t) => new Date(`${dateStr}T${minutesToTime(t)}:00`);
  const inShift = (t) =>
    (medecin.horaires ?? []).some(
      (h) => timeToMinutes(h.heure_debut) <= t && timeToMinutes(h.heure_fin) >= t + 30
    );
  const slotTaken = (t) =>
    (medecin.rendez_vous ?? []).some((r) => {
      const s = timeToMinutes(String(r.date_debut).split('T')[1] ?? '');
      const e = timeToMinutes(String(r.date_fin).split('T')[1] ?? '');
      return t < e && t + 30 > s;
    });

  return (
    <div className="relative border-l border-line">
      {slots.map((t) => {
        if (!inShift(t) || slotTaken(t)) {
          return (
            <div
              key={t}
              data-agenda-slot={minutesToTime(t)}
              className="h-14 border-b border-line/60"
              style={!inShift(t) ? { backgroundImage: AGENDA_HATCH } : undefined}
              aria-hidden="true"
            />
          );
        }
        const past = isTodayView && slotEndDate(t + 30) <= nowTick;
        const label = minutesToTime(t);
        return (
          <button
            key={t}
            data-agenda-slot={minutesToTime(t)}
            type="button"
            disabled={past}
            aria-label={`Créneau libre ${label} avec ${formatDisplayName({ nom: medecin.nom, prenom: medecin.prenom, role: 'medecin' })}`}
            onClick={() => onSlotClick(medecin, t)}
            className={cn(
              'group flex h-14 w-full items-start justify-start border-b border-line/60 p-1.5 text-left transition-colors duration-150 ease-out',
              past ? 'cursor-default' : 'hover:bg-primary-soft/60 dark:hover:bg-primary-softdark/60'
            )}
          >
            <span
              className={cn(
                'inline-flex items-center gap-0.5 text-[11px] font-medium tabular-nums',
                past ? 'text-inkmuted/50' : 'text-primary opacity-0 group-hover:opacity-100 dark:text-teal-300'
              )}
            >
              {past ? label : (<><Plus className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />{label}</>)}
            </span>
          </button>
        );
      })}

      {(medecin.rendez_vous ?? []).map((rdv) => {
        const startMin = timeToMinutes(String(rdv.date_debut).split('T')[1] ?? '');
        const durMin = Math.max(1, Math.round((new Date(rdv.date_fin) - new Date(rdv.date_debut)) / 60000));
        const topRem = ((startMin - rangeStartMin) / 30) * 3.5;
        const heightRem = Math.max(1, Math.round(durMin / 30)) * 3.5;
        const outsideShift = !(medecin.horaires ?? []).some(
          (h) => startMin >= timeToMinutes(h.heure_debut) && startMin < timeToMinutes(h.heure_fin)
        );
        const patientName = `${rdv.patient.prenom} ${rdv.patient.nom}`.trim();
        const pending = confirmPendingFor(rdv.id);
        return (
          <div
            key={rdv.id}
            role="button"
            tabIndex={0}
            aria-label={`Voir le détail du rendez-vous de ${patientName}`}
            title={outsideShift ? 'Hors horaires' : undefined}
            className="absolute left-1 right-1 z-10 cursor-pointer overflow-hidden rounded-control border border-line border-l-[3px] bg-surface px-2 py-1 shadow-card transition-shadow duration-150 ease-out hover:shadow-pop"
            style={{
              top: `calc(${topRem}rem + 2px)`,
              height: `calc(${heightRem}rem - 4px)`,
              borderLeftColor: RDV_STATUS_COLORS[rdv.statut] ?? '#94a3b8',
            }}
            onClick={() => onRdvClick(rdv.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && e.target === e.currentTarget) {
                e.preventDefault();
                onRdvClick(rdv.id);
              }
            }}
          >
            <div className="flex items-center gap-1.5">
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ background: RDV_STATUS_COLORS[rdv.statut] ?? '#94a3b8' }}
                aria-hidden="true"
              />
              <span className="sr-only">Statut : {STATUT_LABELS[rdv.statut] ?? rdv.statut}</span>
              <p className="min-w-0 flex-1 truncate text-[13px] font-medium leading-4 text-ink" title={patientName}>
                {patientName}
              </p>
              {outsideShift ? (
                <span className="inline-flex shrink-0 text-warning" title="Hors horaires" aria-label="Hors horaires">
                  <TriangleAlert className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                </span>
              ) : null}
              {rdv.statut === 'en_attente' ? (
                <button
                  type="button"
                  disabled={pending}
                  aria-label={`Confirmer le rendez-vous de ${patientName}`}
                  title="Confirmer"
                  onClick={(e) => {
                    e.stopPropagation();
                    onConfirmRdv(rdv);
                  }}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary-hover transition-colors duration-150 ease-out hover:bg-primary-soft/60 disabled:opacity-60 dark:bg-primary-softdark dark:text-primary-ring dark:hover:bg-primary-softdark/70"
                >
                  <Check className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden="true" />
                </button>
              ) : null}
            </div>
            <p className="truncate text-[11px] tabular-nums leading-4 text-inkmuted">
              {formatTimeFr(rdv.date_debut)} – {formatTimeFr(rdv.date_fin)}
            </p>
            {heightRem >= 7 && rdv.motif ? (
              <p className="truncate text-[11px] leading-4 text-inksecondary" title={rdv.motif}>{rdv.motif}</p>
            ) : null}
          </div>
        );
      })}

      {isTodayView && nowMinutes >= rangeStartMin && nowMinutes < rangeStartMin + slots.length * 30 ? (
        <div
          data-now-line
          className="pointer-events-none absolute left-0 right-0 z-20 border-t-2 border-primary"
          style={{ top: `${((nowMinutes - rangeStartMin) / 30) * 3.5}rem` }}
          aria-hidden="true"
        />
      ) : null}
    </div>
  );
}

function AgendaGrid({ medecins, dateStr, rangeStartMin, slots, isTodayView, nowTick, onSlotClick, onRdvClick, onConfirmRdv, confirmPendingFor, mobile = false }) {
  const nowMinutes = nowTick.getHours() * 60 + nowTick.getMinutes() + nowTick.getSeconds() / 60;
  const showNow = isTodayView && nowMinutes >= rangeStartMin && nowMinutes < rangeStartMin + slots.length * 30;
  const columnProps = { dateStr, rangeStartMin, slots, isTodayView, nowTick, onSlotClick, onRdvClick, onConfirmRdv, confirmPendingFor };
  return (
    <div
      className="grid w-full"
      style={{
        gridTemplateColumns: mobile ? '64px minmax(0, 1fr)' : `64px repeat(${medecins.length}, minmax(200px, 1fr))`,
        gridTemplateRows: `auto repeat(${slots.length}, 3.5rem)`,
      }}
    >
      <div className="sticky left-0 top-0 z-30 border-b border-r border-line bg-surface" aria-hidden="true" />
      {medecins.map((m, i) => (
        <AgendaDoctorHeader key={m.id} medecin={m} style={{ gridColumn: i + 2, gridRow: 1 }} />
      ))}
      <div
        className="sticky left-0 z-10 border-r border-line bg-surface"
        style={{ gridColumn: 1, gridRow: `2 / ${slots.length + 2}` }}
        aria-hidden="true"
      >
        <div className="relative h-full">
          {slots.map((t, i) => (
            <span
              key={t}
              data-agenda-label={minutesToTime(t)}
              className="absolute right-2 text-[11px] tabular-nums text-inkmuted"
              style={{ top: `calc(${i * 3.5}rem + 4px)` }}
            >
              {minutesToTime(t)}
            </span>
          ))}
          {showNow ? (
            <span
              className="absolute -right-px z-20 rounded-full bg-primary px-1.5 py-px text-[10px] font-semibold tabular-nums text-white"
              style={{ top: `calc(${((nowMinutes - rangeStartMin) / 30) * 3.5}rem - 8px)` }}
            >
              {minutesToTime(Math.floor(nowMinutes))}
            </span>
          ) : null}
        </div>
      </div>
      {medecins.map((m, i) => (
        <div key={m.id} data-agenda-column={m.id} style={{ gridColumn: i + 2, gridRow: `2 / ${slots.length + 2}` }} className="min-h-0">
          <AgendaColumnBody medecin={m} {...columnProps} />
        </div>
      ))}
    </div>
  );
}

// Row detail drawer (deep-linked via ?rdv=ID), shared with the secretaire
// dashboard. Fetches the appointment itself; actions are delegated to the
// host page (confirm / absent / cancel / report stay page-owned).
export function RdvDetailDrawer({ rdvId, onClose, onConfirm, onMarkAbsent, onCancel, onReport, isConfirmPending = () => false }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const detailQ = useQuery({
    queryKey: ['rendez-vous', 'detail', rdvId],
    queryFn: async () => (await api.get(`/rendez-vous/${rdvId}`)).data.data,
    enabled: Boolean(rdvId),
  });
  const rdv = detailQ.data?.rendez_vous ?? null;

  const actions = [];
  if (rdv) {
    if (rdv.statut === 'termine' || rdv.statut === 'absent' || rdv.statut === 'annule') {
      actions.push({
        label: 'Voir le dossier',
        icon: FolderOpen,
        onClick: () => navigate(`/patients/${rdv.patient_id}`),
      });
      if (rdv.consultation_id && user?.role === 'admin') {
        actions.push({
          label: 'Voir la consultation',
          icon: Eye,
          onClick: () => navigate(`/consultations?consultation_id=${rdv.consultation_id}`),
        });
      }
    } else {
      if (rdv.statut === 'en_attente') {
        actions.push({ label: 'Confirmer', icon: Check, onClick: () => onConfirm?.(rdv) });
      }
      if (rdv.statut === 'en_attente' || rdv.statut === 'confirme') {
        actions.push({ label: 'Reporter', icon: ChevronRight, onClick: () => onReport?.(rdv) });
        if (new Date(rdv.date_debut) <= new Date()) {
          actions.push({ label: 'Marquer absent', icon: X, onClick: () => onMarkAbsent?.(rdv) });
        }
        actions.push({ label: 'Annuler', icon: X, danger: true, onClick: () => onCancel?.(rdv) });
      }
    }
  }

  return (
    <Drawer open={Boolean(rdvId)} onClose={onClose} title="Détail du rendez-vous">
      {detailQ.isPending && !rdv ? (
        <div className="space-y-3"><Skeleton className="h-16 w-full" /><Skeleton className="h-24 w-full" /></div>
      ) : detailQ.isError && !rdv ? (
        <EmptyState
          icon={TriangleAlert}
          title="Rendez-vous introuvable"
          description="Ce rendez-vous n'existe plus ou n'est plus accessible."
          action={<Button variant="secondary" onClick={onClose}>Fermer</Button>}
        />
      ) : rdv ? (
        <div>
          <div className="flex items-start gap-3">
            <Avatar name={rdv.patient_nom} />
            <div className="min-w-0 flex-1 leading-tight">
              <p className="text-base font-medium text-ink">{rdv.patient_nom}</p>
              <p className="mt-0.5 text-sm tabular-nums text-inkmuted">
                {[formatAgeFr(rdv.patient?.date_naissance), rdv.patient?.telephone ? formatPhone(rdv.patient.telephone) : null]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
            <StatusBadge status={rdv.statut} />
          </div>
          <Button
            variant="secondary"
            size="sm"
            icon={FolderOpen}
            className="mt-3"
            onClick={() => navigate(`/patients/${rdv.patient_id}`)}
          >
            Voir le dossier
          </Button>

          <dl className="mt-5 space-y-2.5">
            {[
              ['Médecin', `${formatDisplayName({ nom: rdv.medecin?.nom, prenom: rdv.medecin?.prenom, role: 'medecin' })}${rdv.specialite ? ` · ${rdv.specialite}` : ''}`],
              ['Tarif', rdv.tarif_consultation !== null && rdv.tarif_consultation !== undefined ? formatMoney(rdv.tarif_consultation) : '—'],
              ['Date', formatDateFr(rdv.date_debut)],
              ['Heure', `${formatTimeFr(rdv.date_debut)} – ${formatTimeFr(rdv.date_fin)}`],
              ['Durée', durationLabel(rdv) || '—'],
              ['Motif', rdv.motif ?? '—'],
              ['Créé par', rdv.created_by_nom ?? '—'],
              ['Créé le', rdv.created_at ? formatDateTimeFr(rdv.created_at) : '—'],
            ].map(([label, value]) => (
              <div key={label} className="flex items-baseline justify-between gap-4">
                <dt className="text-sm text-inkmuted">{label}</dt>
                <dd className="text-right text-sm font-medium tabular-nums text-ink">{value}</dd>
              </div>
            ))}
          </dl>

          {actions.length > 0 ? (
            <div className="mt-5 flex flex-wrap gap-2 border-t border-line pt-4">
              {actions.map((item) => (
                <Button
                  key={item.label}
                  variant={item.danger ? 'danger' : item.label === 'Confirmer' ? 'primary' : 'secondary'}
                  size="sm"
                  icon={item.icon}
                  loading={item.label === 'Confirmer' && isConfirmPending(rdv.id)}
                  onClick={item.onClick}
                >
                  {item.label}
                </Button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </Drawer>
  );
}

export function RendezVousPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [bookingOpen, setBookingOpen] = useState(false);
  const [agendaBooking, setAgendaBooking] = useState(null);
  const [mobileMedecinId, setMobileMedecinId] = useState(null);
  const [toCancel, setToCancel] = useState(null);
  const [toReport, setToReport] = useState(null);

  // Relative-time hints refresh every minute (paused while tab hidden).
  const [nowTick, setNowTick] = useState(() => new Date());
  useEffect(() => {
    const tick = () => {
      if (!document.hidden) setNowTick(new Date());
    };
    const id = setInterval(tick, 60000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);

  const view = searchParams.get('view') === 'agenda' || searchParams.get('vue') === 'agenda' ? 'agenda' : 'liste';
  const page = Math.max(1, Number(searchParams.get('page')) || 1);
  const medecinId = searchParams.get('medecin_id') ?? '';
  const patientId = searchParams.get('patient_id') ?? '';
  const statut = searchParams.get('statut') ?? '';
  const dateFrom = searchParams.get('date_debut') ?? '';
  const dateTo = searchParams.get('date_fin') ?? '';
  const agendaDate = searchParams.get('date') ?? todayString();
  const tabParam = searchParams.get('tab') ?? '';
  const tab = QUICK_TABS.some((t) => t.id === tabParam) ? tabParam : 'a-venir';
  const limitParam = Number(searchParams.get('limit'));
  const limit = PAGE_SIZES.includes(limitParam) ? limitParam : 20;

  // Quick tab contributes its constraint; manual filters always win on top.
  const effectiveStatut = statut || (tab === 'en-attente' ? 'en_attente' : '');
  const effectiveDate = tab === 'aujourdhui' ? todayString() : '';
  const effectiveFrom =
    dateFrom || (tab === 'a-venir' ? nowWallString() : '');
  const ordre = tab === 'tous' ? 'desc' : 'asc';

  const updateParams = (updates) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(updates)) {
      if (value === '' || value === null || value === undefined) next.delete(key);
      else next.set(key, String(value));
    }
    setSearchParams(next, { replace: true });
  };

  const medecinsQ = useQuery({
    queryKey: ['medecins', 'filter-options'],
    queryFn: async () => (await api.get('/medecins')).data.data,
  });
  const medecins = medecinsQ.data?.medecins ?? [];

  // Resolve the selected patient (filter chip) display when coming from URL.
  const [selectedPatient, setSelectedPatient] = useState(null);
  const patientByIdQ = useQuery({
    queryKey: ['patients', patientId],
    queryFn: async () => (await api.get(`/patients/${patientId}`)).data.data,
    enabled: Boolean(patientId && !selectedPatient),
  });
  const filterPatient = selectedPatient ?? patientByIdQ.data?.patient ?? null;

  const listQ = useQuery({
    queryKey: ['rendez-vous', 'liste', page, limit, medecinId, patientId, effectiveStatut, effectiveDate, effectiveFrom, dateTo, ordre],
    queryFn: async () =>
      (await api.get('/rendez-vous', {
        params: {
          page, limit, ordre,
          ...(medecinId ? { medecin_id: medecinId } : {}),
          ...(patientId ? { patient_id: patientId } : {}),
          ...(effectiveStatut ? { statut: effectiveStatut } : {}),
          ...(effectiveDate ? { date: effectiveDate } : {}),
          ...(dateFrom
            ? { date_debut: `${dateFrom}T00:00:00` }
            : effectiveFrom
              ? { date_debut: effectiveFrom }
              : {}),
          ...(dateTo ? { date_fin: `${dateTo}T23:59:59` } : {}),
        },
      })).data.data,
    enabled: view === 'liste',
  });

  const agendaQ = useQuery({
    queryKey: ['rendez-vous', 'agenda', agendaDate],
    queryFn: async () => (await api.get('/rendez-vous/agenda', { params: { date: agendaDate } })).data.data,
    enabled: view === 'agenda',
  });

  // Tab counters (global, scoped by role server-side; refreshed by the
  // ['rendez-vous'] prefix invalidation after any status change).
  const compteursQ = useQuery({
    queryKey: ['rendez-vous', 'compteurs'],
    queryFn: async () => (await api.get('/rendez-vous/compteurs')).data.data,
  });

  // Row detail drawer, deep-linked via ?rdv=ID (shared RdvDetailDrawer).
  const drawerRdvId = Number(searchParams.get('rdv')) || null;
  const openRdv = (id) => updateParams({ rdv: id });
  const closeRdv = () => updateParams({ rdv: '' });

  const invalidateRdv = () => {
    queryClient.invalidateQueries({ queryKey: ['rendez-vous'] });
  };

  const statutMutation = useMutation({
    mutationFn: ({ id, statut: next }) => api.patch(`/rendez-vous/${id}/statut`, { statut: next }),
    onSuccess: (_d, variables) => {
      const labels = { confirme: 'Rendez-vous confirmé.', annule: 'Rendez-vous annulé.', absent: 'Rendez-vous marqué absent.' };
      toast.success(labels[variables.statut] ?? 'Statut mis à jour.');
      invalidateRdv();
    },
    onError: (error) => toast.error(getApiErrorMessage(error, 'Action impossible sur ce rendez-vous.')),
  });

  const now = nowTick;
  // Row menu actions. "Confirmer" is inline on en_attente rows (and in the
  // drawer), so it is kept out of the menu unless includeConfirmer is set.
  const rdvActions = (rdv, { includeConfirmer = false } = {}) => {
    const items = [];
    // Terminal appointments: the actions column never stays empty.
    if (rdv.statut === 'termine' || rdv.statut === 'absent' || rdv.statut === 'annule') {
      items.push({
        label: 'Voir le dossier',
        icon: FolderOpen,
        onClick: () => navigate(`/patients/${rdv.patient_id}`),
      });
      if (rdv.consultation_id && user?.role === 'admin') {
        items.push({
          label: 'Voir la consultation',
          icon: Eye,
          onClick: () => navigate(`/consultations?consultation_id=${rdv.consultation_id}`),
        });
      }
      return items;
    }
    const startPassed = new Date(rdv.date_debut) <= now;
    if (includeConfirmer && rdv.statut === 'en_attente') {
      items.push({ label: 'Confirmer', icon: Check, onClick: () => statutMutation.mutate({ id: rdv.id, statut: 'confirme' }) });
    }
    if (rdv.statut === 'en_attente' || rdv.statut === 'confirme') {
      items.push({ label: 'Reporter', icon: ChevronRight, onClick: () => setToReport(rdv) });
      if (startPassed) {
        items.push({ label: 'Marquer absent', icon: X, onClick: () => statutMutation.mutate({ id: rdv.id, statut: 'absent' }) });
      }
      items.push({ label: 'Annuler', icon: X, danger: true, onClick: () => setToCancel(rdv) });
    }
    return items;
  };

  const listRows = listQ.data?.rendez_vous ?? [];
  const groupedRows = groupRowsByDay(listRows, now);

  const rowKeyDown = (id) => (e) => {
    if (e.key === 'Enter' && e.target === e.currentTarget) {
      e.preventDefault();
      openRdv(id);
    }
  };

  const confirmPendingFor = (id) => statutMutation.isPending && statutMutation.variables?.id === id;
  const confirmerButton = (rdv) =>
    rdv.statut === 'en_attente' ? (
      <button
        type="button"
        disabled={confirmPendingFor(rdv.id)}
        onClick={(e) => {
          e.stopPropagation();
          statutMutation.mutate({ id: rdv.id, statut: 'confirme' });
        }}
        className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-control border border-primary/25 bg-primary-soft px-3 text-[13px] font-medium text-primary-hover transition-colors duration-150 ease-out hover:bg-primary-soft/60 disabled:cursor-not-allowed disabled:opacity-60 dark:border-teal-300/25 dark:bg-primary-softdark dark:text-primary-ring dark:hover:bg-primary-softdark/70"
      >
        <Check className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
        Confirmer
      </button>
    ) : null;

  const actionsWrapperClass =
    '[&>div>button]:h-9 [&>div>button]:w-9 [&>div>button]:text-ink [&>div>button:hover]:text-primary-hover dark:[&>div>button:hover]:text-teal-300';

  const tabCounts = compteursQ.data;
  const tabsWithCounts = QUICK_TABS.map((t) => {
    const n =
      t.id === 'aujourdhui'
        ? tabCounts?.aujourdhui
        : t.id === 'a-venir'
          ? tabCounts?.a_venir
          : t.id === 'en-attente'
            ? tabCounts?.en_attente
            : null;
    return {
      ...t,
      label: (
        <span className="whitespace-nowrap">
          {t.label}
          {typeof n === 'number' ? (
            <span className="ml-1.5 inline-flex items-center rounded-full bg-surfacemuted px-1.5 py-0.5 align-middle text-[11px] font-semibold tabular-nums text-inksecondary">
              {n}
            </span>
          ) : null}
        </span>
      ),
    };
  });

  const total = listQ.data?.total ?? 0;
  const totalPages = listQ.data?.totalPages ?? 1;
  const hasFilters = Boolean(medecinId || patientId || statut || dateFrom || dateTo || tab !== 'a-venir');

  const resetFilters = () => {
    setSelectedPatient(null);
    updateParams({ medecin_id: '', patient_id: '', statut: '', date_debut: '', date_fin: '', tab: '', page: '', limit: '' });
  };

  // --- Agenda du jour (dedicated endpoint) ----------------------------------
  const agendaMedecins = agendaQ.data?.medecins ?? [];
  const workingMedecins = agendaMedecins.filter((m) => (m.horaires?.length ?? 0) > 0);
  const nonWorkingMedecins = agendaMedecins.filter((m) => (m.horaires?.length ?? 0) === 0);
  const agendaRange = useMemo(() => {
    let start = 8 * 60;
    let end = 18 * 60;
    const starts = [];
    const ends = [];
    for (const m of agendaMedecins) {
      for (const h of m.horaires ?? []) {
        starts.push(timeToMinutes(h.heure_debut));
        ends.push(timeToMinutes(h.heure_fin));
      }
      for (const r of m.rendez_vous ?? []) {
        starts.push(timeToMinutes(String(r.date_debut).split('T')[1] ?? ''));
        ends.push(timeToMinutes(String(r.date_fin).split('T')[1] ?? ''));
      }
    }
    // Visible range from the shifts (appointments also included so an
    // out-of-shift appointment is never cut off), rounded to the hour.
    const rangedStarts = workingMedecins.length > 0 ? starts : [];
    if (rangedStarts.length > 0) {
      start = Math.floor(Math.min(...rangedStarts) / 60) * 60;
      end = Math.ceil(Math.max(...ends) / 60) * 60;
    }
    return { start, end };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agendaQ.data]);
  const agendaSlots = [];
  for (let t = agendaRange.start; t < agendaRange.end; t += 30) agendaSlots.push(t);
  const isTodayAgenda = agendaDate === todayStringFrom(nowTick);
  const agendaTotalRdv = agendaMedecins.reduce((acc, m) => acc + (m.rendez_vous?.length ?? 0), 0);
  const agendaEnAttente = agendaMedecins.reduce(
    (acc, m) => acc + (m.rendez_vous ?? []).filter((r) => r.statut === 'en_attente').length,
    0
  );
  const mobileSelectedMedecin =
    workingMedecins.find((m) => m.id === mobileMedecinId) ?? workingMedecins[0] ?? null;

  const openBookingForSlot = (medecin, slotStartMin) => {
    const debut = minutesToTime(slotStartMin);
    const fin = minutesToTime(slotStartMin + 30);
    setAgendaBooking({
      medecinId: medecin.id,
      date: agendaDate,
      slot: {
        debut,
        fin,
        date_debut: `${agendaDate}T${debut}:00`,
        date_fin: `${agendaDate}T${fin}:00`,
      },
    });
    setBookingOpen(true);
  };
  const closeBooking = () => {
    setBookingOpen(false);
    setAgendaBooking(null);
  };

  // Agenda keyboard shortcuts (ignored while typing in a field).
  useEffect(() => {
    if (view !== 'agenda') return undefined;
    const onKey = (e) => {
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        updateParams({ date: shiftDate(agendaDate, -1) });
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        updateParams({ date: shiftDate(agendaDate, 1) });
      } else if (e.key === 't' || e.key === 'T') {
        updateParams({ date: todayString() });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, agendaDate, searchParams]);

  // Scroll the now-line into view once when today's agenda loads/changes day.
  useEffect(() => {
    if (view !== 'agenda' || !isTodayAgenda || agendaQ.isPending) return;
    const el = document.querySelector('[data-now-line]');
    el?.scrollIntoView({ block: 'center' });
  }, [view, agendaDate, agendaQ.data, isTodayAgenda]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        title={
          <>
            Rendez-vous
            {view === 'liste' && listQ.data ? (
              <span className="ml-3 align-middle font-sans text-sm font-medium tabular-nums text-inkmuted">
                {total} rendez-vous
              </span>
            ) : null}
          </>
        }
        description="Planifiez et suivez les rendez-vous de la clinique."
        actions={<Button icon={CalendarPlus2} onClick={() => { setAgendaBooking(null); setBookingOpen(true); }}>Nouveau rendez-vous</Button>}
      />

      <div className="mb-4">
        <SegmentedControl value={view} onChange={(v) => updateParams({ view: v === 'liste' ? '' : 'agenda', page: '' })} />
      </div>

      {view === 'liste' ? (
        <>
          {/* Filters — one responsive grid: 5 cols desktop, 2 tablet, 1 mobile */}
          <div className="mb-4 grid grid-cols-2 items-end gap-3 lg:grid-cols-[minmax(145px,0.85fr)_minmax(145px,0.85fr)_minmax(0,1.1fr)_minmax(0,0.95fr)_minmax(0,1.35fr)]">
            <div className="min-w-0">
              <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">Du</span>
              <DateField aria-label="Date de début" value={dateFrom} onChange={(e) => updateParams({ date_debut: e.target.value, page: '' })} />
            </div>
            <div className="min-w-0">
              <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">Au</span>
              <DateField aria-label="Date de fin" value={dateTo} onChange={(e) => updateParams({ date_fin: e.target.value, page: '' })} />
            </div>
            <div className="min-w-0">
              <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">Médecin</span>
              <Select aria-label="Filtrer par médecin" value={medecinId} onChange={(e) => updateParams({ medecin_id: e.target.value, page: '' })}>
                <option value="">Tous les médecins</option>
                {medecins.map((m) => (
                  <option key={m.id} value={m.id}>
                    {formatDisplayName({ ...m, role: 'medecin' })}
                  </option>
                ))}
              </Select>
            </div>
            <div className="min-w-0">
              <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">Statut</span>
              <Select aria-label="Filtrer par statut" value={statut} onChange={(e) => updateParams({ statut: e.target.value, page: '' })}>
                <option value="">Tous les statuts</option>
                {STATUTS.map((s) => (
                  <option key={s} value={s}>{STATUT_LABELS[s]}</option>
                ))}
              </Select>
            </div>
            <div className="col-span-2 min-w-0 lg:col-span-1">
              <PatientSearchSelect
                label="Patient"
                required={false}
                placeholder="Nom, CIN ou téléphone"
                value={filterPatient}
                onChange={(p) => {
                  setSelectedPatient(p);
                  updateParams({ patient_id: p ? p.id : '', page: '' });
                }}
              />
            </div>
          </div>

          {/* Quick tabs (URL-synced) + reset */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1 [&>div]:flex-wrap sm:[&>div]:flex-nowrap">
              <Tabs
                tabs={tabsWithCounts}
                value={tab}
                onChange={(next) => updateParams({ tab: next === 'a-venir' ? '' : next, page: '' })}
              />
            </div>
            {hasFilters ? (
              <Button variant="ghost" size="sm" icon={RotateCcw} onClick={resetFilters}>
                Réinitialiser
              </Button>
            ) : null}
          </div>

          {/* min-h floor: on short viewports the page scrolls instead of
              crushing the table area to nothing (see AppLayout chain). */}
          <Card className="flex min-h-[320px] flex-1 flex-col">
            {listQ.isError ? (
              <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto p-6">
                <EmptyState
                  icon={TriangleAlert}
                  title="Impossible de charger les rendez-vous"
                  description="Une erreur est survenue. Vérifiez votre connexion, puis réessayez."
                  action={<Button variant="secondary" onClick={() => listQ.refetch()}>Réessayer</Button>}
                />
              </div>
            ) : !listQ.isPending && listRows.length === 0 ? (
              <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto p-6">
                <EmptyState
                  illustrated
                  title="Aucun rendez-vous"
                  description="Aucun rendez-vous ne correspond à ces critères. Élargissez la période ou créez un nouveau rendez-vous."
                  action={<Button onClick={() => setBookingOpen(true)}>Nouveau rendez-vous</Button>}
                />
              </div>
            ) : (
              <>
            <div className="hidden min-h-0 flex-1 flex-col md:flex">
              {/* Scrollport lives on the Table wrapper so the sticky header sticks */}
              <Table wrapperClassName="min-h-0 flex-1 overflow-y-auto">
                <TableHead>
                  <TableRow className="hover:bg-transparent">
                    <TableHeaderCell>Heure</TableHeaderCell>
                    <TableHeaderCell>Patient</TableHeaderCell>
                    <TableHeaderCell>Médecin</TableHeaderCell>
                    <TableHeaderCell>Motif</TableHeaderCell>
                    <TableHeaderCell>Statut</TableHeaderCell>
                    <TableHeaderCell className="w-16 text-right">Actions</TableHeaderCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {listQ.isPending ? (
                    Array.from({ length: 6 }).map((_, i) => (
                      <TableRow key={i} className="hover:bg-transparent"><TableCell colSpan={6}><Skeleton className="h-9 w-full" /></TableCell></TableRow>
                    ))
                  ) : groupedRows.map((group) => (
                    <Fragment key={group.key}>
                      <DayGroupHeader label={group.label} count={group.rows.length} isToday={group.isToday} colSpan={6} />
                      {group.rows.map((rdv) => {
                        const hint = todayHint(rdv, now);
                        const isOngoing = hint === 'en cours';
                        return (
                          <TableRow
                            key={rdv.id}
                            tabIndex={0}
                            role="link"
                            aria-label={`Voir le détail du rendez-vous de ${rdv.patient_nom}`}
                            className="cursor-pointer"
                            onClick={() => openRdv(rdv.id)}
                            onKeyDown={rowKeyDown(rdv.id)}
                          >
                            <TableCell className="whitespace-nowrap">
                              <span className="block text-sm font-medium tabular-nums text-ink">{formatTimeFr(rdv.date_debut)} – {formatTimeFr(rdv.date_fin)}</span>
                              <span className="block text-xs tabular-nums text-inkmuted">
                                {durationLabel(rdv)}
                                {hint ? (
                                  <>
                                    {' · '}
                                    <span className={isOngoing ? 'font-medium text-primary dark:text-teal-300' : undefined}>{hint}</span>
                                  </>
                                ) : null}
                              </span>
                            </TableCell>
                            <TableCell>
                              <span className="inline-flex items-center gap-2.5">
                                <Avatar name={rdv.patient_nom} size="sm" />
                                <span className="font-medium text-ink">{rdv.patient_nom}</span>
                              </span>
                            </TableCell>
                            <TableCell>
                              <span className="block text-sm text-ink">{formatDisplayName({ nom: rdv.medecin?.nom, prenom: rdv.medecin?.prenom, role: 'medecin' })}</span>
                              <span className="block text-xs text-inkmuted">{rdv.specialite ?? ''}</span>
                            </TableCell>
                            <TableCell className="max-w-44"><span className="line-clamp-2 text-sm text-inksecondary">{rdv.motif ?? '—'}</span></TableCell>
                            <TableCell><StatusBadge status={rdv.statut} /></TableCell>
                            <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                              <div className="flex items-center justify-end gap-2">
                                {confirmerButton(rdv)}
                                <span className={actionsWrapperClass}>
                                  <ActionsMenu label={`Actions pour le rendez-vous de ${rdv.patient_nom}`} items={rdvActions(rdv)} />
                                </span>
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </Fragment>
                  ))}
                </TableBody>
              </Table>
            </div>

            {/* Mobile cards, grouped by day like the table */}
            <div className="nice-scroll min-h-0 flex-1 overflow-y-auto md:hidden">
              {listQ.isPending ? (
                <div className="space-y-3 p-4"><Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" /></div>
              ) : groupedRows.map((group) => (
                <div key={group.key}>
                  <DayGroupHeader variant="mobile" label={group.label} count={group.rows.length} isToday={group.isToday} />
                  <div className="divide-y divide-line">
                    {group.rows.map((rdv) => {
                      const hint = todayHint(rdv, now);
                      const isOngoing = hint === 'en cours';
                      return (
                        <div
                          key={rdv.id}
                          tabIndex={0}
                          role="link"
                          aria-label={`Voir le détail du rendez-vous de ${rdv.patient_nom}`}
                          className="flex cursor-pointer items-start gap-3 px-4 py-3.5 transition-colors duration-150 ease-out hover:bg-surfacemuted/70"
                          onClick={() => openRdv(rdv.id)}
                          onKeyDown={rowKeyDown(rdv.id)}
                        >
                          <Avatar name={rdv.patient_nom} />
                          <div className="min-w-0 flex-1 leading-tight">
                            <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
                              <span>{rdv.patient_nom}</span>
                              <StatusBadge status={rdv.statut} />
                            </p>
                            <p className="mt-0.5 text-xs tabular-nums text-inkmuted">
                              {formatTimeFr(rdv.date_debut)} – {formatTimeFr(rdv.date_fin)} · {durationLabel(rdv)}
                              {hint ? (
                                <>
                                  {' · '}
                                  <span className={isOngoing ? 'font-medium text-primary dark:text-teal-300' : undefined}>{hint}</span>
                                </>
                              ) : null}
                            </p>
                            <p className="mt-0.5 truncate text-xs text-inksecondary">
                              {formatDisplayName({ nom: rdv.medecin?.nom, prenom: rdv.medecin?.prenom, role: 'medecin' })}
                              {rdv.specialite ? ` · ${rdv.specialite}` : ''}
                              {rdv.motif ? ` · ${rdv.motif}` : ''}
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-2" onClick={(e) => e.stopPropagation()}>
                            <span className={actionsWrapperClass}>
                              <ActionsMenu label={`Actions pour le rendez-vous de ${rdv.patient_nom}`} items={rdvActions(rdv)} />
                            </span>
                            {confirmerButton(rdv)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
              </>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3">
              <span className="text-sm tabular-nums text-inkmuted">
                {total > 0 ? `${(page - 1) * limit + 1}–${Math.min(page * limit, total)} sur ${total}` : '0 rendez-vous'}
              </span>
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-2">
                  <label htmlFor="rdv-page-size" className="hidden text-xs text-inkmuted sm:inline">
                    Par page
                  </label>
                  <div className="w-20">
                    <Select
                      id="rdv-page-size"
                      aria-label="Rendez-vous par page"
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
        </>
      ) : (
        /* ---------------- Agenda du jour ---------------- */
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="icon" iconOnlyLabel="Jour précédent" icon={ChevronLeft} onClick={() => updateParams({ date: shiftDate(agendaDate, -1) })} />
            <div className="w-44">
              <DateField aria-label="Date de l'agenda" value={agendaDate} onChange={(e) => e.target.value && updateParams({ date: e.target.value })} />
            </div>
            <Button variant="secondary" size="icon" iconOnlyLabel="Jour suivant" icon={ChevronRight} onClick={() => updateParams({ date: shiftDate(agendaDate, 1) })} />
            <Button variant="secondary" size="sm" disabled={isTodayAgenda} onClick={() => updateParams({ date: todayString() })}>Aujourd'hui</Button>
            <p className="text-sm text-inksecondary" role="status">
              {formatDateFr(`${agendaDate}T12:00:00`)}
            </p>
            <div className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <div className="hidden items-center gap-3 text-xs text-inksecondary lg:flex" aria-label="Légende des statuts">
                {['en_attente', 'confirme', 'termine', 'absent'].map((s) => (
                  <span key={s} className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full" style={{ background: RDV_STATUS_COLORS[s] }} aria-hidden="true" />
                    {STATUT_LABELS[s]}
                  </span>
                ))}
              </div>
              <p className="text-sm tabular-nums text-inksecondary" role="status">
                {agendaQ.data
                  ? `${agendaTotalRdv} rendez-vous · ${agendaEnAttente} en attente · ${workingMedecins.length} médecin${workingMedecins.length > 1 ? 's' : ''} disponible${workingMedecins.length > 1 ? 's' : ''}`
                  : ''}
              </p>
            </div>
          </div>

          {workingMedecins.length > 0 && nonWorkingMedecins.length > 0 ? (
            <p className="mb-3 text-sm text-inkmuted">
              Ne travaillent pas ce jour :{' '}
              {nonWorkingMedecins.map((m) => formatDisplayName({ nom: m.nom, prenom: m.prenom, role: 'medecin' })).join(', ')}
            </p>
          ) : null}

          {agendaQ.isPending ? (
            <div className="flex min-h-0 flex-1 gap-4 overflow-hidden pb-2" aria-busy="true">
              {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="min-h-0 w-[300px] shrink-0 flex-1" />)}
            </div>
          ) : agendaQ.isError ? (
            <EmptyState icon={TriangleAlert} title="Impossible de charger l'agenda" description="Une erreur est survenue. Vérifiez votre connexion, puis réessayez." action={<Button variant="secondary" onClick={() => agendaQ.refetch()}>Réessayer</Button>} />
          ) : workingMedecins.length === 0 ? (
            <div className="flex min-h-0 flex-1 items-center justify-center">
              <EmptyState illustrated title="Aucun médecin n'est disponible ce jour" description="Aucun médecin actif ne travaille selon ses horaires sur cette journée." />
            </div>
          ) : (
            <div key={agendaDate} className="fade-up flex min-h-0 flex-1 flex-col">
              {/* Mobile: one doctor at a time behind a chip selector */}
              <div className="nice-scroll mb-2 flex gap-2 overflow-x-auto pb-1 md:hidden" role="group" aria-label="Choisir un médecin">
                {workingMedecins.map((m) => {
                  const selected = mobileSelectedMedecin?.id === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setMobileMedecinId(m.id)}
                      className={cn(
                        'inline-flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors duration-150 ease-out',
                        selected
                          ? 'border-primary bg-primary-soft text-primary-hover dark:bg-primary-softdark dark:text-primary-ring'
                          : 'border-line bg-surface text-inksecondary hover:border-primary/50 hover:text-ink'
                      )}
                    >
                      <Avatar name={`${m.prenom} ${m.nom}`} size="sm" />
                      <span className="whitespace-nowrap">{formatDisplayName({ nom: m.nom, prenom: m.prenom, role: 'medecin' })}</span>
                      <span className="tabular-nums text-xs text-inkmuted">
                        {m.occupation?.reservees ?? 0}/{m.occupation?.total ?? 0}
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="nice-scroll min-h-[320px] flex-1 overflow-auto" aria-label={`Agenda du ${formatDateFr(`${agendaDate}T12:00:00`)}`}>
                <div className="hidden md:block">
                  <AgendaGrid
                    medecins={workingMedecins}
                    dateStr={agendaDate}
                    rangeStartMin={agendaRange.start}
                    slots={agendaSlots}
                    isTodayView={isTodayAgenda}
                    nowTick={nowTick}
                    onSlotClick={openBookingForSlot}
                    onRdvClick={openRdv}
                    onConfirmRdv={(rdv) => statutMutation.mutate({ id: rdv.id, statut: 'confirme' })}
                    confirmPendingFor={confirmPendingFor}
                  />
                </div>
                {mobileSelectedMedecin ? (
                  <div className="md:hidden">
                    <AgendaGrid
                      mobile
                      medecins={[mobileSelectedMedecin]}
                      dateStr={agendaDate}
                      rangeStartMin={agendaRange.start}
                      slots={agendaSlots}
                      isTodayView={isTodayAgenda}
                      nowTick={nowTick}
                      onSlotClick={openBookingForSlot}
                      onRdvClick={openRdv}
                      onConfirmRdv={(rdv) => statutMutation.mutate({ id: rdv.id, statut: 'confirme' })}
                      confirmPendingFor={confirmPendingFor}
                    />
                  </div>
                ) : null}
              </div>
            </div>
          )}
        </div>
      )}
      {/* Row detail drawer (deep-linked via ?rdv=ID). Rendered before the
          dialogs so Confirm/Reporter stay on top of it. */}
      <RdvDetailDrawer
        rdvId={drawerRdvId}
        onClose={closeRdv}
        onConfirm={(rdv) => statutMutation.mutate({ id: rdv.id, statut: 'confirme' })}
        onMarkAbsent={(rdv) => statutMutation.mutate({ id: rdv.id, statut: 'absent' })}
        onCancel={setToCancel}
        onReport={setToReport}
        isConfirmPending={confirmPendingFor}
      />

      <BookingDialog
        open={bookingOpen}
        onClose={closeBooking}
        initialMedecinId={agendaBooking?.medecinId ?? null}
        initialDate={agendaBooking?.date ?? null}
        initialSlot={agendaBooking?.slot ?? null}
      />
      <ReporterDialog open={Boolean(toReport)} onClose={() => setToReport(null)} rendezVous={toReport} />

      <ConfirmDialog
        open={Boolean(toCancel)}
        onClose={() => setToCancel(null)}
        title="Annuler ce rendez-vous ?"
        description={
          toCancel
            ? `Le rendez-vous de ${toCancel.patient_nom} le ${formatDateFr(toCancel.date_debut)} à ${formatTimeFr(toCancel.date_debut)} sera annulé.`
            : ''
        }
        confirmLabel="Oui, annuler"
        danger
        loading={statutMutation.isPending}
        onConfirm={() => {
          if (!toCancel) return;
          statutMutation.mutate({ id: toCancel.id, statut: 'annule' });
          setToCancel(null);
        }}
      />
    </div>
  );
}
