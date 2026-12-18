import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CalendarPlus2, Eye, Pencil, Plus, TriangleAlert } from 'lucide-react';
import api from '../../api/axios';
import { useAuth } from '../../context/AuthContext';
import { computeAge, formatDateShortFr, formatPhone } from '../../lib/format';
import { GROUPES_SANGUINS } from '../../validators/patient.validator';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import {
  Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow,
} from '../../components/ui/Table';
import { Pagination } from '../../components/ui/Pagination';
import { SearchInput } from '../../components/ui/SearchInput';
import { Select } from '../../components/ui/Form';
import { Skeleton, EmptyState } from '../../components/ui/Feedback';
import { ActionsMenu } from '../../components/ui/ActionsMenu';
import { PatientFormDrawer } from '../../components/patients/PatientFormDrawer';
import { BookingDialog } from '../../components/rendezvous/BookingDialog';

const PAGE_SIZES = [10, 20, 50];

function fullNameOf(p) {
  return `${p.prenom ?? ''} ${p.nom ?? ''}`.trim();
}

// "7 ans", but "8 mois" under 2 years (from date_naissance).
function formatAgeFr(dateNaissance) {
  if (!dateNaissance) return '—';
  const birth = new Date(`${dateNaissance}T12:00:00`);
  if (Number.isNaN(birth.getTime())) return '—';
  const now = new Date();
  let months = (now.getFullYear() - birth.getFullYear()) * 12 + (now.getMonth() - birth.getMonth());
  if (now.getDate() < birth.getDate()) months -= 1;
  if (months < 0) return '—';
  if (months < 24) return `${months} mois`;
  const years = computeAge(dateNaissance);
  return years === null ? '—' : `${years} ans`;
}

// Relative hint for the Dernière visite tooltip ("il y a 5 semaines").
function derniereVisiteHint(dateStr) {
  const d = new Date(`${dateStr}T12:00:00`);
  const now = new Date();
  const dayMs = 86400000;
  const startOf = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOf(now) - startOf(d)) / dayMs);
  if (days <= 0) return "aujourd'hui";
  if (days === 1) return 'hier';
  if (days < 7) return `il y a ${days} jours`;
  if (days < 30) {
    const weeks = Math.max(1, Math.floor(days / 7));
    return `il y a ${weeks} semaine${weeks > 1 ? 's' : ''}`;
  }
  if (days < 365) {
    const months = Math.max(1, Math.floor(days / 30));
    return `il y a ${months} mois`;
  }
  const years = Math.floor(days / 365);
  return `il y a ${years} an${years > 1 ? 's' : ''}`;
}

function CompteBadge({ patient }) {
  const statut = patient.compte_statut ?? (patient.has_account ? 'actif' : 'aucun');
  if (statut === 'actif') return <Badge variant="green">Compte actif</Badge>;
  if (statut === 'desactive') return <Badge variant="amber">Compte désactivé</Badge>;
  return <Badge variant="slate">Sans compte</Badge>;
}

function DerniereVisite({ date }) {
  if (!date) return <span className="text-inkmuted">Jamais venu</span>;
  return (
    <span className="tabular-nums" title={derniereVisiteHint(date)}>
      {formatDateShortFr(`${date}T12:00:00`)}
    </span>
  );
}

