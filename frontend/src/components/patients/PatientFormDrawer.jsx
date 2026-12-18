import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import api, { getApiErrorMessage } from '../../api/axios';
import { patientFormSchema, toPatientPayload } from '../../validators/patient.validator';
import { Drawer } from '../ui/Drawer';
import { Button } from '../ui/Button';
import { PatientFormFields } from './PatientFormFields';

export function PatientFormDrawer({ open, onClose }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(patientFormSchema), mode: 'onBlur' });

  const mutation = useMutation({
    mutationFn: async (values) => api.post('/patients', toPatientPayload(values)),
    onSuccess: (response) => {
      toast.success('Patient créé avec succès.');
      queryClient.invalidateQueries({ queryKey: ['patients'] });
      reset();
      onClose?.();
      const patientId = response?.data?.data?.patient?.id;
      if (patientId) navigate(`/patients/${patientId}`);
    },
    onError: (error) => {
      // Duplicate CIN: inline error on the CIN field.
      if (error?.response?.status === 409) {
        setError('cin', { type: 'manual', message: getApiErrorMessage(error, 'Un patient avec ce CIN existe déjà.') });
      }
    },
  });

  const onSubmit = (values) => mutation.mutate(values);

  return (
    <Drawer open={open} onClose={onClose} title="Nouveau patient">
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex h-full flex-col">
        <div className="flex-1">
          <p className="mb-4 text-sm leading-5 text-inksecondary">
            Le patient sera créé sans compte utilisateur. La liaison à un compte existant se fait depuis sa fiche.
          </p>
          <PatientFormFields register={register} errors={errors} />
        </div>
        <div className="mt-6 flex gap-2 border-t border-line pt-4">
          <Button variant="secondary" className="flex-1" onClick={onClose} disabled={isSubmitting}>
            Annuler
          </Button>
          <Button type="submit" className="flex-1" loading={isSubmitting}>
            Créer le patient
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
