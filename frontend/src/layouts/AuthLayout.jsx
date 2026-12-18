import { useState } from 'react';
import { CalendarCheck2, FileText, Lock, ShieldCheck } from 'lucide-react';
import { Logo } from '../components/layout/Logo';
import { Button } from '../components/ui/Button';
import { Modal } from '../components/ui/Modal';

const BENEFITS = [
  {
    icon: CalendarCheck2,
    title: 'Rendez-vous en quelques secondes',
    text: 'Des créneaux clairs, sans double réservation, pour les patients comme pour vos équipes.',
  },
  {
    icon: FileText,
    title: 'Dossiers et ordonnances centralisés',
    text: 'Consultations, prescriptions et paiements toujours retrouvables en un instant.',
  },
  {
    icon: ShieldCheck,
    title: 'Accès sécurisé par rôle',
    text: 'Chaque professionnel ne voit que les informations qui le concernent.',
  },
];

// Delicate line-art pattern (arches + leaf veins), brand colors at low opacity.
function BrandPattern() {
  return (
    <svg
      className="pointer-events-none absolute inset-0 h-full w-full text-teal-100"
      viewBox="0 0 600 800"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1"
      opacity="0.07"
    >
      <path d="M-40 640 C 120 560, 260 700, 420 620 S 620 520, 700 560" />
      <path d="M-40 680 C 140 600, 280 740, 440 660 S 620 560, 700 600" />
      <path d="M-40 600 C 100 520, 240 660, 400 580 S 600 480, 700 520" />
      <circle cx="500" cy="150" r="120" />
      <circle cx="500" cy="150" r="78" />
      <circle cx="90" cy="240" r="64" />
      <path d="M120 720 C 120 660, 160 620, 210 610 C 205 665, 170 705, 120 720 Z" />
      <path d="M120 720 C 150 680, 175 650, 205 618" />
      <path d="M480 460 C 510 430, 545 430, 565 450 C 545 480, 510 485, 480 460 Z" />
      <path d="M-20 180 C 80 140, 160 200, 240 160" />
      <path d="M-20 220 C 80 180, 160 240, 240 200" />
    </svg>
  );
}

// Shared auth footer (login + register): trust line + discreet links.
// "Aide" / "Confidentialité" open short informational dialogs.
function AuthFooter() {
  const [openDialog, setOpenDialog] = useState(null);

  const close = () => setOpenDialog(null);

  return (
    <>
      <div className="mt-6 flex items-center justify-center gap-1.5 text-xs leading-4 text-inkmuted">
        <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Connexion sécurisée · Vos données de santé sont protégées</span>
      </div>

      <footer className="mt-6 flex items-center justify-center gap-2 border-t border-line pt-4 text-xs text-inkmuted">
        <button
          type="button"
          onClick={() => setOpenDialog('aide')}
          className="rounded px-1 py-0.5 transition-colors duration-150 ease-out hover:text-ink"
        >
          Aide
        </button>
        <span aria-hidden="true">·</span>
        <button
          type="button"
          onClick={() => setOpenDialog('confidentialite')}
          className="rounded px-1 py-0.5 transition-colors duration-150 ease-out hover:text-ink"
        >
          Confidentialité
        </button>
        <span aria-hidden="true">·</span>
        <span>© 2026 Shifa</span>
      </footer>

      <Modal
        open={openDialog === 'aide'}
        onClose={close}
        title="Aide"
        footer={<Button onClick={close}>Compris</Button>}
      >
        <div className="space-y-3 text-sm leading-6 text-inksecondary">
          <p>
            Si vous ne pouvez pas vous connecter, vérifiez d’abord votre adresse e-mail et votre
            mot de passe, puis réessayez.
          </p>
          <p>
            Si le problème persiste, adressez-vous à la réception de la clinique pendant les
            heures d’ouverture : l’équipe pourra vérifier votre compte. Pour les médecins et les
            secrétaires, l’administrateur de la clinique peut aussi réinitialiser le mot de passe.
          </p>
        </div>
      </Modal>

      <Modal
        open={openDialog === 'confidentialite'}
        onClose={close}
        title="Confidentialité"
        footer={<Button onClick={close}>Compris</Button>}
      >
        <div className="space-y-3 text-sm leading-6 text-inksecondary">
          <p>
            Shifa est l’outil interne de gestion de la clinique. Les informations de santé sont
            conservées dans la base de données de la clinique et ne sont accessibles qu’aux
            professionnels autorisés, selon leur rôle.
          </p>
          <p>
            Cette page ne dépose aucun cookie publicitaire. Si vous cochez « Se souvenir de moi »,
            votre session est conservée dans votre navigateur afin de vous éviter de vous
            reconnecter à chaque visite ; sinon, elle reste limitée à l’onglet en cours.
          </p>
        </div>
      </Modal>
    </>
  );
}

// Split-screen auth shell: deep-teal brand panel (left) + form column (right).
export function AuthLayout({ children }) {
  return (
    <div className="grid h-dvh overflow-hidden lg:grid-cols-[minmax(420px,44%)_1fr]">
      {/* Brand panel — deep teal mesh (teal → deeper green, faint sand glow) */}
      <aside
        className="relative hidden flex-col justify-between overflow-hidden px-10 py-10 text-white lg:flex"
        style={{
          background:
            'radial-gradient(640px circle at 88% 8%, rgba(200,161,90,0.20), transparent 55%), radial-gradient(560px circle at 8% 92%, rgba(94,234,212,0.12), transparent 55%), linear-gradient(160deg, #0b3d38 0%, #082f2b 100%)',
        }}
      >
        <BrandPattern />

        <div className="relative">
          <Logo light />
        </div>

        <div className="relative">
          <h2 className="font-display text-[34px] font-medium leading-[42px] text-white">
            La santé de vos patients,
            <br />
            entre de bonnes mains.
          </h2>
          <div className="mt-8 space-y-6">
            {BENEFITS.map((benefit) => (
              <div key={benefit.title} className="flex gap-4">
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-teal-100">
                  <benefit.icon className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
                </span>
                <div>
                  <h3 className="text-sm font-semibold leading-5">{benefit.title}</h3>
                  <p className="mt-0.5 max-w-sm text-sm leading-5 text-teal-100/80">{benefit.text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <p className="relative text-xs text-teal-100/70">
          Shifa — la gestion de votre clinique, en toute simplicité.
        </p>
      </aside>

      {/* Form column — vertically centered (m-auto), 400px max, scrolls when taller */}
      <main className="nice-scroll flex flex-col overflow-y-auto bg-page px-4 py-6 sm:px-8">
        <div className="fade-up m-auto w-full max-w-[400px]">
          {/* Compact brand header (the brand panel is hidden on mobile) */}
          <div className="mb-6 lg:hidden">
            <Logo />
          </div>
          {children}
          <AuthFooter />
        </div>
      </main>
    </div>
  );
}
