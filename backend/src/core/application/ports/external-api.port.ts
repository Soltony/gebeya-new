/**
 * Contract of the centralized external API client (principle 4). Adapters in
 * the infrastructure layer depend on this; business code depends on feature
 * ports (e.g. CoreBankingPort), never on HTTP.
 */
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface ExternalRequest {
  method: HttpMethod;
  /** Relative to the client's base URL; '' calls the base URL exactly as configured. */
  path: string;
  query?: Record<string, string | number | boolean | undefined>;
  headers?: Record<string, string>;
  /** JSON body. */
  body?: unknown;
  /** application/x-www-form-urlencoded body (instead of `body`). */
  form?: Record<string, string>;
  /** Pre-serialised body sent as-is (instead of `body`); set its content-type in `headers`. */
  rawBody?: string;
  /**
   * false: answer non-2xx statuses as a normal response (the caller inspects
   * `status` and `data`) instead of throwing. Transient statuses are still retried.
   */
  throwOnHttpError?: boolean;
  /** Overrides the client default timeout. */
  timeoutMs?: number;
  /** Explicitly allow retrying a non-idempotent method (only when the remote API is idempotent). */
  retryable?: boolean;
  signal?: AbortSignal;
}

export interface ExternalResponse<T> {
  status: number;
  headers: Record<string, string>;
  /** Parsed JSON, or the text when the body is not JSON. */
  data: T;
  /** The body exactly as received. */
  text: string;
  durationMs: number;
}

export interface ExternalApiClient {
  readonly name: string;
  request<T>(req: ExternalRequest): Promise<ExternalResponse<T>>;
  /** Runs `primary`, falling back to `fallback` when the call fails or the circuit is open. */
  withFallback<T>(
    primary: () => Promise<T>,
    fallback: (error: unknown) => T | Promise<T>,
  ): Promise<T>;
}
