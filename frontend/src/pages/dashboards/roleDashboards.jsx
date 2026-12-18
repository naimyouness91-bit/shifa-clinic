import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Banknote, CalendarCheck2, CalendarPlus2, Check, Download, Phone, Pill, ReceiptText, RotateCcw,
  Stethoscope, TriangleAlert, Users, Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import api, { getApiErrorMessage } from '../../api/axios';
import { useAuth } from '../../context/AuthContext';
import { useGreeting } from '../../hooks/useGreeting';
import { formatDisplayName } from '../../lib/roles';
import { computeTrendDelta, formatDateFr, formatDateShortFr, formatMoney, formatMoneyAmount, formatTimeFr } from '../../lib/format';
import { Button } from '../../components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { EmptyState, Skeleton } from '../../components/ui/Feedback';
import { StatCard } from '../../components/ui/StatCard';
import { Badge, StatusBadge } from '../../components/ui/Badge';
import { EmptyIllustration } from '../../components/ui/EmptyIllustration';
import { downloadIcs } from '../../lib/ics';
import { downloadOrdonnancePdf } from '../../lib/download';
import { OrdonnancePreviewDrawer } from '../patient/OrdonnancesPage';
import { Avatar } from '../../components/ui/Avatar';
import { ConfirmDialog } from '../../components/ui/Modal';
import { Fragment, Suspense, lazy, useEffect, useRef, useState } from 'react';

// Charts (Recharts) are code-split: loaded only on dashboards that render them.
const RevenueAreaChart = lazy(() =>
  import('./charts').then((m) => ({ default: m.RevenueAreaChart }))
);
const RdvStatusDonut = lazy(() =>
  import('./charts').then((m) => ({ default: m.RdvStatusDonut }))
);
const ConsultationsBar = lazy(() =>
  import('./charts').then((m) => ({ default: m.ConsultationsBar }))
);
import { ReporterDialog } from '../../components/rendezvous/BookingDialog';
import { EncaisserDrawer } from '../paiements/PaiementsPage';
import { RdvDetailDrawer } from '../rendezvous/RendezVousPage';

function todayStr() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Trend chips: percentage only when the comparison base is at least 5
// (see computeTrendDelta in lib/format.js) — otherwise neutral absolute.
function pctDelta(current, previous, opts) {
  return computeTrendDelta(current, previous, opts);
}

// --- Admin dashboard helpers (admin only) -----------------------------------
// Eligible upcoming appointments: statut confirme/en_attente starting
// strictly after now (local wall-clock strings parsed as local time).
function nowWallStr() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${todayStr()}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function isSameLocalDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

// "Vendredi 18 décembre 2026" -> "vendredi 18 décembre" (hero, branch 2).
function formatLongDateNoYear(value) {
  const noYear = formatDateFr(value).replace(/\s+\d{4}$/, '');
  return noYear.charAt(0).toLowerCase() + noYear.slice(1);
}

const RDV_WEEKDAYS_SHORT = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
const RDV_MONTHS_SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

