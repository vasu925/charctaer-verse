/** Read an API response safely, including proxy/platform HTML or text error pages. */
export async function readApiJson<T extends Record<string, unknown>>(response: Response): Promise<T> {
  const body = await response.text();
  let data: T | null = null;

  if (body) {
    try {
      data = JSON.parse(body) as T;
    } catch {
      const contentType = response.headers.get('content-type') || '';
      const detail = contentType.includes('text/html') || /<!doctype html|<html/i.test(body)
        ? 'The server returned a web page instead of an API response.'
        : 'The server returned an unreadable response.';
      throw new Error(`${detail} (HTTP ${response.status}). Please try again; if it continues, contact support.`);
    }
  }

  if (!data || typeof data !== 'object') {
    throw new Error(`The server returned an empty response (HTTP ${response.status}).`);
  }

  if (!response.ok) {
    const message = typeof data.error === 'string' ? data.error : `Request failed (HTTP ${response.status}).`;
    throw new Error(message);
  }

  return data;
}
