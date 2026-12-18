import api from '../api/axios';

// Downloads an ordonnance PDF through the authenticated axios instance
// (Bearer token included) and triggers the browser save dialog.
export async function downloadOrdonnancePdf(ordonnance) {
  const res = await api.get(`/ordonnances/${ordonnance.id}/pdf`, { responseType: 'blob' });
  const url = URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${ordonnance.numero}.pdf`;
  a.click();
  URL.revokeObjectURL(url);
}
