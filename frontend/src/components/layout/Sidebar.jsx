import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, Users, CalendarDays, CalendarPlus2, Stethoscope,
  FileText, UserRound, Tag, ShieldCheck, BarChart3, FolderOpen,
  Pill, Wallet, LogOut, X, HeartPulse,
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { useAuth } from '../../context/AuthContext';
import { formatDisplayName, roleLabel } from '../../lib/roles';
import { Logo } from './Logo';
import { Avatar } from '../ui/Avatar';
import { Tooltip } from '../ui/Tooltip';

const NAV_BY_ROLE = {
  admin: [
    { to: '/admin', label: 'Tableau de bord', icon: LayoutDashboard, group: "Vue d'ensemble" },
    { to: '/admin/statistiques', label: 'Statistiques', icon: BarChart3, group: "Vue d'ensemble" },
    { to: '/patients', label: 'Patients', icon: Users, group: 'Clinique' },
    { to: '/rendez-vous', label: 'Rendez-vous', icon: CalendarDays, group: 'Clinique' },
    { to: '/consultations', label: 'Consultations', icon: Stethoscope, group: 'Clinique' },
    { to: '/paiements', label: 'Paiements', icon: Wallet, group: 'Clinique' },
    { to: '/admin/medecins', label: 'Médecins', icon: UserRound, group: 'Organisation' },
    { to: '/admin/specialites', label: 'Spécialités', icon: Tag, group: 'Organisation' },
    { to: '/admin/utilisateurs', label: 'Utilisateurs', icon: ShieldCheck, group: 'Organisation' },
  ],
  medecin: [
    { to: '/medecin', label: 'Tableau de bord', icon: LayoutDashboard, group: 'Aujourd’hui' },
    { to: '/medecin/agenda', label: 'Mon agenda', icon: CalendarDays, group: 'Aujourd’hui' },
    { to: '/patients', label: 'Patients', icon: Users, group: 'Patients' },
    { to: '/medecin/consultations', label: 'Consultations', icon: Stethoscope, group: 'Patients' },
    { to: '/medecin/ordonnances', label: 'Ordonnances', icon: Pill, group: 'Patients' },
    { to: '/medecin/profil', label: 'Mon profil', icon: UserRound, group: 'Compte' },
  ],
  secretaire: [
    { to: '/secretaire', label: 'Tableau de bord', icon: LayoutDashboard, group: 'Accueil' },
    { to: '/rendez-vous', label: 'Rendez-vous', icon: CalendarDays, group: 'Gestion' },
    { to: '/patients', label: 'Patients', icon: Users, group: 'Gestion' },
    { to: '/paiements', label: 'Paiements', icon: Wallet, group: 'Gestion' },
  ],
  patient: [
    { to: '/accueil', label: 'Accueil', icon: HeartPulse, group: 'Mon espace' },
    { to: '/patient/rendez-vous/nouveau', label: 'Prendre rendez-vous', icon: CalendarPlus2, group: 'Mon espace' },
    { to: '/patient/rendez-vous', label: 'Mes rendez-vous', icon: CalendarDays, group: 'Mon espace' },
    { to: '/patient/dossier', label: 'Mon dossier', icon: FolderOpen, group: 'Mon dossier' },
    { to: '/patient/ordonnances', label: 'Mes ordonnances', icon: FileText, group: 'Mon dossier' },
    { to: '/patient/paiements', label: 'Mes paiements', icon: Wallet, group: 'Mon dossier' },
    { to: '/patient/profil', label: 'Mon profil', icon: UserRound, group: 'Compte' },
  ],
};

export function navItemsForRole(role) {
  return NAV_BY_ROLE[role] ?? [];
}

