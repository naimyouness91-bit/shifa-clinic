import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale/fr';
import api, { getApiErrorMessage } from '../../api/axios';
import { cn } from '../../lib/utils';
import { formatDateFr, formatMoney, formatTimeFr } from '../../lib/format';
import { formatDisplayName } from '../../lib/roles';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { Avatar } from '../ui/Avatar';
import { FormField, Input, DateField } from '../ui/Form';
import { Skeleton } from '../ui/Feedback';
import { PatientSearchSelect } from '../patients/PatientSearchSelect';
import { SlotPicker } from './SlotPicker';

function todayString() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const STEPS = [
  { id: 1, label: 'Patient' },
  { id: 2, label: 'Médecin et date' },
  { id: 3, label: 'Créneau' },
];

function StepperHeader({ step }) {
  return (
    <ol className="mb-5 flex items-center gap-2" aria-label="Étapes de la réservation">
      {STEPS.map((s, i) => {
        const done = step > s.id;
        const current = step === s.id;
        return (
          <li key={s.id} className="flex items-center gap-2">
            {i > 0 ? <span className="h-px w-6 bg-line sm:w-10" aria-hidden="true" /> : null}
            <span
              className={cn(
                'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums',
                done ? 'bg-primary text-white' : current ? 'bg-primary text-white' : 'bg-surfacemuted text-inkmuted'
              )}
              aria-current={current ? 'step' : undefined}
            >
              {s.id}
            </span>
            <span className={cn('hidden text-sm font-medium sm:block', current || done ? 'text-ink' : 'text-inkmuted')}>
              {s.label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

// 3-step booking dialog: patient → medecin + date → slot (+ motif) + recap.
// Optional preselection (e.g. from the agenda free-slot click):
// initialMedecinId / initialDate / initialSlot {debut, fin, date_debut, date_fin}.
export function BookingDialog({ open, onClose, initialPatient = null, initialMedecinId = null, initialDate = null, initialSlot = null }) {
  const queryClient = useQueryClient();
  const [step, setStep] = useState(1);
  const [patient, setPatient] = useState(null);
  const [medecinId, setMedecinId] = useState(null);
  const [date, setDate] = useState(todayString());
  const [slot, setSlot] = useState(null);
  const [motif, setMotif] = useState('');
  const [stepError, setStepError] = useState('');

  useEffect(() => {
    if (open) {
      setPatient(initialPatient ?? null);
      setMedecinId(initialMedecinId ?? null);
      setDate(initialDate ?? todayString());
      setSlot(initialSlot ?? null);
      setMotif('');
      setStepError('');
      setStep(initialPatient ? 2 : 1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialPatient, initialMedecinId, initialDate, initialSlot]);

  const medecinsQ = useQuery({
    queryKey: ['medecins', 'booking-options'],
    queryFn: async () => (await api.get('/medecins')).data.data,
    enabled: open,
  });
  const medecins = medecinsQ.data?.medecins ?? [];
  const selectedMedecin = medecins.find((m) => m.id === medecinId);

  const createMutation = useMutation({
    mutationFn: async () =>
      api.post('/rendez-vous', {
        patient_id: patient.id,
        medecin_id: medecinId,
        date_debut: slot.date_debut,
        motif: motif.trim() ? motif.trim() : undefined,
      }),
    onSuccess: () => {
      toast.success('Rendez-vous enregistré avec succès.');
      queryClient.invalidateQueries({ queryKey: ['rendez-vous'] });
      onClose?.();
    },
    onError: (error) => {
      const status = error?.response?.status;
      if (status === 409) {
        // Slot just taken: refresh free slots (and agenda/list) and let the user pick another.
        queryClient.invalidateQueries({ queryKey: ['medecins', medecinId, 'creneaux', date] });
        queryClient.invalidateQueries({ queryKey: ['rendez-vous'] });
        setSlot(null);
        setStepError("Ce créneau n'est plus disponible. Veuillez en choisir un autre.");
      } else {
        setStepError(getApiErrorMessage(error, "La réservation a échoué. Veuillez réessayer."));
      }
    },
  });

  const next = () => {
    setStepError('');
    if (step === 1 && !patient) return setStepError('Veuillez choisir un patient.');
    if (step === 2 && !medecinId) return setStepError('Veuillez choisir un médecin.');
    if (step === 2 && !date) return setStepError('Veuillez choisir une date.');
    if (step === 2 && date < todayString()) return setStepError('La date ne peut pas être dans le passé.');
    setStep((s) => Math.min(3, s + 1));
  };

  const footer = (
    <>
      <div className="mr-auto min-w-0 flex-1 px-1 text-left">
        {stepError ? (
          <p role="alert" className="truncate text-sm text-danger">{stepError}</p>
        ) : null}
      </div>
      {step > 1 ? (
        <Button variant="secondary" onClick={() => { setStepError(''); setStep(step - 1); }} disabled={createMutation.isPending}>
          Retour
        </Button>
      ) : (
        <Button variant="secondary" onClick={onClose} disabled={createMutation.isPending}>Annuler</Button>
      )}
      {step < 3 ? (
        <Button onClick={next}>Continuer</Button>
      ) : (
        <Button onClick={() => createMutation.mutate()} loading={createMutation.isPending} disabled={!slot}>
          Confirmer le rendez-vous
        </Button>
      )}
    </>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Nouveau rendez-vous"
      description="Choisissez le patient, le médecin, puis un créneau libre."
      className="max-w-2xl"
      footer={footer}
    >
      <StepperHeader step={step} />

      {step === 1 ? (
        <PatientSearchSelect value={patient} required onChange={(p) => { setPatient(p); setStepError(''); }} />
      ) : null}

      {step === 2 ? (
        <div className="space-y-4">
          <div>
            <p className="mb-2 text-sm font-medium text-ink">
              Médecin <span className="text-danger" aria-hidden="true">*</span>
            </p>
            {medecinsQ.isPending ? (
              <div className="grid gap-2 sm:grid-cols-2">
                {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}
              </div>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2" role="group" aria-label="Choisir un médecin">
                {medecins.map((m) => {
                  const fullName = `${m.prenom} ${m.nom}`;
                  const selected = medecinId === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => { setMedecinId(m.id); setSlot(null); setStepError(''); }}
                      className={cn(
                        'flex items-center gap-3 rounded-card border p-3 text-left transition-colors duration-150 ease-out',
                        selected
                          ? 'border-primary bg-primary-soft'
                          : 'border-line bg-surface hover:border-primary/50 hover:bg-surfacemuted'
                      )}
                    >
                      <Avatar name={fullName} />
                      <span className="min-w-0 flex-1 leading-tight">
                        <span className="block truncate text-sm font-medium text-ink">
                          {formatDisplayName({ ...m, role: 'medecin' })}
                        </span>
                        <span className="block truncate text-xs text-inkmuted">{m.specialite ?? 'Médecin'}</span>
                      </span>
                      <span className="shrink-0 text-sm font-medium tabular-nums text-ink">
                        {formatMoney(m.tarif_consultation)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <FormField label="Date du rendez-vous" htmlFor="booking-date" required>
            <DateField
              id="booking-date"
              min={todayString()}
              value={date}
              onChange={(e) => { setDate(e.target.value); setSlot(null); setStepError(''); }}
            />
          </FormField>
        </div>
      ) : null}

      {step === 3 ? (
        <div className="space-y-4">
          {initialSlot && selectedMedecin && slot ? (
            <p className="inline-flex items-center rounded-full border border-primary/25 bg-primary-soft px-3 py-1 text-[13px] font-medium text-primary-hover dark:bg-primary-softdark dark:text-primary-ring" role="status">
              {`${formatDisplayName({ ...selectedMedecin, role: 'medecin' })} · ${format(new Date(slot.date_debut), 'EEE d MMM', { locale: fr })} · `}
              <span className="tabular-nums">{formatTimeFr(slot.date_debut)} – {formatTimeFr(slot.date_fin)}</span>
            </p>
          ) : null}
          <SlotPicker
            medecinId={medecinId}
            date={date}
            value={slot}
            onChange={(s) => { setSlot(s); setStepError(''); }}
          />
          <FormField label="Motif (optionnel)" htmlFor="booking-motif" error={motif.length > 255 ? 'Le motif est trop long (255 caractères maximum).' : undefined}>
            <Input
              id="booking-motif"
              value={motif}
              onChange={(e) => setMotif(e.target.value)}
              placeholder="Ex. Contrôle de suivi, douleur au dos…"
              maxLength={300}
            />
          </FormField>
          {slot && patient && selectedMedecin ? (
            <div className="rounded-card border border-line bg-surfacemuted px-4 py-3 text-sm leading-6 text-inksecondary" role="status">
              <p>
                <span className="font-medium text-ink">{`${patient.prenom} ${patient.nom}`}</span>
                {' · '}
                {formatDisplayName({ ...selectedMedecin, role: 'medecin' })}
                {selectedMedecin.specialite ? ` (${selectedMedecin.specialite})` : ''}
              </p>
              <p>
                Le {formatDateFr(slot.date_debut)} à {formatTimeFr(slot.date_debut)} – {formatTimeFr(slot.date_fin)}
                {' · '}Tarif : <span className="font-medium tabular-nums text-ink">{formatMoney(selectedMedecin.tarif_consultation)}</span>
              </p>
            </div>
          ) : null}
        </div>
      ) : null}
    </Modal>
  );
}

// Reschedule dialog reusing the same SlotPicker (same doctor, new slot).
export function ReporterDialog({ open, onClose, rendezVous }) {
  const queryClient = useQueryClient();
  const [date, setDate] = useState('');
  const [slot, setSlot] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open && rendezVous) {
      setDate(String(rendezVous.date_debut).slice(0, 10));
      setSlot(null);
      setError('');
    }
  }, [open, rendezVous]);

  const mutation = useMutation({
    mutationFn: async () => api.put(`/rendez-vous/${rendezVous.id}/reporter`, { date_debut: slot.date_debut }),
    onSuccess: () => {
      toast.success('Rendez-vous reporté avec succès.');
      queryClient.invalidateQueries({ queryKey: ['rendez-vous'] });
      if (rendezVous?.patient_id) {
        queryClient.invalidateQueries({ queryKey: ['patients', rendezVous.patient_id] });
      }
      onClose?.();
    },
    onError: (err) => {
      if (err?.response?.status === 409) {
        queryClient.invalidateQueries({ queryKey: ['medecins', rendezVous.medecin_id, 'creneaux', date] });
        setSlot(null);
        setError("Ce créneau vient d'être pris. Veuillez en choisir un autre.");
      } else {
        setError(getApiErrorMessage(err, 'Le report a échoué. Veuillez réessayer.'));
      }
    },
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Reporter le rendez-vous"
      description={
        rendezVous
          ? `${rendezVous.patient_nom} · ${formatDisplayName({ nom: rendezVous.medecin?.nom, prenom: rendezVous.medecin?.prenom, role: 'medecin' })}`
          : undefined
      }
      className="max-w-2xl"
      footer={
        <>
          <div className="mr-auto min-w-0 flex-1 px-1 text-left">
            {error ? <p role="alert" className="truncate text-sm text-danger">{error}</p> : null}
          </div>
          <Button variant="secondary" onClick={onClose} disabled={mutation.isPending}>Annuler</Button>
          <Button onClick={() => mutation.mutate()} loading={mutation.isPending} disabled={!slot}>
            Confirmer le report
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <FormField label="Nouvelle date" htmlFor="reporter-date" required>
          <DateField
            id="reporter-date"
            min={todayString()}
            value={date}
            onChange={(e) => { setDate(e.target.value); setSlot(null); setError(''); }}
          />
        </FormField>
        <SlotPicker
          medecinId={rendezVous?.medecin_id}
          date={date}
          value={slot}
          onChange={(s) => { setSlot(s); setError(''); }}
        />
        {slot ? (
          <p className="rounded-control bg-surfacemuted px-3.5 py-2.5 text-sm text-inksecondary" role="status">
            Nouveau créneau : <span className="font-medium text-ink">{formatDateFr(slot.date_debut)} à {formatTimeFr(slot.date_debut)}</span>
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
