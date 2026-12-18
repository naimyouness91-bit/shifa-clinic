import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BarChart3, ChevronLeft, Power, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import api, { getApiErrorMessage } from '../../api/axios';
import { formatDisplayName } from '../../lib/roles';
import { formatDateShortFr, formatMoney, formatPhone } from '../../lib/format';
import { CHART_COLORS } from '../../lib/chartPalette';
import { updateMedecinSchema } from '../../validators/admin.validator';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Tabs } from '../../components/ui/Tabs';
import { ConfirmDialog } from '../../components/ui/Modal';
import { FormField, Input, Select, Textarea } from '../../components/ui/Form';
import { Skeleton, EmptyState } from '../../components/ui/Feedback';
import { StatCard } from '../../components/ui/StatCard';
import { Tooltip as UiTooltip } from '../../components/ui/Tooltip';
import { ChartTooltip } from '../dashboards/charts';
import { HorairesEditor } from '../../components/admin/HorairesEditor';

function ActiviteTab({ medecinId, medecin }) {
  const statsMedQ = useQuery({
    queryKey: ['stats', 'consultations-par-medecin'],
    queryFn: async () => (await api.get('/stats/consultations-par-medecin')).data.data,
  });
  const rdvsQ = useQuery({
    queryKey: ['rendez-vous', 'medecin-activite', medecinId],
    queryFn: async () => (await api.get('/rendez-vous', { params: { medecin_id: medecinId, page: 1, limit: 100 } })).data.data,
  });
  const consultationsQ = useQuery({
    queryKey: ['consultations', 'medecin-activite', medecinId],
    queryFn: async () => (await api.get('/consultations', { params: { medecin_id: medecinId, page: 1, limit: 100 } })).data.data,
  });

  const row = (statsMedQ.data?.medecins ?? []).find((m) => m.medecin_id === medecinId);
  const rdvs = rdvsQ.data?.rendez_vous ?? [];
  const now = new Date();
  const upcoming = rdvs.filter((r) => new Date(r.date_debut) >= now && r.statut !== 'annule').length;
  const annules = rdvs.filter((r) => r.statut === 'annule').length;
  const tauxAnnulation = rdvs.length ? Math.round((annules / rdvs.length) * 1000) / 10 : 0;

  // RDV per day over the last 14 days (derived from the RDV list).
  const perDay = useMemo(() => {
    const counts = new Map();
    for (const rdv of rdvs) {
      const key = String(rdv.date_debut).slice(0, 10);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return Array.from({ length: 14 }, (_, i) => {
      const d = new Date();
      d.setDate(d.getDate() - (13 - i));
      const pad = (n) => String(n).padStart(2, '0');
      const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      return { jour: `${key.slice(8)}`, total: counts.get(key) ?? 0 };
    });
  }, [rdvs]);

  const loading = statsMedQ.isPending || rdvsQ.isPending || consultationsQ.isPending;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Consultations (total)" value={row?.consultations} icon={BarChart3} loading={loading} />
        <StatCard label="Revenus générés" value={row?.revenue} formatValue={formatMoney} icon={BarChart3} loading={loading} />
        <StatCard label="Rendez-vous à venir" value={rdvsQ.data ? upcoming : undefined} icon={BarChart3} loading={loading} />
        <StatCard label="Taux d'annulation" value={rdvsQ.data ? `${String(tauxAnnulation).replace('.', ',')} %` : undefined} icon={BarChart3} loading={loading} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Rendez-vous par jour — 14 derniers jours</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <Skeleton className="h-[220px] w-full" />
          ) : rdvs.length === 0 ? (
            <EmptyState illustrated title="Aucun rendez-vous" description="Ce médecin n'a encore aucun rendez-vous enregistré." />
          ) : (
            <div className="h-[220px] w-full" role="img" aria-label="Graphique des rendez-vous par jour des 14 derniers jours">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={perDay} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
                  <CartesianGrid vertical={false} stroke={CHART_COLORS.grid} strokeDasharray="3 6" />
                  <XAxis dataKey="jour" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: CHART_COLORS.axis }} dy={6} interval={1} />
                  <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: CHART_COLORS.axis }} />
                  <Tooltip content={<ChartTooltip />} cursor={{ fill: CHART_COLORS.tealSoft, fillOpacity: 0.5 }} />
                  <Bar dataKey="total" name="Rendez-vous" fill={CHART_COLORS.teal} radius={[6, 6, 0, 0]} barSize={16} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      <p className="text-xs text-inkmuted">
        Consultations enregistrées : {consultationsQ.data?.total ?? '—'} · Revenus mesurés sur les paiements payés/partiels liés à ses consultations.
      </p>
    </div>
  );
}

