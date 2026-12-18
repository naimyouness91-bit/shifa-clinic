import { useEffect, useRef } from 'react';
import { useFieldArray } from 'react-hook-form';
import { ChevronDown, ChevronUp, Plus, Trash2 } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Button } from '../ui/Button';
import { FormField, Input, Textarea } from '../ui/Form';

const COMMON_MEDICAMENTS = [
  'Paracétamol 500mg', 'Paracétamol 1g', 'Ibuprofène 400mg', 'Diclofénac 50mg',
  'Amoxicilline 500mg', 'Amoxicilline 1g', 'Azithromycine 250mg', 'Ciprofloxacine 500mg',
  'Oméprazole 20mg', 'Ésoméprazole 20mg', 'Domperidone 10mg', 'Métoclopramide 10mg',
  'Cétirizine 10mg', 'Loratadine 10mg', 'Desloratadine 5mg',
  'Salbutamol inhalé 100µg', 'Montelukast 10mg', 'Prednisolone 20mg', 'Dexaméthasone 0,5mg',
  'Metformine 500mg', 'Metformine 1000mg', 'Gliclazide 30mg', 'Insuline glargine',
  'Amlodipine 5mg', 'Amlodipine 10mg', 'Losartan 50mg', 'Valsartan 80mg',
  'Bisoprolol 2,5mg', 'Bisoprolol 5mg', 'Atorvastatine 20mg', 'Atorvastatine 40mg',
  'Aspirine 100mg', 'Clopidogrel 75mg', 'Furosémide 40mg', 'Spironolactone 25mg',
  'Ramipril 2,5mg', 'Hydrochlorothiazide 25mg',
  'Fluconazole 150mg', 'Terbinafine crème 1%', 'Betaméthasone crème 0,1%',
  'Hydrocortisone crème 1%', 'Adapalène gel 0,1%',
  'Fosfomycine 3g', 'Nitrofurantoïne 100mg',
  'Acide folique 5mg', 'Fer + vitamine B9', 'Vitamine D3', 'Vitamine C 500mg',
  'Progestérone 200mg', 'Lévonorgestrel/Éthinylestradiol',
  'Sels de réhydratation orale', 'Smecta', 'Lopéramide 2mg',
  'Tramadol 50mg', 'Codéine + paracétamol',
  'Spray nasal isotonique', 'Sérum physiologique',
  'Bain de bouche antiseptique', 'Gel gingival apaisant',
  'Collyre antiseptique', 'Pommade cicatrisante',
  'Sirop pour la toux', 'Pastilles pour la gorge',
];

const FREQUENCE_CHIPS = ['1 fois/jour', '2 fois/jour', '3 fois/jour', 'Au coucher'];
const DUREE_CHIPS = ['3 jours', '5 jours', '7 jours', '10 jours', '1 mois'];

const emptyLigne = () => ({ medicament: '', dosage: '', frequence: '', duree: '', instructions: '' });

// Input with RHF registration + focus ref + Enter-to-add-row.
function MedicamentInput({ id, index, register, hasError, refs, onEnter }) {
  const reg = register(`lignes.${index}.medicament`);
  return (
    <Input
      id={id}
      list="shifa-medicaments"
      placeholder="Ex. Paracétamol 1g"
      hasError={hasError}
      {...reg}
      ref={(el) => {
        refs.current[index] = el;
        reg.ref(el);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          onEnter();
        }
      }}
    />
  );
}

function ChipRow({ values, onPick, label }) {
  return (
    <div className="mt-1.5 flex flex-wrap gap-1.5" aria-label={label}>
      {values.map((v) => (
        <button
          key={v}
          type="button"
          onClick={() => onPick(v)}
          className="rounded-full border border-line bg-surfacemuted px-2.5 py-1 text-xs font-medium text-inksecondary transition-colors duration-150 ease-out hover:border-primary/50 hover:bg-primary-soft hover:text-primary-hover"
        >
          {v}
        </button>
      ))}
    </div>
  );
}

