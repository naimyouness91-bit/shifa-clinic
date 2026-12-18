import { Activity } from 'lucide-react';
import { Badge } from '../ui/Badge';
import { FormField, Input, Textarea } from '../ui/Form';

export function computeImc(poidsKg, tailleCm) {
  const poids = Number(String(poidsKg ?? '').replace(',', '.'));
  const taille = Number(String(tailleCm ?? '').replace(',', '.'));
  if (!Number.isFinite(poids) || !Number.isFinite(taille) || poids <= 0 || taille <= 0) return null;
  const bmi = poids / Math.pow(taille / 100, 2);
  if (bmi < 18.5) return { value: bmi, label: 'Insuffisance pondérale', variant: 'amber' };
  if (bmi < 25) return { value: bmi, label: 'Poids normal', variant: 'green' };
  if (bmi < 30) return { value: bmi, label: 'Surpoids', variant: 'amber' };
  return { value: bmi, label: 'Obésité', variant: 'red' };
}

export function ImcChip({ poidsKg, tailleCm }) {
  const imc = computeImc(poidsKg, tailleCm);
  if (!imc) return null;
  return (
    <Badge variant={imc.variant} className="tabular-nums">
      <Activity className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
      IMC {imc.value.toFixed(1).replace('.', ',')} · {imc.label}
    </Badge>
  );
}

// Sections 1 (Constantes) + 2 (Examen) of the consultation form.
// `watch` is optional: when provided, the live IMC chip is shown.
export function ConsultationFormFields({ register, errors, watch }) {
  return (
    <>
      <section aria-labelledby="consultation-constantes">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 id="consultation-constantes" className="text-[17px] font-semibold leading-6 text-ink">
            1 · Constantes
          </h2>
          {watch ? <ImcChip poidsKg={watch('poids_kg')} tailleCm={watch('taille_cm')} /> : null}
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <FormField label="Tension" htmlFor="consultation-tension" error={errors.tension?.message} description="Ex. 12/8 ou 120/80">
            <Input id="consultation-tension" inputMode="text" placeholder="12/8" hasError={Boolean(errors.tension)} {...register('tension')} />
          </FormField>
          <FormField label="Poids (kg)" htmlFor="consultation-poids" error={errors.poids_kg?.message}>
            <Input id="consultation-poids" inputMode="decimal" placeholder="70,5" hasError={Boolean(errors.poids_kg)} {...register('poids_kg')} />
          </FormField>
          <FormField label="Taille (cm)" htmlFor="consultation-taille" error={errors.taille_cm?.message}>
            <Input id="consultation-taille" inputMode="decimal" placeholder="175" hasError={Boolean(errors.taille_cm)} {...register('taille_cm')} />
          </FormField>
          <FormField label="Température (°C)" htmlFor="consultation-temperature" error={errors.temperature?.message}>
            <Input id="consultation-temperature" inputMode="decimal" placeholder="37,2" hasError={Boolean(errors.temperature)} {...register('temperature')} />
          </FormField>
        </div>
      </section>

      <section aria-labelledby="consultation-examen" className="mt-7">
        <h2 id="consultation-examen" className="mb-3 text-[17px] font-semibold leading-6 text-ink">
          2 · Examen
        </h2>
        <div className="space-y-4">
          <FormField label="Symptômes" htmlFor="consultation-symptomes" error={errors.symptomes?.message}>
            <Textarea id="consultation-symptomes" rows={3} placeholder="Décrivez les symptômes rapportés par le patient…" hasError={Boolean(errors.symptomes)} {...register('symptomes')} />
          </FormField>
          <FormField label="Diagnostic" htmlFor="consultation-diagnostic" error={errors.diagnostic?.message}>
            <Textarea id="consultation-diagnostic" rows={2} placeholder="Diagnostic retenu…" hasError={Boolean(errors.diagnostic)} {...register('diagnostic')} />
          </FormField>
          <FormField label="Traitement" htmlFor="consultation-traitement" error={errors.traitement?.message}>
            <Textarea id="consultation-traitement" rows={2} placeholder="Traitement prescrit, mesures associées…" hasError={Boolean(errors.traitement)} {...register('traitement')} />
          </FormField>
          <FormField label="Notes" htmlFor="consultation-notes" error={errors.notes?.message}>
            <Textarea id="consultation-notes" rows={2} placeholder="Notes complémentaires…" hasError={Boolean(errors.notes)} {...register('notes')} />
          </FormField>
        </div>
      </section>
    </>
  );
}