// "Jeu. 18 déc." — or "Aujourd'hui" / "Demain" relative to `now`.
function rdvDayLabel(value, now = new Date()) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return formatDateShortFr(value);
  if (isSameLocalDay(d, now)) return "Aujourd'hui";
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  if (isSameLocalDay(d, tomorrow)) return 'Demain';
  const weekday = RDV_WEEKDAYS_SHORT[d.getDay()];
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)} ${d.getDate()} ${RDV_MONTHS_SHORT[d.getMonth()]}`;
}

// Seule la salutation est rerendue au changement d'heure. La vignette
// invisible réserve la largeur de « Bon après-midi » pour que la hauteur du
// hero reste la même quelle que soit la salutation affichée.
function GreetingText({ name }) {
  const greeting = useGreeting();
  return (
    <span className="inline-grid align-baseline">
      <span aria-hidden="true" className="invisible col-start-1 row-start-1">
        Bon après-midi, {name}
      </span>
      <span className="col-start-1 row-start-1">{greeting}, {name}</span>
    </span>
  );
}

// Greeting hero shared shape: eyebrow date, serif greeting, one-line summary.
function GreetingHero({ user, summary, actions }) {
  return (
    <div className="fade-up mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-accent-strong">
          {formatDateFr(new Date())}
        </p>
        <h1 className="mt-1.5 font-display text-[34px] font-medium leading-[42px] text-ink">
          <GreetingText name={formatDisplayName(user)} />
        </h1>
        {summary ? <p className="mt-1.5 max-w-xl text-sm leading-[22px] text-inksecondary">{summary}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

function SectionCard({ title, children, className = '', pad = true }) {
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      {pad ? <CardContent>{children}</CardContent> : children}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

export function AdminDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const overviewQ = useQuery({
    queryKey: ['stats', 'overview'],
    queryFn: async () => (await api.get('/stats/overview')).data.data,
  });
  const revenusQ = useQuery({
    queryKey: ['stats', 'revenus-mensuels', 6],
    queryFn: async () => (await api.get('/stats/revenus-mensuels?mois=6')).data.data,
  });
  const statutsQ = useQuery({
    queryKey: ['stats', 'rdv-par-statut'],
    queryFn: async () => (await api.get('/stats/rdv-par-statut')).data.data,
  });
  const parMedecinQ = useQuery({
    queryKey: ['stats', 'consultations-par-medecin'],
    queryFn: async () => (await api.get('/stats/consultations-par-medecin')).data.data,
  });
  const parJourQ = useQuery({
    queryKey: ['stats', 'rdv-par-jour', 14],
    queryFn: async () => (await api.get('/stats/rdv-par-jour?jours=14')).data.data,
  });
  const specialitesQ = useQuery({
    queryKey: ['specialites', 'count'],
    queryFn: async () => (await api.get('/specialites')).data.data,
  });
  const specialitesCount = specialitesQ.data?.specialites?.length;

  // Upcoming eligible appointments (confirme + en_attente, from now on),
  // merged and sorted client-side. Shared by the hero and "Prochains
  // rendez-vous". The API filters on date_fin overlap, so the strict
  // date_debut > now check is re-applied here.
  const upcomingQ = useQuery({
    queryKey: ['rdv', 'upcoming', 'admin'],
    queryFn: async () => {
      const from = nowWallStr();
      const [confirmeRes, attenteRes] = await Promise.all([
        api.get('/rendez-vous', { params: { page: 1, limit: 100, statut: 'confirme', date_debut: from, ordre: 'asc' } }),
        api.get('/rendez-vous', { params: { page: 1, limit: 100, statut: 'en_attente', date_debut: from, ordre: 'asc' } }),
      ]);
      const now = new Date();
      return [...(confirmeRes.data.data.rendez_vous ?? []), ...(attenteRes.data.data.rendez_vous ?? [])]
        .filter((r) => (r.statut === 'confirme' || r.statut === 'en_attente') && new Date(r.date_debut) > now)
        .sort((a, b) => new Date(a.date_debut) - new Date(b.date_debut));
    },
  });

  // Today's agenda (any statut) only to count today's "en attente" subset
  // for the Rendez-vous KPI footer.
  const todayAgendaQ = useQuery({
    queryKey: ['rdv', 'aujourdhui', 'admin'],
    queryFn: async () => (await api.get('/rendez-vous/aujourdhui')).data.data,
  });

  // Counts for the "À traiter" strip + À encaisser KPI chip.
  const enAttenteCountQ = useQuery({
    queryKey: ['rdv', 'en-attente-count', 'admin'],
    queryFn: async () =>
      (await api.get('/rendez-vous', { params: { page: 1, limit: 1, statut: 'en_attente' } })).data.data,
  });
  const aEncaisserQ = useQuery({
    queryKey: ['paiements', 'a-encaisser-count', 'admin'],
    queryFn: async () =>
      (await api.get('/paiements/a-encaisser', { params: { page: 1, limit: 1 } })).data.data,
  });

  const o = overviewQ.data;
  const revenus = revenusQ.data?.revenus_mensuels ?? [];
  const parJour = parJourQ.data?.rdv_par_jour ?? [];
  // Fair trend: current month-to-date vs the SAME period of last month
  // (revenus_mois_precedent_meme_periode from /stats/overview).
  const revenueDelta = pctDelta(o?.revenus_ce_mois, o?.revenus_mois_precedent_meme_periode, {
    baseLabel: 'vs même période le mois dernier',
    formatPrevious: formatMoney,
  });
  const todayRdv = parJour[parJour.length - 1]?.total;
  const yesterdayRdv = parJour[parJour.length - 2]?.total;
  const rdvDelta = pctDelta(todayRdv, yesterdayRdv, { baseLabel: 'hier' });

  // Hero: branch on eligible appointments still left today. The count in
  // branch 1 is the KPI card value (overview rendez_vous_aujourdhui) so the
  // hero and the card always agree.
  const nowForHero = new Date();
  const upcoming = (upcomingQ.data ?? []).filter((r) => new Date(r.date_debut) > nowForHero);
  const remainingToday = upcoming.filter((r) => isSameLocalDay(new Date(r.date_debut), nowForHero));
  const nextRdv = upcoming[0];
  let summary = null;
  if (o && !upcomingQ.isPending && !upcomingQ.isError) {
    if (remainingToday.length > 0 && nextRdv) {
      summary = `Vous avez ${o.rendez_vous_aujourdhui} rendez-vous aujourd'hui, le prochain est à ${formatTimeFr(nextRdv.date_debut)} avec ${nextRdv.patient_nom}.`;
    } else if (nextRdv) {
      summary = `Plus de rendez-vous aujourd'hui. Le prochain est le ${formatLongDateNoYear(nextRdv.date_debut)} à ${formatTimeFr(nextRdv.date_debut)} avec ${nextRdv.patient_nom}.`;
    } else {
      summary = 'Aucun rendez-vous à venir.';
    }
  }

  const todayEnAttente = (todayAgendaQ.data?.rendez_vous ?? []).filter((r) => r.statut === 'en_attente').length;
  const enAttenteCount = enAttenteCountQ.data?.total;
  const aEncaisserCount = aEncaisserQ.data?.total;
  const showATraiter =
    (typeof enAttenteCount === 'number' && enAttenteCount > 0) ||
    (typeof aEncaisserCount === 'number' && aEncaisserCount > 0);

  const barData = (parMedecinQ.data?.medecins ?? [])
    .map((m) => ({
      label: `${m.prenom} ${m.nom}`,
      consultations: Number(m.consultations),
      revenue: Number(m.revenue),
    }))
    .sort((a, b) => b.consultations - a.consultations || a.label.localeCompare(b.label));

  const medecinsCaption =
    o && specialitesCount !== undefined
      ? `${o.total_medecins} médecin${o.total_medecins > 1 ? 's' : ''} actif${o.total_medecins > 1 ? 's' : ''} · ${specialitesCount} spécialité${specialitesCount > 1 ? 's' : ''}`
      : null;

  return (
    <div>
      <GreetingHero
        user={user}
        summary={summary}
        actions={
          <>
            <Button variant="secondary" onClick={() => navigate('/patients')}>Nouveau patient</Button>
            <Button onClick={() => navigate('/rendez-vous')}>Nouveau rendez-vous</Button>
          </>
        }
      />

      {showATraiter ? (
        <div className="fade-up mb-4 flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">À traiter</span>
          {typeof enAttenteCount === 'number' && enAttenteCount > 0 ? (
            <Link
              to="/rendez-vous?tab=en-attente"
              className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-sm font-medium text-ink shadow-card transition-colors duration-150 ease-out hover:bg-surfacemuted"
            >
              <CalendarCheck2 className="h-4 w-4 shrink-0 text-warning" strokeWidth={1.75} aria-hidden="true" />
              <span className="tabular-nums font-semibold">{enAttenteCount}</span>
              rendez-vous à confirmer
            </Link>
          ) : null}
          {typeof aEncaisserCount === 'number' && aEncaisserCount > 0 ? (
            <Link
              to="/paiements?tab=a-encaisser"
              className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-sm font-medium text-ink shadow-card transition-colors duration-150 ease-out hover:bg-surfacemuted"
            >
              <Wallet className="h-4 w-4 shrink-0 text-warning" strokeWidth={1.75} aria-hidden="true" />
              <span className="tabular-nums font-semibold">{aEncaisserCount}</span>
              paiement{aEncaisserCount > 1 ? 's' : ''} à encaisser
            </Link>
          ) : null}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Patients" value={o?.total_patients} icon={Users} loading={overviewQ.isPending}
          footerText={o ? `+${o.nouveaux_patients_ce_mois} ce mois` : undefined} />
        <StatCard label="Rendez-vous aujourd'hui" value={o?.rendez_vous_aujourdhui} icon={CalendarCheck2}
          loading={overviewQ.isPending} deltaInfo={rdvDelta ?? null}
          footerText={!todayAgendaQ.isPending && todayEnAttente > 0 ? `dont ${todayEnAttente} en attente de confirmation` : undefined}
          trend={parJour.map((d) => d.total)} />
        <StatCard label="Revenus ce mois" value={o?.revenus_ce_mois} formatValue={formatMoney} icon={Wallet}
          loading={overviewQ.isPending} deltaInfo={revenueDelta ?? null}
          trend={revenus.map((d) => d.total)} />
        <Link to="/paiements?tab=a-encaisser" className="block h-full rounded-card" aria-label="À encaisser — voir les paiements à encaisser">
          <StatCard label="À encaisser" value={o?.total_impaye} formatValue={formatMoney} icon={ReceiptText}
            loading={overviewQ.isPending || aEncaisserQ.isPending}
            deltaInfo={typeof aEncaisserCount === 'number' ? { text: `${aEncaisserCount} dossiers`, tone: 'neutral' } : undefined}
            footerText={typeof aEncaisserCount === 'number' && aEncaisserCount > 0 ? 'Consultations avec solde restant' : undefined}
            className="h-full" />
        </Link>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="flex h-full flex-col lg:col-span-2">
          <CardHeader>
            <CardTitle>Revenus — 6 derniers mois</CardTitle>
          </CardHeader>
          <div className="flex min-h-0 flex-1 flex-col px-5 py-4">
            {revenusQ.isPending ? <Skeleton className="min-h-[260px] w-full flex-1" /> : (
              <Suspense fallback={<Skeleton className="min-h-[260px] w-full flex-1" />}>
                <RevenueAreaChart data={revenus} className="min-h-[260px] w-full flex-1" />
              </Suspense>
            )}
          </div>
        </Card>
        <SectionCard title="Rendez-vous par statut">
          {statutsQ.isPending ? <Skeleton className="h-[260px] w-full" /> : (
            <Suspense fallback={<Skeleton className="h-[260px] w-full" />}>
              <RdvStatusDonut data={statutsQ.data?.rdv_par_statut ?? []} />
            </Suspense>
          )}
        </SectionCard>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <div className="min-w-0">
              <CardTitle>Consultations par médecin</CardTitle>
              {medecinsCaption ? <p className="mt-0.5 text-xs text-inkmuted">{medecinsCaption}</p> : null}
            </div>
          </CardHeader>
          <CardContent>
            {parMedecinQ.isPending ? <Skeleton className="h-[240px] w-full" /> : (
              <Suspense fallback={<Skeleton className="h-[240px] w-full" />}>
                <ConsultationsBar data={barData} />
              </Suspense>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex items-center justify-between gap-3">
            <CardTitle>Prochains rendez-vous</CardTitle>
            <Link
              to="/rendez-vous"
              className="shrink-0 text-sm font-medium text-primary transition-colors duration-150 ease-out hover:text-primary-hover"
            >
              Voir tout
            </Link>
          </CardHeader>
          {upcomingQ.isPending ? (
            <div className="space-y-3 px-5 py-4"><Skeleton className="h-12 w-full" /><Skeleton className="h-12 w-full" /></div>
          ) : upcoming.length === 0 ? (
            <div className="px-5 py-4">
              <EmptyState illustrated title="Aucun rendez-vous à venir" description="Aucun rendez-vous confirmé ou en attente n'est prévu dans les prochains jours." />
            </div>
          ) : (
            <ul className="divide-y divide-line">
              {upcoming.slice(0, 5).map((rdv, i) => {
                const dayLabel = rdvDayLabel(rdv.date_debut, nowForHero);
                const isRelativeDay = dayLabel === "Aujourd'hui" || dayLabel === 'Demain';
                return (
                  <li key={rdv.id} className="fade-up" style={{ animationDelay: `${i * 30}ms` }}>
                    <Link
                      to="/rendez-vous"
                      className="flex items-center gap-3.5 px-5 py-3.5 transition-colors duration-150 ease-out hover:bg-surfacemuted/70"
                      aria-label={`${rdv.patient_nom}, ${formatTimeFr(rdv.date_debut)}, ${dayLabel}`}
                    >
                      <Avatar name={rdv.patient_nom} size="sm" />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <p className="min-w-0 truncate text-sm font-medium text-ink">{rdv.patient_nom}</p>
                          <StatusBadge status={rdv.statut} className="shrink-0" />
                        </div>
                        <p className="truncate text-xs text-inkmuted">
                          {rdv.medecin_nom} · {rdv.specialite ?? ''}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="font-display text-base font-semibold tabular-nums text-ink">{formatTimeFr(rdv.date_debut)}</p>
                        <p className={isRelativeDay ? 'text-xs font-semibold tabular-nums text-primary' : 'text-xs tabular-nums text-inkmuted'}>
                          {dayLabel}
                        </p>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Médecin
// ---------------------------------------------------------------------------

export function MedecinDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const statsQ = useQuery({
    queryKey: ['stats', 'medecin'],
    queryFn: async () => (await api.get('/stats/medecin')).data.data,
  });
  const agendaQ = useQuery({
    queryKey: ['rdv', 'aujourdhui', 'medecin'],
    queryFn: async () => (await api.get('/rendez-vous/aujourdhui')).data.data,
  });
  const consultationsQ = useQuery({
    queryKey: ['consultations', 'medecin-recent'],
    queryFn: async () => (await api.get('/consultations?page=1&limit=50')).data.data,
  });

  const agenda = agendaQ.data?.rendez_vous ?? [];
  const now = new Date();
  const nextToday = agenda.find((r) => new Date(r.date_debut) > now);
  const summary = statsQ.data
    ? `Vous avez ${statsQ.data.rendez_vous_aujourdhui} rendez-vous aujourd'hui${nextToday ? `, le prochain est à ${formatTimeFr(nextToday.date_debut)} avec ${nextToday.patient_nom}.` : '.'}`
    : null;

  // Patients à revoir: latest consultation per patient.
  const seenPatients = new Map();
  for (const c of consultationsQ.data?.consultations ?? []) {
    if (!seenPatients.has(c.patient_id)) seenPatients.set(c.patient_id, c);
  }
  const patientsARevoir = [...seenPatients.values()].slice(0, 5);

  return (
    <div>
      <GreetingHero
        user={user}
        summary={summary}
        actions={
          <>
            <Button variant="secondary" onClick={() => navigate('/medecin/consultations')}>Mes consultations</Button>
            <Button onClick={() => navigate('/medecin/agenda')}>Voir mon agenda</Button>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Rendez-vous aujourd'hui" value={statsQ.data?.rendez_vous_aujourdhui} icon={CalendarCheck2} loading={statsQ.isPending} />
        <StatCard label="Consultations ce mois" value={statsQ.data?.consultations_ce_mois} icon={Stethoscope} loading={statsQ.isPending} />
        <StatCard label="Revenus ce mois" value={statsQ.data?.revenus_ce_mois} formatValue={formatMoney} icon={Wallet} loading={statsQ.isPending} />
        <StatCard label="Patients vus ce mois" value={statsQ.data?.patients_vus_ce_mois} icon={Users} loading={statsQ.isPending} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <SectionCard title="Aujourd'hui" className="lg:col-span-2">
          {agendaQ.isPending ? (
            <div className="space-y-3"><Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" /></div>
          ) : agenda.length === 0 ? (
            <EmptyState illustrated title="Aucun rendez-vous aujourd'hui" description="Votre journée est libre. Les nouveaux rendez-vous confirmés apparaîtront ici." />
          ) : (
            <ol className="relative">
              {agenda.map((rdv, i) => {
                const showNow = nextToday && rdv.id === nextToday.id;
                return (
                  <li key={rdv.id}>
                    {showNow ? (
                      <div className="fade-up my-2 flex items-center gap-3" style={{ animationDelay: `${i * 30}ms` }} aria-label="Maintenant">
                        <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-primary">Maintenant</span>
                        <span className="h-px flex-1 bg-primary/40" aria-hidden="true" />
                      </div>
                    ) : null}
                    <div className="fade-up relative flex gap-4 pb-4 last:pb-0" style={{ animationDelay: `${i * 30}ms` }}>
                      <div className="flex w-14 shrink-0 flex-col items-end pt-1 text-right">
                        <span className="font-display text-base font-semibold tabular-nums text-ink">{formatTimeFr(rdv.date_debut)}</span>
                        <span className="text-[11px] tabular-nums text-inkmuted">{formatTimeFr(rdv.date_fin)}</span>
                      </div>
                      <div className="relative flex flex-col items-center">
                        <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-primary ring-4 ring-primary-soft dark:ring-teal-900/40" aria-hidden="true" />
                        {i < agenda.length - 1 ? <span className="mt-1 w-px flex-1 bg-line" aria-hidden="true" /> : null}
                      </div>
                      <Card interactive className="min-w-0 flex-1 px-4 py-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-sm font-medium text-ink">{rdv.patient_nom}</p>
                          <StatusBadge status={rdv.statut} />
                        </div>
                        {rdv.motif ? <p className="mt-0.5 truncate text-sm text-inksecondary">{rdv.motif}</p> : null}
                      </Card>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </SectionCard>

        <SectionCard title="Patients à revoir">
          {consultationsQ.isPending ? (
            <div className="space-y-3"><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div>
          ) : patientsARevoir.length === 0 ? (
            <EmptyState illustrated title="Aucune consultation récente" description="Vos dernières consultations apparaîtront ici." />
          ) : (
            <ul className="space-y-3">
              {patientsARevoir.map((c, i) => (
                <li key={c.patient_id} className="fade-up flex items-center gap-3" style={{ animationDelay: `${i * 30}ms` }}>
                  <Avatar name={c.medecin_nom ?? c.patient_nom} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink">{c.medecin_nom ?? 'Médecin'}</p>
                    <p className="truncate text-xs text-inkmuted">
                      {c.diagnostic ?? 'Consultation'} · {formatDateShortFr(c.date_consultation)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Secrétaire — reception desk cockpit (/secretaire)
// One request (GET /reception/resume) feeds the hero, the 4 KPIs, today's
// programme, the a-encaisser top list and tomorrow's confirmations. No
// medical field ever reaches this page (the API selects none).
// ---------------------------------------------------------------------------

function receptionFullName(person) {
  return `${person?.prenom ?? ''} ${person?.nom ?? ''}`.trim();
}

function receptionMedecinLabel(medecin) {
  const name = receptionFullName(medecin);
  return name ? `Dr ${name}` : 'Médecin';
}

// Relative hint for today's rows: "en cours", "dans 25 min", "il y a 1 h"…
function receptionTodayHint(rdv, now) {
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

function receptionAgeDays(dateValue, now) {
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return 0;
  const startOf = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  return Math.max(0, Math.round((startOf(now) - startOf(d)) / 86400000));
}

function receptionAgeLabel(dateValue, now) {
  const days = receptionAgeDays(dateValue, now);
  if (days === 0) return "Aujourd'hui";
  if (days === 1) return 'hier';
  if (days < 30) return `il y a ${days} jours`;
  if (days < 365) {
    const months = Math.floor(days / 30);
    return `il y a ${months} mois`;
  }
  const years = Math.floor(days / 365);
  return `il y a ${years} an${years > 1 ? 's' : ''}`;
}

// Amount tone by age — always shown together with the age text, never alone.
function receptionAgeAmountClass(days) {
  if (days > 90) return 'text-danger dark:text-danger-dark';
  if (days > 30) return 'text-warning dark:text-warning-dark';
  return 'text-ink';
}

// Soft brand-tinted inline button (same treatment as the RDV page's
// "Confirmer" inline button).
const RECEPTION_SOFT_BUTTON_CLASS =
  'inline-flex h-11 min-w-0 items-center gap-1.5 whitespace-nowrap rounded-control border border-primary/25 bg-primary-soft px-3 text-[13px] font-medium text-primary-hover transition-colors duration-150 ease-out hover:bg-primary-soft/60 disabled:cursor-not-allowed disabled:opacity-60 dark:border-teal-300/25 dark:bg-primary-softdark dark:text-primary-ring dark:hover:bg-primary-softdark/70 sm:h-9';

function ReceptionKpi({ label, value, formatValue, icon: Icon, footer, to, loading = false }) {
  if (loading) {
    return (
      <Card className="flex h-full flex-col p-4" aria-busy="true">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="mt-2 h-8 w-28" />
        <Skeleton className="mt-auto h-3 w-32 pt-3" />
      </Card>
    );
  }
  const display = formatValue ? formatValue(value) : value;
  const body = (
    <Card interactive={Boolean(to)} className="flex h-full flex-col p-3 sm:p-4">
      <div className="flex items-start justify-between gap-3">
        <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-inkmuted">{label}</p>
        {Icon ? (
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary dark:bg-teal-900/40 dark:text-teal-300">
            <Icon className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          </span>
        ) : null}
      </div>
      <p className="mt-1 truncate font-display text-[17px] font-semibold leading-6 tabular-nums text-ink min-[520px]:text-[26px] min-[520px]:leading-8 sm:text-[34px] sm:leading-10" title={typeof display === 'string' ? display : undefined}>
        {display}
      </p>
      {footer ? <div className="mt-auto pt-3">{footer}</div> : null}
    </Card>
  );
  return to ? (
    <Link to={to} className="block h-full rounded-card" aria-label={label}>
      {body}
    </Link>
  ) : (
    body
  );
}

export function SecretaireDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [encaissementItem, setEncaissementItem] = useState(null);
  const [toCancel, setToCancel] = useState(null);
  const [toReport, setToReport] = useState(null);
  const dividerRef = useRef(null);
  const scrolledToNowRef = useRef(false);

  const vue = searchParams.get('vue') === 'medecin' ? 'medecin' : 'chrono';
  const drawerRdvId = Number(searchParams.get('rdv')) || null;

  const updateParams = (updates) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(updates)) {
      if (value === '' || value === null || value === undefined) next.delete(key);
      else next.set(key, String(value));
    }
    setSearchParams(next, { replace: true });
  };

  // Minute tick: relative hints, the "Maintenant" divider and the
  // "Mis à jour…" caption stay fresh (paused while the tab is hidden).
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

  const resumeQ = useQuery({
    queryKey: ['reception', 'resume'],
    queryFn: async () => (await api.get('/reception/resume')).data.data,
    // Live behaviour: refetch every 60 s while visible, never in background.
    refetchInterval: () => (document.hidden ? false : 60000),
  });
  const data = resumeQ.data ?? null;
  const compteurs = data?.compteurs ?? null;
  const aujourdhui = data?.aujourdhui ?? [];
  const demainAConfirmer = data?.demain_a_confirmer ?? [];
  const aEncaisser = data?.a_encaisser ?? null;

  const invalidateReception = () => {
    queryClient.invalidateQueries({ queryKey: ['reception', 'resume'] });
  };

  // Confirmer with optimistic update (row + counters), rollback on error.
  const confirmMutation = useMutation({
    mutationFn: ({ id }) => api.patch(`/rendez-vous/${id}/statut`, { statut: 'confirme' }),
    onMutate: async ({ id }) => {
      await queryClient.cancelQueries({ queryKey: ['reception', 'resume'] });
      const previous = queryClient.getQueryData(['reception', 'resume']);
      queryClient.setQueryData(['reception', 'resume'], (old) => {
        if (!old) return old;
        const rowToday = (old.aujourdhui ?? []).find((r) => r.rendez_vous_id === id);
        const rowDemain = (old.demain_a_confirmer ?? []).find((r) => r.id === id);
        const dec = (n) => Math.max(0, (n ?? 0) - 1);
        return {
          ...old,
          aujourdhui: rowToday
            ? old.aujourdhui.map((r) => (r.rendez_vous_id === id ? { ...r, statut: 'confirme' } : r))
            : old.aujourdhui,
          demain_a_confirmer: rowDemain
            ? old.demain_a_confirmer.filter((r) => r.id !== id)
            : old.demain_a_confirmer,
          compteurs: {
            ...old.compteurs,
            a_confirmer: dec(old.compteurs.a_confirmer),
            a_confirmer_demain: rowDemain ? dec(old.compteurs.a_confirmer_demain) : old.compteurs.a_confirmer_demain,
          },
        };
      });
      return { previous };
    },
    onSuccess: () => toast.success('Rendez-vous confirmé.'),
    onError: (error, _variables, context) => {
      if (context?.previous) queryClient.setQueryData(['reception', 'resume'], context.previous);
      toast.error(getApiErrorMessage(error, 'La confirmation a échoué.'));
    },
    onSettled: () => {
      invalidateReception();
      queryClient.invalidateQueries({ queryKey: ['rendez-vous'] });
    },
  });

  const statutMutation = useMutation({
    mutationFn: ({ id, statut }) => api.patch(`/rendez-vous/${id}/statut`, { statut }),
    onSuccess: (_data, variables) => {
      toast.success(variables.statut === 'annule' ? 'Rendez-vous annulé.' : "Rendez-vous marqué absent.");
      invalidateReception();
      queryClient.invalidateQueries({ queryKey: ['rendez-vous'] });
    },
    onError: (error) => toast.error(getApiErrorMessage(error, 'Action impossible sur ce rendez-vous.')),
  });

  const confirmPendingFor = (id) => confirmMutation.isPending && confirmMutation.variables?.id === id;

  // Scroll the "Maintenant" divider into view once on load (chrono view).
  const upcomingIndex = aujourdhui.findIndex((r) => new Date(r.date_debut) > nowTick);
  useEffect(() => {
    if (scrolledToNowRef.current || vue !== 'chrono' || !data || aujourdhui.length === 0) return;
    if (dividerRef.current) {
      dividerRef.current.scrollIntoView({ block: 'center' });
      scrolledToNowRef.current = true;
    }
  }, [data, vue, aujourdhui.length]);

  // --- Hero summary ---------------------------------------------------------
  let summary = null;
  if (data && compteurs) {
    const parts = [];
    if (compteurs.rdv_total === 0) {
      parts.push("Aucun rendez-vous aujourd'hui.");
    } else if (compteurs.restants > 0) {
      const now = new Date();
      const remaining = aujourdhui.filter(
        (r) => (r.statut === 'en_attente' || r.statut === 'confirme') && new Date(r.date_fin) > now
      );
      const next = remaining.find((r) => new Date(r.date_debut) > now) ?? remaining[0];
      const countLabel = compteurs.restants > 1 ? `${compteurs.restants} rendez-vous` : '1 rendez-vous';
      parts.push(
        next
          ? `Il reste ${countLabel} aujourd'hui, le prochain est à ${formatTimeFr(next.date_debut)} avec ${receptionFullName(next.patient)} chez ${receptionMedecinLabel(next.medecin)}.`
          : `Il reste ${countLabel} aujourd'hui.`
      );
    } else {
      parts.push('Tous les rendez-vous du jour sont terminés.');
    }
    if (aEncaisser && aEncaisser.nb > 0) {
      parts.push(aEncaisser.nb > 1 ? `${aEncaisser.nb} dossiers à encaisser.` : '1 dossier à encaisser.');
    }
    if (compteurs.a_confirmer_demain > 0) {
      parts.push(
        compteurs.a_confirmer_demain > 1
          ? `${compteurs.a_confirmer_demain} rendez-vous de demain à confirmer.`
          : '1 rendez-vous de demain à confirmer.'
      );
    }
    summary = parts.join(' ');
  }

  // --- KPI footers ----------------------------------------------------------
  const rdvFooter = compteurs
    ? compteurs.rdv_total === 0
      ? <p className="text-xs leading-4 text-inkmuted">Aucun rendez-vous</p>
      : (
        <p className="text-xs leading-4 text-inkmuted sm:truncate">
          {compteurs.restants === 1 ? '1 restant' : `${compteurs.restants} restants`} ·{' '}
          {compteurs.termines === 1 ? '1 terminé' : `${compteurs.termines} terminés`}
        </p>
      )
    : null;

  const confirmerFooter = compteurs
    ? compteurs.a_confirmer === 0
      ? (
        <p className="inline-flex items-center gap-1 text-xs font-medium leading-4 text-success dark:text-success-dark">
          <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
          Tout est confirmé
        </p>
      )
      : (
        <p className="text-xs leading-4 text-inkmuted sm:truncate">
          {compteurs.a_confirmer_demain > 0
            ? `dont ${compteurs.a_confirmer_demain} pour demain`
            : "à confirmer aujourd'hui"}
        </p>
      )
    : null;

  const encaisserFooter = aEncaisser
    ? aEncaisser.nb === 0
      ? <p className="text-xs leading-4 text-inkmuted">Aucun dossier à encaisser</p>
      : (
        <p className={aEncaisser.nb_plus_90j > 0 ? 'text-xs font-medium leading-4 text-danger dark:text-danger-dark sm:truncate' : 'text-xs leading-4 text-inkmuted sm:truncate'}>
          {aEncaisser.nb === 1 ? '1 dossier' : `${aEncaisser.nb} dossiers`} ·{' '}
          {aEncaisser.nb_plus_90j} de plus de 90 jours
        </p>
      )
    : null;

  const MODE_LABELS_CAISSE = [
    ['especes', 'Espèces'],
    ['carte', 'Carte'],
    ['cheque', 'Chèque'],
    ['virement', 'Virement'],
    ['mutuelle', 'Mutuelle'],
  ];
  const caisseFooter = data
    ? (() => {
        const parts = MODE_LABELS_CAISSE
          .filter(([key]) => Number(data.caisse.par_mode?.[key] ?? 0) > 0)
          .map(([key, label]) => `${label} ${formatMoneyAmount(data.caisse.par_mode[key])}`);
        return parts.length > 0
          ? <p className="text-xs leading-4 text-inkmuted sm:truncate">{parts.join(' · ')}</p>
          : <p className="text-xs leading-4 text-inkmuted">Aucun encaissement aujourd’hui</p>;
      })()
    : null;

  // --- Encaisser (shared drawer from /paiements) ----------------------------
  const encaisserFromRdv = (rdv) => {
    const tarif = Number(rdv.tarif ?? 0);
    const reste = Number(rdv.reste_a_payer ?? 0);
    setEncaissementItem({
      consultation_id: rdv.consultation_id,
      reste_a_payer: reste,
      tarif,
      total_paye: Math.round((tarif - reste) * 100) / 100,
      date_consultation: rdv.date_fin,
      patient: rdv.patient,
      medecin: rdv.medecin,
    });
  };
  const encaisserFromListe = (item) => {
    const tarif = Number(item.tarif ?? 0);
    const reste = Number(item.reste_a_payer ?? 0);
    setEncaissementItem({
      consultation_id: item.consultation_id,
      reste_a_payer: reste,
      tarif,
      total_paye: Math.round((tarif - reste) * 100) / 100,
      date_consultation: item.date_consultation,
      patient: item.patient,
      medecin: item.medecin,
    });
  };
  const handlePaid = () => {
    setEncaissementItem(null);
    toast.success('Paiement enregistré avec succès.');
    invalidateReception();
    queryClient.invalidateQueries({ queryKey: ['paiements'] });
  };

  // --- Programme rows ---------------------------------------------------------
  const openRdv = (id) => updateParams({ rdv: id });

  const rowKeyDown = (id) => (e) => {
    if (e.key === 'Enter' && e.target === e.currentTarget) {
      e.preventDefault();
      openRdv(id);
    }
  };

  const phoneButton = (patient) => {
    const name = receptionFullName(patient);
    const tel = patient?.telephone ? `tel:${String(patient.telephone).replace(/\s/g, '')}` : null;
    if (!tel) return null;
    return (
      <a
        href={tel}
        aria-label={`Appeler ${name}`}
        title="Appeler"
        onClick={(e) => e.stopPropagation()}
        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-control border border-line bg-surface text-inksecondary transition-colors duration-150 ease-out hover:bg-surfacemuted hover:text-ink sm:h-9 sm:w-9"
      >
        <Phone className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
      </a>
    );
  };

  const contextualElement = (rdv) => {
    if (rdv.statut === 'en_attente') {
      return (
        <>
          <StatusBadge status={rdv.statut} className="hidden shrink-0 sm:inline-flex" />
          <Button
            size="sm"
            className="h-11 sm:h-9"
            loading={confirmPendingFor(rdv.rendez_vous_id)}
            onClick={(e) => {
              e.stopPropagation();
              confirmMutation.mutate({ id: rdv.rendez_vous_id });
            }}
          >
            Confirmer
          </Button>
        </>
      );
    }
    if (rdv.statut === 'confirme') {
      if (new Date(rdv.date_fin) > nowTick) {
        return (
          <>
            {phoneButton(rdv.patient)}
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full bg-primary"
              role="img"
              aria-label="Confirmé"
              title="Confirmé"
            />
          </>
        );
      }
      return <StatusBadge status={rdv.statut} className="shrink-0" />;
    }
    if (rdv.statut === 'termine') {
      if (rdv.reste_a_payer !== null && rdv.reste_a_payer !== undefined && Number(rdv.reste_a_payer) > 0) {
        return (
          <button
            type="button"
            className={RECEPTION_SOFT_BUTTON_CLASS}
            onClick={(e) => {
              e.stopPropagation();
              encaisserFromRdv(rdv);
            }}
          >
            <Wallet className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            Encaisser · {formatMoney(rdv.reste_a_payer)}
          </button>
        );
      }
      if (rdv.reste_a_payer !== null && rdv.reste_a_payer !== undefined) {
        return (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-success-soft px-2.5 py-1 text-xs font-medium text-success dark:bg-success-softdark dark:text-success-dark">
            <Check className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
            Payé
          </span>
        );
      }
      return null;
    }
    return <StatusBadge status={rdv.statut} className="shrink-0" />;
  };

  const renderRdvRow = (rdv) => {
    const isUnpaidTermine =
      rdv.statut === 'termine' && rdv.reste_a_payer !== null && rdv.reste_a_payer !== undefined && Number(rdv.reste_a_payer) > 0;
    const dimmed = (rdv.statut === 'termine' && !isUnpaidTermine) || rdv.statut === 'absent' || rdv.statut === 'annule';
    const patientName = receptionFullName(rdv.patient);
    return (
      <div
        tabIndex={0}
        role="link"
        aria-label={`Voir le détail du rendez-vous de ${patientName} à ${formatTimeFr(rdv.date_debut)}`}
        className={`flex cursor-pointer items-center gap-3 rounded-card border border-line bg-surface px-3 py-3 shadow-card transition-colors duration-150 ease-out hover:bg-surfacemuted/70 sm:px-4 ${dimmed ? 'opacity-60' : ''}`}
        onClick={() => openRdv(rdv.rendez_vous_id)}
        onKeyDown={rowKeyDown(rdv.rendez_vous_id)}
      >
        <div className="w-[52px] shrink-0 leading-tight">
          <p className="font-display text-base font-semibold tabular-nums text-ink">{formatTimeFr(rdv.date_debut)}</p>
          <p className="text-[11px] tabular-nums text-inkmuted">{receptionTodayHint(rdv, nowTick)}</p>
        </div>
        <div className="min-w-0 flex-1 leading-tight">
          <p className="flex items-center gap-1.5">
            {rdv.statut === 'termine' ? (
              <Check className="h-4 w-4 shrink-0 text-success dark:text-success-dark" strokeWidth={2} aria-hidden="true" />
            ) : null}
            <span className="min-w-0 truncate text-sm font-medium text-ink">{patientName}</span>
          </p>
          {rdv.motif ? <p className="mt-0.5 truncate text-xs text-inkmuted">{rdv.motif}</p> : null}
          <p className="mt-1.5">
            <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-surfacemuted py-0.5 pl-0.5 pr-2.5 text-xs text-inksecondary">
              <Avatar name={receptionFullName(rdv.medecin)} size="sm" className="h-5 w-5 text-[9px]" />
              <span className="min-w-0 truncate">
                {receptionMedecinLabel(rdv.medecin)}
                {rdv.medecin?.specialite ? ` · ${rdv.medecin.specialite}` : ''}
              </span>
            </span>
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2" onClick={(e) => e.stopPropagation()}>
          {contextualElement(rdv)}
        </div>
      </div>
    );
  };

  const nowDivider = (
    <div ref={dividerRef} className="flex items-center gap-3 py-1" aria-label={`Maintenant, ${formatTimeFr(nowTick)}`}>
      <span className="shrink-0 text-[11px] font-semibold uppercase tracking-[0.08em] text-primary dark:text-teal-300">
        Maintenant · {formatTimeFr(nowTick)}
      </span>
      <span className="h-px flex-1 bg-primary/40" aria-hidden="true" />
    </div>
  );

  // Grouped by medecin (first-seen order = chronological).
  const groups = [];
  const byDoctor = new Map();
  for (const rdv of aujourdhui) {
    if (!byDoctor.has(rdv.medecin.id)) {
      byDoctor.set(rdv.medecin.id, { medecin: rdv.medecin, rdvs: [] });
      groups.push(byDoctor.get(rdv.medecin.id));
    }
    byDoctor.get(rdv.medecin.id).rdvs.push(rdv);
  }

  const updatedAgo = (() => {
    if (!data) return null;
    const secs = Math.max(0, Math.round((nowTick.getTime() - resumeQ.dataUpdatedAt) / 1000));
    if (secs < 45) return 'à l’instant';
    const mins = Math.max(1, Math.round(secs / 60));
    return `il y a ${mins} min`;
  })();

  const tomorrowDate = new Date(nowTick.getFullYear(), nowTick.getMonth(), nowTick.getDate() + 1);
  const demainTitle = compteurs
    ? `Demain · ${formatLongDateNoYear(tomorrowDate)}${compteurs.demain_total > 0 ? ` · ${compteurs.demain_total} rendez-vous` : ''}`
    : 'Demain';

  return (
    <div>
      <GreetingHero
        user={user}
        summary={summary}
        actions={
          <>
            <Button variant="secondary" className="h-11 sm:h-10" onClick={() => navigate('/patients')}>Nouveau patient</Button>
            <Button className="h-11 sm:h-10" onClick={() => navigate('/rendez-vous')}>Nouveau rendez-vous</Button>
          </>
        }
      />

      <div className="mb-3 flex items-center justify-end gap-1.5">
        {updatedAgo ? (
          <span className="text-xs tabular-nums text-inkmuted" role="status">
            Mis à jour {updatedAgo}
          </span>
        ) : null}
        <button
          type="button"
          aria-label="Actualiser"
          title="Actualiser"
          disabled={resumeQ.isFetching && !resumeQ.isPending}
          onClick={() => resumeQ.refetch()}
          className="inline-flex h-11 w-11 items-center justify-center rounded-control text-inksecondary transition-colors duration-150 ease-out hover:bg-surfacemuted hover:text-ink disabled:opacity-50 sm:h-9 sm:w-9"
        >
          <RotateCcw
            className={`h-4 w-4 ${resumeQ.isFetching && !resumeQ.isPending ? 'animate-spin' : ''}`}
            strokeWidth={1.75}
            aria-hidden="true"
          />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <ReceptionKpi
          label="Rendez-vous aujourd'hui"
          value={compteurs?.rdv_total}
          icon={CalendarCheck2}
          footer={rdvFooter}
          loading={resumeQ.isPending}
        />
        <ReceptionKpi
          label="À confirmer"
          value={compteurs?.a_confirmer}
          icon={Check}
          footer={confirmerFooter}
          to="/rendez-vous?tab=en-attente"
          loading={resumeQ.isPending}
        />
        <ReceptionKpi
          label="À encaisser"
          value={aEncaisser?.total}
          formatValue={formatMoney}
          icon={Wallet}
          footer={encaisserFooter}
          to="/paiements?tab=a-encaisser"
          loading={resumeQ.isPending}
        />
        <ReceptionKpi
          label="Caisse du jour"
          value={data?.caisse?.encaisse_aujourdhui}
          formatValue={formatMoney}
          icon={Banknote}
          footer={caisseFooter}
          to="/paiements?tab=historique"
          loading={resumeQ.isPending}
        />
      </div>

      {resumeQ.isError ? (
        <div className="mt-4">
          <EmptyState
            icon={TriangleAlert}
            title="Impossible de charger l'accueil"
            description="Une erreur est survenue. Vérifiez votre connexion, puis réessayez."
            action={<Button variant="secondary" onClick={() => resumeQ.refetch()}>Réessayer</Button>}
          />
        </div>
      ) : (
        <div className="mt-4 grid gap-4 lg:grid-cols-3">
          <Card className="flex h-full min-w-0 flex-col lg:col-span-2">
            <CardHeader className="flex flex-wrap items-center justify-between gap-3">
              <CardTitle>Programme du jour</CardTitle>
              <div className="inline-flex rounded-control border border-line bg-surfacemuted p-1" role="tablist" aria-label="Vue du programme du jour">
                {[
                  { id: 'chrono', label: 'Chronologique' },
                  { id: 'medecin', label: 'Par médecin' },
                ].map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    role="tab"
                    aria-selected={vue === option.id}
                    onClick={() => updateParams({ vue: option.id === 'chrono' ? '' : option.id })}
                    className={`h-11 rounded-control px-3.5 text-sm font-medium transition-colors duration-150 ease-out sm:h-9 ${
                      vue === option.id
                        ? 'bg-surface text-ink shadow-card'
                        : 'text-inksecondary hover:text-ink'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </CardHeader>
            <CardContent>
              {resumeQ.isPending ? (
                <div className="space-y-3"><Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" /></div>
              ) : aujourdhui.length === 0 ? (
                <EmptyState
                  illustrated
                  title="Aucun rendez-vous aujourd'hui"
                  description="Aucun rendez-vous n'est prévu aujourd'hui pour le moment."
                  action={<Button icon={CalendarCheck2} onClick={() => navigate('/rendez-vous')}>Nouveau rendez-vous</Button>}
                />
              ) : vue === 'chrono' ? (
                <ol className="space-y-2">
                  {aujourdhui.map((rdv, i) => (
                    <Fragment key={rdv.rendez_vous_id}>
                      {i === upcomingIndex ? nowDivider : null}
                      <li className="fade-up" style={{ animationDelay: `${i * 30}ms` }}>{renderRdvRow(rdv)}</li>
                      {upcomingIndex === -1 && i === aujourdhui.length - 1 ? nowDivider : null}
                    </Fragment>
                  ))}
                </ol>
              ) : (
                <div className="space-y-6">
                  {groups.map((group, gi) => (
                    <div key={group.medecin.id}>
                      <p className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">
                        <Stethoscope className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} aria-hidden="true" />
                        {receptionMedecinLabel(group.medecin)} · {group.medecin.specialite ?? ''}
                      </p>
                      <ul className="space-y-2">
                        {group.rdvs.map((rdv, i) => (
                          <li key={rdv.rendez_vous_id} className="fade-up" style={{ animationDelay: `${(gi * 3 + i) * 30}ms` }}>
                            {renderRdvRow(rdv)}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <div className="min-w-0 space-y-4">
            <SectionCard title="À encaisser">
              {resumeQ.isPending ? (
                <div className="space-y-3"><Skeleton className="h-12 w-full" /><Skeleton className="h-12 w-full" /><Skeleton className="h-12 w-full" /></div>
              ) : !aEncaisser || aEncaisser.nb === 0 ? (
                <EmptyState
                  icon={Check}
                  title="Tout est à jour, aucun solde à encaisser."
                />
              ) : (
                <>
                  <ul className="space-y-3">
                    {aEncaisser.liste.map((item, i) => {
                      const days = receptionAgeDays(item.date_consultation, nowTick);
                      return (
                        <li key={item.consultation_id} className="fade-up flex items-center gap-3" style={{ animationDelay: `${i * 30}ms` }}>
                          <Avatar name={receptionFullName(item.patient)} size="sm" />
                          <div className="min-w-0 flex-1 leading-tight">
                            <p className="truncate text-sm font-medium text-ink">{receptionFullName(item.patient)}</p>
                            <p className="truncate text-xs text-inkmuted">
                              {receptionAgeLabel(item.date_consultation, nowTick)} · {receptionMedecinLabel(item.medecin)}
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1">
                            <span className={`text-sm font-medium tabular-nums ${receptionAgeAmountClass(days)}`}>
                              {formatMoney(item.reste_a_payer)}
                            </span>
                            <button
                              type="button"
                              className={RECEPTION_SOFT_BUTTON_CLASS}
                              onClick={() => encaisserFromListe(item)}
                            >
                              Encaisser
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  <div className="mt-4 border-t border-line pt-3">
                    <Button variant="secondary" className="h-11 w-full sm:h-10" onClick={() => navigate('/paiements?tab=a-encaisser')}>
                      Voir tous les dossiers ({aEncaisser.nb})
                    </Button>
                  </div>
                </>
              )}
            </SectionCard>

            <SectionCard title={demainTitle}>
              {resumeQ.isPending ? (
                <div className="space-y-3"><Skeleton className="h-12 w-full" /><Skeleton className="h-12 w-full" /></div>
              ) : demainAConfirmer.length === 0 ? (
                <p className="flex items-center justify-center gap-1.5 py-2 text-center text-sm text-inksecondary">
                  <Check className="h-4 w-4 shrink-0 text-success dark:text-success-dark" strokeWidth={2} aria-hidden="true" />
                  Tous les rendez-vous de demain sont confirmés.
                </p>
              ) : (
                <ul className="divide-y divide-line">
                  {demainAConfirmer.map((rdv) => (
                    <li key={rdv.id} className="flex items-center gap-3 py-2.5">
                      <span className="w-12 shrink-0 font-display text-base font-semibold tabular-nums text-ink">
                        {formatTimeFr(rdv.date_debut)}
                      </span>
                      <div className="min-w-0 flex-1 leading-tight">
                        <p className="truncate text-sm font-medium text-ink">{receptionFullName(rdv.patient)}</p>
                        <p className="truncate text-xs text-inkmuted">{receptionMedecinLabel(rdv.medecin)}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {rdv.patient?.telephone ? (
                          <a
                            href={`tel:${String(rdv.patient.telephone).replace(/\s/g, '')}`}
                            className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-control border border-line bg-surface px-3 text-[13px] font-medium text-ink shadow-card transition-colors duration-150 ease-out hover:bg-surfacemuted sm:h-9"
                            aria-label={`Appeler ${receptionFullName(rdv.patient)}`}
                          >
                            <Phone className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                            Appeler
                          </a>
                        ) : null}
                        <Button
                          size="sm"
                          className="h-11 sm:h-9"
                          loading={confirmPendingFor(rdv.id)}
                          onClick={() => confirmMutation.mutate({ id: rdv.id })}
                        >
                          Confirmer
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>
          </div>
        </div>
      )}

      <RdvDetailDrawer
        rdvId={drawerRdvId}
        onClose={() => updateParams({ rdv: '' })}
        onConfirm={(rdv) => confirmMutation.mutate({ id: rdv.id })}
        onMarkAbsent={(rdv) => statutMutation.mutate({ id: rdv.id, statut: 'absent' })}
        onCancel={(rdv) => setToCancel(rdv)}
        onReport={(rdv) => setToReport(rdv)}
        isConfirmPending={confirmPendingFor}
      />

      <EncaisserDrawer
        item={encaissementItem}
        onClose={() => setEncaissementItem(null)}
        onPaid={handlePaid}
      />

      <ReporterDialog
        open={Boolean(toReport)}
        onClose={() => {
          setToReport(null);
          invalidateReception();
        }}
        rendezVous={toReport}
      />

      <ConfirmDialog
        open={Boolean(toCancel)}
        onClose={() => setToCancel(null)}
        title="Annuler ce rendez-vous ?"
        description={toCancel ? `Le rendez-vous de ${toCancel.patient_nom} à ${formatTimeFr(toCancel.date_debut)} sera annulé.` : ''}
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

// ---------------------------------------------------------------------------
// Patient — reassuring mobile-first home (/accueil)
// One request (GET /me/accueil) feeds the whole page. No medical text is
// ever shown here (diagnostic/symptomes/traitement stay in /me/dossier).
// ---------------------------------------------------------------------------

function patientLowerFirst(text) {
  return text ? text.charAt(0).toLowerCase() + text.slice(1) : text;
}

function patientCalendarDays(fromDate, now) {
  const startOf = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  return Math.round((startOf(now) - startOf(new Date(fromDate))) / 86400000);
}

function patientRelativeLabel(dateValue, now) {
  const days = patientCalendarDays(dateValue, now);
  if (days <= 0) return "aujourd'hui";
  if (days === 1) return 'hier';
  if (days < 30) return `il y a ${days} jours`;
  if (days < 365) return `il y a ${Math.floor(days / 30)} mois`;
  const years = Math.floor(days / 365);
  return `il y a ${years} an${years > 1 ? 's' : ''}`;
}

function patientMonthsAgo(dateValue, now) {
  const d = new Date(dateValue);
  let months = (now.getFullYear() - d.getFullYear()) * 12 + (now.getMonth() - d.getMonth());
  if (now.getDate() < d.getDate()) months -= 1;
  return Math.max(0, months);
}

function patientSlotLabel(iso, now) {
  const slot = new Date(iso);
  const time = formatTimeFr(slot);
  const days = patientCalendarDays(now, slot);
  // patientCalendarDays(from,to) is signed here via direct comparison:
  const startOf = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const delta = Math.round((startOf(slot) - startOf(now)) / 86400000);
  if (delta === 0) return `aujourd'hui à ${time}`;
  if (delta === 1) return `demain à ${time}`;
  return `${formatDateShortFr(slot)} à ${time}`;
}

function patientHasAllergies(value) {
  return Boolean(value && !/aucune/i.test(value));
}

export function PatientHome() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [toCancel, setToCancel] = useState(null);
  const [toReport, setToReport] = useState(null);
  const [previewId, setPreviewId] = useState(null);

  const accueilQ = useQuery({
    queryKey: ['me', 'accueil'],
    queryFn: async () => (await api.get('/me/accueil')).data.data,
  });
  const data = accueilQ.data ?? null;
  const prochain = data?.prochain_rdv ?? null;
  const habituels = data?.medecins_habituels ?? [];

  const invalidateAccueil = () => {
    queryClient.invalidateQueries({ queryKey: ['me', 'accueil'] });
    queryClient.invalidateQueries({ queryKey: ['rendez-vous'] });
  };

  const cancelMutation = useMutation({
    mutationFn: (id) => api.patch(`/rendez-vous/${id}/statut`, { statut: 'annule' }),
    onSuccess: () => {
      toast.success('Rendez-vous annulé.');
      invalidateAccueil();
    },
    onError: (error) => toast.error(getApiErrorMessage(error, "L'annulation a échoué.")),
  });

  const fullName = formatDisplayName(user);
  const now = new Date();

  let summary = null;
  if (data) {
    if (prochain) {
      summary = `Votre prochain rendez-vous : ${patientLowerFirst(formatDateFr(prochain.date_debut))} à ${formatTimeFr(prochain.date_debut)} avec ${formatDisplayName({ ...prochain.medecin, role: 'medecin' })}.`;
    } else {
      summary = "Vous n'avez aucun rendez-vous à venir.";
      if (data.derniere_visite) {
        const months = patientMonthsAgo(data.derniere_visite.date, now);
        if (months > 6) summary += ` Votre dernière visite date de ${months} mois.`;
      }
    }
  }

  const handlePdf = async (ordonnance) => {
    try {
      await downloadOrdonnancePdf(ordonnance);
    } catch {
      toast.error("Le téléchargement du PDF a échoué.");
    }
  };

  const hero = (
    <div className="fade-up mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <p className="text-xs font-semibold uppercase tracking-[0.08em] text-accent-strong">
          {formatDateFr(now)}
        </p>
        <h1 className="mt-1.5 font-display text-[34px] font-medium leading-[42px] text-ink">
          <GreetingText name={fullName} />
        </h1>
        {summary ? <p className="mt-1.5 max-w-xl text-sm leading-[22px] text-inksecondary">{summary}</p> : null}
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        <Button variant="secondary" className="min-h-11" onClick={() => navigate('/patient/rendez-vous')}>Mes rendez-vous</Button>
        <Button className="min-h-11" onClick={() => navigate('/patient/rendez-vous/nouveau')}>Prendre rendez-vous</Button>
      </div>
    </div>
  );

  if (accueilQ.isPending) {
    return (
      <div>
        {hero}
        <Skeleton className="h-44 w-full" />
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-56 w-full" />
          <Skeleton className="h-56 w-full" />
        </div>
      </div>
    );
  }

  if (accueilQ.isError || !data) {
    return (
      <div>
        {hero}
        <EmptyState
          icon={TriangleAlert}
          title="Impossible de charger votre accueil"
          description="Une erreur est survenue. Vérifiez votre connexion, puis réessayez."
          action={<Button variant="secondary" onClick={() => accueilQ.refetch()}>Réessayer</Button>}
        />
      </div>
    );
  }

  const medecinProchain = prochain?.medecin ?? null;
  const medecinProchainName = medecinProchain
    ? formatDisplayName({ ...medecinProchain, role: 'medecin' })
    : '';
  const dayNumber = prochain ? new Date(prochain.date_debut).getDate() : null;
  const dayMonth = prochain
    ? formatDateFr(prochain.date_debut).split(' ').slice(1, 3).join(' ')
    : '';

  const ordonnances = data.ordonnances_recentes?.ordonnances ?? [];
  const consultations = data.consultations_recentes?.consultations ?? [];
  const solde = data.solde ?? { reste_total: 0, nb_dossiers: 0, liste: [] };
  const fiche = data.fiche_sante ?? { groupe_sanguin: null, allergies: null, mutuelle: null, champs_manquants: [] };
  const champLabels = { telephone: 'téléphone', adresse: 'adresse', mutuelle: 'mutuelle' };

  return (
    <div>
      {hero}

      {prochain ? (
        <Card className="fade-up overflow-hidden">
          <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:p-6">
            <div className="shrink-0 self-start rounded-card bg-primary-soft px-5 py-4 text-center dark:bg-teal-900/40 sm:self-auto">
              <p className="font-display text-4xl font-semibold leading-none tabular-nums text-primary-hover dark:text-teal-200">
                {dayNumber}
              </p>
              <p className="mt-1 text-xs font-medium capitalize text-inksecondary">
                {dayMonth}
              </p>
              <p className="mt-0.5 text-sm font-medium tabular-nums text-ink">{formatTimeFr(prochain.date_debut)}</p>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-xl font-semibold text-ink">{medecinProchainName}</h2>
                <StatusBadge status={prochain.statut} />
              </div>
              <p className="mt-1 text-xs font-medium text-inksecondary">
                {prochain.statut === 'en_attente'
                  ? 'En attente de confirmation par la clinique'
                  : 'Confirmé'}
              </p>
              <p className="mt-1 text-sm text-inksecondary">
                {medecinProchain?.specialite ?? 'Consultation'}
                {prochain.motif ? ` · ${prochain.motif}` : ''}
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  className="min-h-11"
                  onClick={() => setToReport({ ...prochain, patient_nom: fullName, medecin_id: medecinProchain.id })}
                >
                  Reporter
                </Button>
                {prochain.peut_annuler ? (
                  <Button variant="danger" className="min-h-11" onClick={() => setToCancel({ ...prochain, patient_nom: fullName })}>
                    Annuler
                  </Button>
                ) : (
                  <>
                    <Button variant="danger" className="min-h-11 shrink-0" disabled>
                      Annuler
                    </Button>
                    <p className="min-w-[180px] flex-1 text-xs leading-4 text-inkmuted">
                      Annulation possible jusqu’à 2 heures avant le rendez-vous.
                    </p>
                  </>
                )}
                <Button
                  variant="secondary"
                  className="min-h-11"
                  icon={CalendarPlus2}
                  onClick={() => downloadIcs(prochain, medecinProchainName)}
                >
                  Ajouter au calendrier
                </Button>
              </div>
              {data.rdv_a_venir > 1 ? (
                <p className="mt-3">
                  <Link
                    to="/patient/rendez-vous"
                    className="inline-flex min-h-11 items-center text-sm font-medium text-primary transition-colors duration-150 ease-out hover:text-primary-hover dark:text-teal-300"
                  >
                    {data.rdv_a_venir - 1 === 1 ? "Voir l'autre rendez-vous" : `Voir les ${data.rdv_a_venir - 1} autres rendez-vous`}
                  </Link>
                </p>
              ) : null}
            </div>
          </div>
        </Card>
      ) : (
        <Card className="fade-up">
          <div className="flex flex-col items-start gap-4 p-5 sm:flex-row sm:items-center">
            <EmptyIllustration className="h-16 w-auto shrink-0" />
            <p className="min-w-0 flex-1 text-sm leading-[22px] text-inksecondary">
              Vous n’avez pas de rendez-vous à venir. Réservez votre prochain rendez-vous en quelques secondes.
            </p>
            <Button className="min-h-11 shrink-0" onClick={() => navigate('/patient/rendez-vous/nouveau')}>
              Prendre rendez-vous
            </Button>
          </div>
        </Card>
      )}

      {habituels.length > 0 ? (
        <div className="mt-5">
          <h2 className="mb-3 font-display text-lg font-medium text-ink">Reprendre rendez-vous avec</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            {habituels.map((m) => {
              const medecinName = `${m.prenom ?? ''} ${m.nom ?? ''}`.trim();
              return (
                <Link
                  key={m.id}
                  to={`/patient/rendez-vous/nouveau?medecin=${m.id}`}
                  className={`block rounded-card border border-line bg-surface shadow-card transition-colors duration-150 ease-out hover:bg-surfacemuted/70 ${prochain ? 'p-3' : 'p-4'}`}
                  aria-label={`Prendre rendez-vous avec ${formatDisplayName({ ...m, role: 'medecin' })}`}
                >
                  <span className="flex items-center gap-3">
                    <Avatar name={medecinName} size={prochain ? 'sm' : 'md'} />
                    <span className="min-w-0 flex-1 leading-tight">
                      <span className="block truncate text-sm font-medium text-ink">
                        {formatDisplayName({ ...m, role: 'medecin' })}
                      </span>
                      <span className="block truncate text-xs text-inkmuted">{m.specialite ?? 'Médecin'}</span>
                    </span>
                  </span>
                  <span className="mt-3 inline-block">
                    {m.prochain_creneau_libre ? (
                      <span className="inline-flex rounded-full bg-primary-soft px-2.5 py-1 text-xs font-medium tabular-nums text-primary-hover dark:bg-primary-softdark dark:text-primary-ring">
                        Prochain créneau : {patientSlotLabel(m.prochain_creneau_libre, now)}
                      </span>
                    ) : (
                      <span className="inline-flex rounded-full bg-surfacemuted px-2.5 py-1 text-xs font-medium text-inkmuted">
                        Aucun créneau sous 14 jours
                      </span>
                    )}
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      ) : null}

      <h2 className="mb-3 mt-6 font-display text-lg font-medium text-ink">Mon suivi</h2>
      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="flex h-full flex-col p-5">
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-inkmuted">Dernière visite</p>
          {data.derniere_visite ? (
            <>
              <p className="mt-2 font-display text-xl font-semibold tabular-nums text-ink" title={formatDateFr(data.derniere_visite.date)}>
                {patientRelativeLabel(data.derniere_visite.date, now)}
              </p>
              <p className="mt-1 text-sm text-inksecondary">
                {formatDisplayName({ ...data.derniere_visite.medecin, role: 'medecin' })}
                {data.derniere_visite.medecin.specialite ? ` · ${data.derniere_visite.medecin.specialite}` : ''}
              </p>
            </>
          ) : (
            <>
              <p className="mt-2 font-display text-xl font-semibold text-ink">Aucune visite pour le moment</p>
              <p className="mt-1 text-sm text-inksecondary">Votre prochaine consultation apparaîtra ici.</p>
            </>
          )}
          <p className="mt-auto pt-3">
            <Link to="/patient/dossier" className="inline-flex min-h-11 items-center text-sm font-medium text-primary transition-colors duration-150 ease-out hover:text-primary-hover dark:text-teal-300">
              Voir mon dossier
            </Link>
          </p>
        </Card>

        <Card className="flex h-full flex-col p-5">
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-inkmuted">Mes ordonnances</p>
          <p className="mt-1 font-display text-[34px] font-semibold leading-10 tabular-nums text-ink">
            {data.ordonnances_recentes?.total ?? 0}
          </p>
          <p className="mt-1 text-xs leading-4 text-inkmuted">
            {ordonnances.length > 0
              ? `dernière : ${patientRelativeLabel(ordonnances[0].date_ordonnance, now)}`
              : 'Aucune ordonnance pour le moment'}
          </p>
          <p className="mt-auto pt-3">
            <Link to="/patient/ordonnances" className="inline-flex min-h-11 items-center text-sm font-medium text-primary transition-colors duration-150 ease-out hover:text-primary-hover dark:text-teal-300">
              Voir mes ordonnances
            </Link>
          </p>
        </Card>

        <Card className="flex h-full flex-col p-5">
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-inkmuted">Solde à régler</p>
          {solde.nb_dossiers > 0 ? (
            <>
              <p className="mt-1 truncate font-display text-[26px] font-semibold leading-8 tabular-nums text-ink sm:text-[30px]" title={formatMoney(solde.reste_total)}>
                {formatMoney(solde.reste_total)}
              </p>
              <p className="mt-1 text-xs font-medium leading-4 text-warning dark:text-warning-dark">
                {solde.nb_dossiers === 1 ? '1 consultation' : `${solde.nb_dossiers} consultations`} · règlement à l’accueil
              </p>
            </>
          ) : (
            <>
              <p className="mt-2 flex items-center gap-2 font-display text-xl font-semibold text-ink">
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-success-soft text-success dark:bg-success-softdark dark:text-success-dark">
                  <Check className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                </span>
                Vous êtes à jour
              </p>
              <p className="mt-1 text-xs leading-4 text-inkmuted">Aucun solde en attente.</p>
            </>
          )}
          <p className="mt-auto pt-3">
            <Link to="/patient/paiements" className="inline-flex min-h-11 items-center text-sm font-medium text-primary transition-colors duration-150 ease-out hover:text-primary-hover dark:text-teal-300">
              Voir mes paiements
            </Link>
          </p>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card className="flex h-full flex-col">
          <CardHeader>
            <CardTitle>Mes dernières ordonnances</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col">
            {ordonnances.length === 0 ? (
              <p className="py-3 text-sm leading-[22px] text-inksecondary">
                Aucune ordonnance pour le moment. Vos prescriptions apparaîtront ici après vos consultations.
              </p>
            ) : (
              <>
                <ul className="space-y-2">
                  {ordonnances.map((o, i) => (
                    <li
                      key={o.id}
                      tabIndex={0}
                      role="link"
                      aria-label={`Voir l’ordonnance ${o.numero}`}
                      className="fade-up flex min-h-11 cursor-pointer items-center gap-3 rounded-card border border-line bg-surface px-3.5 py-3 shadow-card transition-colors duration-150 ease-out hover:bg-surfacemuted/70"
                      style={{ animationDelay: `${i * 30}ms` }}
                      onClick={() => setPreviewId(o.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && e.target === e.currentTarget) {
                          e.preventDefault();
                          setPreviewId(o.id);
                        }
                      }}
                    >
                      <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent-strong">
                        <Pill className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1 leading-tight">
                        <span className="block truncate font-display text-base font-semibold tabular-nums text-ink">{o.numero}</span>
                        <span className="block text-xs tabular-nums text-inkmuted">{formatDateShortFr(o.date_ordonnance)}</span>
                        <span className="block truncate text-xs text-inksecondary">
                          {formatDisplayName({ ...o.medecin, role: 'medecin' })}
                          {o.medecin?.specialite ? ` · ${o.medecin.specialite}` : ''}
                        </span>
                        <span className="block text-xs tabular-nums text-inkmuted">
                          {o.nb_medicaments === 1 ? '1 médicament' : `${o.nb_medicaments} médicaments`}
                        </span>
                      </span>
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={Download}
                        className="min-h-11 min-w-11 shrink-0"
                        aria-label={`Télécharger l’ordonnance ${o.numero} (PDF)`}
                        onClick={(e) => {
                          e.stopPropagation();
                          handlePdf(o);
                        }}
                      >
                        PDF
                      </Button>
                    </li>
                  ))}
                </ul>
                <div className="mt-auto pt-3">
                  <Button variant="secondary" className="min-h-11 w-full" onClick={() => navigate('/patient/ordonnances')}>
                    Voir tout
                  </Button>
                </div>
              </>
            )}
          </CardContent>
        </Card>

        <Card className="flex h-full flex-col">
          <CardHeader>
            <CardTitle>Mes dernières consultations</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col">
            {consultations.length === 0 ? (
              <p className="py-3 text-sm leading-[22px] text-inksecondary">
                Aucune consultation pour le moment. Votre historique apparaîtra ici après votre premier rendez-vous terminé.
              </p>
            ) : (
              <>
                <ul className="space-y-2">
                  {consultations.map((c, i) => (
                    <li key={c.id} className="fade-up" style={{ animationDelay: `${i * 30}ms` }}>
                      <Link
                        to={`/patient/dossier#consultation-${c.id}`}
                        className="flex min-h-11 items-center gap-3 rounded-card border border-line bg-surface px-3.5 py-3 shadow-card transition-colors duration-150 ease-out hover:bg-surfacemuted/70"
                        aria-label={`Voir la consultation du ${formatDateShortFr(c.date_consultation)} dans mon dossier`}
                      >
                        <Avatar name={`${c.medecin?.prenom ?? ''} ${c.medecin?.nom ?? ''}`} size="sm" />
                        <span className="min-w-0 flex-1 leading-tight">
                          <span className="block text-sm font-medium tabular-nums text-ink">{formatDateShortFr(c.date_consultation)}</span>
                          <span className="block truncate text-xs text-inkmuted">
                            {formatDisplayName({ ...c.medecin, role: 'medecin' })}
                            {c.medecin?.specialite ? ` · ${c.medecin.specialite}` : ''}
                          </span>
                        </span>
                        {c.has_ordonnance ? (
                          <Badge variant="teal" className="shrink-0">
                            <Pill className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                            Ordonnance
                          </Badge>
                        ) : null}
                      </Link>
                    </li>
                  ))}
                </ul>
                <div className="mt-auto pt-3">
                  <Button variant="secondary" className="min-h-11 w-full" onClick={() => navigate('/patient/dossier')}>
                    Voir tout
                  </Button>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Ma fiche santé</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.08em] text-inkmuted">Groupe sanguin</p>
              <p className={`mt-1 text-sm tabular-nums ${fiche.groupe_sanguin ? 'font-medium text-ink' : 'text-inksecondary'}`}>
                {fiche.groupe_sanguin ?? 'Non renseigné'}
              </p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.08em] text-inkmuted">Mutuelle</p>
              <p className={`mt-1 text-sm ${fiche.mutuelle ? 'font-medium text-ink' : 'text-inksecondary'}`}>
                {fiche.mutuelle ?? 'Non renseignée'}
              </p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.08em] text-inkmuted">Allergies</p>
              {patientHasAllergies(fiche.allergies) ? (
                <p className="mt-1 rounded-control border border-warning/40 bg-warning-soft px-3 py-2 text-sm font-medium leading-5 text-ink dark:bg-warning-softdark">
                  {fiche.allergies}
                </p>
              ) : (
                <p className="mt-1 text-sm text-inksecondary">Aucune allergie renseignée</p>
              )}
            </div>
          </div>
          {fiche.champs_manquants?.length > 0 ? (
            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-control border border-line bg-surfacemuted px-4 py-3">
              <TriangleAlert className="h-4 w-4 shrink-0 text-warning dark:text-warning-dark" strokeWidth={1.75} aria-hidden="true" />
              <p className="min-w-[180px] flex-1 text-sm text-inksecondary">
                Complétez votre profil : {fiche.champs_manquants.map((f) => champLabels[f] ?? f).join(', ')}
              </p>
              <Button variant="secondary" size="sm" className="min-h-11 shrink-0" onClick={() => navigate('/patient/profil')}>
                Compléter mon profil
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <OrdonnancePreviewDrawer ordonnanceId={previewId} onClose={() => setPreviewId(null)} />

      <ReporterDialog
        open={Boolean(toReport)}
        onClose={() => {
          setToReport(null);
          invalidateAccueil();
        }}
        rendezVous={toReport}
      />

      <ConfirmDialog
        open={Boolean(toCancel)}
        onClose={() => setToCancel(null)}
        title="Annuler ce rendez-vous ?"
        description={toCancel ? `Le rendez-vous du ${formatDateFr(toCancel.date_debut)} à ${formatTimeFr(toCancel.date_debut)} sera annulé.` : ''}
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