export function MedecinDetailPage() {
  const { id } = useParams();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [confirmActif, setConfirmActif] = useState(false);

  const tab = searchParams.get('tab') ?? 'profil';
  const setTab = (next) => {
    const params = new URLSearchParams(searchParams);
    if (next === 'profil') params.delete('tab');
    else params.set('tab', next);
    setSearchParams(params, { replace: true });
  };

  const detailQ = useQuery({
    queryKey: ['medecins', id],
    queryFn: async () => (await api.get(`/medecins/${id}`)).data.data.medecin,
  });
  const medecin = detailQ.data;

  const specialitesQ = useQuery({
    queryKey: ['specialites'],
    queryFn: async () => (await api.get('/specialites')).data.data,
  });
  const specialites = specialitesQ.data?.specialites ?? [];

  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(updateMedecinSchema), mode: 'onBlur' });

  useEffect(() => {
    if (medecin) {
      reset({
        nom: medecin.nom ?? '',
        prenom: medecin.prenom ?? '',
        email: medecin.email ?? '',
        telephone: medecin.telephone ?? '',
        specialite_id: medecin.specialite_id ?? '',
        numero_ordre: medecin.numero_ordre ?? '',
        tarif_consultation: medecin.tarif_consultation ?? '',
        bio: medecin.bio ?? '',
      });
    }
  }, [medecin, reset]);

  const updateMutation = useMutation({
    mutationFn: async (values) => {
      const payload = { ...values };
      if (payload.specialite_id !== '' && payload.specialite_id !== undefined) payload.specialite_id = Number(payload.specialite_id);
      else delete payload.specialite_id;
      if (payload.tarif_consultation !== '' && payload.tarif_consultation !== undefined) payload.tarif_consultation = Number(payload.tarif_consultation);
      else delete payload.tarif_consultation;
      if (!payload.telephone) delete payload.telephone;
      if (payload.bio === '') payload.bio = null;
      return (await api.put(`/medecins/${id}`, payload)).data.data.medecin;
    },
    onSuccess: () => {
      toast.success('Médecin mis à jour avec succès.');
      queryClient.invalidateQueries({ queryKey: ['medecins', id] });
      queryClient.invalidateQueries({ queryKey: ['medecins'] });
    },
    onError: (error) => {
      if (error?.response?.status === 409) {
        const message = getApiErrorMessage(error, 'Conflit lors de la modification.');
        if (/numéro d'ordre/i.test(message)) setError('numero_ordre', { type: 'manual', message });
        else setError('email', { type: 'manual', message });
      } else {
        toast.error(getApiErrorMessage(error, 'La mise à jour a échoué.'));
      }
    },
  });

  const actifMutation = useMutation({
    mutationFn: async (next) => (await api.patch(`/medecins/${id}/actif`, { actif: next })).data.data.medecin,
    onSuccess: (_data, next) => {
      toast.success(next ? 'Médecin activé avec succès.' : 'Médecin désactivé avec succès.');
      queryClient.invalidateQueries({ queryKey: ['medecins'] });
    },
    onError: (error) => toast.error(getApiErrorMessage(error, 'La modification du statut a échoué.')),
  });

  const horairesMutation = useMutation({
    mutationFn: async (horaires) => (await api.put(`/medecins/${id}/horaires`, { horaires })).data.data,
    onSuccess: () => {
      toast.success('Horaires enregistrés avec succès.');
      queryClient.invalidateQueries({ queryKey: ['medecins', id] });
    },
    onError: (error) => toast.error(getApiErrorMessage(error, "L'enregistrement des horaires a échoué.")),
  });

  return (
    <div>
      <Link
        to="/admin/medecins"
        className="mb-4 inline-flex items-center gap-1 rounded-control text-sm font-medium text-inksecondary transition-colors duration-150 ease-out hover:text-ink"
      >
        <ChevronLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        Retour aux médecins
      </Link>

      {detailQ.isPending ? (
        <div className="space-y-4">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : detailQ.isError || !medecin ? (
        <EmptyState icon={TriangleAlert} title="Médecin introuvable" description={getApiErrorMessage(detailQ.error, "Ce médecin n'existe pas ou n'est plus accessible.")} action={<Button variant="secondary" onClick={() => detailQ.refetch()}>Réessayer</Button>} />
      ) : (
        <>
          <Card className="mb-5">
            <div className="flex flex-wrap items-center gap-4 p-5">
              <Avatar name={`${medecin.prenom} ${medecin.nom}`} size="lg" />
              <div className="min-w-0 flex-1 leading-tight">
                <h1 className="font-display text-[26px] font-medium leading-8 text-ink">
                  {formatDisplayName({ ...medecin, role: 'medecin' })}
                </h1>
                <p className="mt-0.5 text-sm tabular-nums text-inksecondary">
                  {medecin.specialite ?? 'Médecin'}
                  {medecin.numero_ordre ? ` · N° d'ordre ${medecin.numero_ordre}` : ''}
                  {` · ${formatMoney(medecin.tarif_consultation)}`}
                </p>
                <p className="mt-0.5 truncate text-sm tabular-nums text-inkmuted">
                  {medecin.email ?? ''} · {formatPhone(medecin.telephone)}
                </p>
              </div>
              <div className="flex flex-col items-end gap-2">
                {medecin.actif ? <Badge variant="teal">Actif</Badge> : <Badge variant="red">Inactif</Badge>}
                <UiTooltip label={medecin.actif ? 'Un médecin désactivé est masqué dans le parcours de réservation des patients' : 'Réactiver rend ce médecin visible dans la réservation'}>
                  <Button
                    size="sm"
                    variant={medecin.actif ? 'danger' : 'secondary'}
                    icon={Power}
                    className="min-h-11"
                    onClick={() => setConfirmActif(true)}
                  >
                    {medecin.actif ? 'Désactiver' : 'Réactiver'}
                  </Button>
                </UiTooltip>
              </div>
            </div>
          </Card>

          <Card>
            <div className="border-b border-line px-5 pt-3">
              <Tabs
                tabs={[
                  { id: 'profil', label: 'Profil' },
                  { id: 'horaires', label: 'Horaires' },
                  { id: 'activite', label: 'Activité' },
                ]}
                value={tab}
                onChange={setTab}
              />
            </div>
            <CardContent>
              {tab === 'profil' ? (
                <form onSubmit={handleSubmit((v) => updateMutation.mutate(v))} noValidate>
                  <div className="space-y-4">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <FormField label="Nom" htmlFor="admin-medecin-nom" error={errors.nom?.message} required>
                        <Input id="admin-medecin-nom" {...register('nom')} />
                      </FormField>
                      <FormField label="Prénom" htmlFor="admin-medecin-prenom" error={errors.prenom?.message} required>
                        <Input id="admin-medecin-prenom" {...register('prenom')} />
                      </FormField>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <FormField label="Adresse e-mail" htmlFor="admin-medecin-email" error={errors.email?.message} required>
                        <Input id="admin-medecin-email" type="email" {...register('email')} />
                      </FormField>
                      <FormField label="Téléphone" htmlFor="admin-medecin-telephone" error={errors.telephone?.message}>
                        <Input id="admin-medecin-telephone" type="tel" {...register('telephone')} />
                      </FormField>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <FormField label="Spécialité" htmlFor="admin-medecin-specialite" error={errors.specialite_id?.message} required>
                        <Select id="admin-medecin-specialite" {...register('specialite_id')}>
                          <option value="" disabled>Choisir…</option>
                          {specialites.map((s) => (
                            <option key={s.id} value={s.id}>{s.nom}</option>
                          ))}
                        </Select>
                      </FormField>
                      <FormField label="N° d'ordre" htmlFor="admin-medecin-numero" error={errors.numero_ordre?.message} required>
                        <Input id="admin-medecin-numero" {...register('numero_ordre')} />
                      </FormField>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <FormField label="Tarif de consultation (MAD)" htmlFor="admin-medecin-tarif" error={errors.tarif_consultation?.message} required>
                        <Input id="admin-medecin-tarif" inputMode="decimal" {...register('tarif_consultation')} />
                      </FormField>
                    </div>
                    <FormField label="Bio" htmlFor="admin-medecin-bio" error={errors.bio?.message}>
                      <Textarea id="admin-medecin-bio" rows={3} {...register('bio')} />
                    </FormField>
                  </div>
                  <div className="mt-6 flex justify-end border-t border-line pt-4">
                    <Button type="submit" loading={isSubmitting || updateMutation.isPending}>
                      Enregistrer les modifications
                    </Button>
                  </div>
                </form>
              ) : null}

              {tab === 'horaires' ? (
                <HorairesEditor
                  initialHoraires={medecin.horaires ?? []}
                  saving={horairesMutation.isPending}
                  onSave={(horaires) => horairesMutation.mutate(horaires)}
                />
              ) : null}

              {tab === 'activite' ? <ActiviteTab medecinId={medecin.id} medecin={medecin} /> : null}
            </CardContent>
          </Card>

          <ConfirmDialog
            open={confirmActif}
            onClose={() => setConfirmActif(false)}
            title={medecin.actif ? 'Désactiver ce médecin ?' : 'Réactiver ce médecin ?'}
            description={
              medecin.actif
                ? `${formatDisplayName({ ...medecin, role: 'medecin' })} ne sera plus visible dans le parcours de réservation des patients et ne pourra plus se connecter.`
                : `${formatDisplayName({ ...medecin, role: 'medecin' })} redeviendra visible dans la réservation et pourra se connecter.`
            }
            confirmLabel={medecin.actif ? 'Désactiver' : 'Réactiver'}
            danger={medecin.actif}
            loading={actifMutation.isPending}
            onConfirm={() => {
              actifMutation.mutate(!medecin.actif);
              setConfirmActif(false);
            }}
          />
        </>
      )}
    </div>
  );
}
