import { auth } from './firebase';

/**
 * Builds JSON request headers and attaches the signed-in user's verified Firebase ID token
 * so protected backend routes can authenticate requests cryptographically.
 */
export async function getAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const user = auth.currentUser;
  if (!user) return headers;
  try {
    const token = await user.getIdToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // Proceed without token; server will enforce auth where required
  }
  return headers;
}
