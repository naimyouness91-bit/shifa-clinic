import { Compass } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { roleHome } from '../lib/roles';
import { EmptyState } from '../components/ui/Feedback';
import { Button } from '../components/ui/Button';
import { LogoMark } from '../components/layout/Logo';

export function NotFoundPage() {
  const { isAuthenticated, homePath } = useAuth();
  const navigate = useNavigate();

  return (
    <div className="flex h-dvh flex-col overflow-y-auto bg-page px-4 py-10 nice-scroll">
      <div className="mx-auto flex w-full max-w-content items-center justify-between">
        <span className="inline-flex items-center gap-2.5">
          <LogoMark />
          <span className="font-display text-lg font-bold tracking-tight text-ink">Shifa</span>
        </span>
      </div>
      <div className="flex flex-1 items-center justify-center">
        <EmptyState
          icon={Compass}
          title="Page introuvable"
          description="La page que vous cherchez n'existe pas ou a été déplacée. Vérifiez l'adresse, ou revenez à votre espace."
          action={
            <Button onClick={() => navigate(isAuthenticated ? homePath : '/login', { replace: true })}>
              {isAuthenticated ? 'Aller à mon espace' : 'Se connecter'}
            </Button>
          }
        />
      </div>
      <p className="text-center text-xs text-inkmuted">Shifa — Votre santé, simplifiée.</p>
    </div>
  );
}

export { roleHome };
