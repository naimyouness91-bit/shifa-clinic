import { Lock } from 'lucide-react';
import { FormField, Input, Select, Textarea, DateField } from '../ui/Form';
import { GROUPES_SANGUINS } from '../../validators/patient.validator';

export const IDENTITY_FIELDS = ['nom', 'prenom', 'cin', 'date_naissance', 'sexe', 'telephone', 'adresse', 'mutuelle'];
export const MEDICAL_FIELDS = ['allergies', 'antecedents', 'groupe_sanguin'];

// Shared patient fields. disabledFields: Set/array of field names rendered disabled.
export function PatientFormFields({ register, errors, disabledFields = [] }) {
  const isDisabled = (name) => disabledFields.includes(name);

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label="Nom" htmlFor="patient-nom" error={errors.nom?.message} required>
          <Input id="patient-nom" placeholder="Benali" disabled={isDisabled('nom')} hasError={Boolean(errors.nom)} {...register('nom')} />
        </FormField>
        <FormField label="Prénom" htmlFor="patient-prenom" error={errors.prenom?.message} required>
          <Input id="patient-prenom" placeholder="Sara" disabled={isDisabled('prenom')} hasError={Boolean(errors.prenom)} {...register('prenom')} />
        </FormField>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label="Téléphone" htmlFor="patient-telephone" error={errors.telephone?.message} required>
          <Input id="patient-telephone" type="tel" placeholder="06 61 23 45 67" disabled={isDisabled('telephone')} hasError={Boolean(errors.telephone)} {...register('telephone')} />
        </FormField>
        <FormField label="CIN" htmlFor="patient-cin" error={errors.cin?.message}>
          <Input id="patient-cin" placeholder="AB123456" disabled={isDisabled('cin')} hasError={Boolean(errors.cin)} {...register('cin')} />
        </FormField>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label="Date de naissance" htmlFor="patient-date-naissance" error={errors.date_naissance?.message}>
          <DateField id="patient-date-naissance" disabled={isDisabled('date_naissance')} {...register('date_naissance')} />
        </FormField>
        <FormField label="Sexe" htmlFor="patient-sexe" error={errors.sexe?.message}>
          <Select id="patient-sexe" disabled={isDisabled('sexe')} hasError={Boolean(errors.sexe)} {...register('sexe')}>
            <option value="">Ne pas préciser</option>
            <option value="femme">Femme</option>
            <option value="homme">Homme</option>
            <option value="autre">Autre</option>
          </Select>
        </FormField>
      </div>

      <FormField label="Adresse" htmlFor="patient-adresse" error={errors.adresse?.message}>
        <Input id="patient-adresse" placeholder="12 … , Casablanca" disabled={isDisabled('adresse')} hasError={Boolean(errors.adresse)} {...register('adresse')} />
      </FormField>

      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label="Groupe sanguin" htmlFor="patient-groupe" error={errors.groupe_sanguin?.message}>
          <Select id="patient-groupe" disabled={isDisabled('groupe_sanguin')} hasError={Boolean(errors.groupe_sanguin)} {...register('groupe_sanguin')}>
            <option value="">Ne pas préciser</option>
            {GROUPES_SANGUINS.map((g) => (
              <option key={g} value={g}>{g}</option>
            ))}
          </Select>
        </FormField>
        <FormField label="Mutuelle" htmlFor="patient-mutuelle" error={errors.mutuelle?.message}>
          <Input id="patient-mutuelle" placeholder="CNSS, CNOPS, AXA…" disabled={isDisabled('mutuelle')} hasError={Boolean(errors.mutuelle)} {...register('mutuelle')} />
        </FormField>
      </div>

      <FormField label="Allergies" htmlFor="patient-allergies" error={errors.allergies?.message}>
        <Textarea id="patient-allergies" rows={2} placeholder="Pénicilline, arachides…" disabled={isDisabled('allergies')} hasError={Boolean(errors.allergies)} {...register('allergies')} />
      </FormField>

      <FormField label="Antécédents" htmlFor="patient-antecedents" error={errors.antecedents?.message}>
        <Textarea id="patient-antecedents" rows={2} placeholder="Hypertension, diabète…" disabled={isDisabled('antecedents')} hasError={Boolean(errors.antecedents)} {...register('antecedents')} />
      </FormField>
    </div>
  );
}

export function MedicalHiddenNote() {
  return (
    <p className="flex items-center gap-2 rounded-control border border-line bg-surfacemuted px-3.5 py-2.5 text-sm text-inksecondary">
      <Lock className="h-4 w-4 shrink-0 text-inkmuted" strokeWidth={1.75} aria-hidden="true" />
      Informations médicales réservées aux médecins.
    </p>
  );
}
