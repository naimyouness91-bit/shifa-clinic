import { useEffect } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Plus, Trash2 } from 'lucide-react';
import { horairesFormSchema } from '../../validators/consultation.validator';
import { Button } from '../ui/Button';
import { Checkbox, FormField, Input } from '../ui/Form';

const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

export function horairesToFormValues(horaires = []) {
  return {
    jours: JOURS.map((jour) => ({
      jour_semaine: jour,
      shifts: horaires
        .filter((h) => h.jour_semaine === jour)
        .sort((a, b) => String(a.heure_debut).localeCompare(String(b.heure_debut)))
        .map((h) => ({
          heure_debut: String(h.heure_debut).slice(0, 5),
          heure_fin: String(h.heure_fin).slice(0, 5),
          duree_creneau_minutes: Number(h.duree_creneau_minutes) || 30,
        })),
    })),
  };
}

export function horairesFormToPayload(values) {
  return (values.jours ?? []).flatMap((jour) =>
    (jour.shifts ?? []).map((s) => ({
      jour_semaine: jour.jour_semaine,
      heure_debut: s.heure_debut.length === 5 ? `${s.heure_debut}:00` : s.heure_debut,
      heure_fin: s.heure_fin.length === 5 ? `${s.heure_fin}:00` : s.heure_fin,
      duree_creneau_minutes: Number(s.duree_creneau_minutes),
    }))
  );
}

function DayEditor({ dayIndex, register, errors, control, watch }) {
  const { fields, append, remove, replace } = useFieldArray({ control, name: `jours.${dayIndex}.shifts` });
  const jour = JOURS[dayIndex % JOURS.length];

  const toggleDay = (checked) => {
    if (checked) append({ heure_debut: '09:00', heure_fin: '12:00', duree_creneau_minutes: 30 });
    else replace([]);
  };

  return (
    <div className="rounded-card border border-line bg-surface px-4 py-3.5 shadow-card">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold capitalize text-ink">{jour}</h3>
        <Checkbox
          label="Travailler ce jour"
          checked={fields.length > 0}
          onChange={(e) => toggleDay(e.target.checked)}
          aria-label={`Travailler le ${jour}`}
        />
      </div>
      {fields.length === 0 ? (
        <p className="text-sm text-inkmuted">Pas d'horaire ce jour-là.</p>
      ) : (
        <div className="space-y-2.5">
          {fields.map((field, shiftIndex) => {
            const shiftErrors = errors.jours?.[dayIndex]?.shifts?.[shiftIndex];
            const baseId = `admin-jours-${dayIndex}-shift-${shiftIndex}`;
            return (
              <div key={field.id} className="grid grid-cols-[1fr_1fr_92px_auto] items-end gap-2">
                <FormField label="Début" htmlFor={`${baseId}-debut`} error={shiftErrors?.heure_debut?.message}>
                  <Input id={`${baseId}-debut`} type="time" aria-label={`Heure de début ${jour}`} {...register(`jours.${dayIndex}.shifts.${shiftIndex}.heure_debut`)} />
                </FormField>
                <FormField label="Fin" htmlFor={`${baseId}-fin`} error={shiftErrors?.heure_fin?.message}>
                  <Input id={`${baseId}-fin`} type="time" aria-label={`Heure de fin ${jour}`} {...register(`jours.${dayIndex}.shifts.${shiftIndex}.heure_fin`)} />
                </FormField>
                <FormField label="Durée (min)" htmlFor={`${baseId}-duree`} error={shiftErrors?.duree_creneau_minutes?.message}>
                  <Input
                    id={`${baseId}-duree`}
                    type="number"
                    inputMode="numeric"
                    min={10}
                    max={120}
                    step={5}
                    aria-label={`Durée des créneaux le ${jour} en minutes`}
                    {...register(`jours.${dayIndex}.shifts.${shiftIndex}.duree_creneau_minutes`)}
                  />
                </FormField>
                <button
                  type="button"
                  onClick={() => remove(shiftIndex)}
                  aria-label={`Retirer le créneau ${shiftIndex + 1} du ${jour}`}
                  className="mb-1 rounded-control p-2 text-danger transition-colors duration-150 ease-out hover:bg-danger-soft"
                >
                  <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>
            );
          })}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              icon={Plus}
              disabled={fields.length >= 2}
              onClick={() => append({ heure_debut: '14:00', heure_fin: '17:00', duree_creneau_minutes: 30 })}
            >
              Ajouter un créneau
            </Button>
            {errors.jours?.[dayIndex]?.shifts?.message ? (
              <p role="alert" className="text-sm text-danger">{errors.jours[dayIndex].shifts.message}</p>
            ) : null}
            <span className="sr-only">{watch(`jours.${dayIndex}.jour_semaine`)}</span>
          </div>
        </div>
      )}
    </div>
  );
}

// Weekly schedule editor (used by the admin médecin detail page).
export function HorairesEditor({ initialHoraires = [], onSave, saving = false }) {
  const form = useForm({ resolver: zodResolver(horairesFormSchema), mode: 'onBlur' });
  const { register, handleSubmit, control, watch, reset, formState: { errors, isSubmitting } } = form;

  useEffect(() => {
    reset(horairesToFormValues(initialHoraires));
  }, [JSON.stringify(initialHoraires), reset]);

  return (
    <form onSubmit={handleSubmit((values) => onSave(horairesFormToPayload(values)))} noValidate>
      <div className="grid gap-3 lg:grid-cols-2">
        {JOURS.map((jour, index) => (
          <DayEditor
            key={jour}
            dayIndex={index}
            register={register}
            errors={errors}
            control={control}
            watch={watch}
          />
        ))}
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <p className="text-xs text-inkmuted">Un ou deux créneaux par jour, durée entre 10 et 120 minutes, sans chevauchement.</p>
        <Button type="submit" loading={saving || isSubmitting}>
          Enregistrer les horaires
        </Button>
      </div>
    </form>
  );
}
