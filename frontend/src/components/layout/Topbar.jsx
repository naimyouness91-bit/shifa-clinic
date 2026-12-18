import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Bell, CalendarPlus2, ChevronDown, LogOut, Menu, Moon, Search, Sun, UserPlus, UserRound } from 'lucide-react';
import { Command } from 'cmdk';
import { toast } from 'sonner';
import { cn } from '../../lib/utils';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { formatDisplayName, roleHome, roleLabel } from '../../lib/roles';
import { navItemsForRole } from './Sidebar';
import { Avatar } from '../ui/Avatar';

const unreadNotifications = 0;

function usePageTitle() {
  const { pathname } = useLocation();
  const { user } = useAuth();
  const items = navItemsForRole(user?.role);
  const exact = items.find((i) => i.to === pathname);
  if (exact) return exact.label;
  const parent = [...items]
    .filter((i) => i.to.length > 1 && pathname.startsWith(`${i.to}/`))
    .sort((a, b) => b.to.length - a.to.length)[0];
  return parent?.label ?? 'Shifa';
}

export function Topbar({ onOpenMobileSidebar, onToggleCollapse, collapsed }) {
  const { user, logout } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const menuRef = useRef(null);
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform ?? '');
  const title = usePageTitle();
  const fullName = user ? `${user.prenom ?? ''} ${user.nom ?? ''}`.trim() : '';
  const displayName = formatDisplayName(user);

  useEffect(() => {
    if (!menuOpen) return;
    const onClick = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  // Hairline border appears once the content column scrolls.
  useEffect(() => {
    const scroller = document.getElementById('app-scroll');
    if (!scroller) return undefined;
    const onScroll = () => setScrolled(scroller.scrollTop > 4);
    onScroll();
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => scroller.removeEventListener('scroll', onScroll);
  }, []);

  // Ctrl/Cmd+K opens the command palette.
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const goTo = (path) => {
    setPaletteOpen(false);
    navigate(path);
  };

  const quickActions = [];
  if (user?.role === 'admin' || user?.role === 'secretaire' || user?.role === 'medecin') {
    quickActions.push({ label: 'Nouveau patient', icon: UserPlus, path: '/patients' });
  }
  if (user?.role === 'admin' || user?.role === 'secretaire') {
    quickActions.push({ label: 'Nouveau rendez-vous', icon: CalendarPlus2, path: '/rendez-vous' });
  }
  if (user?.role === 'patient') {
    quickActions.push({ label: 'Prendre un rendez-vous', icon: CalendarPlus2, path: '/prendre-rendez-vous' });
  }

  const handleLogout = () => {
    setMenuOpen(false);
    logout();
    navigate('/login', { replace: true });
  };

  const iconBtn =
    'relative inline-flex h-9 w-9 items-center justify-center rounded-control text-inksecondary transition-colors duration-150 ease-out hover:bg-surfacemuted hover:text-ink';

  return (
    <>
    <header
      className={cn(
        'sticky top-0 z-20 shrink-0 border-b bg-page/85 backdrop-blur transition-colors duration-150 ease-out',
        scrolled ? 'border-line' : 'border-transparent'
      )}
    >
      <div className="flex h-16 items-center gap-2 px-4 sm:px-6">
        {/* Mobile menu button */}
        <button
          type="button"
          onClick={onOpenMobileSidebar}
          aria-label="Ouvrir le menu"
          className={cn(iconBtn, 'lg:hidden')}
        >
          <Menu className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
        </button>

        {/* Desktop collapse toggle */}
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? 'Agrandir le menu latéral' : 'Réduire le menu latéral'}
          aria-expanded={!collapsed}
          className={cn(iconBtn, 'hidden lg:inline-flex')}
        >
          <Menu className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
        </button>

        <h2 className="min-w-0 truncate font-display text-base font-semibold text-ink">{title}</h2>

        <div className="ml-auto flex items-center gap-1.5">
          {/* Global search — opens the command palette */}
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Recherche globale"
            className="relative hidden h-10 w-56 items-center rounded-control border border-line bg-surface py-2 pl-9 pr-10 text-left text-sm text-inkmuted shadow-card transition-colors duration-150 ease-out hover:border-ink/25 md:flex lg:w-64"
          >
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2" strokeWidth={1.75} aria-hidden="true" />
            <span className="truncate">Rechercher…</span>
            <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-line bg-surfacemuted px-1.5 py-0.5 text-[10px] font-medium text-inkmuted">
              {isMac ? '⌘K' : 'Ctrl K'}
            </kbd>
          </button>

          {/* Notifications (visual only — no unread items yet) */}
          <button
            type="button"
            aria-label="Notifications"
            onClick={() => toast.info('Aucune nouvelle notification.')}
            className={iconBtn}
          >
            <Bell className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            {unreadNotifications > 0 ? (
              <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-primary" aria-hidden="true" />
            ) : null}
          </button>

          {/* Theme toggle */}
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? 'Passer en mode clair' : 'Passer en mode sombre'}
            aria-pressed={isDark}
            className={iconBtn}
          >
            {isDark ? <Sun className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" /> : <Moon className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />}
          </button>

          {/* User menu */}
          <div className="relative ml-1" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              className="flex items-center gap-2 rounded-control py-1 pl-1 pr-2 transition-colors duration-150 ease-out hover:bg-surfacemuted"
            >
              <Avatar name={fullName} size="sm" />
              <span className="hidden max-w-32 truncate text-left text-sm font-medium text-ink sm:block" title={displayName}>{displayName}</span>
              <ChevronDown className="h-4 w-4 text-inkmuted" strokeWidth={1.75} aria-hidden="true" />
            </button>

            {menuOpen ? (
              <div
                role="menu"
                aria-label="Menu utilisateur"
                className="absolute right-0 top-full z-30 mt-2 w-56 rounded-card border border-line bg-surface py-1.5 shadow-pop"
              >
                <div className="border-b border-line px-3.5 py-2.5">
                  <p className="truncate text-sm font-medium text-ink">{displayName}</p>
                  <p className="truncate text-xs text-inkmuted">
                    {user?.email} · {roleLabel(user?.role)}
                  </p>
                </div>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    navigate(roleHome(user?.role));
                  }}
                  className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm text-ink transition-colors duration-150 ease-out hover:bg-surfacemuted"
                >
                  <UserRound className="h-4 w-4 text-inksecondary" strokeWidth={1.75} aria-hidden="true" />
                  Mon espace
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleLogout}
                  className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm text-danger transition-colors duration-150 ease-out hover:bg-danger-soft"
                >
                  <LogOut className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  Se déconnecter
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </header>

    {/* Command palette (cmdk) — navigation + quick actions per role */}
    <Command.Dialog
      open={paletteOpen}
      onOpenChange={setPaletteOpen}
      label="Recherche globale"
      overlayClassName="fixed inset-0 z-[100] bg-black/40"
      className="fixed left-1/2 top-[16%] z-[101] w-[min(560px,92vw)] -translate-x-1/2 overflow-hidden rounded-card border border-line bg-surface shadow-pop outline-none"
    >
      <div className="flex items-center gap-2.5 border-b border-line px-4">
        <Search className="h-4 w-4 shrink-0 text-inkmuted" strokeWidth={1.75} aria-hidden="true" />
        <Command.Input
          placeholder="Aller à une page, ou lancer une action…"
          className="h-12 w-full bg-transparent text-sm text-ink outline-none placeholder:text-inkmuted"
        />
        <kbd className="shrink-0 rounded border border-line bg-surfacemuted px-1.5 py-0.5 text-[10px] font-medium text-inkmuted">
          ESC
        </kbd>
      </div>
      <Command.List className="nice-scroll max-h-[320px] overflow-y-auto p-2">
        <Command.Empty className="px-4 py-8 text-center text-sm text-inkmuted">
          Aucun résultat.
        </Command.Empty>
        <Command.Group
          heading="Navigation"
          className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-[0.08em] [&_[cmdk-group-heading]]:text-inkmuted"
        >
          {navItemsForRole(user?.role).map((item) => (
            <Command.Item
              key={item.to}
              value={`${item.label} ${item.to}`}
              onSelect={() => goTo(item.to)}
              className="flex cursor-pointer items-center gap-2.5 rounded-control px-3 py-2 text-sm text-ink aria-selected:bg-primary-soft aria-selected:text-primary-hover"
            >
              <item.icon className="h-4 w-4 shrink-0 text-inksecondary" strokeWidth={1.75} aria-hidden="true" />
              {item.label}
            </Command.Item>
          ))}
        </Command.Group>
        {quickActions.length > 0 ? (
          <Command.Group
            heading="Actions rapides"
            className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-[0.08em] [&_[cmdk-group-heading]]:text-inkmuted"
          >
            {quickActions.map((action) => (
              <Command.Item
                key={action.label}
                value={action.label}
                onSelect={() => goTo(action.path)}
                className="flex cursor-pointer items-center gap-2.5 rounded-control px-3 py-2 text-sm text-ink aria-selected:bg-primary-soft aria-selected:text-primary-hover"
              >
                <action.icon className="h-4 w-4 shrink-0 text-inksecondary" strokeWidth={1.75} aria-hidden="true" />
                {action.label}
              </Command.Item>
            ))}
          </Command.Group>
        ) : null}
      </Command.List>
    </Command.Dialog>
    </>
  );
}
