import { useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { cn } from '../lib/utils';
import { Sidebar } from '../components/layout/Sidebar';
import { Topbar } from '../components/layout/Topbar';

const SIDEBAR_KEY = 'shifa_sidebar_collapsed';

function initialCollapsed() {
  try {
    return localStorage.getItem(SIDEBAR_KEY) === '1';
  } catch {
    return false;
  }
}

export function AppLayout() {
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();

  const toggleCollapse = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_KEY, next ? '1' : '0');
      } catch {
        // ignore storage failures
      }
      return next;
    });
  };

  return (
    <div className="flex h-dvh overflow-hidden bg-page">
      <Sidebar collapsed={collapsed} mobileOpen={mobileOpen} onCloseMobile={() => setMobileOpen(false)} />

      <div
        className={cn(
          'flex h-full min-w-0 flex-1 flex-col overflow-hidden transition-[padding] duration-150 ease-out',
          collapsed ? 'lg:pl-[4.5rem]' : 'lg:pl-[16.5rem]'
        )}
      >
        <Topbar
          collapsed={collapsed}
          onToggleCollapse={toggleCollapse}
          onOpenMobileSidebar={() => setMobileOpen(true)}
        />
        <main id="app-scroll" className="nice-scroll relative flex-1 overflow-y-auto">
          {/* Soft radial brand glow, top-right of the canvas (barely noticeable). */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute right-0 top-0 h-80 w-[480px]"
            style={{
              background:
                'radial-gradient(closest-side, rgba(15,118,110,0.07), transparent)',
            }}
          />
          <div
            key={location.pathname}
            className="page-enter relative mx-auto flex h-full w-full max-w-content flex-col px-6 py-6 2xl:max-w-wide min-[2200px]:max-w-wide2 min-[3000px]:max-w-wide3"
          >
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
