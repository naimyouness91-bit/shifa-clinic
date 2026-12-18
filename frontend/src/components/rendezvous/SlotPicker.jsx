import { useQuery } from '@tanstack/react-query';
import { CalendarX2 } from 'lucide-react';
import api from '../../api/axios';
import { cn } from '../../lib/utils';
import { formatDateFr } from '../../lib/format';
import { Skeleton } from '../ui/Feedback';
import { Button } from '../ui/Button';

// Free-slot grid for one doctor + date, from GET /medecins/:id/creneaux.
// value: selected slot object { debut, fin, date_debut, date_fin } | null
export function SlotPicker({ medecinId, date, value, onChange, label }) {
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['medecins', medecinId, 'creneaux', date],
    queryFn: async () => (await api.get(`/medecins/${medecinId}/creneaux`, { params: { date } })).data.data,
    enabled: Boolean(medecinId && date),
  });

  const creneaux = data?.creneaux ?? data?.slots ?? [];

  return (
    <div>
      <p className="mb-2 text-sm font-medium text-ink">
        {label ?? 'Créneau'}
        {date ? <span className="ml-2 text-xs font-normal text-inkmuted">{formatDateFr(`${date}T12:00:00`)}</span> : null}
      </p>

      {!medecinId || !date ? (
        <p className="rounded-control border border-dashed border-line px-4 py-5 text-center text-sm text-inkmuted">
          Choisissez d'abord un médecin et une date.
        </p>
      ) : isPending ? (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4" aria-busy="true" aria-label="Chargement des créneaux">
          {Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
        </div>
      ) : isError ? (
        <div className="rounded-control border border-dashed border-line px-4 py-5 text-center">
          <p className="text-sm text-inksecondary">Impossible de charger les créneaux pour cette date.</p>
          <Button size="sm" variant="secondary" className="mt-3" onClick={() => refetch()}>Réessayer</Button>
        </div>
      ) : creneaux.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-control border border-dashed border-line px-4 py-6 text-center">
          <CalendarX2 className="h-6 w-6 text-inkmuted" strokeWidth={1.75} aria-hidden="true" />
          <p className="text-sm text-inksecondary">Aucun créneau libre ce jour-là. Essayez une autre date.</p>
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4" role="group" aria-label="Créneaux disponibles">
          {creneaux.map((slot) => {
            const selected = value?.date_debut === slot.date_debut;
            return (
              <button
                key={slot.date_debut}
                type="button"
                aria-pressed={selected}
                onClick={() => onChange(slot)}
                className={cn(
                  'h-10 rounded-control border text-sm font-medium tabular-nums transition-colors duration-150 ease-out',
                  selected
                    ? 'border-primary bg-primary text-white shadow-buttonprimary'
                    : 'border-line bg-surface text-ink hover:border-primary/50 hover:bg-primary-soft'
                )}
              >
                {slot.debut}
                <span className={cn('ml-1 text-[11px]', selected ? 'text-teal-100' : 'text-inkmuted')}>
                  – {slot.fin}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
