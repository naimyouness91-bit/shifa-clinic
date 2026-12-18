import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Eye,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { specialtyIcon } from '../../lib/specialtyIcons';
import { toast } from 'sonner';
import api, { getApiErrorMessage } from '../../api/axios';
import { cn } from '../../lib/utils';
import { specialiteSchema } from '../../validators/admin.validator';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Modal, ConfirmDialog } from '../../components/ui/Modal';
import { FormField, Input, Select, Textarea } from '../../components/ui/Form';
import { Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from '../../components/ui/Table';
import { Pagination } from '../../components/ui/Pagination';
import { Skeleton, EmptyState } from '../../components/ui/Feedback';
import { ActionsMenu } from '../../components/ui/ActionsMenu';
import { SearchInput } from '../../components/ui/SearchInput';
import { FilterBar, FilterField } from '../../components/ui/FilterBar';

const PAGE_SIZES = [20, 50, 100];
const SORT_KEYS = ['nom', 'medecins', 'consultations'];
const ORDRES = ['asc', 'desc'];
const DESCRIPTION_MAX = 200;

const HEADER_CLASS =
  '!px-1.5 min-[1440px]:!px-2 !tracking-[0.02em] !text-[0.65625rem] [&>button]:!text-[0.65625rem] [&>button]:!tracking-[0.02em]';

const TARIF_FORMAT = new Intl.NumberFormat('fr-FR', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

function normalizeText(value = '') {
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function iconForSpecialite(nom) {
  return specialtyIcon(nom);
}

function SpecialiteIcon({ nom }) {
  const Icon = iconForSpecialite(nom);
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-primary-soft text-primary-hover dark:bg-primary-softdark dark:text-primary-ring"
    >
      <Icon className="h-[18px] w-[18px]" strokeWidth={1.75} />
    </span>
  );
}

function formatTarifRange(min, max) {
  if (min === null || min === undefined || max === null || max === undefined) return '—';
  const minNumber = Number(min);
  const maxNumber = Number(max);
  if (!Number.isFinite(minNumber) || !Number.isFinite(maxNumber)) return '—';
  const minLabel = TARIF_FORMAT.format(minNumber);
  const maxLabel = TARIF_FORMAT.format(maxNumber);
  return minLabel === maxLabel ? minLabel : `${minLabel} – ${maxLabel}`;
}

function activeDoctorsOf(specialite) {
  return (specialite.medecins ?? []).filter((m) => m.actif);
}

function activeDoctorsCountOf(specialite) {
  const active = activeDoctorsOf(specialite);
  if (active.length > 0) return active.length;
  return Number(specialite.nb_medecins_actifs ?? 0);
}

function fullNameOf(medecin) {
  return `${medecin.prenom ?? ''} ${medecin.nom ?? ''}`.trim();
}

function MedecinsStack({ specialite }) {
  const active = activeDoctorsOf(specialite);
  const activeCount = activeDoctorsCountOf(specialite);

  if (activeCount === 0) {
    return (
      <Badge variant="amber" className="whitespace-nowrap !px-2 !text-[11px]">
        Aucun médecin actif
      </Badge>
    );
  }

  const shown = active.slice(0, 3);
  const extra = Math.max(0, activeCount - shown.length);
  const allNames = active.map(fullNameOf).join(', ');
  const extraNames = active.slice(3).map(fullNameOf).join(', ');

  return (
    <span className="inline-flex items-center" title={allNames}>
      <span className="flex -space-x-1.5" aria-label={`Médecins actifs : ${allNames}`}>
        {shown.map((m) => {
          const name = fullNameOf(m);
          return (
            <span key={m.id} title={name} className="inline-flex rounded-full ring-2 ring-surface">
              <Avatar name={name} size="sm" />
            </span>
          );
        })}
        {extra > 0 ? (
          <span
            title={extraNames || undefined}
            className="inline-flex h-7 min-w-7 items-center justify-center rounded-full bg-surfacemuted px-1 text-[11px] font-semibold tabular-nums text-inksecondary ring-2 ring-surface"
          >
            +{extra}
          </span>
        ) : null}
      </span>
    </span>
  );
}

function ConsultationsCell({ value, max }) {
  const count = Number(value ?? 0);
  const pct = max > 0 ? Math.max(0, Math.min(100, Math.round((count / max) * 100))) : 0;
  return (
    <span className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap">
      <span className="min-w-[1.25rem] text-right tabular-nums text-ink">
        {count.toLocaleString('fr-FR')}
      </span>
      <span className="h-1.5 w-9 overflow-hidden rounded-full bg-surfacemuted" aria-hidden="true">
        <span className="block h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
      </span>
    </span>
  );
}

function SpecialitesSansActifBanner({ specialites }) {
  if (!specialites.length) return null;
  const one = specialites.length === 1;
  return (
    <div
      role="status"
      className="mb-4 flex items-start gap-3 rounded-card border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning dark:border-warning-dark/30 dark:bg-warning-softdark dark:text-warning-dark"
    >
      <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      <div className="min-w-0">
        <p className="font-medium">
          {one
            ? "1 spécialité n'a aucun médecin actif : elle n'apparaît pas à la réservation."
            : `${specialites.length} spécialités n'ont aucun médecin actif : elles n'apparaissent pas à la réservation.`}
        </p>
        <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
          {specialites.map((s, index) => (
            <span key={s.id} className="inline-flex items-center gap-x-1.5">
              {index > 0 ? <span aria-hidden="true">·</span> : null}
              <Link
                to={`/admin/specialites?search=${encodeURIComponent(s.nom)}`}
                className="font-semibold underline decoration-current/40 underline-offset-2 transition-colors duration-150 ease-out hover:decoration-current"
              >
                {s.nom}
              </Link>
            </span>
          ))}
        </p>
      </div>
    </div>
  );
}

function SpecialiteDialog({ open, onClose, specialite }) {
  const queryClient = useQueryClient();
  const isEdit = Boolean(specialite);

  const {
    register,
    handleSubmit,
    setError,
    clearErrors,
    watch,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(specialiteSchema), mode: 'onBlur' });

  useEffect(() => {
    if (open) {
      reset({
        nom: specialite?.nom ?? '',
        description: specialite?.description ?? '',
      });
    }
  }, [open, specialite, reset]);

  const nomValue = watch('nom') ?? '';
  const descriptionValue = watch('description') ?? '';
  const previewNom = nomValue.trim();
  const previewDescription = descriptionValue.trim();

  const mutation = useMutation({
    mutationFn: async (values) => {
      const payload = {
        nom: values.nom.trim(),
        description: values.description?.trim() ? values.description.trim() : null,
      };
      return isEdit
        ? (await api.put(`/specialites/${specialite.id}`, payload)).data.data.specialite
        : (await api.post('/specialites', payload)).data.data.specialite;
    },
    onSuccess: () => {
      toast.success(isEdit ? 'Spécialité mise à jour avec succès.' : 'Spécialité créée avec succès.');
      queryClient.invalidateQueries({ queryKey: ['specialites'] });
      queryClient.invalidateQueries({ queryKey: ['medecins'] });
      onClose?.();
    },
    onError: (error) => {
      if (error?.response?.status === 409) {
        setError('nom', {
          type: 'manual',
          message: getApiErrorMessage(error, 'Une spécialité avec ce nom existe déjà.'),
        });
      } else {
        toast.error(getApiErrorMessage(error, "L'enregistrement a échoué."));
      }
    },
  });

  const onSubmit = handleSubmit((values) => mutation.mutate(values));
  const nomField = register('nom');
  const descriptionField = register('description');

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? 'Modifier la spécialité' : 'Nouvelle spécialité'}
      description={
        isEdit
          ? 'Modifiez le nom et la description de cette spécialité.'
          : 'Ajoutez une nouvelle spécialité médicale.'
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={isSubmitting || mutation.isPending}>
            Annuler
          </Button>
          <Button
            type="submit"
            form="specialite-form"
            loading={isSubmitting || mutation.isPending}
          >
            {isEdit ? 'Enregistrer' : 'Créer'}
          </Button>
        </>
      }
    >
      <form id="specialite-form" onSubmit={onSubmit} noValidate className="space-y-4">
        <FormField label="Nom" htmlFor="specialite-nom" error={errors.nom?.message} required>
          <Input
            id="specialite-nom"
            placeholder="Ex. Pédiatrie"
            maxLength={100}
            hasError={Boolean(errors.nom)}
            {...nomField}
            onChange={(e) => {
              nomField.onChange(e);
              if (errors.nom?.type === 'manual') clearErrors('nom');
            }}
          />
        </FormField>

        <FormField
          label="Description"
          htmlFor="specialite-description"
          error={errors.description?.message}
        >
          <Textarea
            id="specialite-description"
            rows={3}
            maxLength={DESCRIPTION_MAX}
            placeholder="Décrivez brièvement cette spécialité…"
            hasError={Boolean(errors.description)}
            {...descriptionField}
          />
          <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-inkmuted">
            <span>Optionnel, 200 caractères maximum.</span>
            <span
              className={cn(
                'tabular-nums',
                descriptionValue.length >= DESCRIPTION_MAX && 'font-medium text-warning dark:text-warning-dark'
              )}
            >
              {descriptionValue.length}/{DESCRIPTION_MAX}
            </span>
          </div>
        </FormField>

        <div
          aria-label="Aperçu de la spécialité"
          className="rounded-card border border-line bg-surfacemuted/40 p-3"
        >
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">
            Aperçu
          </p>
          <div className="flex items-start gap-3">
            <SpecialiteIcon nom={previewNom} />
            <div className="min-w-0 flex-1">
              <p
                className={cn(
                  'truncate text-sm font-semibold',
                  previewNom ? 'text-ink' : 'text-inkmuted'
                )}
                title={previewNom || undefined}
              >
                {previewNom || 'Nom de la spécialité'}
              </p>
              <p
                className={cn(
                  'mt-0.5 line-clamp-2 text-xs leading-4',
                  previewDescription ? 'text-inksecondary' : 'text-inkmuted'
                )}
                title={previewDescription || undefined}
              >
                {previewDescription || 'La description apparaîtra ici.'}
              </p>
            </div>
          </div>
        </div>
      </form>
    </Modal>
  );
}

