import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Eye, EyeOff, Mail, LockKeyhole, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import { AuthLayout } from '../../layouts/AuthLayout';
import { useAuth } from '../../context/AuthContext';
import { loginSchema } from '../../validators/auth.validator';
import { getApiErrorMessage } from '../../api/axios';
import { roleHome } from '../../lib/roles';
import { Button } from '../../components/ui/Button';
import { Checkbox, FormField, Input, Label } from '../../components/ui/Form';
import { Modal } from '../../components/ui/Modal';

export function LoginPage() {
  const { login, isAuthenticated, homePath } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [showPassword, setShowPassword] = useState(false);
  const [serverError, setServerError] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  // Session-expired banner: navigation state, or the one-shot flag set by
  // AuthContext on a 401 (survives the ProtectedRoute redirect race).
  const [expiredFlag] = useState(() => {
    try {
      return sessionStorage.getItem('shifa_session_expired') === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      sessionStorage.removeItem('shifa_session_expired');
    } catch {
      // ignore storage failures
    }
  }, []);

  const sessionExpired = Boolean(location.state?.expired) || expiredFlag;

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(loginSchema), mode: 'onBlur' });

  if (isAuthenticated) {
    return <Navigate to={homePath} replace />;
  }

  const onSubmit = async (values) => {
    setServerError('');
    try {
      const user = await login(values.email, values.password, rememberMe);
      toast.success('Connexion réussie. Bienvenue dans Shifa.');
      const from = location.state?.from;
      navigate(from && from !== '/login' ? from : roleHome(user.role), { replace: true });
    } catch (error) {
      // Messages backend (français) : identifiants incorrects, compte
      // désactivé, trop de tentatives (429) s'affichent tels quels.
      setServerError(getApiErrorMessage(error, 'Connexion impossible. Veuillez réessayer.'));
    }
  };

  const trackCapsLock = (event) => {
    setCapsLock(event.getModifierState?.('CapsLock') ?? false);
  };

  return (
    <AuthLayout>
      <h1 className="font-display text-2xl font-semibold leading-8 text-ink">Bon retour</h1>
      <p className="mt-1.5 text-sm leading-5 text-inksecondary">
        Connectez-vous pour accéder à votre espace Shifa.
      </p>

      {sessionExpired ? (
        <div role="alert" className="mt-6 rounded-control border border-warning/40 bg-warning-soft px-4 py-3 text-sm text-ink">
          Session expirée, veuillez vous reconnecter.
        </div>
      ) : null}

      {location.state?.registered ? (
        <div role="status" className="mt-6 rounded-control border border-teal-200 bg-primary-soft px-4 py-3 text-sm text-primary-hover dark:border-teal-800 dark:bg-teal-900/30 dark:text-teal-200">
          Votre compte patient a été créé. Vous pouvez maintenant vous connecter.
        </div>
      ) : null}

      <form onSubmit={handleSubmit(onSubmit)} noValidate className="mt-6 space-y-4">
        <FormField label="Adresse e-mail" htmlFor="email" error={errors.email?.message} required>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-inkmuted" aria-hidden="true" />
            <Input
              id="email"
              type="email"
              autoComplete="username"
              autoFocus
              placeholder="vous@exemple.ma"
              className="pl-9"
              hasError={Boolean(errors.email)}
              {...register('email')}
            />
          </div>
        </FormField>

        <div>
          <div className="mb-1.5 flex items-baseline justify-between gap-3">
            <Label htmlFor="password" required>
              Mot de passe
            </Label>
            <button
              type="button"
              onClick={() => setForgotOpen(true)}
              onMouseDown={(event) => event.preventDefault()}
              className="shrink-0 text-[13px] font-medium text-primary underline-offset-2 transition-colors duration-150 ease-out hover:underline dark:text-teal-300"
            >
              Mot de passe oublié ?
            </button>
          </div>
          <div className="relative">
            <LockKeyhole className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-inkmuted" aria-hidden="true" />
            <Input
              id="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="Votre mot de passe"
              className="pl-9 pr-10"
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
          {errors.password?.message ? (
            <p id="password-error" role="alert" className="mt-1.5 text-[13px] text-danger">
              {errors.password.message}
            </p>
          ) : null}
        </div>

        <Checkbox
          label="Se souvenir de moi"
          checked={rememberMe}
          onChange={(event) => setRememberMe(event.target.checked)}
        />

        {serverError ? (
          <div role="alert" className="rounded-control border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">
            {serverError}
          </div>
        ) : null}

        <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
          {isSubmitting ? 'Connexion…' : 'Se connecter'}
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-inksecondary">
        Pas encore de compte patient ?{' '}
        <Link to="/register" className="font-medium text-primary underline-offset-2 hover:underline dark:text-teal-300">
          Créer un compte
        </Link>
      </p>

      <Modal
        open={forgotOpen}
        onClose={() => setForgotOpen(false)}
        title="Réinitialisation du mot de passe"
        footer={<Button onClick={() => setForgotOpen(false)}>Compris</Button>}
      >
        <p className="text-sm leading-6 text-inksecondary">
          Pour des raisons de sécurité, la réinitialisation est effectuée par l’administrateur de
          votre clinique. Contactez la réception ou votre administrateur.
        </p>
      </Modal>
    </AuthLayout>
  );
}
