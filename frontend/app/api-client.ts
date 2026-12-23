// API response shapes are declared at their call sites and in app/types.ts.
// Keeping the default dynamic preserves the small fetch wrapper without duplicating every route.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function requestJson<T = any>(url: string, options?: RequestInit): Promise<T> {
  const headers = new Headers(options?.headers);
  if (!headers.has('content-type')) headers.set('content-type', 'application/json');
  const response = await fetch(url, {
    ...options,
    credentials: 'include',
    headers,
  });
  if (response.status === 401 && typeof window !== 'undefined') {
    window.dispatchEvent(new Event('founders:unauthorized'));
  }
  const raw = await response.text();
  let data: unknown = {};
  const invalidResponse = () => Object.assign(new Error(response.ok
    ? 'Сервер вернул повреждённый ответ'
    : `Сервер временно недоступен (HTTP ${response.status})`), { status: response.status });
  if (raw) {
    try { data = JSON.parse(raw); }
    catch { throw invalidResponse(); }
  } else if (response.ok && response.status !== 204 && response.status !== 205) {
    // A proxy error page or truncated response must never confirm a save or clear a draft.
    throw invalidResponse();
  }
  if (!response.ok) {
    const error = data !== null && typeof data === 'object' && 'error' in data ? data.error : null;
    throw Object.assign(new Error(typeof error === 'string' && error ? error : `Ошибка запроса (HTTP ${response.status})`), { status: response.status });
  }
  // API endpoints return objects or collections, never a scalar save acknowledgement.
  if (data === null || typeof data !== 'object') throw invalidResponse();
  return data as T;
}
