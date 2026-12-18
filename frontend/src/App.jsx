import { Suspense, lazy, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AppLayout } from './layouts/AppLayout';
import { ProtectedRoute, RoleRoute } from './components/auth/ProtectedRoute';
import { useAuth } from './context/AuthContext';
import { LoginPage } from './pages/auth/LoginPage';
import { RegisterPage } from './pages/auth/RegisterPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { SecretaireDashboard, PatientHome } from './pages/dashboards/roleDashboards';
import { Spinner } from './components/ui/Spinner';
import { ErrorBoundary } from './components/ErrorBoundary';

// Heavy pages (Recharts charts) are code-split out of the first load.
const AdminDashboard = lazy(() =>
  import('./pages/dashboards/roleDashboards').then((m) => ({ default: m.AdminDashboard }))
);
const MedecinDashboard = lazy(() =>
  import('./pages/dashboards/roleDashboards').then((m) => ({ default: m.MedecinDashboard }))
);
const DesignPage = lazy(() =>
  import('./pages/design/DesignPage').then((m) => ({ default: m.DesignPage }))
);
const StatistiquesPage = lazy(() =>
  import('./pages/admin/StatistiquesPage').then((m) => ({ default: m.StatistiquesPage }))
);
const MedecinDetailPage = lazy(() =>
  import('./pages/admin/MedecinDetailPage').then((m) => ({ default: m.MedecinDetailPage }))
);
import { PatientsPage } from './pages/patients/PatientsPage';
import { PatientDetailPage } from './pages/patients/PatientDetailPage';
import { RendezVousPage } from './pages/rendezvous/RendezVousPage';
import { AgendaPage } from './pages/medecin/AgendaPage';
import { ConsultationScreenPage } from './pages/medecin/ConsultationScreenPage';
import { ConsultationsPage } from './pages/medecin/ConsultationsPage';
import { OrdonnancesPage } from './pages/medecin/OrdonnancesPage';
import { ProfilPage } from './pages/medecin/ProfilPage';
import { PaiementsPage } from './pages/paiements/PaiementsPage';
import { BookingPage } from './pages/patient/BookingPage';
import { MyAppointmentsPage } from './pages/patient/MyAppointmentsPage';
import { DossierPage } from './pages/patient/DossierPage';
import { OrdonnancesPage as PatientOrdonnancesPage } from './pages/patient/OrdonnancesPage';
import { PaiementsPage as PatientPaiementsPage } from './pages/patient/PaiementsPage';
import { ProfilPage as PatientProfilPage } from './pages/patient/ProfilPage';
import { MedecinsPage } from './pages/admin/MedecinsPage';
import { SpecialitesPage } from './pages/admin/SpecialitesPage';
import { UtilisateursPage } from './pages/admin/UtilisateursPage';
import { AdminConsultationsPage } from './pages/admin/AdminConsultationsPage';

const ROUTE_TITLES = {
  '/login': 'Connexion',
  '/register': 'Inscription',
  '/admin': 'Tableau de bord',
  '/medecin': 'Tableau de bord',
  '/medecin/agenda': 'Mon agenda',
  '/medecin/consultations': 'Mes consultations',
  '/medecin/consultations/nouvelle': 'Nouvelle consultation',
  '/medecin/ordonnances': 'Mes ordonnances',
  '/medecin/profil': 'Mon profil',
  '/secretaire': 'Tableau de bord',
  '/accueil': 'Accueil',
  '/patients': 'Patients',
  '/rendez-vous': 'Rendez-vous',
  '/paiements': 'Paiements',
  '/consultations': 'Consultations',
  '/admin/medecins': 'Médecins',
  '/admin/specialites': 'Spécialités',
  '/admin/utilisateurs': 'Utilisateurs',
  '/admin/statistiques': 'Statistiques',
  '/patient/rendez-vous/nouveau': 'Prendre rendez-vous',
  '/patient/rendez-vous': 'Mes rendez-vous',
  '/patient/dossier': 'Mon dossier',
  '/patient/ordonnances': 'Mes ordonnances',
  '/patient/paiements': 'Mes paiements',
  '/patient/profil': 'Mon profil',
  '/design': 'Design system',
};

