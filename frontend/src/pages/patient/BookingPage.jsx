import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale/fr';
import {
  CalendarCheck2, Check, CheckCircle2, ChevronLeft, ChevronRight, TriangleAlert,
} from 'lucide-react';
import { toast } from 'sonner';
import api, { getApiErrorMessage } from '../../api/axios';
import { useAuth } from '../../context/AuthContext';
import { cn } from '../../lib/utils';
import { formatDateFr, formatMoney, formatTimeFr } from '../../lib/format';
import { formatDisplayName } from '../../lib/roles';
import { normalizeSpecialtyName, specialtyIcon } from '../../lib/specialtyIcons';
import { downloadIcs } from '../../lib/ics';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card } from '../../components/ui/Card';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { FormField, Textarea } from '../../components/ui/Form';
import { SearchInput } from '../../components/ui/SearchInput';
import { Skeleton, EmptyState } from '../../components/ui/Feedback';

const STEPS = [
  { id: 1, label: 'Spécialité' },
  { id: 2, label: 'Médecin' },
  { id: 3, label: 'Date et créneau' },
  { id: 4, label: 'Motif' },
];

const MOTIF_SUGGESTIONS = [
  'Consultation générale',
  'Suivi',
  "Renouvellement d'ordonnance",
  'Certificat médical',
];

function pad2(n) { return String(n).padStart(2, '0'); }
function toDateString(d) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }
function shiftDays(dateStr, days) {
  const d = new Date(`${dateStr}T12:00:00`);
  d.setDate(d.getDate() + days);
  return toDateString(d);
}
function weekdayFr(dateStr) {
  return format(new Date(`${dateStr}T12:00:00`), 'EEEE', { locale: fr });
}
function specialtyNameOf(medecin) {
  if (!medecin) return null;
  if (typeof medecin.specialite === 'string') return medecin.specialite;
  return medecin.specialite?.nom ?? null;
}
function medecinFullName(medecin) {
  return formatDisplayName({ ...medecin, role: 'medecin' });
}
function slotRelativeLabel(iso, now = new Date()) {
  const slot = new Date(iso);
  const startOf = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const delta = Math.round((startOf(slot) - startOf(now)) / 86400000);
  const time = formatTimeFr(slot);
  if (delta === 0) return `aujourd'hui à ${time}`;
  if (delta === 1) return `demain à ${time}`;
  return `${formatDateFr(slot).split(' ').slice(0, 2).join(' ')} à ${time}`;
}
function slotShortLabel(iso) {
  return `${format(new Date(iso), 'EEE d MMM', { locale: fr }).replace(/\.$/, '')} · ${formatTimeFr(iso)}`;
}
function formatTarif(value) {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? `${n.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} MAD` : '—';
}

function StepProgress({ step, choices, onStepClick }) {
  const labels = {
    1: choices.specialiteName ?? 'Spécialité',
    2: choices.medecinName ?? 'Médecin',
    3: choices.slotLabel ?? 'Date et créneau',
    4: 'Motif',
  };
  return (
    <>
      <ol className="mb-6 hidden items-center gap-1.5 sm:flex sm:gap-2" aria-label="Étapes de la réservation">
        {STEPS.map((s, i) => {
          const done = step > s.id;
          const current = step === s.id;
          const clickable = done && Boolean(onStepClick);
          const inner = (
            <>
              <span
                className={cn(
                  'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums',
                  done || current ? 'bg-primary text-white' : 'bg-surfacemuted text-inkmuted'
                )}
                aria-current={current ? 'step' : undefined}
              >
                {s.id}
              </span>
              <span className={cn('truncate text-xs font-medium sm:text-sm', current || done ? 'text-ink' : 'text-inkmuted')}>
                {labels[s.id]}
              </span>
            </>
          );
          return (
            <li key={s.id} className="flex min-w-0 flex-1 items-center gap-1.5 sm:flex-none sm:gap-2">
              {i > 0 ? <span className="hidden h-px w-6 bg-line sm:block sm:w-10" aria-hidden="true" /> : null}
              {clickable ? (
                <button
                  type="button"
                  onClick={() => onStepClick(s.id)}
                  aria-label={`Revenir à l’étape ${s.id} : ${s.label}`}
                  className="flex min-h-11 min-w-0 items-center gap-1.5 rounded-control pr-1 transition-colors duration-150 ease-out hover:text-primary-hover sm:gap-2"
                >
                  {inner}
                </button>
              ) : (
                inner
              )}
            </li>
          );
        })}
      </ol>
      <div className="mb-6 sm:hidden" aria-label="Étapes de la réservation">
        <p className="text-sm font-medium text-ink">
          Étape {step} sur 4 <span className="font-normal text-inkmuted">· {STEPS[step - 1].label}</span>
        </p>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surfacemuted" role="progressbar" aria-valuenow={step} aria-valuemin={1} aria-valuemax={4} aria-label={`Étape ${step} sur 4`}>
          <div className="h-full rounded-full bg-primary transition-[width] duration-150 ease-out" style={{ width: `${step * 25}%` }} />
        </div>
      </div>
    </>
  );
}

