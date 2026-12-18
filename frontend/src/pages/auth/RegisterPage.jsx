import { useMemo, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Eye, EyeOff, TriangleAlert } from 'lucide-react';
import { AuthLayout } from '../../layouts/AuthLayout';
import { useAuth } from '../../context/AuthContext';
import { registerSchema } from '../../validators/auth.validator';
import { getApiErrorMessage } from '../../api/axios';
import { Button } from '../../components/ui/Button';
import { FormField, Input, Select, DateField } from '../../components/ui/Form';

function passwordStrength(password = '') {
  let score = 0;
  if (password.length >= 8) score++;
  if (password.length >= 12) score++;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score++;
  if (/\d/.test(password)) score++;
  if (/[^A-Za-z0-9]/.test(password)) score++;
  if (score <= 2) return { label: 'Faible', width: '25%', barClass: 'bg-danger' };
  if (score === 3) return { label: 'Moyen', width: '50%', barClass: 'bg-amber-500' };
  if (score === 4) return { label: 'Bon', width: '75%', barClass: 'bg-teal-500' };
  return { label: 'Fort', width: '100%', barClass: 'bg-primary' };
}

export function RegisterPage() {
  const { register: registerAccount, isAuthenticated, homePath } = useAuth();
  const navigate = useNavigate();
  const [showPassword, setShowPassword] = useState(false);
  const [serverError, setServerError] = useState('');
  const [capsLock, setCapsLock] = useState(false);

  const trackCapsLock = (event) => {
    setCapsLock(event.getModifierState?.('CapsLock') ?? false);
  };

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(registerSchema), mode: 'onBlur' });

  const strength = useMemo(() => passwordStrength(watch('password') ?? ''), [watch('password')]);

  if (isAuthenticated) {
    return <Navigate to={homePath} replace />;
  }

  const onSubmit = async (values) => {
    setServerError('');
    const payload = {
      nom: values.nom,
      prenom: values.prenom,
      email: values.email,
      telephone: values.telephone,
      password: values.password,
      cin: values.cin ? values.cin : undefined,
      date_naissance: values.date_naissance ? values.date_naissance : undefined,
      sexe: values.sexe ? values.sexe : undefined,
    };
    try {
      await registerAccount(payload);
      navigate('/login', { replace: true, state: { registered: true, email: payload.email } });
    } catch (error) {
      setServerError(getApiErrorMessage(error, "L'inscription a échoué. Veuillez réessayer."));
    }
  };

  return (
    <AuthLayout>
      <h1 className="font-display text-2xl font-semibold leading-8 text-ink">Créer un compte patient</h1>
      <p className="mt-1.5 text-sm leading-5 text-inksecondary">
        Prenez rendez-vous en ligne et retrouvez vos documents dans votre espace.
      </p>

      <form onSubmit={handleSubmit(onSubmit)} noValidate className="mt-6 space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <FormField label="Nom" htmlFor="nom" error={errors.nom?.message} required>
            <Input id="nom" autoComplete="family-name" placeholder="Benali" hasError={Boolean(errors.nom)} {...register('nom')} />
          </FormField>
          <FormField label="Prénom" htmlFor="prenom" error={errors.prenom?.message} required>
            <Input id="prenom" autoComplete="given-name" placeholder="Sara" hasError={Boolean(errors.prenom)} {...register('prenom')} />
          </FormField>
        </div>

        <FormField label="Adresse e-mail" htmlFor="email" error={errors.email?.message} required>
          <Input id="email" type="email" autoComplete="email" placeholder="sara.benali@exemple.ma" hasError={Boolean(errors.email)} {...register('email')} />
        </FormField>

        <FormField label="Téléphone" htmlFor="telephone" error={errors.telephone?.message} required>
          <Input id="telephone" type="tel" autoComplete="tel" placeholder="06 12 34 56 78" hasError={Boolean(errors.telephone)} {...register('telephone')} />
        </FormField>

        <FormField label="Mot de passe" htmlFor="password" error={errors.password?.message} required>
          <div className="relative">
            <Input
              id="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              placeholder="8 caractères minimum"
              className="pr-10"
              hasError={Boolean(errors.password)}
              onKeyDown={trackCapsLock}
              onKeyUp={trackCapsLock}
              {...register('password')}
            />
            <button
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
              aria-pressed={showPassword}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1.5 text-inkmuted transition-colors duration-150 ease-out hover:text-ink"
            >
              {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
            </button>
          </div>
          {capsLock ? (
            <p className="mt-1.5 flex items-center gap-1 text-[13px] leading-4 text-warning" role="status">
              <TriangleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Touche Verr. Maj activée
            </p>
          ) : null}
          <div className="mt-2 flex items-center gap-2" aria-live="polite">
            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surfacemuted">
              <span className={`block h-full transition-all duration-150 ease-out ${strength.barClass}`} style={{ width: strength.width }} />
            </span>
            <span className="text-xs text-inkmuted">{strength.label}</span>
          </div>
          <p className="mt-1 text-xs text-inkmuted">Utilisez au moins 8 caractères, avec une majuscule, un chiffre et un symbole.</p>
        </FormField>

        <div className="grid grid-cols-2 gap-3">
          <FormField label="CIN (optionnel)" htmlFor="cin" error={errors.cin?.message}>
            <Input id="cin" placeholder="AB123456" autoComplete="off" hasError={Boolean(errors.cin)} {...register('cin')} />
          </FormField>
          <FormField label="Sexe (optionnel)" htmlFor="sexe" error={errors.sexe?.message}>
            <Select id="sexe" defaultValue="" hasError={Boolean(errors.sexe)} {...register('sexe')}>
              <option value="">Ne pas préciser</option>
              <option value="femme">Femme</option>
              <option value="homme">Homme</option>
              <option value="autre">Autre</option>
            </Select>
          </FormField>
        </div>

        <FormField label="Date de naissance (optionnel)" htmlFor="date_naissance" error={errors.date_naissance?.message}>
          <DateField id="date_naissance" {...register('date_naissance')} />
        </FormField>

        {serverError ? (
          <div role="alert" className="rounded-control border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">
            {serverError}
          </div>
        ) : null}

        <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
          {isSubmitting ? 'Création du compte…' : 'Créer mon compte'}
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-inksecondary">
        Déjà inscrit ?{' '}
        <Link to="/login" className="font-medium text-primary underline-offset-2 hover:underline dark:text-teal-300">
          Se connecter
        </Link>
      </p>
    </AuthLayout>
  );
}
