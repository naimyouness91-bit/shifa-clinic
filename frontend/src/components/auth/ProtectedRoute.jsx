import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { roleHome } from '../../lib/roles';
import { Spinner } from '../ui/Spinner';
import { EmptyState } from '../ui/Feedback';
import { Button } from '../ui/Button';

export function ProtectedRoute() {
  const { isAuthenticated, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-page" role="status" aria-label="Chargement de la session">
        <Spinner className="h-6 w-6 text-primary" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  return <Outlet />;
}

export function RoleRoute({ roles }) {
  const { user } = useAuth();
  const navigateHome = roleHome(user?.role);

  if (user && roles && !roles.includes(user.role)) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <EmptyState
          icon={ShieldAlert}
          title="Accès refusé"
          description="Vous n'avez pas l'autorisation d'accéder à cette page. Si vous pensez qu'il s'agit d'une erreur, contactez l'accueil de la clinique."
          action={
            <Button
              variant="secondary"
              onClick={() => {
                window.location.assign(navigateHome);
              }}
            >
              Retour à mon espace
            </Button>
          }
        />
      </div>
    );
  }

  return <Outlet />;
}
