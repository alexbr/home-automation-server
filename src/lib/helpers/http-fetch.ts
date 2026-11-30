/** Error thrown when an upstream HTTP response returns a non-2xx status code. */
export class HttpError extends Error {
  /** HTTP status code returned by the remote server. */
  statusCode: number;
  /** Target URL requested. */
  url: string;
  /** Raw response body text, if readable. */
  body: string;

  constructor(statusCode: number, url: string, body: string) {
    super(`HTTP ${statusCode} - ${body}`);
    this.name = 'HttpError';
    this.statusCode = statusCode;
    this.url = url;
    this.body = body;
  }
}

/** Options accepted by `fetchJson` and `fetchText`. */
export interface FetchOptions {
  /** HTTP method (default: `'GET'`). */
  method?: string;
  /** Optional HTTP request headers. */
  headers?: Record<string, string> | null;
  /** Optional request body payload. */
  body?: string | URLSearchParams;
  /** Request timeout in milliseconds (default: `10000`). */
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

/** Performs a `fetch` request and parses the JSON response body; throws `HttpError` on non-2xx responses. */
export async function fetchJson<T = unknown>(url: string, options?: FetchOptions): Promise<T> {
  const response = await doFetch(url, options);
  return (await response.json()) as T;
}

/** Performs a `fetch` request and returns the UTF-8 response text; throws `HttpError` on non-2xx responses. */
export async function fetchText(url: string, options?: FetchOptions): Promise<string> {
  const response = await doFetch(url, options);
  return response.text();
}
