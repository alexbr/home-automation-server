export class HttpError extends Error {
  statusCode: number;
  url: string;
  body: string;

  constructor(statusCode: number, url: string, body: string) {
    super(`HTTP ${statusCode} - ${body}`);
    this.name = 'HttpError';
    this.statusCode = statusCode;
    this.url = url;
    this.body = body;
  }
}

export interface FetchOptions {
  method?: string;
  headers?: Record<string, string> | null;
  body?: string | URLSearchParams;
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 10_000;

async function doFetch(url: string, options: FetchOptions = {}): Promise<Response> {
  const { method = 'GET', headers, body, timeoutMs = DEFAULT_TIMEOUT_MS } = options;

  const init: RequestInit = {
    method,
    headers: headers ?? undefined,
    body,
    signal: typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(timeoutMs)
      : undefined,
  };

  const response = await fetch(url, init);
  if (!response.ok) {
    const errorBody = await response.text().catch(() => '');
    throw new HttpError(response.status, url, errorBody);
  }

  return response;
}

export async function fetchJson<T = any>(url: string, options?: FetchOptions): Promise<T> {
  const response = await doFetch(url, options);
  return (await response.json()) as T;
}

export async function fetchText(url: string, options?: FetchOptions): Promise<string> {
  const response = await doFetch(url, options);
  return response.text();
}
