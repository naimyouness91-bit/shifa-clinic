import { useMemo, useState } from 'react';
import {
  Bell, CalendarCheck2, Moon, MoreHorizontal, Plus, Search, Stethoscope, Sun, Users, Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  Avatar, Badge, Button, Card, CardContent, CardHeader, CardTitle, Checkbox, ConfirmDialog,
  DateField, Drawer, EmptyState, FormField, Input, Modal, PageHeader, Pagination, SearchInput,
  Select, Skeleton, Spinner, StatCard, StatusBadge, Table, TableBody, TableCell, TableHead,
  TableHeaderCell, TableRow, Tabs, Textarea, Tooltip,
} from '../../components/ui';
import { formatDateFr, formatMoney, formatPhone } from '../../lib/format';
import { getGreeting } from '../../lib/greeting';
import { useTheme } from '../../context/ThemeContext';
import { ConsultationsBar, RevenueAreaChart, RdvStatusDonut } from '../dashboards/charts';

const SAMPLE_ROWS = [
  { id: 1, patient: 'Sara Benali', medecin: 'Dr Yasmine El Fassi', specialite: 'Pédiatrie', date: '2026-12-16T09:00:00', statut: 'confirme', montant: 250 },
  { id: 2, patient: 'Youssef Alaoui', medecin: 'Dr Karim Mansouri', specialite: 'Dermatologie', date: '2026-12-16T09:30:00', statut: 'en_attente', montant: 350 },
  { id: 3, patient: 'Khadija Bennani', medecin: 'Dr Salma Benjelloun', specialite: 'Gynécologie', date: '2026-12-16T10:00:00', statut: 'termine', montant: 400 },
  { id: 4, patient: 'Mehdi Idrissi', medecin: 'Dr Omar Chraïbi', specialite: 'Dentisterie', date: '2026-12-16T11:30:00', statut: 'annule', montant: 300 },
  { id: 5, patient: 'Imane Haddad', medecin: 'Dr Sara Alami', specialite: 'Cardiologie', date: '2026-12-16T14:00:00', statut: 'absent', montant: 300 },
];

