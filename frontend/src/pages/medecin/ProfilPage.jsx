import { useEffect } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import api, { getApiErrorMessage } from '../../api/axios';
import { useAuth } from '../../context/AuthContext';
import { cn } from '../../lib/utils';
import { formatMoney } from '../../lib/format';
import { formatDisplayName } from '../../lib/roles';
import { medecinProfileSchema, horairesFormSchema } from '../../validators/consultation.validator';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Checkbox, FormField, Input, Textarea } from '../../components/ui/Form';
import { Skeleton, EmptyState } from '../../components/ui/Feedback';

const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

function horairesToFormValues(horaires = []) {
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

function DayEditor({ dayIndex, register, errors, control, setValue, watch }) {
  const { fields, append, remove, replace } = useFieldArray({ control, name: `jours.${dayIndex}.shifts` });
  const jour = JOURS[dayIndex % JOURS.length];
  const isDayOn = fields.length > 0;

  const toggleDay = (checked) => {
    if (checked) {
      append({ heure_debut: '09:00', heure_fin: '12:00', duree_creneau_minutes: 30 });
    } else {
      replace([]);
    }
  };

  return (
    <div className="rounded-card border border-line bg-surface px-4 py-3.5 shadow-card">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold capitalize text-ink">{jour}</h3>
        <Checkbox
          label="Travailler ce jour"
          checked={isDayOn}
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
            const baseId = `jours-${dayIndex}-shift-${shiftIndex}`;
            return (
              <div key={field.id} className="grid grid-cols-[1fr_1fr_92px_auto] items-end gap-2">
                <FormField label="Début" htmlFor={`${baseId}-debut`} error={shiftErrors?.heure_debut?.message}>
                  <Input
                    id={`${baseId}-debut`}
                    type="time"
                    aria-label={`Heure de début ${jour}`}
                    {...register(`jours.${dayIndex}.shifts.${shiftIndex}.heure_debut`)}
                  />
                </FormField>
                <FormField label="Fin" htmlFor={`${baseId}-fin`} error={shiftErrors?.heure_fin?.message}>
                  <Input
                    id={`${baseId}-fin`}
                    type="time"
                    aria-label={`Heure de fin ${jour}`}
                    {...register(`jours.${dayIndex}.shifts.${shiftIndex}.heure_fin`)}
                  />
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
          <div className="flex items-center gap-2">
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

export function ProfilPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const medecinId = user?.medecin_id;

  const medecinQ = useQuery({
    queryKey: ['medecins', medecinId],
    queryFn: async () => (await api.get(`/medecins/${medecinId}`)).data.data.medecin,
    enabled: Boolean(medecinId),
  });
  const medecin = medecinQ.data;

  const profileForm = useForm({ resolver: zodResolver(medecinProfileSchema), mode: 'onBlur' });
  const horairesForm = useForm({ resolver: zodResolver(horairesFormSchema), mode: 'onBlur' });

  useEffect(() => {
    if (medecin) {
      profileForm.reset({ bio: medecin.bio ?? '', telephone: medecin.telephone ?? '' });
      horairesForm.reset(horairesToFormValues(medecin.horaires ?? []));
    }
  }, [medecin, profileForm, horairesForm]);

  const profileMutation = useMutation({
    mutationFn: async (values) => {
      const payload = {};
      if (values.bio !== undefined) payload.bio = values.bio === '' ? null : values.bio;
      if (values.telephone) payload.telephone = values.telephone;
      return (await api.put('/medecins/me/profile', payload)).data.data;
    },
    onSuccess: () => {
      toast.success('Profil mis à jour avec succès.');
      queryClient.invalidateQueries({ queryKey: ['medecins', medecinId] });
    },
    onError: (error) => toast.error(getApiErrorMessage(error, 'La mise à jour a échoué.')),
  });

  const horairesMutation = useMutation({
    mutationFn: async (values) => {
      const horaires = (values.jours ?? []).flatMap((jour) =>
        (jour.shifts ?? []).map((s) => ({
          jour_semaine: jour.jour_semaine,
          heure_debut: s.heure_debut.length === 5 ? `${s.heure_debut}:00` : s.heure_debut,
          heure_fin: s.heure_fin.length === 5 ? `${s.heure_fin}:00` : s.heure_fin,
          duree_creneau_minutes: Number(s.duree_creneau_minutes),
        }))
      );
      return (await api.put(`/medecins/${medecinId}/horaires`, { horaires })).data.data;
    },
    onSuccess: () => {
      toast.success('Horaires enregistrés avec succès.');
      queryClient.invalidateQueries({ queryKey: ['medecins', medecinId] });
    },
    onError: (error) => toast.error(getApiErrorMessage(error, "L'enregistrement des horaires a échoué.")),
  });

  if (medecinQ.isPending) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (medecinQ.isError || !medecin) {
    return (
      <EmptyState
        icon={TriangleAlert}
        title="Impossible de charger le profil"
        description="Une erreur est survenue. Vérifiez votre connexion, puis réessayez."
        action={<Button variant="secondary" onClick={() => medecinQ.refetch()}>Réessayer</Button>}
      />
    );
  }

  const displayName = formatDisplayName(medecin);

  return (
    <div>
      <PageHeader
        title="Mon profil"
        description="Vos informations professionnelles, votre bio et vos horaires de consultation."
      />

      {/* Read-only identity */}
      <Card className="mb-4">
        <CardContent className="pt-5">
          <div className="flex flex-wrap items-center gap-4">
            <Avatar name={`${medecin.prenom} ${medecin.nom}`} size="lg" />
            <div className="min-w-0 flex-1 leading-tight">
              <p className="font-display text-xl font-semibold text-ink">{displayName}</p>
              <p className="text-sm text-inksecondary">
                {medecin.specialite ?? 'Médecin'}
                {medecin.numero_ordre ? ` · N° d'ordre ${medecin.numero_ordre}` : ''}
              </p>
            </div>
            <div className="text-right leading-tight">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">Tarif de consultation</p>
              <p className="font-display text-xl font-semibold tabular-nums text-ink">{formatMoney(medecin.tarif_consultation)}</p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Editable profile */}
      <Card className="mb-4">
        <CardHeader><CardTitle>Bio et contact</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={profileForm.handleSubmit((v) => profileMutation.mutate(v))} noValidate>
            <div className="space-y-4">
              <FormField label="Téléphone" htmlFor="profil-telephone" error={profileForm.formState.errors.telephone?.message}>
                <Input id="profil-telephone" type="tel" placeholder="06 61 23 45 67" {...profileForm.register('telephone')} />
              </FormField>
              <FormField label="Bio" htmlFor="profil-bio" error={profileForm.formState.errors.bio?.message} description="Présentation affichée aux patients dans l'annuaire des médecins.">
                <Textarea id="profil-bio" rows={4} placeholder="Quelques mots sur votre pratique, vos domaines d'expertise…" {...profileForm.register('bio')} />
              </FormField>
            </div>
            <div className="mt-5 flex justify-end border-t border-line pt-4">
              <Button type="submit" loading={profileForm.formState.isSubmitting || profileMutation.isPending}>
                Enregistrer le profil
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Horaires */}
      <Card>
        <CardHeader>
          <CardTitle>Mes horaires</CardTitle>
          <p className="mt-0.5 text-sm text-inksecondary">
            Un ou deux créneaux par jour, durée des créneaux entre 10 et 120 minutes.
          </p>
        </CardHeader>
        <CardContent>
          <form onSubmit={horairesForm.handleSubmit((v) => horairesMutation.mutate(v))} noValidate>
            <div className="grid gap-3 lg:grid-cols-2">
              {JOURS.map((jour, index) => (
                <DayEditor
                  key={jour}
                  dayIndex={index}
                  register={horairesForm.register}
                  errors={horairesForm.formState.errors}
                  control={horairesForm.control}
                  setValue={horairesForm.setValue}
                  watch={horairesForm.watch}
                />
              ))}
            </div>
            <div
              className={cn(
                'mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4'
              )}
            >
              <p className="text-xs text-inkmuted">Les nouveaux horaires s'appliquent aux prochains créneaux libres.</p>
              <Button type="submit" loading={horairesForm.formState.isSubmitting || horairesMutation.isPending}>
                Enregistrer les horaires
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
