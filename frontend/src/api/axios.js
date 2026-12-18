import axios from 'axios';

export const TOKEN_KEY = 'shifa_token';
export const USER_KEY = 'shifa_user';

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:3000/api',
  timeout: 15000,
});

// The session token lives in localStorage ("Se souvenir de moi") or in
// sessionStorage (tab-scoped session) — read from whichever is present.
export function getStoredToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function clearStoredSession() {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(USER_KEY);
  } catch {
    // storage unavailable — nothing to clear
  }
}

// Attach the Bearer token (if any) to every request.
api.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Centralized 401 handling: clear the session and notify AuthContext,
// which redirects to /login. Login/register 401s (wrong credentials)
// are excluded so their inline error messages still display.
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    const url = error.config?.url ?? '';
    const isAuthEndpoint = url.includes('/auth/login') || url.includes('/auth/register');
    if (status === 401 && !isAuthEndpoint) {
      clearStoredSession();
      window.dispatchEvent(new CustomEvent('shifa:unauthenticated'));
    }
    return Promise.reject(error);
  }
);

// Extract the French API message from an axios error.
export function getApiErrorMessage(error, fallback = 'Une erreur est survenue. Veuillez réessayer.') {
  const data = error?.response?.data;
  if (data && typeof data.message === 'string' && data.message) return data.message;
  if (error?.code === 'ERR_NETWORK') return 'Impossible de joindre le serveur. Vérifiez que le backend est démarré.';
  return fallback;
}

export default api;
