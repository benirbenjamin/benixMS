import http from 'node:http';
import https from 'node:https';

export interface JsonRequestOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
  timeoutMs?: number;
}

export interface JsonResponse {
  ok: boolean;
  status: number;
  raw: any;
  text: string;
  headers: http.IncomingHttpHeaders;
}

/**
 * Small JSON HTTP client built on Node's core http/https modules.
 * Avoids undici/native fetch incompatibilities on newer Node runtimes and gives
 * deterministic timeouts so a slow provider can never hang a request.
 */
export function requestJson(url: string, opts: JsonRequestOptions = {}): Promise<JsonResponse> {
  const timeoutMs = opts.timeoutMs ?? 10000;
  return new Promise((resolve, reject) => {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      reject(new Error(`Invalid URL: ${url}`));
      return;
    }
    const bodyText = opts.body !== undefined ? JSON.stringify(opts.body) : undefined;
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(opts.headers ?? {}),
    };
    if (bodyText !== undefined) {
      headers['Content-Type'] = headers['Content-Type'] ?? 'application/json';
      headers['Content-Length'] = String(Buffer.byteLength(bodyText));
    }
    const client = parsed.protocol === 'http:' ? http : https;
    const req = client.request(
      parsed,
      { method: opts.method ?? 'GET', headers },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let raw: any = null;
          if (text) {
            try {
              raw = JSON.parse(text);
            } catch {
              raw = null;
            }
          }
          resolve({
            ok: Boolean(res.statusCode && res.statusCode >= 200 && res.statusCode < 300),
            status: res.statusCode ?? 0,
            raw,
            text,
            headers: res.headers,
          });
        });
      },
    );
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`Request timed out after ${timeoutMs}ms`));
    });
    req.on('error', (err) => reject(err));
    if (bodyText !== undefined) req.write(bodyText);
    req.end();
  });
}