export function BookingPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const headingRef = useRef(null);
  const [searchParams, setSearchParams] = useSearchParams();

  const [step, setStep] = useState(1);
  const [specialiteId, setSpecialiteId] = useState(null);
  const [medecinId, setMedecinId] = useState(null);
  const [date, setDate] = useState(null);
  const [slot, setSlot] = useState(null);
  const [pendingHeure, setPendingHeure] = useState(null);
  const [motif, setMotif] = useState('');
  const [stepError, setStepError] = useState('');
  const [success, setSuccess] = useState(null);
  const [searchQ, setSearchQ] = useState('');
  const [focusedCard, setFocusedCard] = useState(0);
  const [keyboardNav, setKeyboardNav] = useState(false);
  const appliedSigRef = useRef(null);

  const today = toDateString(new Date());
  const next14Days = useMemo(
    () => Array.from({ length: 14 }, (_, i) => shiftDays(today, i)),
    [today]
  );

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, [step, success]);

  // --- Data: reservation endpoints -------------------------------------------
  const specialitesQ = useQuery({
    queryKey: ['reservation', 'specialites'],
    queryFn: async () => (await api.get('/reservation/specialites')).data.data,
  });
  const specialites = specialitesQ.data?.specialites ?? [];

  const allMedecinsQ = useQuery({
    queryKey: ['reservation', 'medecins', 'all'],
    queryFn: async () => (await api.get('/reservation/medecins')).data.data,
  });
  const allMedecins = allMedecinsQ.data?.medecins ?? [];

  // Step 2 list (specialty filter and/or search via the same endpoint).
  const step2MedecinsQ = useQuery({
    queryKey: ['reservation', 'medecins', specialiteId, searchQ],
    queryFn: async () =>
      (await api.get('/reservation/medecins', {
        params: {
          ...(specialiteId ? { specialite_id: specialiteId } : {}),
          ...(searchQ.trim() ? { q: searchQ.trim() } : {}),
        },
      })).data.data,
    enabled: step === 2,
  });
  const step2Medecins = step2MedecinsQ.data?.medecins ?? [];

  const selectedMedecin = allMedecins.find((m) => m.id === medecinId)
    ?? step2Medecins.find((m) => m.id === medecinId)
    ?? null;
  const selectedSpecialite = specialites.find((s) => s.id === specialiteId) ?? null;

  const medecinDetailQ = useQuery({
    queryKey: ['medecins', medecinId],
    queryFn: async () => (await api.get(`/medecins/${medecinId}`)).data.data.medecin,
    enabled: Boolean(medecinId),
  });

  // Free-slot queries for the 14-day scroller (shared cache with SlotPicker).
  const dayQueries = useQueries({
    queries: next14Days.map((day) => ({
      queryKey: ['medecins', medecinId, 'creneaux', day],
      queryFn: async () => (await api.get(`/medecins/${medecinId}/creneaux`, { params: { date: day } })).data.data,
      enabled: Boolean(medecinId) && step >= 3,
    })),
  });

  const workingWeekdays = useMemo(
    () => new Set((medecinDetailQ.data?.horaires ?? []).map((h) => h.jour_semaine)),
    [medecinDetailQ.data]
  );

  const dayInfo = next14Days.map((day, i) => {
    const slots = dayQueries[i]?.data?.creneaux ?? dayQueries[i]?.data?.slots ?? [];
    const hasSlots = slots.length > 0;
    const dayObj = new Date(`${day}T12:00:00`);
    const frWeekday = weekdayFr(day);
    const hasHours = workingWeekdays.has(frWeekday);
    return {
      date: day,
      dayObj,
      hasHours,
      freeCount: slots.length,
      disabled: !hasHours || (!dayQueries[i].isPending && !hasSlots),
      isPending: dayQueries[i].isPending,
    };
  });

  // Default to the first enabled day once data is known.
  useEffect(() => {
    if (step === 3 && medecinId && !date) {
      const firstEnabled = dayInfo.find((d) => !d.disabled);
      if (firstEnabled) setDate(firstEnabled.date);
      else if (dayInfo.length > 0 && dayQueries.every((q) => !q.isPending)) setDate(dayInfo[0].date);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, medecinId, dayQueries.map((q) => q.isPending).join(',')]);

  // Validate a URL-restored heure against the loaded slots (step 4 restore).
  useEffect(() => {
    if (!pendingHeure || !date) return;
    const idx = next14Days.indexOf(date);
    const q = dayQueries[idx];
    if (!q || q.isPending) return;
    const slots = q.data?.creneaux ?? q.data?.slots ?? [];
    const found = slots.find((s) => s.debut === pendingHeure) ?? null;
    setSlot(found);
    setPendingHeure(null);
    if (!found) setStep(3);
  }, [pendingHeure, date, dayQueries, next14Days]);

  const selectedDayQuery = dayQueries[next14Days.indexOf(date)] ?? null;
  const selectedSlots = selectedDayQuery?.data?.creneaux ?? selectedDayQuery?.data?.slots ?? [];
  const morningSlots = selectedSlots.filter((s) => Number(s.debut.slice(0, 2)) < 12);
  const afternoonSlots = selectedSlots.filter((s) => Number(s.debut.slice(0, 2)) >= 12);

  // --- URL state ---------------------------------------------------------------
  const paramsSig = (sp) => ['specialite', 'medecin', 'date', 'heure'].map((k) => sp.get(k) ?? '').join('|');

  const pushParams = (updates, { replace = false } = {}) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(updates)) {
      if (value === '' || value === null || value === undefined) next.delete(key);
      else next.set(key, String(value));
    }
    appliedSigRef.current = paramsSig(next);
    setSearchParams(next, { replace });
  };

  const parseId = (raw) => (/^\d+$/.test(raw ?? '') ? Number(raw) : null);

  const fallbackToStep1 = (message) => {
    setSpecialiteId(null);
    setMedecinId(null);
    setDate(null);
    setSlot(null);
    setPendingHeure(null);
    setStep(1);
    setStepError(message);
    pushParams({ specialite: '', medecin: '', date: '', heure: '' }, { replace: true });
  };

  // Derive state from the URL (initial load, refresh, browser Back/Forward).
  useEffect(() => {
    const sig = paramsSig(searchParams);
    if (sig === appliedSigRef.current) return;
    if (specialitesQ.isPending || allMedecinsQ.isPending) return;

    const sp = parseId(searchParams.get('specialite'));
    const med = parseId(searchParams.get('medecin'));
    const dateP = searchParams.get('date');
    const heureP = searchParams.get('heure');
    const validDate = dateP && /^\d{4}-\d{2}-\d{2}$/.test(dateP) && next14Days.includes(dateP) ? dateP : null;
    const validHeure = heureP && /^\d{2}:\d{2}$/.test(heureP) ? heureP : null;

    if (searchParams.get('medecin') && med === null) {
      appliedSigRef.current = sig;
      fallbackToStep1('Médecin introuvable : choisissez un médecin dans la liste.');
      return;
    }
    if (searchParams.get('specialite') && sp === null) {
      appliedSigRef.current = sig;
      fallbackToStep1('Spécialité introuvable : choisissez une spécialité dans la liste.');
      return;
    }

    let medecinFound = null;
    if (med !== null) {
      medecinFound = allMedecins.find((m) => m.id === med) ?? null;
      if (!medecinFound) {
        appliedSigRef.current = sig;
        fallbackToStep1('Médecin introuvable : choisissez un médecin dans la liste.');
        return;
      }
    }

    let specId = sp;
    if (medecinFound) {
      const ownSpecId = medecinFound.specialite?.id ?? null;
      if (ownSpecId && ownSpecId !== specId) {
        specId = ownSpecId;
        pushParams({ specialite: ownSpecId }, { replace: true });
      }
    } else if (sp !== null) {
      const specRow = specialites.find((s) => s.id === sp) ?? null;
      const medecinsOfSpec = allMedecins.filter((m) => m.specialite?.id === sp);
      if (!specRow || !specRow.prochain_creneau_libre || medecinsOfSpec.length === 0) {
        appliedSigRef.current = sig;
        fallbackToStep1('Cette spécialité n’est plus disponible : choisissez une spécialité dans la liste.');
        return;
      }
      if (medecinsOfSpec.length === 1) {
        medecinFound = medecinsOfSpec[0];
        pushParams({ medecin: medecinFound.id }, { replace: true });
      } else {
        appliedSigRef.current = sig;
        setSpecialiteId(sp);
        setMedecinId(null);
        setDate(null);
        setSlot(null);
        setPendingHeure(null);
        setStep(2);
        return;
      }
    }

    appliedSigRef.current = paramsSig(searchParams);
    setSpecialiteId(specId);
    setStepError('');
    setSearchQ('');

    if (medecinFound) {
      setMedecinId(medecinFound.id);
      setDate(validDate);
      setSlot(null);
      if (validDate && validHeure) {
        setPendingHeure(validHeure);
        setStep(4);
      } else {
        setPendingHeure(null);
        setStep(3);
      }
      return;
    }

    setMedecinId(null);
    setDate(null);
    setSlot(null);
    setPendingHeure(null);
    setStep(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, specialitesQ.isPending, allMedecinsQ.isPending, specialites, allMedecins]);

  // --- Transitions --------------------------------------------------------------
  const selectSpecialty = (spec) => {
    if (!spec.prochain_creneau_libre) return;
    setStepError('');
    setFocusedCard(specialites.findIndex((s) => s.id === spec.id));
    if (spec.nb_medecins === 1 && spec.medecins?.[0]) {
      const sole = spec.medecins[0];
      setSpecialiteId(spec.id);
      setMedecinId(sole.id);
      setDate(null);
      setSlot(null);
      setPendingHeure(null);
      pushParams({ specialite: spec.id, medecin: sole.id, date: '', heure: '' });
      setStep(3);
    } else {
      setSpecialiteId(spec.id);
      setMedecinId(null);
      setDate(null);
      setSlot(null);
      setPendingHeure(null);
      pushParams({ specialite: spec.id, medecin: '', date: '', heure: '' });
      setStep(2);
    }
  };

  const selectMedecin = (medecin) => {
    setStepError('');
    const specId = medecin.specialite?.id ?? specialiteId;
    setSpecialiteId(specId);
    setMedecinId(medecin.id);
    setDate(null);
    setSlot(null);
    setPendingHeure(null);
    pushParams({ specialite: specId ?? '', medecin: medecin.id, date: '', heure: '' });
    setStep(3);
  };

  const gotoStep = (target) => {
    setStepError('');
    if (target === 1) {
      setSpecialiteId(null);
      setMedecinId(null);
      setDate(null);
      setSlot(null);
      setPendingHeure(null);
      pushParams({ specialite: '', medecin: '', date: '', heure: '' });
      setStep(1);
    } else if (target === 2) {
      setMedecinId(null);
      setDate(null);
      setSlot(null);
      setPendingHeure(null);
      pushParams({ specialite: specialiteId ?? '', medecin: '', date: '', heure: '' });
      setStep(2);
    } else if (target === 3) {
      setSlot(null);
      setPendingHeure(null);
      pushParams({ specialite: specialiteId ?? '', medecin: medecinId ?? '', date: date ?? '', heure: '' });
      setStep(3);
    }
  };

  const createMutation = useMutation({
    mutationFn: async () =>
      (await api.post('/rendez-vous', {
        medecin_id: medecinId,
        date_debut: slot.date_debut,
        motif: motif.trim() ? motif.trim() : undefined,
      })).data.data.rendez_vous,
    onSuccess: (rendezVous) => {
      toast.success('Rendez-vous enregistré avec succès.');
      queryClient.invalidateQueries({ queryKey: ['rendez-vous'] });
      queryClient.invalidateQueries({ queryKey: ['medecins', medecinId, 'creneaux'] });
      queryClient.invalidateQueries({ queryKey: ['reservation'] });
      setSuccess({ rendezVous, medecin: selectedMedecin ?? medecinDetailQ.data ?? null });
    },
    onError: (error) => {
      if (error?.response?.status === 409) {
        queryClient.invalidateQueries({ queryKey: ['medecins', medecinId, 'creneaux'] });
        setSlot(null);
        setPendingHeure(null);
        pushParams({ specialite: specialiteId ?? '', medecin: medecinId ?? '', date: date ?? '', heure: '' });
        setStep(3);
        setStepError(
          getApiErrorMessage(error, "Ce créneau n'est plus disponible. Veuillez en choisir un autre.")
        );
      } else {
        setStepError(getApiErrorMessage(error, "La réservation a échoué. Veuillez réessayer."));
      }
    },
  });

  const goNext = () => {
    setStepError('');
    if (step === 3 && !slot) return setStepError('Veuillez choisir un créneau horaire.');
    if (step === 3) {
      pushParams({ specialite: specialiteId ?? '', medecin: medecinId ?? '', date: date ?? '', heure: slot.debut });
      setStep(4);
    }
  };

  const slotButton = (s) => {
    const selected = slot?.date_debut === s.date_debut;
    return (
      <button
        key={s.date_debut}
        type="button"
        aria-pressed={selected}
        onClick={() => { setSlot(s); setStepError(''); }}
        className={cn(
          'h-12 rounded-control border text-sm font-medium tabular-nums transition-colors duration-150 ease-out',
          selected
            ? 'border-primary bg-primary text-white shadow-buttonprimary'
            : 'border-line bg-surface text-ink hover:border-primary/50 hover:bg-primary-soft'
        )}
      >
        {s.debut}
        <span className={cn('ml-1 text-xs', selected ? 'text-teal-100' : 'text-inkmuted')}>– {s.fin}</span>
      </button>
    );
  };

  // --- Step 1 helpers -------------------------------------------------------------
  const mesMedecins = allMedecins.filter((m) => m.deja_consulte).slice(0, 3);
  const totalMedecins = allMedecins.length || specialites.reduce((acc, s) => acc + (s.nb_medecins || 0), 0);
  const medecineGenerale = specialites.find(
    (s) => s.prochain_creneau_libre && normalizeSpecialtyName(s.nom) === 'medecine generale'
  );
  const anySlotAvailable = specialites.some((s) => s.prochain_creneau_libre);

  const enabledSpecIndexes = specialites
    .map((s, i) => (s.prochain_creneau_libre ? i : -1))
    .filter((i) => i >= 0);

  const onRadiogroupKeyDown = (e) => {
    if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    if (enabledSpecIndexes.length === 0) return;
    e.preventDefault();
    setKeyboardNav(true);
    const currentPos = Math.max(0, enabledSpecIndexes.indexOf(focusedCard));
    let nextPos = currentPos;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') nextPos = (currentPos + 1) % enabledSpecIndexes.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') nextPos = (currentPos - 1 + enabledSpecIndexes.length) % enabledSpecIndexes.length;
    else if (e.key === 'Home') nextPos = 0;
    else if (e.key === 'End') nextPos = enabledSpecIndexes.length - 1;
    const nextIndex = enabledSpecIndexes[nextPos];
    setFocusedCard(nextIndex);
    document.getElementById(`booking-spec-${specialites[nextIndex].id}`)?.focus();
  };

  const specialtyCard = (spec, index) => {
    const Icon = specialtyIcon(spec.nom);
    const enabled = Boolean(spec.prochain_creneau_libre);
    const checked = specialiteId === spec.id;
    const visuallySelected = checked || (keyboardNav && focusedCard === index);
    const soleName = spec.nb_medecins === 1 && spec.medecins?.[0]
      ? formatDisplayName({ ...spec.medecins[0], role: 'medecin' })
      : null;
    return (
      <button
        key={spec.id}
        id={`booking-spec-${spec.id}`}
        type="button"
        role="radio"
        aria-checked={checked}
        disabled={!enabled}
        tabIndex={enabled ? (focusedCard === index ? 0 : -1) : -1}
        onClick={() => selectSpecialty(spec)}
        onFocus={() => setFocusedCard(index)}
        onKeyDown={onRadiogroupKeyDown}
        aria-label={enabled ? `${spec.nom}, ${soleName ?? `${spec.nb_medecins} médecins`}` : `${spec.nom}, aucun créneau dans les 14 prochains jours`}
        className={cn(
          'flex min-h-11 items-start gap-3.5 rounded-card border p-4 text-left transition-colors duration-150 ease-out',
          visuallySelected
            ? 'border-primary bg-primary-soft shadow-card dark:bg-primary-softdark'
            : 'border-line bg-surface shadow-card hover:border-primary/40',
          !enabled && 'cursor-not-allowed opacity-60'
        )}
      >
        <span
          className={cn(
            'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full',
            visuallySelected
              ? 'bg-primary-soft text-primary dark:bg-primary-softdark dark:text-primary-ring'
              : 'bg-primary-soft text-primary dark:bg-teal-900/40 dark:text-teal-300'
          )}
        >
          <Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1 leading-tight">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-sm font-semibold text-ink">{spec.nom}</span>
            {visuallySelected ? (
              <Check className="h-4 w-4 shrink-0 text-primary dark:text-primary-ring" strokeWidth={2} aria-hidden="true" />
            ) : null}
          </span>
          <span className="block truncate text-xs text-inksecondary">
            {soleName ?? `${spec.nb_medecins} médecin${spec.nb_medecins > 1 ? 's' : ''}`}
          </span>
          <span className="block text-xs tabular-nums text-inksecondary">
            {spec.tarif_min === spec.tarif_max
              ? formatTarif(spec.tarif_min)
              : `${formatTarif(spec.tarif_min).replace(/ MAD$/, '')} – ${formatTarif(spec.tarif_max)}`}
          </span>
          <span className="mt-2 inline-block">
            {enabled ? (
              <span
                className="inline-flex rounded-full bg-primary-soft px-2.5 py-1 text-xs font-medium tabular-nums text-primary-hover dark:bg-primary-softdark dark:text-primary-ring"
                title={formatDateFr(spec.prochain_creneau_libre)}
              >
                Prochain créneau : {slotRelativeLabel(spec.prochain_creneau_libre)}
              </span>
            ) : (
              <span className="text-xs font-medium text-inkmuted">Aucun créneau dans les 14 prochains jours</span>
            )}
          </span>
        </span>
      </button>
    );
  };

  const medecinCard = (m) => {
    const name = medecinFullName(m);
    return (
      <button
        key={m.id}
        type="button"
        onClick={() => selectMedecin(m)}
        aria-label={`Choisir ${name}`}
        className="flex min-h-11 items-start gap-3.5 rounded-card border border-line bg-surface p-4 text-left shadow-card transition-colors duration-150 ease-out hover:border-primary/40"
      >
        <Avatar name={`${m.prenom} ${m.nom}`} size="lg" />
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block truncate font-display text-base font-semibold text-ink">{name}</span>
          <span className="block text-xs text-inksecondary">
            {specialtyNameOf(m) ?? 'Médecin'} · <span className="tabular-nums">{formatTarif(m.tarif_consultation)}</span>
          </span>
          {m.bio ? <span className="mt-1 line-clamp-2 block text-xs leading-4 text-inkmuted">{m.bio}</span> : null}
          <span className="mt-2 flex flex-wrap gap-1.5">
            {m.prochain_creneau_libre ? (
              <span
                className="inline-flex rounded-full bg-primary-soft px-2.5 py-1 text-xs font-medium tabular-nums text-primary-hover dark:bg-primary-softdark dark:text-primary-ring"
                title={formatDateFr(m.prochain_creneau_libre)}
              >
                Prochain créneau : {slotRelativeLabel(m.prochain_creneau_libre)}
              </span>
            ) : (
              <span className="inline-flex rounded-full bg-surfacemuted px-2.5 py-1 text-xs font-medium text-inkmuted">
                Aucun créneau sous 14 jours
              </span>
            )}
            {m.deja_consulte ? <Badge variant="teal">Déjà consulté</Badge> : null}
          </span>
        </span>
      </button>
    );
  };

  if (success) {
    const { rendezVous, medecin } = success;
    const medecinName = medecin ? medecinFullName(medecin) : '';
    return (
      <div className="mx-auto w-full max-w-2xl">
        <Card className="fade-up px-6 py-10 text-center">
          <span className="mx-auto mb-4 inline-flex h-14 w-14 items-center justify-center rounded-full bg-primary-soft text-primary dark:bg-teal-900/40 dark:text-teal-300">
            <CheckCircle2 className="h-7 w-7" strokeWidth={1.75} aria-hidden="true" />
          </span>
          <h1 ref={headingRef} tabIndex={-1} className="font-display text-[28px] font-medium leading-9 text-ink outline-none">
            Rendez-vous enregistré
          </h1>
          <p className="mx-auto mt-2 max-w-md text-sm leading-[22px] text-inksecondary">
            Votre rendez-vous est en attente de confirmation par la clinique.
          </p>
          <dl className="mx-auto mt-6 max-w-sm space-y-2.5 text-left text-sm leading-6">
            <div className="flex justify-between gap-4"><dt className="text-inkmuted">Médecin</dt><dd className="font-medium text-ink">{medecinName}{specialtyNameOf(medecin) ? ` · ${specialtyNameOf(medecin)}` : ''}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-inkmuted">Date</dt><dd className="font-medium tabular-nums text-ink">{formatDateFr(rendezVous.date_debut)} à {formatTimeFr(rendezVous.date_debut)}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-inkmuted">Tarif</dt><dd className="font-medium tabular-nums text-ink">{formatMoney(medecin?.tarif_consultation ?? rendezVous.tarif ?? 0)}</dd></div>
            {rendezVous.motif ? (
              <div className="flex justify-between gap-4"><dt className="text-inkmuted">Motif</dt><dd className="text-ink">{rendezVous.motif}</dd></div>
            ) : null}
          </dl>
          <div className="mt-7 flex flex-col justify-center gap-2 sm:flex-row">
            <Button variant="secondary" className="min-h-11" onClick={() => downloadIcs(rendezVous, medecinName)}>
              Ajouter au calendrier
            </Button>
            <Button className="min-h-11" onClick={() => navigate('/patient/rendez-vous')}>
              Voir mes rendez-vous
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  const choices = {
    specialiteName: selectedSpecialite?.nom ?? null,
    medecinName: selectedMedecin ? `Dr ${selectedMedecin.nom}` : null,
    slotLabel: slot ? slotShortLabel(slot.date_debut) : null,
  };
  const otherChoicesExist = !(specialiteId && selectedSpecialite && selectedSpecialite.nb_medecins === 1);
  const loadError = specialitesQ.isError || allMedecinsQ.isError;

  return (
    <div className="mx-auto w-full max-w-3xl">
      <PageHeader
        title="Prendre rendez-vous"
        description="Choisissez votre spécialité, votre médecin et un créneau libre — en quelques étapes."
      />

      <div ref={headingRef} tabIndex={-1} className="outline-none">
        <StepProgress step={step} choices={choices} onStepClick={gotoStep} />
      </div>

      {stepError ? (
        <div role="alert" className="mb-4 flex items-start gap-2 rounded-control border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>{stepError}</span>
        </div>
      ) : null}

      {loadError ? (
        <EmptyState
          icon={TriangleAlert}
          title="Impossible de charger les médecins"
          description="Une erreur est survenue. Vérifiez votre connexion, puis réessayez."
          action={(
            <Button variant="secondary" onClick={() => { specialitesQ.refetch(); allMedecinsQ.refetch(); }}>
              Réessayer
            </Button>
          )}
        />
      ) : null}

      {!loadError && step === 1 ? (
        <section aria-label="Choisir une spécialité">
          {specialitesQ.isPending || allMedecinsQ.isPending ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-28 w-full" />)}
            </div>
          ) : !anySlotAvailable ? (
            <Card className="px-6 py-10 text-center">
              <CalendarCheck2 className="mx-auto h-8 w-8 text-inkmuted" strokeWidth={1.5} aria-hidden="true" />
              <p className="mx-auto mt-3 max-w-md text-sm leading-[22px] text-inksecondary">
                Aucun créneau disponible pour le moment. Contactez la clinique.
              </p>
            </Card>
          ) : (
            <>
              {mesMedecins.length > 0 ? (
                <div className="mb-6">
                  <h2 className="mb-3 font-display text-lg font-medium text-ink">Mes médecins</h2>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {mesMedecins.map((m) => {
                      const name = medecinFullName(m);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => selectMedecin(m)}
                          aria-label={`Reprendre rendez-vous avec ${name}`}
                          className="flex min-h-11 items-start gap-3 rounded-card border border-line bg-surface p-4 text-left shadow-card transition-colors duration-150 ease-out hover:border-primary/40"
                        >
                          <Avatar name={`${m.prenom} ${m.nom}`} />
                          <span className="min-w-0 flex-1 leading-tight">
                            <span className="block truncate text-sm font-medium text-ink">{name}</span>
                            <span className="block truncate text-xs text-inkmuted">{specialtyNameOf(m) ?? 'Médecin'}</span>
                            {m.prochain_creneau_libre ? (
                              <span
                                className="mt-2 inline-flex rounded-full bg-primary-soft px-2.5 py-1 text-xs font-medium tabular-nums text-primary-hover dark:bg-primary-softdark dark:text-primary-ring"
                                title={formatDateFr(m.prochain_creneau_libre)}
                              >
                                Prochain créneau : {slotRelativeLabel(m.prochain_creneau_libre)}
                              </span>
                            ) : (
                              <span className="mt-2 inline-flex rounded-full bg-surfacemuted px-2.5 py-1 text-xs font-medium text-inkmuted">
                                Aucun créneau sous 14 jours
                              </span>
                            )}
                            <span className="mt-1.5 block text-xs font-medium text-primary dark:text-teal-300">
                              Reprendre rendez-vous
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              <h2 className="mb-3 font-display text-lg font-medium text-ink">Choisir une spécialité</h2>
              <div
                role="radiogroup"
                aria-label="Choisir une spécialité"
                className="grid grid-cols-1 gap-3 sm:grid-cols-2 min-[1100px]:grid-cols-3"
              >
                {specialites.map((spec, i) => specialtyCard(spec, i))}
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  className="min-h-11"
                  onClick={() => {
                    setStepError('');
                    setSpecialiteId(null);
                    setMedecinId(null);
                    setDate(null);
                    setSlot(null);
                    setPendingHeure(null);
                    setSearchQ('');
                    pushParams({ specialite: '', medecin: '', date: '', heure: '' });
                    setStep(2);
                  }}
                >
                  Parcourir tous les médecins ({totalMedecins})
                </Button>
              </div>

              {medecineGenerale ? (
                <p className="mt-2 text-sm leading-[22px] text-inksecondary">
                  Vous ne savez pas quoi choisir ? La médecine générale est un bon point de départ.
                </p>
              ) : null}
            </>
          )}
        </section>
      ) : null}

      {!loadError && step === 2 ? (
        <section aria-label="Choisir un médecin">
          {!specialiteId ? (
            <div className="mb-4">
              <SearchInput
                id="booking-search"
                value={searchQ}
                onChange={setSearchQ}
                placeholder="Rechercher un médecin ou une spécialité"
                label="Rechercher un médecin ou une spécialité"
              />
            </div>
          ) : null}
          {step2MedecinsQ.isPending ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24 w-full" />)}
            </div>
          ) : step2Medecins.length === 0 ? (
            <EmptyState illustrated title="Aucun médecin trouvé" description="Aucun médecin ne correspond à cette recherche. Essayez un autre nom ou une autre spécialité." />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {step2Medecins.map((m) => medecinCard(m))}
            </div>
          )}
        </section>
      ) : null}

      {step === 3 ? (
        <section aria-label="Choisir une date et un créneau">
          {selectedMedecin ? (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-card border border-line bg-surfacemuted px-4 py-3">
              <p className="text-sm text-inksecondary">
                <span className="font-medium text-ink">{medecinFullName(selectedMedecin)}</span>
                {specialtyNameOf(selectedMedecin) ? ` · ${specialtyNameOf(selectedMedecin)}` : ''}
                {' · '}<span className="tabular-nums">{formatMoney(selectedMedecin.tarif_consultation)}</span>
              </p>
              {otherChoicesExist ? (
                <Button variant="ghost" size="sm" className="min-h-11" onClick={() => gotoStep(2)}>
                  Changer
                </Button>
              ) : null}
            </div>
          ) : null}
          <p className="mb-2 text-sm font-medium text-ink">Jour du rendez-vous</p>
          <div className="nice-scroll -mx-1 flex gap-2 overflow-x-auto px-1 pb-2" role="group" aria-label="Jours disponibles">
            {dayInfo.map((info) => {
              const selected = date === info.date;
              return (
                <button
                  key={info.date}
                  type="button"
                  disabled={info.disabled}
                  aria-pressed={selected}
                  aria-label={`${formatDateFr(`${info.date}T12:00:00`)}${info.disabled ? ' — aucun créneau libre' : ''}`}
                  onClick={() => {
                    setDate(info.date);
                    setSlot(null);
                    setPendingHeure(null);
                    setStepError('');
                    pushParams({ specialite: specialiteId ?? '', medecin: medecinId ?? '', date: info.date, heure: '' }, { replace: true });
                  }}
                  className={cn(
                    'flex h-20 w-16 shrink-0 flex-col items-center justify-center rounded-card border transition-colors duration-150 ease-out',
                    selected
                      ? 'border-primary bg-primary text-white shadow-buttonprimary'
                      : info.disabled
                        ? 'cursor-not-allowed border-line bg-surfacemuted text-inkmuted opacity-60'
                        : 'border-line bg-surface text-ink shadow-card hover:border-primary/50'
                  )}
                >
                  <span className={cn('text-xs font-semibold uppercase tracking-[0.08em]', selected ? 'text-teal-100' : 'text-inkmuted')}>
                    {format(info.dayObj, 'EEE', { locale: fr }).replace('.', '')}
                  </span>
                  <span className="font-display text-2xl font-semibold tabular-nums leading-7">{info.dayObj.getDate()}</span>
                  <span className={cn('text-xs tabular-nums', selected ? 'text-teal-100' : 'text-inkmuted')}>
                    {format(info.dayObj, 'MMM', { locale: fr })}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-5">
            <p className="mb-2 text-sm font-medium text-ink">
              Créneaux du {date ? formatDateFr(`${date}T12:00:00`) : '…'}
            </p>
            {!medecinId ? (
              <p className="rounded-control border border-dashed border-line px-4 py-5 text-center text-sm text-inkmuted">
                Choisissez d'abord un médecin à l'étape précédente.
              </p>
            ) : selectedDayQuery?.isPending ? (
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4" aria-busy="true">
                {Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
              </div>
            ) : selectedSlots.length === 0 ? (
              <p className="rounded-control border border-dashed border-line px-4 py-5 text-center text-sm text-inkmuted">
                Aucun créneau libre ce jour-là. Essayez un autre jour.
              </p>
            ) : (
              <div className="space-y-4">
                {morningSlots.length > 0 ? (
                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase tracking-[0.08em] text-inkmuted">Matin</p>
                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">{morningSlots.map(slotButton)}</div>
                  </div>
                ) : null}
                {afternoonSlots.length > 0 ? (
                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase tracking-[0.08em] text-inkmuted">Après-midi</p>
                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">{afternoonSlots.map(slotButton)}</div>
                  </div>
                ) : null}
              </div>
            )}
          </div>
        </section>
      ) : null}

      {step === 4 ? (
        <section aria-label="Motif et récapitulatif" className="space-y-4">
          <FormField label="Motif du rendez-vous (optionnel)" htmlFor="booking-page-motif">
            <Textarea
              id="booking-page-motif"
              rows={3}
              maxLength={255}
              value={motif}
              onChange={(e) => setMotif(e.target.value)}
              placeholder="Décrivez brièvement le motif de votre visite…"
            />
          </FormField>
          <div className="flex flex-wrap gap-1.5" aria-label="Motifs suggérés">
            {MOTIF_SUGGESTIONS.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                onClick={() => setMotif(suggestion)}
                className={cn(
                  'min-h-11 rounded-full border px-3.5 text-sm font-medium transition-colors duration-150 ease-out',
                  motif === suggestion
                    ? 'border-primary bg-primary-soft text-primary-hover dark:text-teal-200'
                    : 'border-line bg-surface text-inksecondary hover:border-primary/50 hover:bg-primary-soft'
                )}
              >
                {suggestion}
              </button>
            ))}
          </div>

          {selectedMedecin && slot ? (
            <Card className="bg-surfacemuted">
              <div className="px-5 py-4 text-sm leading-6 text-inksecondary">
                <p className="text-xs font-semibold uppercase tracking-[0.08em] text-inkmuted">Récapitulatif</p>
                <p className="mt-1.5">
                  <span className="font-medium text-ink">{medecinFullName(selectedMedecin)}</span>
                  {specialtyNameOf(selectedMedecin) ? ` · ${specialtyNameOf(selectedMedecin)}` : ''}
                  {' · '}<span className="tabular-nums">{formatMoney(selectedMedecin.tarif_consultation)}</span>
                </p>
                <p className="tabular-nums">
                  Le {formatDateFr(slot.date_debut)} à {formatTimeFr(slot.date_debut)} – {formatTimeFr(slot.date_fin)}
                </p>
                {motif.trim() ? <p>Motif : {motif.trim()}</p> : null}
                <p className="mt-1 text-xs text-inkmuted">Votre demande sera en attente de confirmation par la clinique.</p>
              </div>
            </Card>
          ) : null}
        </section>
      ) : null}

      {step >= 3 ? (
        <div className="sticky bottom-0 mt-6 border-t border-line bg-page/95 py-3 backdrop-blur">
          <div className="flex items-center gap-2">
            {step > 1 ? (
              <Button variant="secondary" className="min-h-11 flex-1 sm:flex-none" icon={ChevronLeft} onClick={() => { setStepError(''); gotoStep(step - 1); }}>
                Retour
              </Button>
            ) : null}
            <div className="flex-1" />
            {step === 3 && !slot ? (
              <p className="text-xs text-inkmuted" role="status">Choisissez un créneau</p>
            ) : null}
            {step === 3 ? (
              <Button className="min-h-11 flex-1 sm:flex-none" onClick={goNext} disabled={!slot}>
                Continuer
                <ChevronRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </Button>
            ) : (
              <Button className="min-h-11 flex-1 sm:flex-none" onClick={() => createMutation.mutate()} loading={createMutation.isPending} disabled={!slot}>
                Confirmer le rendez-vous
              </Button>
            )}
          </div>
          <p className="mt-2 hidden text-center text-xs text-inkmuted sm:block">
            Étape {step} sur 4 · Pour {user?.prenom} {user?.nom}
          </p>
          <Link to="/patient/rendez-vous" className="sr-only">Voir mes rendez-vous</Link>
        </div>
      ) : null}
    </div>
  );
}
