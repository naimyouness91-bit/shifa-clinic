import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale/fr';
import {
  CalendarDays, Clock, Eye, Lock, Mail, Pencil, Phone, Plus, Power, RotateCcw, TriangleAlert,
} from 'lucide-react';
import { toast } from 'sonner';
import api, { getApiErrorMessage } from '../../api/axios';
import { cn } from '../../lib/utils';
import { formatDisplayName } from '../../lib/roles';
import { formatMoneyAmount, formatPhone, formatTimeFr } from '../../lib/format';
import { generateTemporaryPassword } from '../../lib/password';
import { createMedecinSchema } from '../../validators/admin.validator';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Drawer } from '../../components/ui/Drawer';
import { ConfirmDialog } from '../../components/ui/Modal';
import { FormField, Input, Select, Textarea } from '../../components/ui/Form';
import { Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from '../../components/ui/Table';
import { Pagination } from '../../components/ui/Pagination';
import { Skeleton, EmptyState } from '../../components/ui/Feedback';
import { ActionsMenu } from '../../components/ui/ActionsMenu';
import { SearchInput } from '../../components/ui/SearchInput';
import { FilterBar, FilterField } from '../../components/ui/FilterBar';

const PAGE_SIZES = [20, 50, 100];
const SORT_KEYS = ['nom', 'specialite', 'tarif', 'activite'];
const ORDRES = ['asc', 'desc'];

const JOURS = [
  { numero: 1, lettre: 'L', nom: 'lundi' },
  { numero: 2, lettre: 'M', nom: 'mardi' },
  { numero: 3, lettre: 'M', nom: 'mercredi' },
  { numero: 4, lettre: 'J', nom: 'jeudi' },
  { numero: 5, lettre: 'V', nom: 'vendredi' },
  { numero: 6, lettre: 'S', nom: 'samedi' },
  { numero: 7, lettre: 'D', nom: 'dimanche' },
];

function localDateKey(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function formatProchainCreneau(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const time = formatTimeFr(date);
  if (localDateKey(date) === localDateKey(new Date())) return `Aujourd'hui ${time}`;
  return `${format(date, 'EEE d MMM', { locale: fr })} · ${time}`;
}

function ProchainCreneauCell({ medecin }) {
  if (!medecin.actif) return <span className="text-inkmuted">—</span>;
  if (medecin.prochain_creneau_libre === undefined) return <span className="text-inkmuted">—</span>;
  if (medecin.prochain_creneau_libre === null) {
    return (
      <span className="whitespace-nowrap text-[0.78125rem] font-medium text-warning dark:text-warning-dark">
        Complet sur 14 jours
      </span>
    );
  }
  const label = formatProchainCreneau(medecin.prochain_creneau_libre);
  if (!label) return <span className="text-inkmuted">—</span>;
  return <span className="whitespace-nowrap text-[0.78125rem] tabular-nums text-ink">{label}</span>;
}

function JoursPills({ jours }) {
  const activeSet = new Set(jours ?? []);
  const workedNames = JOURS.filter((j) => activeSet.has(j.numero)).map((j) => j.nom);
  const ariaLabel =
    workedNames.length > 0
      ? `Jours travaillés : ${workedNames.join(', ')}`
      : 'Aucun jour travaillé';
  return (
    <span role="img" aria-label={ariaLabel} title={ariaLabel} className="inline-flex items-center gap-px whitespace-nowrap">
      {JOURS.map((jour) => {
        const active = activeSet.has(jour.numero);
        return (
          <span
            key={jour.numero}
            aria-hidden="true"
            className={cn(
              'inline-flex h-3 w-3 items-center justify-center rounded-full text-[0.5rem] font-bold leading-none',
              active
                ? 'bg-primary-soft text-primary-hover ring-1 ring-inset ring-primary/25 dark:bg-primary-softdark dark:text-primary-ring dark:ring-teal-300/25'
                : 'bg-surfacemuted text-inkmuted'
            )}
          >
            {jour.lettre}
          </span>
        );
      })}
    </span>
  );
}

function ActiviteCell({ count, max }) {
  const value = Number(count ?? 0);
  const pct = max > 0 ? Math.max(0, Math.min(100, Math.round((value / max) * 100))) : 0;
  return (
    <span className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap">
      <span className="min-w-[1.25rem] text-right tabular-nums text-ink">{value}</span>
      <span className="h-1.5 w-8 overflow-hidden rounded-full bg-surfacemuted" aria-hidden="true">
        <span className="block h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
      </span>
    </span>
  );
}

async function copyToClipboard(text, successMessage) {
  if (!text) return;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    toast.success(successMessage);
  } catch {
    toast.error('La copie est impossible sur ce navigateur.');
  }
}

function MedecinCreateDrawer({ open, onClose, specialites }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [showPassword, setShowPassword] = useState(false);
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(createMedecinSchema), mode: 'onBlur' });

  useEffect(() => {
    if (open) {
      reset({ nom: '', prenom: '', email: '', password: '', specialite_id: '', numero_ordre: '', tarif_consultation: '', telephone: '', bio: '' });
      setShowPassword(false);
    }
  }, [open, reset]);

  const mutation = useMutation({
    mutationFn: async (values) => {
      const payload = { ...values, specialite_id: Number(values.specialite_id), tarif_consultation: Number(values.tarif_consultation) };
      if (!payload.telephone) delete payload.telephone;
      if (!payload.bio) delete payload.bio;
      return (await api.post('/medecins', payload)).data.data.medecin;
    },
    onSuccess: (medecin) => {
      toast.success('Médecin créé avec succès.');
      queryClient.invalidateQueries({ queryKey: ['medecins'] });
      onClose?.();
      if (medecin?.id) navigate(`/admin/medecins/${medecin.id}`);
    },
    onError: (error) => {
      if (error?.response?.status === 409) {
        const message = getApiErrorMessage(error, 'Conflit lors de la création.');
        if (/numéro d'ordre/i.test(message)) setError('numero_ordre', { type: 'manual', message });
        else setError('email', { type: 'manual', message });
      } else {
        toast.error(getApiErrorMessage(error, 'La création du médecin a échoué.'));
      }
    },
  });

  return (
    <Drawer open={open} onClose={onClose} title="Nouveau médecin" className="max-w-lg">
      <form onSubmit={handleSubmit((v) => mutation.mutate(v))} noValidate>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Nom" htmlFor="medecin-nom" error={errors.nom?.message} required>
              <Input id="medecin-nom" placeholder="El Fassi" hasError={Boolean(errors.nom)} {...register('nom')} />
            </FormField>
            <FormField label="Prénom" htmlFor="medecin-prenom" error={errors.prenom?.message} required>
              <Input id="medecin-prenom" placeholder="Yasmine" hasError={Boolean(errors.prenom)} {...register('prenom')} />
            </FormField>
          </div>
          <FormField label="Adresse e-mail" htmlFor="medecin-email" error={errors.email?.message} required>
            <Input id="medecin-email" type="email" placeholder="dr.prenom@clinique.ma" hasError={Boolean(errors.email)} {...register('email')} />
          </FormField>
          <FormField label="Mot de passe temporaire" htmlFor="medecin-password" error={errors.password?.message} required>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Input
                  id="medecin-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  className="pr-10"
                  hasError={Boolean(errors.password)}
                  {...register('password')}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                  aria-pressed={showPassword}
                  className="absolute right-1 top-1/2 -translate-y-1/2 rounded-control p-2 text-inkmuted transition-colors duration-150 ease-out hover:text-ink"
                >
                  <Lock className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setValue('password', generateTemporaryPassword(12), { shouldDirty: true, shouldValidate: true })}
              >
                Générer
              </Button>
            </div>
          </FormField>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Spécialité" htmlFor="medecin-specialite" error={errors.specialite_id?.message} required>
              <Select id="medecin-specialite" defaultValue="" hasError={Boolean(errors.specialite_id)} {...register('specialite_id')}>
                <option value="" disabled>Choisir…</option>
                {specialites.map((s) => (
                  <option key={s.id} value={s.id}>{s.nom}</option>
                ))}
              </Select>
            </FormField>
            <FormField label="N° d'ordre" htmlFor="medecin-numero-ordre" error={errors.numero_ordre?.message} required>
              <Input id="medecin-numero-ordre" placeholder="MA-…-101" hasError={Boolean(errors.numero_ordre)} {...register('numero_ordre')} />
            </FormField>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Tarif de consultation (MAD)" htmlFor="medecin-tarif" error={errors.tarif_consultation?.message} required>
              <Input id="medecin-tarif" inputMode="decimal" placeholder="300" hasError={Boolean(errors.tarif_consultation)} {...register('tarif_consultation')} />
            </FormField>
            <FormField label="Téléphone" htmlFor="medecin-telephone" error={errors.telephone?.message}>
              <Input id="medecin-telephone" type="tel" placeholder="06 12 34 56 78" hasError={Boolean(errors.telephone)} {...register('telephone')} />
            </FormField>
          </div>
          <FormField label="Bio" htmlFor="medecin-bio" error={errors.bio?.message}>
            <Textarea id="medecin-bio" rows={3} placeholder="Présentation publique du médecin…" {...register('bio')} />
          </FormField>
        </div>
        <div className="mt-6 flex gap-2 border-t border-line pt-4">
          <Button variant="secondary" className="flex-1" type="button" onClick={onClose} disabled={isSubmitting}>
            Annuler
          </Button>
          <Button type="submit" className="flex-1" loading={isSubmitting || mutation.isPending}>
            Créer le médecin
          </Button>
        </div>
      </form>
    </Drawer>
  );
}

