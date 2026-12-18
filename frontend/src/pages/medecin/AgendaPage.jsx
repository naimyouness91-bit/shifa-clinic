import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale/fr';
import { ChevronLeft, ChevronRight, Play, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import api, { getApiErrorMessage } from '../../api/axios';
import { useAuth } from '../../context/AuthContext';
import { cn } from '../../lib/utils';
import { formatDateFr, formatTimeFr } from '../../lib/format';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { DateField } from '../../components/ui/Form';
import { StatusBadge } from '../../components/ui/Badge';
import { EmptyState, Skeleton } from '../../components/ui/Feedback';
import { ConfirmDialog } from '../../components/ui/Modal';
import { Avatar } from '../../components/ui/Avatar';

const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

function pad(n) { return String(n).padStart(2, '0'); }
function toDateString(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function todayString() { return toDateString(new Date()); }
function shiftDays(dateStr, days) {
  const d = new Date(`${dateStr}T12:00:00`);
  d.setDate(d.getDate() + days);
  return toDateString(d);
}
function mondayOf(dateStr) {
  const d = new Date(`${dateStr}T12:00:00`);
  const day = d.getDay(); // 0 dimanche
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return toDateString(d);
}
function timeToMinutes(t) {
  const [h, m] = String(t).split(':').map(Number);
  return h * 60 + (m || 0);
}
function minutesToTime(total) {
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

const STATUS_BORDER = {
  en_attente: '#c8a15a',
  confirme: '#0f766e',
  termine: '#94a3b8',
  annule: '#b4443b',
  absent: '#c97b3d',
};

export function AgendaPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [toCancel, setToCancel] = useState(null);

  const date = searchParams.get('date') ?? todayString();
  const isToday = date === todayString();
  const medecinId = user?.medecin_id;

  const setDate = (next) => {
    const params = new URLSearchParams(searchParams);
    if (next === todayString()) params.delete('date');
    else params.set('date', next);
    setSearchParams(params, { replace: true });
  };

  const medecinQ = useQuery({
    queryKey: ['medecins', medecinId],
    queryFn: async () => (await api.get(`/medecins/${medecinId}`)).data.data.medecin,
    enabled: Boolean(medecinId),
  });

  const agendaQ = useQuery({
    queryKey: ['rendez-vous', 'agenda-medecin', date],
    queryFn: async () => (await api.get('/rendez-vous', { params: { date, page: 1, limit: 100 } })).data.data,
  });

  const weekStart = mondayOf(date);
  const weekEnd = shiftDays(weekStart, 6);
  const weekQ = useQuery({
    queryKey: ['rendez-vous', 'semaine', weekStart],
    queryFn: async () =>
      (await api.get('/rendez-vous', {
        params: { date_debut: `${weekStart}T00:00:00`, date_fin: `${weekEnd}T23:59:59`, page: 1, limit: 100 },
      })).data.data,
  });

  const countsByDay = useMemo(() => {
    const counts = {};
    for (const rdv of weekQ.data?.rendez_vous ?? []) {
      const key = String(rdv.date_debut).slice(0, 10);
      counts[key] = (counts[key] ?? 0) + 1;
    }
    return counts;
  }, [weekQ.data]);

  const weekday = JOURS[(new Date(`${date}T12:00:00`).getDay() + 6) % 7];
  const dayShifts = (medecinQ.data?.horaires ?? []).filter((h) => h.jour_semaine === weekday);

  const slots = [];
  for (const shift of dayShifts) {
    const start = timeToMinutes(shift.heure_debut);
    const end = timeToMinutes(shift.heure_fin);
    const duration = Number(shift.duree_creneau_minutes) || 30;
    for (let t = start; t + duration <= end; t += duration) {
      slots.push({ start: minutesToTime(t), end: minutesToTime(t + duration), startMin: t });
    }
  }
  slots.sort((a, b) => a.startMin - b.startMin);

  const rdvBySlotStart = new Map();
  for (const rdv of agendaQ.data?.rendez_vous ?? []) {
    const startMin = timeToMinutes(String(rdv.date_debut).split('T')[1] ?? '');
    // Floor to the slot grid of the shift containing it.
    const slot = slots.find((s) => startMin >= s.startMin && startMin < s.startMin + 30);
    const key = slot ? slot.start : String(rdv.date_debut).slice(11, 16);
    if (!rdvBySlotStart.has(key)) rdvBySlotStart.set(key, rdv);
  }

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['rendez-vous'] });
    queryClient.invalidateQueries({ queryKey: ['stats', 'medecin'] });
  };

  const statutMutation = useMutation({
    mutationFn: ({ id, statut: next }) => api.patch(`/rendez-vous/${id}/statut`, { statut: next }),
    onSuccess: (_data, variables) => {
      const labels = { confirme: 'Rendez-vous confirmé.', annule: 'Rendez-vous annulé.', absent: 'Rendez-vous marqué absent.' };
      toast.success(labels[variables.statut] ?? 'Statut mis à jour.');
      invalidate();
    },
    onError: (error) => toast.error(getApiErrorMessage(error, 'Action impossible sur ce rendez-vous.')),
  });

  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  let nowShown = false;

  const weekDays = Array.from({ length: 7 }, (_, i) => shiftDays(weekStart, i));

  return (
    <div>
      <PageHeader
        title="Mon agenda"
        description="Vos rendez-vous du jour, le déroulé de vos consultations et vos créneaux libres."
      />

      {/* Week strip */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="icon" iconOnlyLabel="Semaine précédente" icon={ChevronLeft} onClick={() => setDate(shiftDays(date, -7))} />
        <div className="grid flex-1 grid-cols-7 gap-1.5" role="group" aria-label="Semainier">
          {weekDays.map((day, i) => {
            const selected = day === date;
            const isDayToday = day === todayString();
            return (
              <button
                key={day}
                type="button"
                onClick={() => setDate(day)}
                aria-pressed={selected}
                aria-label={`${formatDateFr(`${day}T12:00:00`)} : ${countsByDay[day] ?? 0} rendez-vous`}
                className={cn(
                  'flex flex-col items-center rounded-card border px-1 py-2.5 transition-colors duration-150 ease-out',
                  selected
                    ? 'border-primary bg-primary-soft shadow-card'
                    : 'border-line bg-surface hover:border-primary/40 hover:bg-surfacemuted'
                )}
              >
                <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">
                  {format(new Date(`${day}T12:00:00`), 'EEE', { locale: fr }).replace('.', '')}
                </span>
                <span className={cn('font-display text-xl font-semibold tabular-nums leading-6', selected ? 'text-primary-hover dark:text-teal-200' : 'text-ink')}>
                  {Number(day.slice(8, 10))}
                </span>
                <span className="mt-0.5 inline-flex items-center gap-1 text-[11px] tabular-nums text-inkmuted">
                  <span
                    className={cn('h-1.5 w-1.5 rounded-full', (countsByDay[day] ?? 0) > 0 ? 'bg-primary' : 'bg-line')}
                    aria-hidden="true"
                  />
                  {countsByDay[day] ?? 0}
                  {isDayToday ? <span className="font-semibold text-accent-strong">· aujourd’hui</span> : null}
                </span>
                <span className="sr-only">{JOURS[i]}</span>
              </button>
            );
          })}
        </div>
        <Button variant="secondary" size="icon" iconOnlyLabel="Semaine suivante" icon={ChevronRight} onClick={() => setDate(shiftDays(date, 7))} />
      </div>

      {/* Day navigation */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="icon" iconOnlyLabel="Jour précédent" icon={ChevronLeft} onClick={() => setDate(shiftDays(date, -1))} />
        <div className="w-44">
          <DateField aria-label="Date de l'agenda" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </div>
        <Button variant="secondary" size="icon" iconOnlyLabel="Jour suivant" icon={ChevronRight} onClick={() => setDate(shiftDays(date, 1))} />
        <Button variant="ghost" size="sm" onClick={() => setDate(todayString())}>Aujourd'hui</Button>
        <p className="text-sm text-inksecondary" role="status">
          {formatDateFr(`${date}T12:00:00`)}
          {agendaQ.data ? ` · ${agendaQ.data.total ?? agendaQ.data.rendez_vous?.length ?? 0} rendez-vous` : ''}
        </p>
      </div>

      {/* Timeline */}
      {medecinQ.isPending || agendaQ.isPending ? (
        <div className="space-y-3">
          {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-14 w-full" />)}
        </div>
      ) : agendaQ.isError ? (
        <EmptyState icon={TriangleAlert} title="Impossible de charger l'agenda" description="Une erreur est survenue. Vérifiez votre connexion, puis réessayez." action={<Button variant="secondary" onClick={() => agendaQ.refetch()}>Réessayer</Button>} />
      ) : dayShifts.length === 0 ? (
        <EmptyState illustrated title="Aucun horaire ce jour-là" description="Vous ne travaillez pas ce jour selon vos horaires configurés. Modifiez-les depuis Mon profil." />
      ) : slots.length === 0 ? (
        <EmptyState illustrated title="Aucun créneau ce jour-là" description="Aucun créneau n'est généré à partir de vos horaires pour cette journée." />
      ) : (
        <Card>
          <div className="px-4 py-3 sm:px-5">
            {slots.map((slot, index) => {
              const rdv = rdvBySlotStart.get(slot.start);
              const showNow = isToday && !nowShown && slot.startMin > nowMinutes;
              if (showNow) nowShown = true;
              return (
                <div key={`${slot.start}-${index}`}>
                  {showNow ? (
                    <div className="my-2 flex items-center gap-3" aria-label="Maintenant">
                      <span className="w-12 shrink-0 text-right text-[11px] font-semibold uppercase tracking-[0.08em] text-primary">
                        {minutesToTime(nowMinutes)}
                      </span>
                      <span className="h-px flex-1 bg-primary/50" aria-hidden="true" />
                      <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-primary">Maintenant</span>
                    </div>
                  ) : null}
                  <div className="flex gap-3 py-1.5">
                    <span className="w-12 shrink-0 pt-2 text-right text-sm font-medium tabular-nums text-inksecondary">
                      {slot.start}
                    </span>
                    <span className="mt-2 h-2.5 w-2.5 shrink-0 rounded-full ring-4 ring-primary-soft dark:ring-teal-900/40" style={{ background: rdv ? STATUS_BORDER[rdv.statut] ?? '#0f766e' : '#e7e2d9' }} aria-hidden="true" />
                    {rdv ? (
                      <Card interactive className="min-w-0 flex-1 px-4 py-3 fade-up" style={{ animationDelay: `${index * 30}ms` }}>
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
                              <Link to={`/patients/${rdv.patient_id}`} className="rounded hover:text-primary dark:hover:text-teal-300">
                                {rdv.patient_nom}
                              </Link>
                              <StatusBadge status={rdv.statut} />
                            </p>
                            <p className="mt-0.5 text-xs tabular-nums text-inkmuted">
                              {formatTimeFr(rdv.date_debut)} – {formatTimeFr(rdv.date_fin)}
                              {rdv.motif ? ` · ${rdv.motif}` : ''}
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-wrap gap-1.5">
                            {rdv.statut === 'en_attente' ? (
                              <Button size="sm" variant="secondary" onClick={() => statutMutation.mutate({ id: rdv.id, statut: 'confirme' })} loading={statutMutation.isPending}>
                                Confirmer
                              </Button>
                            ) : null}
                            {rdv.statut === 'confirme' ? (
                              <Button size="sm" icon={Play} onClick={() => navigate(`/medecin/consultations/nouvelle?rdv=${rdv.id}`)}>
                                Démarrer la consultation
                              </Button>
                            ) : null}
                            {rdv.statut === 'confirme' && new Date(rdv.date_debut) <= now ? (
                              <Button size="sm" variant="ghost" onClick={() => statutMutation.mutate({ id: rdv.id, statut: 'absent' })} loading={statutMutation.isPending}>
                                Marquer absent
                              </Button>
                            ) : null}
                            {rdv.statut === 'en_attente' || rdv.statut === 'confirme' ? (
                              <Button size="sm" variant="ghost" onClick={() => setToCancel(rdv)}>
                                Annuler
                              </Button>
                            ) : null}
                          </div>
                        </div>
                      </Card>
                    ) : (
                      <div className="flex h-[52px] flex-1 items-center rounded-control border border-dashed border-line px-4" aria-label={`Créneau libre à ${slot.start}`}>
                        <span className="text-xs text-inkmuted">Libre · {slot.start} – {slot.end}</span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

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