function RouteTitles() {
  const { pathname } = useLocation();
  useEffect(() => {
    let title = ROUTE_TITLES[pathname];
    if (!title && /^\/patients\/\d+$/.test(pathname)) title = 'Dossier patient';
    if (!title && /^\/admin\/medecins\/\d+$/.test(pathname)) title = 'Médecin';
    document.title = title ? `${title} — Shifa` : 'Shifa — Votre santé, simplifiée';
  }, [pathname]);
  return null;
}

function RouteFallback() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center" role="status" aria-label="Chargement de la page">
      <Spinner className="h-6 w-6 text-primary" />
    </div>
  );
}

function RoleHomeRedirect() {
  const { homePath } = useAuth();
  return <Navigate to={homePath} replace />;
}

export default function App() {
  return (
    <>
      <RouteTitles />
      <Suspense fallback={<RouteFallback />}>
    <ErrorBoundary>
    <Routes>
      {/* Public auth */}
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />

      {/* Dev-only design review */}
      {import.meta.env.DEV ? <Route path="/design" element={<DesignPage />} /> : null}

      {/* Protected application */}
      <Route element={<ProtectedRoute />}>
        <Route element={<AppLayout />}>
          <Route index element={<RoleHomeRedirect />} />

          {/* Admin */}
          <Route element={<RoleRoute roles={['admin']} />}>
            <Route path="/admin" element={<AdminDashboard />} />
            <Route path="/admin/medecins" element={<MedecinsPage />} />
            <Route path="/admin/medecins/:id" element={<MedecinDetailPage />} />
            <Route path="/admin/specialites" element={<SpecialitesPage />} />
            <Route path="/admin/utilisateurs" element={<UtilisateursPage />} />
            <Route path="/admin/statistiques" element={<StatistiquesPage />} />
            <Route path="/consultations" element={<AdminConsultationsPage />} />
          </Route>

          {/* Medecin */}
          <Route element={<RoleRoute roles={['medecin']} />}>
            <Route path="/medecin" element={<MedecinDashboard />} />
            <Route path="/medecin/agenda" element={<AgendaPage />} />
            <Route path="/medecin/consultations" element={<ConsultationsPage />} />
            <Route path="/medecin/consultations/nouvelle" element={<ConsultationScreenPage />} />
            <Route path="/medecin/ordonnances" element={<OrdonnancesPage />} />
            <Route path="/medecin/profil" element={<ProfilPage />} />
          </Route>

          {/* Secretaire */}
          <Route element={<RoleRoute roles={['secretaire']} />}>
            <Route path="/secretaire" element={<SecretaireDashboard />} />
          </Route>

          {/* Patient */}
          <Route element={<RoleRoute roles={['patient']} />}>
            <Route path="/accueil" element={<PatientHome />} />
            <Route path="/patient/rendez-vous/nouveau" element={<BookingPage />} />
            <Route path="/patient/rendez-vous" element={<MyAppointmentsPage />} />
            <Route path="/patient/dossier" element={<DossierPage />} />
            <Route path="/patient/ordonnances" element={<PatientOrdonnancesPage />} />
            <Route path="/patient/paiements" element={<PatientPaiementsPage />} />
            <Route path="/patient/profil" element={<PatientProfilPage />} />
            {/* Legacy placeholder paths redirect to the real pages */}
            <Route path="/prendre-rendez-vous" element={<Navigate to="/patient/rendez-vous/nouveau" replace />} />
            <Route path="/mes-rendez-vous" element={<Navigate to="/patient/rendez-vous" replace />} />
            <Route path="/mon-dossier" element={<Navigate to="/patient/dossier" replace />} />
            <Route path="/mes-ordonnances" element={<Navigate to="/patient/ordonnances" replace />} />
            <Route path="/mes-paiements" element={<Navigate to="/patient/paiements" replace />} />
            <Route path="/mon-profil" element={<Navigate to="/patient/profil" replace />} />
          </Route>

          {/* Patients (read for medecin, write for admin/secretaire) */}
          <Route element={<RoleRoute roles={['admin', 'secretaire', 'medecin']} />}>
            <Route path="/patients" element={<PatientsPage />} />
            <Route path="/patients/:id" element={<PatientDetailPage />} />
          </Route>

          {/* Rendez-vous (admin / secretaire) */}
          <Route element={<RoleRoute roles={['admin', 'secretaire']} />}>
            <Route path="/rendez-vous" element={<RendezVousPage />} />
            <Route path="/paiements" element={<PaiementsPage />} />
          </Route>

        </Route>
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
    </ErrorBoundary>
      </Suspense>
    </>
  );
}
