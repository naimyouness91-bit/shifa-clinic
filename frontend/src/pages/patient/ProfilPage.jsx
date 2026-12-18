import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, EyeOff, KeyRound, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import api, { getApiErrorMessage } from '../../api/axios';
import { useAuth } from '../../context/AuthContext';
import { formatDateFr } from '../../lib/format';
import { formatDisplayName } from '../../lib/roles';
import { updateMyPatientProfileSchema, toPatientPayload } from '../../validators/patient.validator';
import { changePasswordSchema } from '../../validators/auth.validator';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { FormField, Input, Textarea } from '../../components/ui/Form';
import { Skeleton, EmptyState } from '../../components/ui/Feedback';

function PasswordField({ id, label, register, error }) {
  const [show, setShow] = useState(false);
  return (
    <FormField label={label} htmlFor={id} error={error} required>
      <div className="relative">
        <Input
          id={id}
          type={show ? 'text' : 'password'}
          autoComplete="off"
          className="pr-11"
          hasError={Boolean(error)}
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
    </FormField>
  );
}

export function ProfilPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const dossierQ = useQuery({
    queryKey: ['me', 'dossier'],
    queryFn: async () => (await api.get('/me/dossier')).data.data,
  });
  const patient = dossierQ.data?.patient;

  const profileForm = useForm({ resolver: zodResolver(updateMyPatientProfileSchema), mode: 'onBlur' });
  const passwordForm = useForm({ resolver: zodResolver(changePasswordSchema), mode: 'onBlur' });
  const [passwordServerError, setPasswordServerError] = useState('');

  useEffect(() => {
    if (patient) {
      profileForm.reset({
        telephone: patient.telephone ?? '',
        adresse: patient.adresse ?? '',
        mutuelle: patient.mutuelle ?? '',
      });
    }
  }, [patient, profileForm]);

  const profileMutation = useMutation({
    mutationFn: async (values) => {
      const payload = toPatientPayload(values);
      // Keep explicit nulls so empty optional fields clear properly.
      if (values.telephone) payload.telephone = values.telephone;
      return (await api.put('/me/profile', payload)).data.data;
    },
    onSuccess: () => {
      toast.success('Profil mis à jour avec succès.');
      queryClient.invalidateQueries({ queryKey: ['me', 'dossier'] });
    },
    onError: (error) => toast.error(getApiErrorMessage(error, 'La mise à jour a échoué.')),
  });

  const passwordMutation = useMutation({
    mutationFn: async (values) =>
      (await api.patch('/auth/password', {
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
      })).data.data,
    onSuccess: () => {
      toast.success('Mot de passe mis à jour avec succès.');
      passwordForm.reset({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setPasswordServerError('');
    },
    onError: (error) => {
      const message = getApiErrorMessage(error, 'Le changement de mot de passe a échoué.');
      if (error?.response?.status === 401) {
        passwordForm.setError('currentPassword', { type: 'manual', message });
        setPasswordServerError('');
      } else {
        setPasswordServerError(message);
      }
    },
  });

  if (dossierQ.isPending) {
    return (
      <div className="mx-auto w-full max-w-2xl space-y-4">
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (dossierQ.isError) {
    return (
      <EmptyState icon={TriangleAlert} title="Impossible de charger votre profil" description="Une erreur est survenue. Vérifiez votre connexion, puis réessayez." action={<Button variant="secondary" onClick={() => dossierQ.refetch()}>Réessayer</Button>} />
    );
  }

  const displayName = formatDisplayName(user);
  const fullName = patient ? `${patient.prenom} ${patient.nom}` : displayName;

  return (
    <div className="mx-auto w-full max-w-2xl">
      <PageHeader title="Mon profil" description="Vos informations personnelles et la sécurité de votre compte." />

      {/* Read-only identity */}
      <Card className="mb-4">
        <CardContent className="pt-5">
          <div className="mb-4 flex items-center gap-3.5">
            <Avatar name={fullName} size="lg" />
            <div className="leading-tight">
              <p className="font-display text-xl font-semibold text-ink">{fullName}</p>
              <p className="text-sm text-inkmuted">{user?.email}</p>
            </div>
          </div>
          <dl className="grid gap-x-6 gap-y-2.5 text-sm sm:grid-cols-2">
            <div className="flex justify-between gap-3"><dt className="text-inkmuted">Nom</dt><dd className="text-ink">{patient?.nom ?? '—'}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-inkmuted">Prénom</dt><dd className="text-ink">{patient?.prenom ?? '—'}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-inkmuted">CIN</dt><dd className="tabular-nums text-ink">{patient?.cin ?? '—'}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-inkmuted">Date de naissance</dt><dd className="tabular-nums text-ink">{patient?.date_naissance ? formatDateFr(patient.date_naissance) : '—'}</dd></div>
            <div className="flex justify-between gap-3 sm:col-span-2"><dt className="text-inkmuted">Adresse e-mail</dt><dd className="truncate text-ink">{user?.email ?? '—'}</dd></div>
          </dl>
        </CardContent>
      </Card>

      {/* Editable contact */}
      <Card className="mb-4">
        <CardHeader><CardTitle>Coordonnées</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={profileForm.handleSubmit((v) => profileMutation.mutate(v))} noValidate className="space-y-4">
            <FormField label="Téléphone" htmlFor="profil-patient-telephone" error={profileForm.formState.errors.telephone?.message} required>
              <Input id="profil-patient-telephone" type="tel" autoComplete="tel" className="min-h-11" {...profileForm.register('telephone')} />
            </FormField>
            <FormField label="Adresse" htmlFor="profil-patient-adresse" error={profileForm.formState.errors.adresse?.message}>
              <Textarea id="profil-patient-adresse" rows={2} placeholder="Adresse complète…" {...profileForm.register('adresse')} />
            </FormField>
            <FormField label="Mutuelle" htmlFor="profil-patient-mutuelle" error={profileForm.formState.errors.mutuelle?.message}>
              <Input id="profil-patient-mutuelle" placeholder="CNSS, CNOPS, AXA…" className="min-h-11" {...profileForm.register('mutuelle')} />
            </FormField>
            <div className="flex justify-end border-t border-line pt-4">
              <Button type="submit" className="min-h-11 w-full sm:w-auto" loading={profileForm.formState.isSubmitting || profileMutation.isPending}>
                Enregistrer
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Password change */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-primary" strokeWidth={1.75} aria-hidden="true" />
            Changer mon mot de passe
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={passwordForm.handleSubmit((v) => { setPasswordServerError(''); passwordMutation.mutate(v); })} noValidate className="space-y-4">
            {passwordServerError ? (
              <div role="alert" className="rounded-control border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">
                {passwordServerError}
              </div>
            ) : null}
            <PasswordField id="current-password" label="Mot de passe actuel" register={passwordForm.register('currentPassword')} error={passwordForm.formState.errors.currentPassword?.message} />
            <PasswordField id="new-password" label="Nouveau mot de passe" register={passwordForm.register('newPassword')} error={passwordForm.formState.errors.newPassword?.message} />
            <PasswordField id="confirm-password" label="Confirmer le nouveau mot de passe" register={passwordForm.register('confirmPassword')} error={passwordForm.formState.errors.confirmPassword?.message} />
            <p className="text-xs text-inkmuted">Au moins 8 caractères.</p>
            <div className="flex justify-end border-t border-line pt-4">
              <Button type="submit" className="min-h-11 w-full sm:w-auto" variant="secondary" loading={passwordForm.formState.isSubmitting || passwordMutation.isPending}>
                Mettre à jour le mot de passe
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
