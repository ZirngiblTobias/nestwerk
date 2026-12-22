// Verbindung zum Server. Ändernde Anfragen senden immer JSON (Teil des CSRF-Schutzes).

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => (onUnauthorized = fn);

export async function api(url, { method = 'GET', body } = {}) {
  const res = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: method === 'GET' ? {} : { 'Content-Type': 'application/json' },
    body: method === 'GET' ? undefined : JSON.stringify(body ?? {})
  });
  if (!res.ok) {
    let message = `Das hat nicht geklappt (HTTP ${res.status}).`;
    try {
      message = (await res.json()).error || message;
    } catch {
      /* keine JSON-Antwort */
    }
    if (res.status === 401 && !url.startsWith('/api/auth/')) onUnauthorized();
    throw new ApiError(res.status, message);
  }
  return res.status === 204 ? null : res.json();
}

export const get = (url) => api(url);
export const post = (url, body) => api(url, { method: 'POST', body });
export const patch = (url, body) => api(url, { method: 'PATCH', body });
export const put = (url, body) => api(url, { method: 'PUT', body });
export const del = (url) => api(url, { method: 'DELETE' });