// Ordonnance section of the consultation form (toggle handled by parent).
export function OrdonnanceBuilder({ control, register, errors, setValue }) {
  const { fields, append, remove, move } = useFieldArray({ control, name: 'lignes' });
  const medicamentRefs = useRef([]);
  const focusPendingRef = useRef(false);

  useEffect(() => {
    if (focusPendingRef.current) {
      focusPendingRef.current = false;
      medicamentRefs.current[fields.length - 1]?.focus();
    }
  }, [fields.length]);

  const addRow = () => {
    if (fields.length >= 20) return;
    append(emptyLigne());
    focusPendingRef.current = true;
  };

  return (
    <div>
      <datalist id="shifa-medicaments">
        {COMMON_MEDICAMENTS.map((med) => (
          <option key={med} value={med} />
        ))}
      </datalist>

      <div className="space-y-3">
        {fields.map((field, index) => {
          const lineErrors = errors.lignes?.[index];
          return (
            <fieldset
              key={field.id}
              className="fade-up rounded-card border border-line bg-surface p-4 shadow-card"
              style={{ animationDelay: `${index * 30}ms` }}
            >
              <legend className="sr-only">Médicament {index + 1}</legend>
              <div className="mb-3 flex items-center justify-between">
                <span className="font-display text-base font-semibold tabular-nums text-primary dark:text-teal-300">
                  {index + 1}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => move(index, index - 1)}
                    disabled={index === 0}
                    aria-label={`Monter le médicament ${index + 1}`}
                    className="rounded-control p-1.5 text-inksecondary transition-colors duration-150 ease-out hover:bg-surfacemuted disabled:opacity-40"
                  >
                    <ChevronUp className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => move(index, index + 1)}
                    disabled={index === fields.length - 1}
                    aria-label={`Descendre le médicament ${index + 1}`}
                    className="rounded-control p-1.5 text-inksecondary transition-colors duration-150 ease-out hover:bg-surfacemuted disabled:opacity-40"
                  >
                    <ChevronDown className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(index)}
                    disabled={fields.length <= 1}
                    aria-label={`Retirer le médicament ${index + 1}`}
                    className="rounded-control p-1.5 text-danger transition-colors duration-150 ease-out hover:bg-danger-soft disabled:opacity-40"
                  >
                    <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label="Médicament" htmlFor={`lignes-${index}-medicament`} error={lineErrors?.medicament?.message} required>
                  <MedicamentInput
                    id={`lignes-${index}-medicament`}
                    index={index}
                    register={register}
                    hasError={Boolean(lineErrors?.medicament)}
                    refs={medicamentRefs}
                    onEnter={addRow}
                  />
                </FormField>
                <FormField label="Dosage" htmlFor={`lignes-${index}-dosage`} error={lineErrors?.dosage?.message}>
                  <Input id={`lignes-${index}-dosage`} placeholder="Ex. 1 comprimé" {...register(`lignes.${index}.dosage`)} />
                </FormField>
                <FormField label="Fréquence" htmlFor={`lignes-${index}-frequence`} error={lineErrors?.frequence?.message}>
                  <Input id={`lignes-${index}-frequence`} placeholder="Ex. 2 fois/jour" {...register(`lignes.${index}.frequence`)} />
                  <ChipRow label="Fréquences rapides" values={FREQUENCE_CHIPS} onPick={(v) => setValue(`lignes.${index}.frequence`, v, { shouldDirty: true })} />
                </FormField>
                <FormField label="Durée" htmlFor={`lignes-${index}-duree`} error={lineErrors?.duree?.message}>
                  <Input id={`lignes-${index}-duree`} placeholder="Ex. 5 jours" {...register(`lignes.${index}.duree`)} />
                  <ChipRow label="Durées rapides" values={DUREE_CHIPS} onPick={(v) => setValue(`lignes.${index}.duree`, v, { shouldDirty: true })} />
                </FormField>
              </div>
              <div className="mt-3">
                <FormField label="Instructions" htmlFor={`lignes-${index}-instructions`} error={lineErrors?.instructions?.message}>
                  <Input id={`lignes-${index}-instructions`} placeholder="Ex. À prendre après les repas" {...register(`lignes.${index}.instructions`)} />
                </FormField>
              </div>
            </fieldset>
          );
        })}
      </div>

      {errors.lignes && typeof errors.lignes.message === 'string' ? (
        <p role="alert" className="mt-2 text-sm text-danger">{errors.lignes.message}</p>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button type="button" variant="secondary" size="sm" icon={Plus} onClick={addRow} disabled={fields.length >= 20}>
          Ajouter un médicament
        </Button>
        <span className="text-xs tabular-nums text-inkmuted">{fields.length} / 20 médicaments · Entrée ajoute une ligne</span>
      </div>

      <div className="mt-4">
        <FormField label="Remarques" htmlFor="ordonnance-remarques" error={errors.remarques?.message}>
          <Textarea id="ordonnance-remarques" rows={2} placeholder="Remarques pour le patient…" {...register('remarques')} />
        </FormField>
      </div>
    </div>
  );
}

export { emptyLigne };
