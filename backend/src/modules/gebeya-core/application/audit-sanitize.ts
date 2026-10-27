/* Ported as-is from gebeya/src/lib/audit-log.ts. */
/**
 * Sanitisers for audit details of external API calls (moved unchanged from
 * gebeya/src/lib/audit-log.ts): secrets and auth headers are redacted, long
 * strings and arrays truncated, query strings reduced to their keys.
 */

export function truncateString(value: string, maxLen = 4000) {
    const str = value ?? '';
    if (str.length <= maxLen) return str;
    return str.slice(0, maxLen) + `…(truncated, len=${str.length})`;
}

export function sanitizeUrl(url: string) {
    try {
        const u = new URL(url);
        const keys = Array.from(u.searchParams.keys());
        const query = keys.length ? `?${keys.map(k => `${encodeURIComponent(k)}=`).join('&')}` : '';
        return `${u.origin}${u.pathname}${query}`;
    } catch {
        return truncateString(String(url), 1000);
    }
}

export function sanitizeHeaders(headers?: Record<string, string> | Headers | null) {
    if (!headers) return undefined;

    const out: Record<string, string> = {};
    const set = (kRaw: string, vRaw: string) => {
        const k = String(kRaw);
        const lower = k.toLowerCase();
        if (lower === 'authorization' || lower === 'cookie' || lower === 'set-cookie' || lower === 'x-api-key') {
            out[k] = '[redacted]';
            return;
        }
        out[k] = truncateString(String(vRaw), 500);
    };

    if (typeof (headers as any).forEach === 'function') {
        (headers as any).forEach((v: any, k: any) => set(k, v));
        return out;
    }

    for (const [k, v] of Object.entries(headers as Record<string, string>)) {
        set(k, v);
    }
    return out;
}

export function sanitizeForAudit(value: any, opts?: { maxDepth?: number; maxArrayLen?: number; maxStringLen?: number }) {
    const maxDepth = opts?.maxDepth ?? 6;
    const maxArrayLen = opts?.maxArrayLen ?? 50;
    const maxStringLen = opts?.maxStringLen ?? 4000;

    const redactKey = (k: string) => /pass(word)?|secret|token|authorization|api[_-]?key|signature/i.test(k);

    const walk = (v: any, depth: number): any => {
        if (v == null) return v;
        if (depth <= 0) return '[max-depth]';

        if (typeof v === 'string') return truncateString(v, maxStringLen);
        if (typeof v === 'number' || typeof v === 'boolean') return v;

        if (Array.isArray(v)) {
            const slice = v.slice(0, maxArrayLen).map(x => walk(x, depth - 1));
            if (v.length > maxArrayLen) {
                slice.push(`[+${v.length - maxArrayLen} more]`);
            }
            return slice;
        }

        if (typeof v === 'object') {
            const out: Record<string, any> = {};
            for (const [k, val] of Object.entries(v)) {
                if (redactKey(k)) {
                    out[k] = '[redacted]';
                } else {
                    out[k] = walk(val, depth - 1);
                }
            }
            return out;
        }

        try {
            return truncateString(String(v), maxStringLen);
        } catch {
            return '[unserializable]';
        }
    };

    return walk(value, maxDepth);
}