function SidebarContent({ collapsed, onNavigate }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const items = navItemsForRole(user?.role);
  // Only the MOST SPECIFIC matching item is active (e.g. on
  // /patient/rendez-vous/nouveau, "Prendre rendez-vous" wins over
  // "Mes rendez-vous" — never both).
  const activeTo = [...items]
    .filter((item) => pathname === item.to || pathname.startsWith(`${item.to}/`))
    .sort((a, b) => b.to.length - a.to.length)[0]?.to ?? null;
  const fullName = user ? `${user.prenom ?? ''} ${user.nom ?? ''}`.trim() : '';
  const displayName = formatDisplayName(user);

  const handleLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="flex h-full flex-col">
      {/* Brand */}
      <div className={cn('flex items-center border-b border-line px-4 py-4', collapsed ? 'justify-center px-2' : 'justify-between')}>
        <Logo collapsed={collapsed} />
        {onNavigate ? (
          <button
            type="button"
            onClick={onNavigate}
            aria-label="Fermer le menu"
            className="rounded-control p-1.5 text-inksecondary transition-colors duration-150 ease-out hover:bg-surfacemuted lg:hidden"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {/* Navigation */}
      <nav aria-label="Navigation principale" className="flex-1 overflow-y-auto px-3 py-4 nice-scroll">
        {collapsed ? (
          <ul className="space-y-1">
            {items.map((item) => (
              <li key={item.to}>
                <Tooltip label={item.label}>
                  <Link
                    to={item.to}
                    onClick={onNavigate}
                    aria-current={activeTo === item.to ? 'page' : undefined}
                    className={cn(
                      'flex h-10 items-center justify-center rounded-control transition-colors duration-150 ease-out',
                      activeTo === item.to
                        ? 'bg-primary-soft text-primary-hover dark:bg-teal-900/40 dark:text-teal-200'
                        : 'text-inksecondary hover:bg-surfacemuted hover:text-ink'
                    )}
                  >
                    <item.icon className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span className="sr-only">{item.label}</span>
                  </Link>
                </Tooltip>
              </li>
            ))}
          </ul>
        ) : (
          <ul className="space-y-1">
            {items.map((item, index) => {
              const showGroup = item.group && item.group !== items[index - 1]?.group;
              return (
                <li key={item.to}>
                  {showGroup ? (
                    <p
                      className={cn(
                        'mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted',
                        index > 0 && 'mt-5'
                      )}
                    >
                      {item.group}
                    </p>
                  ) : null}
                  <Link
                    to={item.to}
                    onClick={onNavigate}
                    aria-current={activeTo === item.to ? 'page' : undefined}
                    className={cn(
                      'relative flex h-9 items-center gap-2.5 rounded-control px-3 text-sm font-medium transition-colors duration-150 ease-out',
                      activeTo === item.to
                        ? 'bg-primary-soft text-primary-hover dark:bg-teal-900/40 dark:text-teal-200'
                        : 'text-inksecondary hover:bg-surfacemuted hover:text-ink'
                    )}
                  >
                    {activeTo === item.to ? (
                      <span className="absolute inset-y-1.5 left-0 w-[0.125rem] rounded-full bg-primary" aria-hidden="true" />
                    ) : null}
                    <item.icon className="h-[1.125rem] w-[1.125rem] shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span className="whitespace-nowrap" title={item.label}>{item.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </nav>

      {/* User card */}
      <div className="border-t border-line p-3">
        {collapsed ? (
          <div className="flex justify-center">
            <Tooltip label={`${displayName} — ${roleLabel(user?.role)}`}>
              <button
                type="button"
                onClick={handleLogout}
                aria-label="Se déconnecter"
                className="rounded-full transition-opacity duration-150 ease-out hover:opacity-80"
              >
                <Avatar name={fullName} />
              </button>
            </Tooltip>
          </div>
        ) : (
          <div className="flex items-center gap-2.5 rounded-control px-2 py-1.5">
            <Avatar name={fullName} />
            <div className="min-w-0 flex-1 leading-tight">
              <p className="text-sm font-medium text-ink [overflow-wrap:anywhere]" title={displayName}>{displayName}</p>
              <p className="truncate text-xs text-inkmuted">{roleLabel(user?.role)}</p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Se déconnecter"
              title="Se déconnecter"
              className="rounded-control p-1.5 text-inksecondary transition-colors duration-150 ease-out hover:bg-surfacemuted hover:text-ink"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function Sidebar({ collapsed, mobileOpen, onCloseMobile }) {
  return (
    <>
      {/* Desktop */}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-30 hidden h-dvh border-r border-line bg-surface transition-[width] duration-150 ease-out lg:block',
          collapsed ? 'w-[4.5rem]' : 'w-[16.5rem]'
        )}
      >
        <SidebarContent collapsed={collapsed} />
      </aside>

      {/* Mobile off-canvas */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu de navigation">
          <button type="button" aria-label="Fermer le menu" className="absolute inset-0 bg-black/40" onClick={onCloseMobile} />
          <aside className="absolute inset-y-0 left-0 w-72 border-r border-line bg-surface shadow-pop">
            <SidebarContent collapsed={false} onNavigate={onCloseMobile} />
          </aside>
        </div>
      ) : null}
    </>
  );
}