export function PatientsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [bookingPatient, setBookingPatient] = useState(null);

  const page = Math.max(1, Number(searchParams.get('page')) || 1);
  const search = searchParams.get('search') ?? '';
  const groupe = searchParams.get('groupe_sanguin') ?? '';
  const compte = searchParams.get('compte') ?? '';
  const sort = searchParams.get('sort') ?? 'nom';
  const dir = searchParams.get('dir') === 'desc' ? 'desc' : 'asc';
  const limitParam = Number(searchParams.get('limit'));
  const limit = PAGE_SIZES.includes(limitParam) ? limitParam : 20;

  const canWrite = user?.role === 'admin' || user?.role === 'secretaire';

  const updateParams = (updates) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(updates)) {
      if (value === '' || value === null || value === undefined) next.delete(key);
      else next.set(key, String(value));
    }
    setSearchParams(next, { replace: true });
  };

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['patients', page, limit, search, groupe, compte, sort, dir],
    queryFn: async () =>
      (await api.get('/patients', {
        params: {
          page, limit, tri: sort, ordre: dir,
          ...(search ? { search } : {}),
          ...(groupe ? { groupe_sanguin: groupe } : {}),
          ...(compte ? { compte } : {}),
        },
      })).data.data,
  });

  const rows = data?.patients ?? [];

  const toggleSort = (keyName) => {
    if (sort === keyName) {
      updateParams({ sort: keyName, dir: dir === 'asc' ? 'desc' : 'asc', page: '' });
    } else {
      updateParams({ sort: keyName, dir: 'asc', page: '' });
    }
  };

  const total = data?.total ?? 0;
  const totalPages = data?.totalPages ?? 1;
  const sortDirFor = (keyName) => (sort === keyName ? dir : undefined);

  const patientActions = (patient) => [
    { label: 'Voir le dossier', icon: Eye, onClick: () => navigate(`/patients/${patient.id}`) },
    ...(canWrite
      ? [
          { label: 'Prendre rendez-vous', icon: CalendarPlus2, onClick: () => setBookingPatient(patient) },
          { label: 'Modifier', icon: Pencil, onClick: () => navigate(`/patients/${patient.id}`) },
        ]
      : []),
  ];

  const rowKeyDown = (id) => (e) => {
    if (e.key === 'Enter' && e.target === e.currentTarget) {
      e.preventDefault();
      navigate(`/patients/${id}`);
    }
  };

  return (
    <div>
      <PageHeader
        title="Patients"
        description="Recherchez, consultez et créez les dossiers patients de la clinique."
        actions={
          canWrite ? (
            <Button icon={Plus} onClick={() => setDrawerOpen(true)}>Nouveau patient</Button>
          ) : undefined
        }
      />

      {/* Toolbar */}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SearchInput
          value={search}
          onChange={(v) => updateParams({ search: v, page: '' })}
          placeholder="Nom, CIN ou téléphone"
          label="Rechercher un patient"
          className="min-w-[220px] flex-1 sm:max-w-sm"
        />
        <div className="w-44">
          <Select
            aria-label="Filtrer par groupe sanguin"
            value={groupe}
            onChange={(e) => updateParams({ groupe_sanguin: e.target.value, page: '' })}
          >
            <option value="">Tous les groupes</option>
            {GROUPES_SANGUINS.map((g) => (
              <option key={g} value={g}>{g}</option>
            ))}
          </Select>
        </div>
        <div className="w-48">
          <Select
            aria-label="Filtrer par compte"
            value={compte}
            onChange={(e) => updateParams({ compte: e.target.value, page: '' })}
          >
            <option value="">Tous</option>
            <option value="actif">Compte actif</option>
            <option value="desactive">Compte désactivé</option>
            <option value="aucun">Sans compte</option>
          </Select>
        </div>
        <span className="ml-auto text-sm tabular-nums text-inkmuted" role="status">
          {isPending ? '…' : `${total} patient${total > 1 ? 's' : ''}`}
        </span>
      </div>

      <Card>
        {/* Desktop table */}
        <div className="hidden md:block">
          <Table wrapperClassName="max-h-[65vh] overflow-y-auto">
            <TableHead>
              <TableRow className="hover:bg-transparent">
                <TableHeaderCell sortDirection={sortDirFor('nom')} onSort={() => toggleSort('nom')}>Patient</TableHeaderCell>
                <TableHeaderCell>Téléphone</TableHeaderCell>
                <TableHeaderCell sortDirection={sortDirFor('age')} onSort={() => toggleSort('age')}>Âge</TableHeaderCell>
                <TableHeaderCell sortDirection={sortDirFor('groupe_sanguin')} onSort={() => toggleSort('groupe_sanguin')}>Groupe sanguin</TableHeaderCell>
                <TableHeaderCell>Mutuelle</TableHeaderCell>
                <TableHeaderCell sortDirection={sortDirFor('derniere_visite')} onSort={() => toggleSort('derniere_visite')}>Dernière visite</TableHeaderCell>
                <TableHeaderCell>Compte</TableHeaderCell>
                <TableHeaderCell className="w-16 text-right">Actions</TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {isPending ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <TableRow key={i} className="hover:bg-transparent">
                    <TableCell colSpan={8}><Skeleton className="h-9 w-full" /></TableCell>
                  </TableRow>
                ))
              ) : rows.map((patient) => (
                <TableRow
                  key={patient.id}
                  tabIndex={0}
                  role="link"
                  aria-label={`Voir le dossier de ${fullNameOf(patient)}`}
                  className="cursor-pointer"
                  onClick={() => navigate(`/patients/${patient.id}`)}
                  onKeyDown={rowKeyDown(patient.id)}
                >
                  <TableCell>
                    <span className="flex items-center gap-3">
                      <Avatar name={fullNameOf(patient)} />
                      <span className="leading-tight">
                        <span className="block text-sm font-medium text-ink">{fullNameOf(patient)}</span>
                        <span className="block text-xs tabular-nums text-inkmuted">
                          {patient.cin ? `CIN ${patient.cin}` : 'Sans CIN'}
                        </span>
                      </span>
                    </span>
                  </TableCell>
                  <TableCell className="tabular-nums">{formatPhone(patient.telephone)}</TableCell>
                  <TableCell className="tabular-nums">{formatAgeFr(patient.date_naissance)}</TableCell>
                  <TableCell>{patient.groupe_sanguin ?? '—'}</TableCell>
                  <TableCell>{patient.mutuelle ?? '—'}</TableCell>
                  <TableCell><DerniereVisite date={patient.derniere_visite} /></TableCell>
                  <TableCell><CompteBadge patient={patient} /></TableCell>
                  <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                    <span className="[&>div>button]:text-ink [&>div>button:hover]:text-primary-hover">
                      <ActionsMenu label={`Actions pour ${fullNameOf(patient)}`} items={patientActions(patient)} />
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        {/* Mobile stacked cards */}
        <div className="divide-y divide-line md:hidden">
          {isPending ? (
            <div className="space-y-3 p-4"><Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" /></div>
          ) : rows.map((patient) => (
            <div
              key={patient.id}
              tabIndex={0}
              role="link"
              aria-label={`Voir le dossier de ${fullNameOf(patient)}`}
              className="flex cursor-pointer items-start gap-3 px-4 py-3.5 transition-colors duration-150 ease-out hover:bg-surfacemuted/70"
              onClick={() => navigate(`/patients/${patient.id}`)}
              onKeyDown={rowKeyDown(patient.id)}
            >
              <Avatar name={fullNameOf(patient)} />
              <div className="min-w-0 flex-1 leading-tight">
                <span className="text-sm font-medium text-ink">{fullNameOf(patient)}</span>
                <p className="mt-0.5 text-xs tabular-nums text-inkmuted">
                  {patient.cin ? `CIN ${patient.cin} · ` : ''}{formatPhone(patient.telephone)}
                </p>
                <p className="mt-1 text-xs text-inksecondary">
                  {patient.date_naissance ? `${formatAgeFr(patient.date_naissance)} · ` : ''}
                  {patient.groupe_sanguin ?? 'Groupe inconnu'}
                  {patient.mutuelle ? ` · ${patient.mutuelle}` : ''}
                </p>
                <p className="mt-1 text-xs text-inksecondary">
                  <span className="text-inkmuted">Dernière visite : </span>
                  <DerniereVisite date={patient.derniere_visite} />
                </p>
                <span className="mt-1.5 inline-block">
                  <CompteBadge patient={patient} />
                </span>
              </div>
              <span
                className="[&>div>button]:text-ink [&>div>button:hover]:text-primary-hover"
                onClick={(e) => e.stopPropagation()}
              >
                <ActionsMenu label={`Actions pour ${fullNameOf(patient)}`} items={patientActions(patient)} />
              </span>
            </div>
          ))}
        </div>

        {/* Footer: pagination + states */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3">
          <span className="text-sm tabular-nums text-inkmuted">
            {total > 0 ? `${(page - 1) * limit + 1}–${Math.min(page * limit, total)} sur ${total}` : '0 patient'}
          </span>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <label htmlFor="patients-page-size" className="text-xs text-inkmuted">
                Par page
              </label>
              <div className="w-20">
                <Select
                  id="patients-page-size"
                  aria-label="Patients par page"
                  value={limit}
                  onChange={(e) => updateParams({ limit: e.target.value, page: '' })}
                >
                  {PAGE_SIZES.map((size) => (
                    <option key={size} value={size}>{size}</option>
                  ))}
                </Select>
              </div>
            </div>
            <Pagination page={page} totalPages={totalPages} onChange={(p) => updateParams({ page: p })} />
          </div>
        </div>
      </Card>

      {!isPending && !isError && rows.length === 0 && (search || groupe || compte) ? (
        <div className="mt-4">
          <EmptyState
            illustrated
            title="Aucun patient ne correspond à votre recherche"
            description="Aucun patient ne correspond à ces critères. Modifiez votre recherche ou vos filtres."
            action={
              <Button variant="secondary" onClick={() => updateParams({ search: '', groupe_sanguin: '', compte: '', page: '' })}>
                Réinitialiser les filtres
              </Button>
            }
          />
        </div>
      ) : null}

      {!isPending && !isError && rows.length === 0 && !search && !groupe && !compte && total === 0 ? (
        <div className="mt-4">
          <EmptyState
            illustrated
            title="Aucun patient enregistré"
            description="La clinique n'a encore aucun dossier patient. Créez le premier patient pour commencer."
            action={
              canWrite ? (
                <Button icon={Plus} onClick={() => setDrawerOpen(true)}>Nouveau patient</Button>
              ) : undefined
            }
          />
        </div>
      ) : null}

      {isError ? (
        <div className="mt-4">
          <EmptyState
            icon={TriangleAlert}
            title="Impossible de charger les patients"
            description="Une erreur est survenue lors de la récupération. Vérifiez votre connexion, puis réessayez."
            action={<Button variant="secondary" onClick={() => refetch()}>Réessayer</Button>}
          />
        </div>
      ) : null}

      <PatientFormDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} />
      <BookingDialog
        open={Boolean(bookingPatient)}
        onClose={() => setBookingPatient(null)}
        initialPatient={bookingPatient}
      />
    </div>
  );
}