export function MedecinsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toToggleActif, setToToggleActif] = useState(null);

  const rawPage = Number(searchParams.get('page'));
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
  const rawLimit = Number(searchParams.get('limit'));
  const limit = PAGE_SIZES.includes(rawLimit) ? rawLimit : 20;
  const search = searchParams.get('search') ?? '';
  const rawSpecialite = searchParams.get('specialite_id') ?? '';
  const specialiteId = /^\d+$/.test(rawSpecialite) ? rawSpecialite : '';
  const rawActif = searchParams.get('actif') ?? '';
  const actif = rawActif === 'true' || rawActif === 'false' ? rawActif : '';
  const rawSort = searchParams.get('sort') ?? '';
  const sort = SORT_KEYS.includes(rawSort) ? rawSort : '';
  const rawOrdre = searchParams.get('ordre') ?? '';
  const ordre = ORDRES.includes(rawOrdre) ? rawOrdre : 'asc';
  const effectiveSort = sort || 'nom';
  const effectiveOrdre = sort ? ordre : 'asc';

  const updateParams = (updates) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(updates)) {
      if (value === '' || value === null || value === undefined) next.delete(key);
      else next.set(key, String(value));
    }
    setSearchParams(next, { replace: true });
  };

  const specialitesQ = useQuery({
    queryKey: ['specialites'],
    queryFn: async () => (await api.get('/specialites')).data.data,
  });
  const specialites = specialitesQ.data?.specialites ?? [];

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['medecins', 'admin', page, limit, search, specialiteId, actif, sort, ordre],
    queryFn: async () =>
      (await api.get('/medecins', {
        params: {
          page,
          limit,
          include: 'activite',
          ...(sort ? { sort, ordre } : {}),
          ...(search ? { search } : {}),
          ...(specialiteId ? { specialite_id: specialiteId } : {}),
          ...(actif ? { actif } : {}),
        },
      })).data.data,
  });

  const actifMutation = useMutation({
    mutationFn: async ({ id, actif: next }) => (await api.patch(`/medecins/${id}/actif`, { actif: next })).data.data.medecin,
    onSuccess: (_data, variables) => {
      toast.success(variables.actif ? 'Médecin activé avec succès.' : 'Médecin désactivé avec succès.');
      queryClient.invalidateQueries({ queryKey: ['medecins'] });
    },
    onError: (error) => toast.error(getApiErrorMessage(error, "La modification du statut a échoué.")),
  });

  const rows = data?.medecins ?? [];
  const total = data?.total ?? 0;
  const totalPages = data?.totalPages ?? 1;
  const maxActivite = Math.max(1, ...rows.map((m) => Number(m.consultations_30j) || 0));
  const hasFilters = Boolean(search || specialiteId || actif);

  const resetFilters = () => updateParams({ search: '', specialite_id: '', actif: '', page: '' });

  const updateSort = (key) => {
    const nextOrdre = effectiveSort === key ? (effectiveOrdre === 'asc' ? 'desc' : 'asc') : 'asc';
    updateParams({ sort: key, ordre: nextOrdre, page: '' });
  };
  const sortProps = (key) =>
    effectiveSort === key
      ? { sortDirection: effectiveOrdre, onSort: () => updateSort(key) }
      : { onSort: () => updateSort(key) };

  const rowKeyDown = (id) => (e) => {
    if (e.key === 'Enter' && e.target === e.currentTarget) {
      e.preventDefault();
      navigate(`/admin/medecins/${id}`);
    }
  };

  const actionsFor = (m) => {
    const email = m.email ?? '';
    const phone = m.telephone ? formatPhone(m.telephone) : '';
    return [
      { label: 'Voir la fiche', icon: Eye, onClick: () => navigate(`/admin/medecins/${m.id}`) },
      { label: 'Modifier', icon: Pencil, onClick: () => navigate(`/admin/medecins/${m.id}?tab=profil`) },
      { label: 'Modifier les horaires', icon: Clock, onClick: () => navigate(`/admin/medecins/${m.id}?tab=horaires`) },
      { label: 'Voir les rendez-vous', icon: CalendarDays, to: `/rendez-vous?medecin_id=${m.id}` },
      {
        label: "Copier l'e-mail",
        icon: Mail,
        disabled: !email,
        onClick: () => copyToClipboard(email, 'Adresse e-mail copiée.'),
      },
      {
        label: 'Copier le téléphone',
        icon: Phone,
        disabled: !phone,
        onClick: () => copyToClipboard(phone, 'Numéro de téléphone copié.'),
      },
      m.actif
        ? { label: 'Désactiver', icon: Power, danger: true, onClick: () => setToToggleActif(m) }
        : { label: 'Réactiver', icon: Power, onClick: () => setToToggleActif(m) },
    ];
  };

  const colCount = 9;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        title={
          <>
            Médecins
            <span className="ml-3 align-middle font-sans text-sm font-medium tabular-nums text-inkmuted" role="status">
              {isPending ? '…' : `${total} médecin${total > 1 ? 's' : ''}`}
            </span>
          </>
        }
        description="Annuaire des médecins de la clinique, tarifs et activation des comptes."
        actions={
          <Button icon={Plus} onClick={() => setDrawerOpen(true)}>
            Nouveau médecin
          </Button>
        }
      />

      <FilterBar showReset={hasFilters} onReset={resetFilters}>
        <FilterField
          label="Recherche"
          htmlFor="medecins-search"
          className="sm:col-span-2 lg:col-span-1 lg:min-w-0 lg:basis-0 lg:grow-[4]"
        >
          <SearchInput
            id="medecins-search"
            value={search}
            onChange={(v) => updateParams({ search: v, page: '' })}
            placeholder="Nom ou prénom…"
          />
        </FilterField>
        <FilterField label="Spécialité" htmlFor="medecins-specialite" className="lg:min-w-0 lg:basis-0 lg:grow-[3]">
          <Select
            id="medecins-specialite"
            value={specialiteId}
            onChange={(e) => updateParams({ specialite_id: e.target.value, page: '' })}
          >
            <option value="">Toutes les spécialités</option>
            {specialites.map((s) => (
              <option key={s.id} value={s.id}>{s.nom}</option>
            ))}
          </Select>
        </FilterField>
        <FilterField label="Statut" htmlFor="medecins-statut" className="lg:min-w-0 lg:basis-0 lg:grow-[3]">
          <Select
            id="medecins-statut"
            value={actif}
            onChange={(e) => updateParams({ actif: e.target.value, page: '' })}
          >
            <option value="">Tous</option>
            <option value="true">Actifs uniquement</option>
            <option value="false">Inactifs uniquement</option>
          </Select>
        </FilterField>
      </FilterBar>

      <Card className="flex min-h-[320px] flex-1 flex-col overflow-hidden">
        {isError ? (
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto p-6">
            <EmptyState
              icon={TriangleAlert}
              title="Impossible de charger les médecins"
              description="Une erreur est survenue. Vérifiez votre connexion, puis réessayez."
              action={<Button variant="secondary" onClick={() => refetch()}>Réessayer</Button>}
            />
          </div>
        ) : !isPending && rows.length === 0 ? (
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto p-6">
            {hasFilters ? (
              <EmptyState
                illustrated
                title="Aucun médecin trouvé"
                description="Aucun médecin ne correspond à ces critères."
                action={
                  <Button variant="secondary" icon={RotateCcw} onClick={resetFilters}>
                    Réinitialiser les filtres
                  </Button>
                }
              />
            ) : (
              <EmptyState
                illustrated
                title="Aucun médecin enregistré"
                description="Ajoutez le premier médecin de la clinique pour commencer."
                action={
                  <Button icon={Plus} onClick={() => setDrawerOpen(true)}>
                    Nouveau médecin
                  </Button>
                }
              />
            )}
          </div>
        ) : (
          <>
            <div className="hidden min-h-0 flex-1 flex-col min-[1080px]:flex">
              <Table className="!text-[0.8125rem]" wrapperClassName="min-h-0 flex-1 overflow-y-auto">
                <TableHead>
                  <TableRow className="hover:bg-transparent">
                    <TableHeaderCell
                      className="!px-1.5 min-[1440px]:!px-2 !tracking-[0.02em] !text-[0.65625rem] [&>button]:!text-[0.65625rem] [&>button]:!tracking-[0.02em]"
                      {...sortProps('nom')}
                    >
                      Médecin
                    </TableHeaderCell>
                    <TableHeaderCell
                      className="!px-1.5 min-[1440px]:!px-2 !tracking-[0.02em] !text-[0.65625rem] [&>button]:!text-[0.65625rem] [&>button]:!tracking-[0.02em]"
                      {...sortProps('specialite')}
                    >
                      Spécialité
                    </TableHeaderCell>
                    <TableHeaderCell className="whitespace-nowrap !px-1.5 min-[1440px]:!px-2 !tracking-[0.02em] !text-[0.65625rem] [&>button]:!text-[0.65625rem]">N° d'ordre</TableHeaderCell>
                    <TableHeaderCell
                      className="!px-1.5 min-[1440px]:!px-2 !tracking-[0.02em] !text-[0.65625rem] [&>button]:!text-[0.65625rem] [&>button]:gap-0.5 [&>button]:!tracking-[0.02em]"
                      numeric
                      {...sortProps('tarif')}
                    >
                      Tarif (MAD)
                    </TableHeaderCell>
                    <TableHeaderCell className="hidden !px-1.5 min-[1440px]:!px-2 !tracking-[0.02em] !text-[0.65625rem] [&>button]:!text-[0.65625rem] xl:table-cell">Téléphone</TableHeaderCell>
                    <TableHeaderCell className="!px-1.5 min-[1440px]:!px-2 !tracking-[0.02em] !text-[0.65625rem] [&>button]:!text-[0.65625rem]">Jours</TableHeaderCell>
                    <TableHeaderCell className="!px-1.5 min-[1440px]:!px-2 !tracking-[0.02em] !text-[0.65625rem] [&>button]:!text-[0.65625rem]">Prochain créneau</TableHeaderCell>
                    <TableHeaderCell
                      className="hidden !px-1.5 min-[1440px]:!px-2 !tracking-[0.02em] !text-[0.65625rem] [&>button]:!text-[0.65625rem] [&>button]:gap-0.5 [&>button]:!tracking-[0.02em] xl:table-cell"
                      numeric
                      {...sortProps('activite')}
                    >
                      Activité
                    </TableHeaderCell>
                    <TableHeaderCell className="w-12 !px-1.5 min-[1440px]:!px-2 !tracking-[0.02em] !text-[0.65625rem] [&>button]:!text-[0.65625rem] text-right">Actions</TableHeaderCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {isPending ? (
                    Array.from({ length: 6 }).map((_, i) => (
                      <TableRow key={i} className="hover:bg-transparent">
                        <TableCell colSpan={colCount} className="!px-1.5 min-[1440px]:!px-2"><Skeleton className="h-9 w-full" /></TableCell>
                      </TableRow>
                    ))
                  ) : rows.map((m) => {
                    const displayName = formatDisplayName({ ...m, role: 'medecin' });
                    return (
                      <TableRow
                        key={m.id}
                        tabIndex={0}
                        role="link"
                        aria-label={`Voir la fiche de ${displayName}`}
                        className={cn('cursor-pointer', !m.actif && 'opacity-60')}
                        onClick={() => navigate(`/admin/medecins/${m.id}`)}
                        onKeyDown={rowKeyDown(m.id)}
                      >
                        <TableCell className="!px-1.5 min-[1440px]:!px-2">
                          <span className="inline-flex items-center gap-2">
                            <Avatar name={`${m.prenom} ${m.nom}`} size="sm" />
                            <span className="min-w-0 leading-tight">
                              <span className="flex items-center gap-1.5">
                                <span className="max-w-[10rem] truncate text-sm font-medium text-ink" title={displayName}>{displayName}</span>
                                {!m.actif ? <Badge variant="red" className="shrink-0">Inactif</Badge> : null}
                              </span>
                              <span className="block max-w-[10rem] truncate text-xs tabular-nums text-inkmuted" title={m.email ?? undefined}>
                                {m.email ?? ''}
                              </span>
                            </span>
                          </span>
                        </TableCell>
                        <TableCell className="!px-1.5 min-[1440px]:!px-2 text-inksecondary">{m.specialite ?? '—'}</TableCell>
                        <TableCell className="whitespace-nowrap !px-1.5 min-[1440px]:!px-2 tabular-nums text-ink">{m.numero_ordre ?? '—'}</TableCell>
                        <TableCell className="whitespace-nowrap !px-1.5 min-[1440px]:!px-2 text-right tabular-nums text-ink">
                          {formatMoneyAmount(m.tarif_consultation)}
                        </TableCell>
                        <TableCell className="hidden whitespace-nowrap !px-1.5 min-[1440px]:!px-2 tabular-nums text-inksecondary xl:table-cell">
                          {formatPhone(m.telephone)}
                        </TableCell>
                        <TableCell className="!px-1.5 min-[1440px]:!px-2">
                          {m.actif ? <JoursPills jours={m.jours_travail} /> : <span className="text-inkmuted">—</span>}
                        </TableCell>
                        <TableCell className="!px-1.5 min-[1440px]:!px-2">
                          <ProchainCreneauCell medecin={m} />
                        </TableCell>
                        <TableCell className="hidden !px-1.5 min-[1440px]:!px-2 xl:table-cell">
                          <ActiviteCell count={m.consultations_30j} max={maxActivite} />
                        </TableCell>
                        <TableCell className="w-12 !px-1.5 min-[1440px]:!px-2 text-right" onClick={(e) => e.stopPropagation()}>
                          <ActionsMenu label={`Actions pour ${displayName}`} items={actionsFor(m)} />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            {/* Mobile / tablet: stacked cards */}
            <div className="nice-scroll min-h-0 flex-1 overflow-y-auto min-[1080px]:hidden">
              {isPending ? (
                <div className="space-y-3 p-4">
                  <Skeleton className="h-24 w-full" />
                  <Skeleton className="h-24 w-full" />
                </div>
              ) : (
                <div className="divide-y divide-line">
                  {rows.map((m) => {
                    const displayName = formatDisplayName({ ...m, role: 'medecin' });
                    return (
                      <div
                        key={m.id}
                        tabIndex={0}
                        role="link"
                        aria-label={`Voir la fiche de ${displayName}`}
                        className={cn(
                          'flex cursor-pointer items-start gap-3 px-4 py-3.5 transition-colors duration-150 ease-out hover:bg-surfacemuted/70',
                          !m.actif && 'opacity-60'
                        )}
                        onClick={() => navigate(`/admin/medecins/${m.id}`)}
                        onKeyDown={rowKeyDown(m.id)}
                      >
                        <Avatar name={`${m.prenom} ${m.nom}`} />
                        <div className="min-w-0 flex-1 leading-tight">
                          <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
                            <span className="truncate">{displayName}</span>
                            {!m.actif ? <Badge variant="red">Inactif</Badge> : null}
                          </p>
                          <p className="mt-0.5 truncate text-xs tabular-nums text-inksecondary">
                            {m.specialite ?? '—'} · {formatMoneyAmount(m.tarif_consultation)} MAD
                          </p>
                          {m.numero_ordre ? (
                            <p className="mt-0.5 truncate text-xs tabular-nums text-inkmuted">N° {m.numero_ordre}</p>
                          ) : null}
                          {m.email ? (
                            <p className="mt-0.5 truncate text-xs tabular-nums text-inkmuted">{m.email}</p>
                          ) : null}
                          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
                            {m.actif ? (
                              <>
                                <JoursPills jours={m.jours_travail} />
                                <ProchainCreneauCell medecin={m} />
                              </>
                            ) : (
                              <span className="text-inkmuted">Jours : — · Créneau : —</span>
                            )}
                          </div>
                        </div>
                        <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
                          <ActionsMenu label={`Actions pour ${displayName}`} items={actionsFor(m)} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3">
          <span className="text-sm tabular-nums text-inkmuted">
            {isPending
              ? '…'
              : total > 0
                ? `${(page - 1) * limit + 1}–${Math.min(page * limit, total)} sur ${total}`
                : '0 médecin'}
          </span>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <label htmlFor="medecins-page-size" className="text-xs text-inkmuted">
                Par page
              </label>
              <div className="w-20">
                <Select
                  id="medecins-page-size"
                  aria-label="Médecins par page"
                  value={limit}
                  onChange={(e) => updateParams({ limit: e.target.value === '20' ? '' : e.target.value, page: '' })}
                >
                  {PAGE_SIZES.map((size) => (
                    <option key={size} value={size}>{size}</option>
                  ))}
                </Select>
              </div>
            </div>
            <Pagination
              page={page}
              totalPages={totalPages}
              onChange={(p) => updateParams({ page: p === 1 ? '' : p })}
            />
          </div>
        </div>
      </Card>

      <MedecinCreateDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} specialites={specialites} />

      <ConfirmDialog
        open={Boolean(toToggleActif)}
        onClose={() => setToToggleActif(null)}
        title={toToggleActif?.actif ? 'Désactiver ce médecin ?' : 'Réactiver ce médecin ?'}
        description={
          toToggleActif
            ? toToggleActif.actif
              ? `${formatDisplayName({ ...toToggleActif, role: 'medecin' })} ne sera plus visible dans le parcours de réservation des patients et ne pourra plus se connecter. Ses rendez-vous existants restent dans l'historique.`
              : `${formatDisplayName({ ...toToggleActif, role: 'medecin' })} redeviendra visible dans la réservation et pourra se connecter.`
            : ''
        }
        confirmLabel={toToggleActif?.actif ? 'Désactiver' : 'Réactiver'}
        danger={Boolean(toToggleActif?.actif)}
        loading={actifMutation.isPending}
        onConfirm={() => {
          if (!toToggleActif) return;
          actifMutation.mutate({ id: toToggleActif.id, actif: !toToggleActif.actif });
          setToToggleActif(null);
        }}
      />
    </div>
  );
}
