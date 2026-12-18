import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale/fr';
import {
  ArrowUpRight, Check, Copy, Eye, EyeOff, KeyRound, Pencil, Plus, Power, RotateCcw, TriangleAlert,
} from 'lucide-react';
import { toast } from 'sonner';
import api, { getApiErrorMessage } from '../../api/axios';
import { cn } from '../../lib/utils';
import { useAuth } from '../../context/AuthContext';
import { formatDateShortFr, formatDateTimeFr, formatPhone } from '../../lib/format';
import { roleLabel } from '../../lib/roles';
import { generateTemporaryPassword } from '../../lib/password';
import { createUserSchema, updateUserSchema, resetPasswordSchema } from '../../validators/admin.validator';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Drawer } from '../../components/ui/Drawer';
import { Modal, ConfirmDialog } from '../../components/ui/Modal';
import { FormField, Input, Select, Checkbox } from '../../components/ui/Form';
import { Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from '../../components/ui/Table';
import { Pagination } from '../../components/ui/Pagination';
import { SearchInput } from '../../components/ui/SearchInput';
import { Skeleton, EmptyState } from '../../components/ui/Feedback';
import { ActionsMenu } from '../../components/ui/ActionsMenu';
import { Tabs } from '../../components/ui/Tabs';
import { FilterBar, FilterField } from '../../components/ui/FilterBar';

const PAGE_SIZES = [20, 50, 100];
const GROUPES = ['equipe', 'patients', 'tous'];
const ROLES_EQUIPE = ['admin', 'secretaire', 'medecin'];
const SORT_KEYS = ['nom', 'role', 'cree_le', 'derniere_connexion'];
const ORDRES = ['asc', 'desc'];

const ROLE_BADGE_VARIANT = {
  admin: 'teal',
  medecin: 'sky',
  secretaire: 'amber',
  patient: 'slate',
};

const SELF_DEACTIVATE_REASON = 'Vous ne pouvez pas désactiver votre propre compte.';

function relativeFr(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const diffMs = Date.now() - date.getTime();
  if (diffMs < 60000) return "à l’instant";
  const mins = Math.floor(diffMs / 60000);
  if (mins < 60) return `il y a ${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `il y a ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `il y a ${days} jour${days > 1 ? 's' : ''}`;
  const months = Math.floor(days / 30);
  if (months < 12) return `il y a ${months} mois`;
  const years = Math.floor(months / 12);
  return `il y a ${years} an${years > 1 ? 's' : ''}`;
}

function exactDateTimeFr(value) {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return '—';
  return format(date, 'EEEE d MMMM yyyy · HH:mm:ss', { locale: fr });
}

function LastLoginCell({ value }) {
  if (!value) {
    return <span className="whitespace-nowrap italic text-inkmuted">Jamais connecté</span>;
  }
  return (
    <span className="whitespace-nowrap tabular-nums text-inksecondary" title={exactDateTimeFr(value)}>
      {relativeFr(value)}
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

function PasswordInputWithGenerate({ id, register, hasError, onGenerate }) {
  const [show, setShow] = useState(false);
  return (
    <div className="flex gap-2">
      <div className="relative flex-1">
        <Input
          id={id}
          type={show ? 'text' : 'password'}
          autoComplete="new-password"
          className="pr-10"
          hasError={hasError}
          {...register}
        />
        <button
          type="button"
          onClick={() => setShow((v) => !v)}
          aria-label={show ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
          aria-pressed={show}
          className="absolute right-1 top-1/2 -translate-y-1/2 rounded-control p-2 text-inkmuted transition-colors duration-150 ease-out hover:text-ink"
        >
          {show ? <EyeOff className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" /> : <Eye className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />}
        </button>
      </div>
      <Button type="button" variant="secondary" onClick={onGenerate}>
        Générer
      </Button>
    </div>
  );
}

function UserFormDrawer({ open, onClose, userToEdit }) {
  const queryClient = useQueryClient();
  const isEdit = Boolean(userToEdit);
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(isEdit ? updateUserSchema : createUserSchema),
    mode: 'onBlur',
  });

  useEffect(() => {
    if (!open) return;
    if (isEdit) {
      reset({
        nom: userToEdit.nom ?? '',
        prenom: userToEdit.prenom ?? '',
        telephone: userToEdit.telephone ?? '',
        role: userToEdit.role,
        actif: Boolean(userToEdit.actif),
      });
    } else {
      reset({ nom: '', prenom: '', email: '', password: '', role: 'secretaire', telephone: '' });
    }
  }, [open, isEdit, userToEdit, reset]);

  const mutation = useMutation({
    mutationFn: async (values) => {
      if (isEdit) {
        const payload = { nom: values.nom, prenom: values.prenom, role: values.role, actif: values.actif };
        if (values.telephone) payload.telephone = values.telephone;
        return (await api.put(`/admin/users/${userToEdit.id}`, payload)).data.data.user;
      }
      const payload = { ...values };
      if (!payload.telephone) delete payload.telephone;
      return (await api.post('/admin/users', payload)).data.data.user;
    },
    onSuccess: () => {
      toast.success(isEdit ? 'Utilisateur mis à jour avec succès.' : 'Utilisateur créé avec succès.');
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      onClose?.();
    },
    onError: (error) => {
      const message = getApiErrorMessage(error, "L'enregistrement a échoué.");
      if (error?.response?.status === 409) {
        setError('email', { type: 'manual', message });
      } else if (error?.response?.status === 400 && /rôle/i.test(message)) {
        setError('role', { type: 'manual', message });
      } else {
        toast.error(message);
      }
    },
  });

  return (
    <Drawer open={open} onClose={onClose} title={isEdit ? 'Modifier l’utilisateur' : 'Nouvel utilisateur'}>
      <form onSubmit={handleSubmit((v) => mutation.mutate(v))} noValidate>
        {!isEdit ? (
          <p className="mb-4 rounded-control border border-line bg-surfacemuted px-3.5 py-2.5 text-sm leading-5 text-inksecondary" role="note">
            Les médecins se créent depuis la page Médecins ; les patients s'inscrivent eux-mêmes ou sont créés par la secrétaire.
          </p>
        ) : null}
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Nom" htmlFor="user-nom" error={errors.nom?.message} required>
              <Input id="user-nom" hasError={Boolean(errors.nom)} {...register('nom')} />
            </FormField>
            <FormField label="Prénom" htmlFor="user-prenom" error={errors.prenom?.message} required>
              <Input id="user-prenom" hasError={Boolean(errors.prenom)} {...register('prenom')} />
            </FormField>
          </div>
          {!isEdit ? (
            <FormField label="Adresse e-mail" htmlFor="user-email" error={errors.email?.message} required>
              <Input id="user-email" type="email" hasError={Boolean(errors.email)} {...register('email')} />
            </FormField>
          ) : (
            <FormField label="Adresse e-mail" htmlFor="user-email">
              <Input id="user-email" value={userToEdit.email} disabled readOnly />
            </FormField>
          )}
          {!isEdit ? (
            <FormField label="Mot de passe temporaire" htmlFor="user-password" error={errors.password?.message} required description="Communiquez-le à l'utilisateur lors de sa première connexion.">
              <PasswordInputWithGenerate
                id="user-password"
                register={register('password')}
                hasError={Boolean(errors.password)}
                onGenerate={() => setValue('password', generateTemporaryPassword(12), { shouldDirty: true, shouldValidate: true })}
              />
            </FormField>
          ) : null}
          <FormField label="Téléphone" htmlFor="user-telephone" error={errors.telephone?.message}>
            <Input id="user-telephone" type="tel" {...register('telephone')} />
          </FormField>
          <FormField label="Rôle" htmlFor="user-role" error={errors.role?.message} required description={isEdit ? "Le rôle d'un médecin ou d'un patient ne peut pas être modifié ici." : undefined}>
            <Select id="user-role" hasError={Boolean(errors.role)} {...register('role')}>
              {isEdit ? (
                <>
                  <option value="admin">Administrateur</option>
                  <option value="secretaire">Secrétaire</option>
                  <option value="medecin">Médecin</option>
                  <option value="patient">Patient</option>
                </>
              ) : (
                <>
                  <option value="secretaire">Secrétaire</option>
                  <option value="admin">Administrateur</option>
                </>
              )}
            </Select>
          </FormField>
          {isEdit ? (
            <Checkbox label="Compte actif" {...register('actif')} />
          ) : null}
        </div>
        <div className="mt-6 flex gap-2 border-t border-line pt-4">
          <Button variant="secondary" className="flex-1" type="button" onClick={onClose} disabled={isSubmitting}>
            Annuler
          </Button>
          <Button type="submit" className="flex-1" loading={isSubmitting || mutation.isPending}>
            {isEdit ? 'Enregistrer' : 'Créer l’utilisateur'}
          </Button>
        </div>
      </form>
    </Drawer>
  );
}

function ResetPasswordDialog({ userToReset, onClose }) {
  const queryClient = useQueryClient();
  const [generated, setGenerated] = useState(null);
  const [copied, setCopied] = useState(false);
  const mutation = useMutation({
    mutationFn: async (password) =>
      (await api.patch(`/admin/users/${userToReset.id}/password`, { password })).data.data,
    onSuccess: (_data, password) => {
      setGenerated(password);
      toast.success('Mot de passe réinitialisé avec succès.');
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
    onError: (error) => toast.error(getApiErrorMessage(error, 'La réinitialisation a échoué.')),
  });

  const handleConfirm = () => {
    mutation.mutate(generateTemporaryPassword(12));
  };

  const copyGenerated = async () => {
    try {
      await navigator.clipboard.writeText(generated);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Copie impossible automatiquement.');
    }
  };

  return (
    <Modal
      open={Boolean(userToReset)}
      onClose={() => { onClose?.(); setGenerated(null); setCopied(false); }}
      title="Réinitialiser le mot de passe"
      description={
        userToReset
          ? `Un nouveau mot de passe temporaire sera généré pour ${userToReset.prenom} ${userToReset.nom} (${userToReset.email}).`
          : undefined
      }
      footer={
        generated ? (
          <Button onClick={() => { onClose?.(); setGenerated(null); }}>Terminer</Button>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose} disabled={mutation.isPending}>Annuler</Button>
            <Button icon={KeyRound} onClick={handleConfirm} loading={mutation.isPending}>
              Générer et réinitialiser
            </Button>
          </>
        )
      }
    >
      {generated ? (
        <div>
          <p className="mb-2 text-sm text-inksecondary">
            Mot de passe temporaire — **à communiquer immédiatement** à l'utilisateur (affiché une seule fois) :
          </p>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-control border border-line bg-surfacemuted px-3.5 py-2.5 font-mono text-sm font-semibold tabular-nums text-ink">
              {generated}
            </code>
            <Button variant="secondary" icon={copied ? Check : Copy} onClick={copyGenerated} aria-label="Copier le mot de passe">
              {copied ? 'Copié' : 'Copier'}
            </Button>
          </div>
        </div>
      ) : (
        <p className="text-sm leading-[22px] text-inksecondary">
          L'ancien mot de passe cessera de fonctionner dès la confirmation. Pensez à le transmettre en toute sécurité à l'utilisateur.
        </p>
      )}
    </Modal>
  );
}

function StatutBadge({ actif }) {
  return actif
    ? <Badge variant="green">Actif</Badge>
    : <Badge variant="amber">Désactivé</Badge>;
}

function CopyIconButton({ label, value, successMessage }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={!value}
      onClick={() => copyToClipboard(value, successMessage)}
      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-control text-inksecondary transition-colors duration-150 ease-out hover:bg-surfacemuted hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
    >
      <Copy className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
    </button>
  );
}

function UserDetailDrawer({
  open, onClose, user, isLoading, isError, isSelf, onEdit, onResetPassword, onToggleActif,
}) {
  const ficheLien = user?.medecin_id
    ? { to: `/admin/medecins/${user.medecin_id}`, label: 'Voir la fiche médecin' }
    : user?.patient_id
      ? { to: `/patients/${user.patient_id}`, label: 'Voir le dossier patient' }
      : null;

  const fieldLabelClass = 'text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted';

  return (
    <Drawer open={open} onClose={onClose} title="Détail de l’utilisateur">
      {isLoading && !user ? (
        <div className="space-y-3" aria-label="Chargement du détail">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
        </div>
      ) : isError && !user ? (
        <p className="text-sm leading-[22px] text-inksecondary">
          Impossible de charger le détail de cet utilisateur. Il a peut-être été supprimé des résultats actuels.
        </p>
      ) : user ? (
        <div>
          <div className="flex items-center gap-3">
            <Avatar name={`${user.prenom ?? ''} ${user.nom ?? ''}`} size="lg" />
            <div className="min-w-0 leading-tight">
              <p className="truncate text-base font-medium text-ink">
                {user.prenom} {user.nom}
                {isSelf ? <span className="ml-1.5 text-xs font-normal text-inkmuted">(vous)</span> : null}
              </p>
              <p className="mt-1.5 flex flex-wrap gap-1.5">
                <Badge variant={ROLE_BADGE_VARIANT[user.role] ?? 'slate'}>{roleLabel(user.role)}</Badge>
                <StatutBadge actif={user.actif} />
              </p>
            </div>
          </div>

          <dl className="mt-6 space-y-4">
            <div>
              <dt className={fieldLabelClass}>Adresse e-mail</dt>
              <dd className="mt-1 flex items-center justify-between gap-2">
                <span className="min-w-0 truncate text-sm tabular-nums text-ink" title={user.email}>{user.email}</span>
                <CopyIconButton
                  label="Copier l’e-mail"
                  value={user.email}
                  successMessage="Adresse e-mail copiée."
                />
              </dd>
            </div>
            <div>
              <dt className={fieldLabelClass}>Téléphone</dt>
              <dd className="mt-1 flex items-center justify-between gap-2">
                <span className="min-w-0 truncate text-sm tabular-nums text-ink">
                  {user.telephone ? formatPhone(user.telephone) : '—'}
                </span>
                <CopyIconButton
                  label="Copier le téléphone"
                  value={user.telephone ? formatPhone(user.telephone) : ''}
                  successMessage="Numéro de téléphone copié."
                />
              </dd>
            </div>
            <div>
              <dt className={fieldLabelClass}>Créé le</dt>
              <dd className="mt-1 text-sm tabular-nums text-ink">{formatDateTimeFr(user.created_at)}</dd>
            </div>
            <div>
              <dt className={fieldLabelClass}>Dernière connexion</dt>
              <dd className="mt-1 text-sm">
                {user.last_login_at ? (
                  <>
                    <span className="tabular-nums text-ink" title={exactDateTimeFr(user.last_login_at)}>
                      {relativeFr(user.last_login_at)}
                    </span>
                    <span className="block text-xs tabular-nums text-inkmuted">{formatDateTimeFr(user.last_login_at)}</span>
                  </>
                ) : (
                  <span className="italic text-inkmuted">Jamais connecté</span>
                )}
              </dd>
            </div>
            {ficheLien ? (
              <div>
                <dt className={fieldLabelClass}>Fiche liée</dt>
                <dd className="mt-1">
                  <Link
                    to={ficheLien.to}
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-primary transition-colors duration-150 ease-out hover:text-primary-hover dark:text-teal-300 dark:hover:text-teal-300"
                  >
                    {ficheLien.label}
                    <ArrowUpRight className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  </Link>
                </dd>
              </div>
            ) : null}
          </dl>

          <div className="mt-6 space-y-2 border-t border-line pt-4">
            <Button variant="secondary" icon={Pencil} className="w-full" onClick={() => onEdit(user)}>
              Modifier
            </Button>
            <Button variant="secondary" icon={KeyRound} className="w-full" onClick={() => onResetPassword(user)}>
              Réinitialiser le mot de passe
            </Button>
            {user.actif && isSelf ? (
              <div className="flex items-center gap-3">
                <Button variant="danger" icon={Power} disabled className="shrink-0">
                  Désactiver
                </Button>
                <p className="text-xs leading-4 text-inkmuted">{SELF_DEACTIVATE_REASON}</p>
              </div>
            ) : user.actif ? (
              <Button variant="danger" icon={Power} className="w-full" onClick={() => onToggleActif(user)}>
                Désactiver
              </Button>
            ) : (
              <Button icon={Power} className="w-full" onClick={() => onToggleActif(user)}>
                Réactiver
              </Button>
            )}
          </div>
        </div>
      ) : null}
    </Drawer>
  );
}

function CountChip({ value, active }) {
  return (
    <span
      className={cn(
        'ml-2 inline-flex min-w-6 items-center justify-center rounded-full px-1.5 py-0.5 text-xs font-semibold tabular-nums',
        active
          ? 'bg-primary-soft text-primary-hover dark:bg-primary-softdark dark:text-primary-ring'
          : 'bg-surfacemuted text-inksecondary'
      )}
    >
      {value ?? '…'}
    </span>
  );
}

export function UtilisateursPage() {
  const { user: currentUser } = useAuth();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [formOpen, setFormOpen] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [resetUser, setResetUser] = useState(null);
  const [toToggleActif, setToToggleActif] = useState(null);

  const rawPage = Number(searchParams.get('page'));
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
  const rawLimit = Number(searchParams.get('limit'));
  const limit = PAGE_SIZES.includes(rawLimit) ? rawLimit : 20;
  const search = searchParams.get('search') ?? '';
  const rawGroupe = searchParams.get('groupe') ?? '';
  const groupe = GROUPES.includes(rawGroupe) ? rawGroupe : 'equipe';
  const role = searchParams.get('role') ?? '';
  const rawActif = searchParams.get('actif') ?? '';
  const actif = rawActif === 'true' || rawActif === 'false' ? rawActif : '';
  const rawConnexion = searchParams.get('connexion') ?? '';
  const connexion = rawConnexion === 'jamais' || rawConnexion === 'plus_30j' ? rawConnexion : '';
  const rawSort = searchParams.get('sort') ?? '';
  const sort = SORT_KEYS.includes(rawSort) ? rawSort : '';
  const rawOrdre = searchParams.get('ordre') ?? '';
  const ordre = ORDRES.includes(rawOrdre) ? rawOrdre : 'asc';
  const rawUser = searchParams.get('user') ?? '';
  const selectedUserId = /^\d+$/.test(rawUser) ? Number(rawUser) : null;

  const updateParams = (updates) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(updates)) {
      if (value === '' || value === null || value === undefined) next.delete(key);
      else next.set(key, String(value));
    }
    setSearchParams(next, { replace: true });
  };

  const compteursQ = useQuery({
    queryKey: ['admin', 'users', 'compteurs'],
    queryFn: async () => (await api.get('/admin/users/compteurs')).data.data,
  });
  const compteurs = compteursQ.data ?? null;
  const equipeJamais = compteurs ? Number(compteurs.equipe_jamais_connectes ?? 0) : 0;

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['admin', 'users', page, limit, search, groupe, role, actif, connexion, sort, ordre],
    queryFn: async () =>
      (await api.get('/admin/users', {
        params: {
          page, limit, groupe,
          ...(search ? { search } : {}),
          ...(groupe === 'equipe' && role ? { role } : {}),
          ...(actif ? { actif } : {}),
          ...(connexion ? { connexion } : {}),
          ...(sort ? { sort, ordre } : {}),
        },
      })).data.data,
  });

  const detailQ = useQuery({
    queryKey: ['admin', 'users', 'detail', selectedUserId],
    queryFn: async () => (await api.get(`/admin/users/${selectedUserId}`)).data.data.user,
    enabled: selectedUserId !== null,
  });

  const actifMutation = useMutation({
    mutationFn: async ({ id, actif: next }) => (await api.patch(`/admin/users/${id}/actif`, { actif: next })).data.data.user,
    onSuccess: (_data, variables) => {
      toast.success(variables.actif ? 'Utilisateur activé avec succès.' : 'Utilisateur désactivé avec succès.');
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
    onError: (error) => toast.error(getApiErrorMessage(error, 'La modification du statut a échoué.')),
  });

  const rows = data?.users ?? [];
  const total = data?.total ?? 0;
  const totalPages = data?.totalPages ?? 1;
  const hasFilters = Boolean(search || role || actif || connexion);
  const colCount = 6;

  const detailUser = detailQ.data ?? rows.find((u) => u.id === selectedUserId) ?? null;

  const resetFilters = () => updateParams({ search: '', role: '', actif: '', connexion: '', page: '' });

  const updateSort = (keyName) => {
    const nextOrdre = sort === keyName ? (ordre === 'asc' ? 'desc' : 'asc') : 'asc';
    updateParams({ sort: keyName, ordre: nextOrdre, page: '' });
  };
  const sortProps = (keyName) =>
    sort === keyName
      ? { sortDirection: ordre, onSort: () => updateSort(keyName) }
      : { onSort: () => updateSort(keyName) };

  const openCreate = () => { setEditingUser(null); setFormOpen(true); };
  const openEdit = (u) => { setEditingUser(u); setFormOpen(true); };
  const openDetail = (u) => updateParams({ user: u.id });
  const closeDetail = () => updateParams({ user: '' });

  const actionsFor = (u) => {
    const isSelf = currentUser && u.id === currentUser.id;
    return [
      { label: 'Voir le détail', icon: Eye, onClick: () => openDetail(u) },
      { label: 'Modifier', icon: Pencil, onClick: () => openEdit(u) },
      { label: 'Réinitialiser le mot de passe', icon: KeyRound, onClick: () => setResetUser(u) },
      u.actif && isSelf
        ? {
            label: 'Désactiver',
            icon: Power,
            danger: true,
            disabled: true,
            reason: SELF_DEACTIVATE_REASON,
            onClick: () => {},
          }
        : u.actif
          ? { label: 'Désactiver', icon: Power, danger: true, onClick: () => setToToggleActif(u) }
          : { label: 'Réactiver', icon: Power, onClick: () => setToToggleActif(u) },
    ];
  };

  const rowKeyDown = (u) => (e) => {
    if (e.key === 'Enter' && e.target === e.currentTarget) {
      e.preventDefault();
      openDetail(u);
    }
  };

  const tabs = [
    {
      id: 'equipe',
      label: (
        <>
          Équipe
          <CountChip value={compteurs ? Number(compteurs.equipe ?? 0) : null} active={groupe === 'equipe'} />
        </>
      ),
    },
    {
      id: 'patients',
      label: (
        <>
          Patients
          <CountChip value={compteurs ? Number(compteurs.patients ?? 0) : null} active={groupe === 'patients'} />
        </>
      ),
    },
    {
      id: 'tous',
      label: (
        <>
          Tous
          <CountChip value={compteurs ? Number(compteurs.total ?? 0) : null} active={groupe === 'tous'} />
        </>
      ),
    },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        title={
          <>
            Utilisateurs
            <span className="ml-3 align-middle font-sans text-sm font-medium tabular-nums text-inkmuted" role="status">
              {isPending ? '…' : `${total} utilisateur${total > 1 ? 's' : ''}`}
            </span>
          </>
        }
        description="Comptes de connexion, rôles et activation des accès."
        actions={<Button icon={Plus} onClick={openCreate}>Nouvel utilisateur</Button>}
      />

      <div className="mb-4">
        <Tabs
          tabs={tabs}
          value={groupe}
          onChange={(id) => updateParams({ groupe: id, role: '', page: '' })}
        />
      </div>

      <FilterBar showReset={hasFilters} onReset={resetFilters}>
        <FilterField
          label="Recherche"
          htmlFor="utilisateurs-search"
          className="sm:col-span-2 lg:col-span-1 lg:min-w-0 lg:basis-0 lg:grow-[4]"
        >
          <SearchInput
            id="utilisateurs-search"
            value={search}
            onChange={(v) => updateParams({ search: v, page: '' })}
            placeholder="Nom, prénom ou e-mail…"
            label="Rechercher un utilisateur"
          />
        </FilterField>
        {groupe === 'equipe' ? (
          <FilterField label="Rôle" htmlFor="utilisateurs-role" className="lg:min-w-0 lg:basis-0 lg:grow-[2]">
            <Select
              id="utilisateurs-role"
              value={ROLES_EQUIPE.includes(role) ? role : ''}
              onChange={(e) => updateParams({ role: e.target.value, page: '' })}
            >
              <option value="">Tous les rôles</option>
              <option value="admin">Administrateur</option>
              <option value="secretaire">Secrétaire</option>
              <option value="medecin">Médecin</option>
            </Select>
          </FilterField>
        ) : null}
        <FilterField label="Statut" htmlFor="utilisateurs-statut" className="lg:min-w-0 lg:basis-0 lg:grow-[2]">
          <Select
            id="utilisateurs-statut"
            value={actif}
            onChange={(e) => updateParams({ actif: e.target.value, page: '' })}
          >
            <option value="">Tous</option>
            <option value="true">Actif</option>
            <option value="false">Désactivé</option>
          </Select>
        </FilterField>
        <FilterField label="Dernière connexion" htmlFor="utilisateurs-connexion" className="lg:min-w-0 lg:basis-0 lg:grow-[3]">
          <Select
            id="utilisateurs-connexion"
            value={connexion}
            onChange={(e) => updateParams({ connexion: e.target.value, page: '' })}
          >
            <option value="">Tous</option>
            <option value="jamais">Jamais connecté</option>
            <option value="plus_30j">Plus de 30 jours</option>
          </Select>
        </FilterField>
      </FilterBar>

      {equipeJamais > 0 ? (
        <div
          className="mb-4 flex flex-wrap items-center gap-3 rounded-control border border-line bg-warning-soft px-4 py-3 dark:bg-warning-softdark"
          role="status"
        >
          <TriangleAlert className="h-4 w-4 shrink-0 text-warning dark:text-warning-dark" aria-hidden="true" />
          <p className="min-w-[200px] flex-1 text-sm text-warning dark:text-warning-dark">
            {equipeJamais === 1
              ? '1 compte de l’équipe ne s’est jamais connecté'
              : `${equipeJamais} comptes de l’équipe ne se sont jamais connectés`}
          </p>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => updateParams({ groupe: 'equipe', role: '', connexion: 'jamais', page: '' })}
          >
            Voir ces comptes
          </Button>
        </div>
      ) : null}

      <Card className="flex min-h-[320px] flex-1 flex-col overflow-hidden">
        {isError ? (
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto p-6">
            <EmptyState
              icon={TriangleAlert}
              title="Impossible de charger les utilisateurs"
              description="Une erreur est survenue. Vérifiez votre connexion, puis réessayez."
              action={<Button variant="secondary" onClick={() => refetch()}>Réessayer</Button>}
            />
          </div>
        ) : !isPending && rows.length === 0 ? (
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto p-6">
            {hasFilters ? (
              <EmptyState
                illustrated
                title="Aucun utilisateur trouvé"
                description="Aucun utilisateur ne correspond à ces critères."
                action={
                  <Button variant="secondary" icon={RotateCcw} onClick={resetFilters}>
                    Réinitialiser les filtres
                  </Button>
                }
              />
            ) : (
              <EmptyState
                illustrated
                title="Aucun utilisateur trouvé"
                description="Aucun utilisateur ne correspond à ces critères."
                action={<Button icon={Plus} onClick={openCreate}>Nouvel utilisateur</Button>}
              />
            )}
          </div>
        ) : (
          <>
            <div className="hidden min-h-0 flex-1 flex-col min-[1080px]:flex">
              <Table wrapperClassName="min-h-0 flex-1 overflow-y-auto">
                <TableHead>
                  <TableRow className="hover:bg-transparent">
                    <TableHeaderCell {...sortProps('nom')}>Utilisateur</TableHeaderCell>
                    <TableHeaderCell {...sortProps('role')}>Rôle</TableHeaderCell>
                    <TableHeaderCell>Statut</TableHeaderCell>
                    <TableHeaderCell {...sortProps('derniere_connexion')}>Dernière connexion</TableHeaderCell>
                    <TableHeaderCell {...sortProps('cree_le')}>Créé le</TableHeaderCell>
                    <TableHeaderCell className="w-16 text-right">Actions</TableHeaderCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {isPending ? (
                    Array.from({ length: 6 }).map((_, i) => (
                      <TableRow key={i} className="hover:bg-transparent">
                        <TableCell colSpan={colCount}><Skeleton className="h-9 w-full" /></TableCell>
                      </TableRow>
                    ))
                  ) : rows.map((u) => {
                    const isSelf = currentUser && u.id === currentUser.id;
                    const fullName = `${u.prenom ?? ''} ${u.nom ?? ''}`.trim();
                    return (
                      <TableRow
                        key={u.id}
                        tabIndex={0}
                        role="link"
                        aria-label={`Voir le détail de ${fullName}`}
                        className={cn('cursor-pointer', !u.actif && 'opacity-60')}
                        onClick={() => openDetail(u)}
                        onKeyDown={rowKeyDown(u)}
                      >
                        <TableCell className="whitespace-nowrap">
                          <span className="inline-flex items-center gap-2.5">
                            <Avatar name={fullName} />
                            <span className="min-w-0 leading-tight">
                              <span className="block max-w-[16rem] truncate text-sm font-medium text-ink" title={fullName}>
                                {fullName}
                                {isSelf ? <span className="ml-1.5 text-xs font-normal text-inkmuted">(vous)</span> : null}
                              </span>
                              <span className="block max-w-[16rem] truncate text-xs tabular-nums text-inkmuted" title={u.email}>{u.email}</span>
                            </span>
                          </span>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <Badge variant={ROLE_BADGE_VARIANT[u.role] ?? 'slate'}>{roleLabel(u.role)}</Badge>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <StatutBadge actif={u.actif} />
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <LastLoginCell value={u.last_login_at} />
                        </TableCell>
                        <TableCell className="whitespace-nowrap tabular-nums text-inksecondary">
                          {formatDateShortFr(u.created_at)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right" onClick={(e) => e.stopPropagation()}>
                          <ActionsMenu label={`Actions pour ${fullName}`} items={actionsFor(u)} />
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
                  {rows.map((u) => {
                    const isSelf = currentUser && u.id === currentUser.id;
                    const fullName = `${u.prenom ?? ''} ${u.nom ?? ''}`.trim();
                    return (
                      <div
                        key={u.id}
                        tabIndex={0}
                        role="link"
                        aria-label={`Voir le détail de ${fullName}`}
                        className={cn(
                          'flex cursor-pointer items-start gap-3 px-4 py-3.5 transition-colors duration-150 ease-out hover:bg-surfacemuted/70',
                          !u.actif && 'opacity-60'
                        )}
                        onClick={() => openDetail(u)}
                        onKeyDown={rowKeyDown(u)}
                      >
                        <Avatar name={fullName} />
                        <div className="min-w-0 flex-1 leading-tight">
                          <p className="truncate text-sm font-medium text-ink">
                            {fullName}
                            {isSelf ? <span className="ml-1.5 text-xs font-normal text-inkmuted">(vous)</span> : null}
                          </p>
                          <p className="mt-0.5 truncate text-xs tabular-nums text-inkmuted">{u.email}</p>
                          <p className="mt-1.5 flex flex-wrap gap-1.5">
                            <Badge variant={ROLE_BADGE_VARIANT[u.role] ?? 'slate'}>{roleLabel(u.role)}</Badge>
                            <StatutBadge actif={u.actif} />
                          </p>
                          <p className="mt-1.5 whitespace-nowrap text-xs">
                            <span className="text-inkmuted">Dernière connexion : </span>
                            <LastLoginCell value={u.last_login_at} />
                          </p>
                          <p className="mt-0.5 whitespace-nowrap text-xs tabular-nums text-inkmuted">
                            Créé le {formatDateShortFr(u.created_at)}
                          </p>
                        </div>
                        <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
                          <ActionsMenu label={`Actions pour ${fullName}`} items={actionsFor(u)} />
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
                : '0 utilisateur'}
          </span>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <label htmlFor="utilisateurs-page-size" className="text-xs text-inkmuted">
                Par page
              </label>
              <div className="w-20">
                <Select
                  id="utilisateurs-page-size"
                  aria-label="Utilisateurs par page"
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

      <UserDetailDrawer
        open={selectedUserId !== null}
        onClose={closeDetail}
        user={detailUser}
        isLoading={detailQ.isPending}
        isError={detailQ.isError}
        isSelf={Boolean(detailUser && currentUser && detailUser.id === currentUser.id)}
        onEdit={openEdit}
        onResetPassword={(u) => setResetUser(u)}
        onToggleActif={(u) => setToToggleActif(u)}
      />
      <UserFormDrawer open={formOpen} onClose={() => setFormOpen(false)} userToEdit={editingUser} />
      <ResetPasswordDialog userToReset={resetUser} onClose={() => setResetUser(null)} />

      <ConfirmDialog
        open={Boolean(toToggleActif)}
        onClose={() => setToToggleActif(null)}
        title={toToggleActif?.actif ? 'Désactiver cet utilisateur ?' : 'Réactiver cet utilisateur ?'}
        description={
          toToggleActif
            ? toToggleActif.actif
              ? `${toToggleActif.prenom} ${toToggleActif.nom} ne pourra plus se connecter à Shifa.`
              : `${toToggleActif.prenom} ${toToggleActif.nom} pourra de nouveau se connecter à Shifa.`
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