export function SpecialitesPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [toDelete, setToDelete] = useState(null);

  const rawPage = Number(searchParams.get('page'));
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
  const rawLimit = Number(searchParams.get('limit'));
  const limit = PAGE_SIZES.includes(rawLimit) ? rawLimit : 20;
  const search = searchParams.get('search') ?? '';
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

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['specialites', 'admin-details'],
    queryFn: async () =>
      (await api.get('/specialites', { params: { include: 'details' } })).data.data,
  });

  const allSpecialites = data?.specialites ?? [];
  const total = allSpecialites.length;

  const filtered = useMemo(() => {
    const needle = normalizeText(search);
    const base = needle
      ? allSpecialites.filter(
          (s) =>
            normalizeText(s.nom).includes(needle) ||
            normalizeText(s.description ?? '').includes(needle)
        )
      : allSpecialites;

    const dir = effectiveOrdre === 'desc' ? -1 : 1;
    const compareName = (a, b) =>
      a.nom.localeCompare(b.nom, 'fr', { sensitivity: 'base' }) || a.id - b.id;

    return [...base].sort((a, b) => {
      if (effectiveSort === 'medecins') {
        const diff = activeDoctorsCountOf(a) - activeDoctorsCountOf(b);
        return diff !== 0 ? diff * dir : compareName(a, b);
      }
      if (effectiveSort === 'consultations') {
        const diff = Number(a.consultations_30j ?? 0) - Number(b.consultations_30j ?? 0);
        return diff !== 0 ? diff * dir : compareName(a, b);
      }
      return compareName(a, b) * dir;
    });
  }, [allSpecialites, search, effectiveSort, effectiveOrdre]);

  const filteredCount = filtered.length;
  const totalPages = Math.max(1, Math.ceil(filteredCount / limit));
  const safePage = Math.min(page, totalPages);
  const startIndex = (safePage - 1) * limit;
  const rows = filtered.slice(startIndex, startIndex + limit);
  const maxConsultations = Math.max(1, ...rows.map((s) => Number(s.consultations_30j) || 0));

  const hasFilters = Boolean(search.trim());
  const sansActif = allSpecialites.filter((s) => activeDoctorsCountOf(s) === 0);

  const resetFilters = () => updateParams({ search: '', page: '' });

  const updateSort = (key) => {
    const nextOrdre = effectiveSort === key ? (effectiveOrdre === 'asc' ? 'desc' : 'asc') : 'asc';
    updateParams({ sort: key, ordre: nextOrdre, page: '' });
  };
  const sortProps = (key) =>
    effectiveSort === key
      ? { sortDirection: effectiveOrdre, onSort: () => updateSort(key) }
      : { onSort: () => updateSort(key) };

  const openCreate = () => {
    setEditing(null);
    setDialogOpen(true);
  };
  const openEdit = (s) => {
    setEditing(s);
    setDialogOpen(true);
  };
  const goToMedecins = (s) => navigate(`/admin/medecins?specialite_id=${s.id}`);
  const rowKeyDown = (s) => (e) => {
    if (e.key === 'Enter' && e.target === e.currentTarget) {
      e.preventDefault();
      goToMedecins(s);
    }
  };

  const deleteMutation = useMutation({
    mutationFn: async (id) => api.delete(`/specialites/${id}`),
    onSuccess: () => {
      toast.success('Spécialité supprimée avec succès.');
      queryClient.invalidateQueries({ queryKey: ['specialites'] });
      queryClient.invalidateQueries({ queryKey: ['medecins'] });
      setToDelete(null);
    },
    onError: (error) => {
      toast.error(getApiErrorMessage(error, 'La suppression a échoué.'));
      queryClient.invalidateQueries({ queryKey: ['specialites'] });
      setToDelete(null);
    },
  });

  const actionsFor = (s) => {
    const doctorCount = (s.medecins ?? []).length;
    const inUse = doctorCount > 0;
    const reason = inUse
      ? `Utilisée par ${doctorCount} médecin${doctorCount > 1 ? 's' : ''} : réaffectez-${doctorCount > 1 ? 'les' : 'le'} d'abord`
      : undefined;
    return [
      { label: 'Voir les médecins', icon: Eye, onClick: () => goToMedecins(s) },
      { label: 'Modifier', icon: Pencil, onClick: () => openEdit(s) },
      inUse
        ? { label: 'Supprimer', icon: Trash2, danger: true, disabled: true, reason }
        : { label: 'Supprimer', icon: Trash2, danger: true, onClick: () => setToDelete(s) },
    ];
  };

  const colCount = 6;
  const countLabel = isPending
    ? '…'
    : filteredCount !== total
      ? `${filteredCount} sur ${total} spécialité${total > 1 ? 's' : ''}`
      : `${total} spécialité${total > 1 ? 's' : ''}`;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        title={
          <>
            Spécialités
            <span
              className="ml-3 align-middle font-sans text-sm font-medium tabular-nums text-inkmuted"
              role="status"
            >
              {countLabel}
            </span>
          </>
        }
        description="Spécialités médicales de la clinique et médecins associés."
        actions={
          <Button icon={Plus} onClick={openCreate}>
            Nouvelle spécialité
          </Button>
        }
      />

      <FilterBar showReset={hasFilters} onReset={resetFilters}>
        <FilterField
          label="Recherche"
          htmlFor="specialites-search"
          className="sm:col-span-2 lg:min-w-0 lg:flex-1"
        >
          <SearchInput
            id="specialites-search"
            value={search}
            onChange={(v) => updateParams({ search: v, page: '' })}
            placeholder="Nom ou description…"
          />
        </FilterField>
      </FilterBar>

      {!isPending && !isError ? <SpecialitesSansActifBanner specialites={sansActif} /> : null}

      <Card className="flex min-h-[320px] flex-1 flex-col overflow-hidden">
        {isError ? (
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto p-6">
            <EmptyState
              icon={TriangleAlert}
              title="Impossible de charger les spécialités"
              description="Une erreur est survenue. Vérifiez votre connexion, puis réessayez."
              action={
                <Button variant="secondary" onClick={() => refetch()}>
                  Réessayer
                </Button>
              }
            />
          </div>
        ) : !isPending && total === 0 ? (
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto p-6">
            <EmptyState
              illustrated
              title="Aucune spécialité"
              description="Créez votre première spécialité pour pouvoir y rattacher des médecins."
              action={
                <Button icon={Plus} onClick={openCreate}>
                  Nouvelle spécialité
                </Button>
              }
            />
          </div>
        ) : !isPending && filteredCount === 0 ? (
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto p-6">
            <EmptyState
              illustrated
              title="Aucune spécialité trouvée"
              description="Aucune spécialité ne correspond à votre recherche."
              action={
                <Button variant="secondary" icon={RotateCcw} onClick={resetFilters}>
                  Réinitialiser les filtres
                </Button>
              }
            />
          </div>
        ) : (
          <>
            {/* Desktop: flex-fill table card with sticky header and internal scroll */}
            <div className="hidden min-h-0 flex-1 flex-col min-[1080px]:flex">
              <Table
                className="!text-[0.8125rem]"
                wrapperClassName="min-h-0 flex-1 overflow-y-auto"
              >
                <TableHead>
                  <TableRow className="hover:bg-transparent">
                    <TableHeaderCell
                      className={cn(HEADER_CLASS, 'w-[24%] !pl-4 text-left')}
                      {...sortProps('nom')}
                    >
                      Spécialité
                    </TableHeaderCell>
                    <TableHeaderCell className={cn(HEADER_CLASS, 'w-[26%] text-left')}>
                      Description
                    </TableHeaderCell>
                    <TableHeaderCell
                      className={cn(HEADER_CLASS, 'w-[17%] text-left')}
                      {...sortProps('medecins')}
                    >
                      Médecins
                    </TableHeaderCell>
                    <TableHeaderCell className={cn(HEADER_CLASS, 'w-[11%]')} numeric>
                      Tarif (MAD)
                    </TableHeaderCell>
                    <TableHeaderCell
                      className={cn(HEADER_CLASS, '[&>button]:gap-0.5')}
                      numeric
                      {...sortProps('consultations')}
                    >
                      Consultations 30 j
                    </TableHeaderCell>
                    <TableHeaderCell
                      className={cn(HEADER_CLASS, 'w-12 !pr-4 text-right')}
                    >
                      Actions
                    </TableHeaderCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {isPending ? (
                    Array.from({ length: 6 }).map((_, i) => (
                      <TableRow key={i} className="hover:bg-transparent">
                        <TableCell colSpan={colCount} className="!px-2">
                          <Skeleton className="h-9 w-full" />
                        </TableCell>
                      </TableRow>
                    ))
                  ) : (
                    rows.map((s) => {
                      const tarif = formatTarifRange(s.tarif_min, s.tarif_max);
                      const hasTarif = tarif !== '—';
                      return (
                        <TableRow
                          key={s.id}
                          tabIndex={0}
                          role="link"
                          aria-label={`Voir les médecins de ${s.nom}`}
                          className="cursor-pointer"
                          onClick={() => goToMedecins(s)}
                          onKeyDown={rowKeyDown(s)}
                        >
                          <TableCell className="!pl-4 !pr-1.5 min-[1440px]:!pr-2">
                            <span className="flex items-center gap-2.5">
                              <SpecialiteIcon nom={s.nom} />
                              <span
                                className="min-w-0 truncate text-sm font-semibold text-ink"
                                title={s.nom}
                              >
                                {s.nom}
                              </span>
                            </span>
                          </TableCell>
                          <TableCell className="!px-1.5 min-[1440px]:!px-2">
                            {s.description ? (
                              <span
                                className="line-clamp-2 text-[0.8125rem] leading-5 text-inksecondary"
                                title={s.description}
                              >
                                {s.description}
                              </span>
                            ) : (
                              <span className="text-inkmuted">—</span>
                            )}
                          </TableCell>
                          <TableCell className="!px-1.5 min-[1440px]:!px-2">
                            <MedecinsStack specialite={s} />
                          </TableCell>
                          <TableCell
                            numeric
                            className={cn(
                              'whitespace-nowrap !px-1.5 tabular-nums min-[1440px]:!px-2',
                              hasTarif ? 'text-ink' : 'text-inkmuted'
                            )}
                          >
                            {tarif}
                          </TableCell>
                          <TableCell numeric className="!px-1.5 min-[1440px]:!px-2">
                            <ConsultationsCell
                              value={s.consultations_30j}
                              max={maxConsultations}
                            />
                          </TableCell>
                          <TableCell
                            className="!pl-1.5 !pr-4 min-[1440px]:!pl-2"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <ActionsMenu
                              label={`Actions pour ${s.nom}`}
                              items={actionsFor(s)}
                            />
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>

            {/* Mobile / tablet: stacked cards */}
            <div className="nice-scroll min-h-0 flex-1 overflow-y-auto min-[1080px]:hidden">
              {isPending ? (
                <div className="space-y-3 p-4">
                  <Skeleton className="h-24 w-full" />
                  <Skeleton className="h-24 w-full" />
                  <Skeleton className="h-24 w-full" />
                </div>
              ) : (
                <div className="divide-y divide-line">
                  {rows.map((s) => (
                    <div
                      key={s.id}
                      tabIndex={0}
                      role="link"
                      aria-label={`Voir les médecins de ${s.nom}`}
                      className="flex cursor-pointer items-start gap-3 px-4 py-3.5 transition-colors duration-150 ease-out hover:bg-surfacemuted/70"
                      onClick={() => goToMedecins(s)}
                      onKeyDown={rowKeyDown(s)}
                    >
                      <SpecialiteIcon nom={s.nom} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p
                              className="truncate text-sm font-semibold text-ink"
                              title={s.nom}
                            >
                              {s.nom}
                            </p>
                            <p
                              className="mt-0.5 line-clamp-2 text-xs leading-4 text-inkmuted"
                              title={s.description || undefined}
                            >
                              {s.description || '—'}
                            </p>
                          </div>
                          <div
                            className="-mr-2 -mt-1.5 shrink-0"
                            onClick={(e) => e.stopPropagation()}
                            onKeyDown={(e) => e.stopPropagation()}
                          >
                            <ActionsMenu
                              label={`Actions pour ${s.nom}`}
                              items={actionsFor(s)}
                            />
                          </div>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-inksecondary">
                          <MedecinsStack specialite={s} />
                          <span className="whitespace-nowrap">
                            <span className="text-inkmuted">Tarif (MAD) : </span>
                            <span className="font-medium tabular-nums text-ink">
                              {formatTarifRange(s.tarif_min, s.tarif_max)}
                            </span>
                          </span>
                          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                            <span className="text-inkmuted">Consultations 30 j :</span>
                            <ConsultationsCell
                              value={s.consultations_30j}
                              max={maxConsultations}
                            />
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3">
          <span className="text-sm tabular-nums text-inkmuted">
            {isPending
              ? '…'
              : filteredCount > 0
                ? `${startIndex + 1}–${Math.min(startIndex + limit, filteredCount)} sur ${filteredCount}`
                : '0 spécialité'}
          </span>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <label htmlFor="specialites-page-size" className="text-xs text-inkmuted">
                Par page
              </label>
              <div className="w-20">
                <Select
                  id="specialites-page-size"
                  aria-label="Spécialités par page"
                  value={limit}
                  onChange={(e) =>
                    updateParams({
                      limit: e.target.value === '20' ? '' : e.target.value,
                      page: '',
                    })
                  }
                >
                  {PAGE_SIZES.map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
            <Pagination
              page={safePage}
              totalPages={totalPages}
              onChange={(p) => updateParams({ page: p === 1 ? '' : p })}
            />
          </div>
        </div>
      </Card>

      <SpecialiteDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        specialite={editing}
      />

      <ConfirmDialog
        open={Boolean(toDelete)}
        onClose={() => {
          if (!deleteMutation.isPending) setToDelete(null);
        }}
        title="Supprimer cette spécialité ?"
        description={
          toDelete
            ? `La spécialité « ${toDelete.nom} » sera définitivement supprimée. Cette action est irréversible.`
            : ''
        }
        confirmLabel="Supprimer"
        danger
        loading={deleteMutation.isPending}
        onConfirm={() => {
          if (!toDelete || deleteMutation.isPending) return;
          deleteMutation.mutate(toDelete.id);
        }}
      />
    </div>
  );
}
