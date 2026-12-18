import { Component } from 'react';
import { ServerCrash } from 'lucide-react';
import { EmptyState } from './ui/Feedback';
import { Button } from './ui/Button';

// Global safety net: any render crash shows a styled server-error page
// (instead of a blank screen) with a "Réessayer" action.
export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error) {
    console.error(error);
  }

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <div className="flex min-h-[60vh] items-center justify-center px-4 py-10">
        <EmptyState
          icon={ServerCrash}
          title="Une erreur est survenue"
          description="La page n'a pu s'afficher correctement. Vous pouvez réessayer ; si le problème persiste, contactez l'accueil de la clinique."
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button onClick={() => window.location.reload()}>Réessayer</Button>
              <Button variant="secondary" onClick={() => window.location.assign('/')}>
                Retour à l’accueil
              </Button>
            </div>
          }
        />
      </div>
    );
  }
}