function Section({ title, description, children }) {
  return (
    <section className="mt-10">
      <h2 className="text-[17px] font-semibold leading-6 text-ink">{title}</h2>
      {description ? <p className="mt-1 text-sm text-inksecondary">{description}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function DesignPage() {
  const { isDark, toggleTheme } = useTheme();
  const [modalOpen, setModalOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [tab, setTab] = useState('patients');
  const [page, setPage] = useState(2);
  const [sort, setSort] = useState({ key: 'date', dir: 'asc' });
  const [search, setSearch] = useState('');
  const [loadingDemo, setLoadingDemo] = useState(false);

  const rows = useMemo(() => {
    const filtered = SAMPLE_ROWS.filter((r) =>
      `${r.patient} ${r.medecin}`.toLowerCase().includes(search.toLowerCase())
    );
    return [...filtered].sort((a, b) => {
      const av = a[sort.key]; const bv = b[sort.key];
      return sort.dir === 'asc' ? String(av).localeCompare(String(bv)) : String(bv).localeCompare(String(av));
    });
  }, [search, sort]);

  const toggleSort = (key) =>
    setSort((s) => ({ key, dir: s.key === key && s.dir === 'asc' ? 'desc' : 'asc' }));

  return (
    <div className="h-dvh overflow-y-auto nice-scroll">
      <div className="mx-auto w-full max-w-[1280px] px-6 py-6">
      <PageHeader
        title="Design system Shifa"
        description="Page de revue des composants (développement uniquement) : tokens, variantes et états."
        actions={
          <>
            <Badge variant="teal">/design — dev uniquement</Badge>
            <Button variant="secondary" icon={isDark ? Sun : Moon} onClick={toggleTheme}>
              {isDark ? 'Mode clair' : 'Mode sombre'}
            </Button>
          </>
        }
      />

      {import.meta.env.DEV ? (
        <Section
          title="Comptes de test"
          description="Comptes de démonstration seedés (mot de passe identique pour tous) — visible uniquement en développement."
        >
          <Card>
            <CardContent>
              <div className="space-y-2">
                {[
                  ['Administrateur', 'admin@clinique.ma', 'Test1234!'],
                  ['Secrétaire', 'secretaire@clinique.ma', 'Test1234!'],
                  ['Médecin', 'dr.alami@clinique.ma', 'Test1234!'],
                  ['Médecin', 'dr.benani@clinique.ma', 'Test1234!'],
                  ['Patiente', 'patient1@test.ma', 'Test1234!'],
                  ['Patient', 'patient2@test.ma', 'Test1234!'],
                  ['Patient', 'patient3@test.ma', 'Test1234!'],
                ].map(([role, email, password]) => (
                  <div key={email} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                    <span className="w-32 shrink-0 font-medium text-ink">{role}</span>
                    <span className="text-inksecondary">{email}</span>
                    <span className="text-inkmuted">· mot de passe : {password}</span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </Section>
      ) : null}

      <Section title="Boutons" description="Variantes primary, secondary, ghost, danger ; taille icon uniquement ; état de chargement.">
        <div className="flex flex-wrap items-center gap-2">
          <Button>Primaire</Button>
          <Button variant="secondary">Secondaire</Button>
          <Button variant="ghost">Fantôme</Button>
          <Button variant="danger">Danger</Button>
          <Button icon={Plus}>Avec icône</Button>
          <Button size="sm">Petit</Button>
          <Button size="lg">Grand</Button>
          <Button size="icon" iconOnlyLabel="Plus d'actions" icon={MoreHorizontal} variant="ghost" />
          <Button
            variant="secondary"
            loading={loadingDemo}
            onClick={() => {
              setLoadingDemo(true);
              setTimeout(() => setLoadingDemo(false), 1200);
            }}
          >
            {loadingDemo ? 'Chargement…' : 'État de chargement'}
          </Button>
          <Button disabled>Désactivé</Button>
          <Tooltip label="Infobulle au survol">
            <Button variant="ghost" size="icon" iconOnlyLabel="Notifications" icon={Bell} />
          </Tooltip>
        </div>
      </Section>

      <Section title="Formulaires" description="Input, Textarea, Select, Checkbox, DateField, SearchInput avec debounce, erreurs en ligne (français).">
        <Card>
          <CardContent>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Nom complet" htmlFor="demo-nom" required error="Le nom est requis.">
                <Input id="demo-nom" placeholder="Sara Benali" hasError />
              </FormField>
              <FormField label="Téléphone" htmlFor="demo-tel" description={`Exemple formaté : ${formatPhone('0612345678')}`}>
                <Input id="demo-tel" placeholder="06 12 34 56 78" />
              </FormField>
              <FormField label="Spécialité" htmlFor="demo-spec">
                <Select id="demo-spec" defaultValue="cardio">
                  <option value="cardio">Cardiologie</option>
                  <option value="ped">Pédiatrie</option>
                  <option value="gyne">Gynécologie</option>
                </Select>
              </FormField>
              <FormField label="Date de naissance" htmlFor="demo-date">
                <DateField id="demo-date" defaultValue="1990-05-12" />
              </FormField>
              <FormField label="Recherche (debounce 300 ms)" htmlFor="demo-search">
                <SearchInput value={search} onChange={setSearch} placeholder="Rechercher un patient…" />
              </FormField>
              <FormField label="Notes" htmlFor="demo-notes">
                <Textarea id="demo-notes" placeholder="Notes cliniques…" />
              </FormField>
            </div>
            <div className="mt-4 flex flex-wrap gap-5">
              <Checkbox label="Activer les rappels SMS" defaultChecked />
              <Checkbox label="Dossier vérifié" />
              <Checkbox label="Désactivé" disabled />
            </div>
            <p className="mt-3 text-xs leading-4 text-inkmuted" aria-live="polite">
              Recherche actuelle : « {search || '—'} »
            </p>
          </CardContent>
        </Card>
      </Section>

      <Section title="Badges et statuts" description="Statuts rendez-vous (en_attente ambre, confirme teal, termine slate, annule rouge, absent orange) et paiements.">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status="en_attente" />
          <StatusBadge status="confirme" />
          <StatusBadge status="termine" />
          <StatusBadge status="annule" />
          <StatusBadge status="absent" />
          <span className="mx-2 h-5 w-px bg-line" aria-hidden="true" />
          <StatusBadge kind="paiement" status="paye" />
          <StatusBadge kind="paiement" status="partiel" />
          <StatusBadge kind="paiement" status="impaye" />
          <span className="mx-2 h-5 w-px bg-line" aria-hidden="true" />
          <Badge variant="sky">Information</Badge>
          <Badge variant="green">Succès</Badge>
        </div>
      </Section>

      <Section title="Cartes statistiques" description="StatCard avec chargement (squelettes), valeur, variation et icône. Montants au format fr-MA.">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Patients" value="43" icon={Users} delta="+4" deltaLabel="ce mois" />
          <StatCard label="Revenus ce mois" value={11207.35} formatValue={formatMoney} icon={Wallet} delta="+3,5 %" deltaLabel="vs mois dernier" trend={[2100, 3400, 3550, 6480, 7551, 10825]} />
          <StatCard label="Rendez-vous aujourd'hui" value="6" icon={CalendarCheck2} />
          <StatCard label="Consultations" value={<Skeleton className="h-8 w-24" />} loading icon={Stethoscope} />
        </div>
      </Section>

      <Section title="Tableau" description="En-tête collant, survol de ligne, tri au clic, montants tabulaires.">
        <Card>
          <CardHeader className="flex items-center justify-between">
            <CardTitle>Rendez-vous du jour</CardTitle>
            <span className="text-sm text-inkmuted">{formatDateFr('2026-12-16')}</span>
          </CardHeader>
          <Table>
            <TableHead>
              <TableRow className="hover:bg-transparent">
                <TableHeaderCell>Patient</TableHeaderCell>
                <TableHeaderCell>Médecin</TableHeaderCell>
                <TableHeaderCell sortDirection={sort.dir} onSort={() => toggleSort('date')}>Date</TableHeaderCell>
                <TableHeaderCell>Statut</TableHeaderCell>
                <TableHeaderCell numeric>Montant</TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>
                    <span className="inline-flex items-center gap-2.5">
                      <Avatar name={row.patient} size="sm" />
                      <span className="font-medium">{row.patient}</span>
                    </span>
                  </TableCell>
                  <TableCell>
                    {row.medecin}
                    <span className="block text-xs text-inkmuted">{row.specialite}</span>
                  </TableCell>
                  <TableCell className="tabular-nums">{formatDateFr(row.date)}</TableCell>
                  <TableCell><StatusBadge status={row.statut} /></TableCell>
                  <TableCell numeric>{formatMoney(row.montant)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="flex items-center justify-between border-t border-line px-4 py-3">
            <span className="text-sm tabular-nums text-inkmuted">5 éléments</span>
            <Pagination page={page} totalPages={4} onChange={setPage} />
          </div>
        </Card>
      </Section>

      <Section title="Onglets, modale, confirmation, tiroir, état vide" description="Navigation par onglets et surcouches accessibles (Échap pour fermer).">
        <Card>
          <CardContent>
            <Tabs
              tabs={[
                { id: 'patients', label: 'Patients' },
                { id: 'rdv', label: 'Rendez-vous' },
                { id: 'paiements', label: 'Paiements' },
              ]}
              value={tab}
              onChange={setTab}
            />
            <p className="mt-4 text-sm text-inksecondary" role="status">
              Onglet actif : {tab} — page {page}.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => setModalOpen(true)}>Ouvrir la modale</Button>
              <Button variant="secondary" onClick={() => setConfirmOpen(true)}>Boîte de confirmation</Button>
              <Button variant="secondary" onClick={() => setDrawerOpen(true)}>Ouvrir le tiroir</Button>
              <Button variant="ghost" onClick={() => toast.success('Action enregistrée.')}>Tester un toast</Button>
            </div>
          </CardContent>
        </Card>

        <div className="mt-4">
          <EmptyState
            icon={Users}
            title="Aucun patient trouvé"
            description="Aucun résultat pour cette recherche. Essayez un autre nom, un numéro de téléphone ou un CIN."
            action={<Button variant="secondary" onClick={() => setSearch('')}>Effacer la recherche</Button>}
          />
        </div>

        <div className="mt-4 flex items-center gap-3" aria-label="Chargement">
          <Spinner className="h-5 w-5 text-primary" />
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-4 w-64" />
        </div>
      </Section>

      <Section title="Typographie et couleurs" description="Fraunces (titres et chiffres vedettes) et Inter (UI) ; titres 30/38, sections 17/24, corps 14/22, légendes 12/16 ; chiffres tabulaires.">
        <Card>
          <CardContent className="space-y-2">
            <p className="font-display text-[30px] font-medium leading-[38px]">Titre de page — Fraunces 30/38</p>
            <p className="font-display text-[34px] font-medium leading-10 tabular-nums">{formatMoney(11207.35)}</p>
            <p className="text-[17px] font-semibold leading-6">Titre de section — Inter 17/24 semibold</p>
            <p className="text-sm leading-[22px]">Texte courant — 14/22. Les montants : {formatMoney(300)} · {formatMoney(11207.35)} · Téléphone : {formatPhone('0661234567')}.</p>
            <p className="text-xs leading-4 tracking-[0.01em] text-inkmuted">Légende — 12/16 atténuée. Rendez-vous le {formatDateFr('2026-12-16')} à 14:30.</p>
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">Étiquette de groupe — 11px, +0.08em</p>
            <div className="flex flex-wrap gap-2 pt-2">
              <Badge variant="teal">Primaire #0f766e</Badge>
              <Badge variant="sky">Info</Badge>
              <Badge variant="amber">Attention</Badge>
              <Badge variant="red">Danger</Badge>
              <Badge variant="green">Succès</Badge>
              <Badge variant="orange">Sable</Badge>
              <Badge variant="slate">Neutre</Badge>
            </div>
          </CardContent>
        </Card>
      </Section>

      <Section title="Graphiques" description="Palette Shifa, grille douce, infobulles élégantes, aucune animation superflue.">
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader><CardTitle>Revenus — 6 mois</CardTitle></CardHeader>
            <CardContent>
              <RevenueAreaChart data={[
                { mois: '2026-07', total: 3550.87 }, { mois: '2026-08', total: 3800.87 },
                { mois: '2026-09', total: 6480.01 }, { mois: '2026-10', total: 7551.36 },
                { mois: '2026-11', total: 10825.22 }, { mois: '2026-12', total: 11207.35 },
              ]} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Rendez-vous par statut</CardTitle></CardHeader>
            <CardContent>
              <RdvStatusDonut data={[
                { statut: 'en_attente', total: 5 }, { statut: 'confirme', total: 13 },
                { statut: 'termine', total: 185 }, { statut: 'annule', total: 24 }, { statut: 'absent', total: 28 },
              ]} />
            </CardContent>
          </Card>
        </div>
        <Card className="mt-4">
          <CardHeader><CardTitle>Consultations par médecin</CardTitle></CardHeader>
          <CardContent>
            <ConsultationsBar data={[
              { label: 'Dr Karim Mansouri', consultations: 41 },
              { label: 'Dr Sara Alami', consultations: 38 },
              { label: 'Dr Omar Chraïbi', consultations: 33 },
            ]} />
          </CardContent>
        </Card>
      </Section>

      <Section title="Aperçu du mode sombre" description="Le même écran sous la classe « dark » : canvas chaud #0E1513, surfaces #141D1A, bordures #24302C. Basculez aussi via le bouton en haut de page.">
        <div className="dark rounded-card border border-line bg-page p-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Card>
              <CardContent>
                <p className="font-display text-xl font-medium text-ink">{getGreeting()}, Dr Sara Alami</p>
                <p className="mt-1 text-sm leading-[22px] text-inksecondary">Vous avez 6 rendez-vous aujourd'hui, le prochain est à 09:30 avec Imane Berrada.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button size="sm">Confirmer</Button>
                  <Button size="sm" variant="secondary">Reporter</Button>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex h-full flex-col justify-center gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status="confirme" />
                  <StatusBadge kind="paiement" status="impaye" />
                  <Badge variant="orange">Sable</Badge>
                </div>
                <p className="tabular-nums text-sm text-inksecondary">{formatMoney(11207.35)} ce mois-ci</p>
              </CardContent>
            </Card>
          </div>
        </div>
      </Section>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Nouveau rendez-vous"
        description="Exemple de fenêtre modale avec pied d'actions."
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>Annuler</Button>
            <Button onClick={() => { setModalOpen(false); toast.success('Rendez-vous enregistré.'); }}>Enregistrer</Button>
          </>
        }
      >
        <p className="text-sm leading-5 text-inksecondary">
          Contenu de démonstration : la modale piége le focus visuel, se ferme avec Échap ou le bouton de fermeture, et respecte le mouvement réduit.
        </p>
      </Modal>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="Annuler ce rendez-vous ?"
        description="Le rendez-vous de Sara Benali avec le Dr Yasmine El Fassi sera annulé. Cette action est irréversible."
        confirmLabel="Oui, annuler"
        danger
        onConfirm={() => {
          setConfirmOpen(false);
          toast.success('Rendez-vous annulé.');
        }}
      />

      <Drawer open={drawerOpen} onClose={() => setDrawerOpen(false)} title="Détails du rendez-vous">
        <div className="space-y-3 text-sm leading-5 text-inksecondary">
          <p><span className="font-medium text-ink">Patiente :</span> Sara Benali</p>
          <p><span className="font-medium text-ink">Médecin :</span> Dr Yasmine El Fassi — Pédiatrie</p>
          <p><span className="font-medium text-ink">Date :</span> {formatDateFr('2026-12-16')} à 09:00</p>
          <p><span className="font-medium text-ink">Montant :</span> {formatMoney(250)}</p>
          <StatusBadge status="confirme" />
        </div>
      </Drawer>
      </div>
    </div>
  );
}
