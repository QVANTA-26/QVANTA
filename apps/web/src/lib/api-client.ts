import axios from 'axios';

const configuredApiUrl = (import.meta.env.VITE_API_URL as string | undefined)?.trim();
const API_BASE_URL = configuredApiUrl ? configuredApiUrl.replace(/\/+$/, '') : '/api';

/**
 * QVANTA API client.
 *
 * The server is stateless compute only — accounts, learning progress and
 * conversations live in this browser — so requests carry no auth tokens and
 * need no refresh/retry handling.
 */
export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
  },
});
