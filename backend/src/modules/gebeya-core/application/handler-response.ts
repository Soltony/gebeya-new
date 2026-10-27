/**
 * Request/response contract of the HTTP handlers moved from the original
 * application's API routes. A handler reads a standard web `Request` (built by
 * the controller from the incoming request; JSON bodies, form uploads and query
 * strings exactly as the original routes received them) and answers a
 * HandlerResponse — status and body — which the controller turns into the
 * AppCore envelope or error (see gebeya-core/presentation/route-script.adapter.ts).
 */

/**
 * The web Request plus the two Next.js extras the handlers read. `json()` is
 * typed as the DOM/Next.js typings had it (the handlers validate what they read).
 */
export type HandlerRequest = Omit<Request, 'json' | 'clone'> & {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- DOM typing of Body.json()
  json(): Promise<any>;
  clone(): HandlerRequest;
  /** Next.js 14's client address (gone in Next.js 15; the handlers fall back to x-forwarded-for). */
  ip?: string;
  nextUrl: URL;
  cookies: { get(name: string): { name: string; value: string } | undefined };
};

export interface ResponseInitLike {
  status?: number;
  statusText?: string;
  headers?: Record<string, string> | Headers;
}

/** A JSON body (or raw bytes for downloads) and an HTTP status. */
export class HandlerResponse {
  readonly status: number;
  readonly headers: Record<string, string>;

  constructor(
    readonly body: unknown,
    init: ResponseInitLike = {},
    readonly isJson = false,
  ) {
    this.status = init.status ?? 200;
    this.headers = {};
    const headers = init.headers;
    if (headers instanceof Headers) headers.forEach((v, k) => (this.headers[k.toLowerCase()] = v));
    else if (headers)
      for (const [k, v] of Object.entries(headers)) this.headers[k.toLowerCase()] = v;
  }

  static json(body: unknown, init: ResponseInitLike = {}): HandlerResponse {
    return new HandlerResponse(body, init, true);
  }

  /** A redirect (only answered as such by raw integration endpoints). */
  static redirect(url: string | URL, init: number | ResponseInitLike = 307): HandlerResponse {
    const options = typeof init === 'number' ? { status: init } : init;
    return new HandlerResponse(null, {
      ...options,
      status: options.status ?? 307,
      headers: { location: String(url) },
    });
  }

  get ok(): boolean {
    return this.status >= 200 && this.status < 300;
  }
}

/**
 * Route params as Next.js 15 passed them: a promise that also carries the
 * values as properties (the original handlers use both `await params` and
 * `params.id`).
 */
export interface RouteContext<P extends Record<string, string> = Record<string, string>> {
  params: Promise<P> & P;
}

export const routeContext = <P extends Record<string, string>>(params: P): RouteContext<P> => ({
  params: Object.assign(Promise.resolve(params), params),
});

/** No route params. */
export type NoParams = Record<never, string>;

/** One moved API route handler (GET, POST, ...), with the route params it reads. */
export type RouteHandler<P extends Record<string, string> = NoParams> = (
  req: HandlerRequest,
  ctx: RouteContext<P>,
) => Promise<HandlerResponse>;

/** The HTTP methods of one moved route file (GET, POST, ...). */
export interface RouteMethods<P extends Record<string, string> = NoParams> {
  GET?: RouteHandler<P>;
  POST?: RouteHandler<P>;
  PUT?: RouteHandler<P>;
  PATCH?: RouteHandler<P>;
  DELETE?: RouteHandler<P>;
}
