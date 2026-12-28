/**
 * fetch() that notices a stalled download: if no bytes arrive for `stallMs` (before the headers or mid-body), it aborts
 * and tries again, `attempts` times in all. A slow but moving download is never cut off. Seen on the live site: right
 * after a deploy the CDN's first answers for the big data files can stall, which left the loading screen up for good.
 * The body is read here, so callers get a complete Response (json(), blob(), arrayBuffer() as usual).
 */
export async function fetchWithTimeout(url: string, stallMs = 12_000, attempts = 3): Promise<Response> {
  let last: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const ctl = new AbortController();
    let timer = 0;
    const arm = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => ctl.abort(new Error(`download stalled: ${url}`)), stallMs);
    };
    try {
      arm();
      const res = await fetch(url, { signal: ctl.signal });
      if (!res.ok || !res.body) return res;
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      for (;;) {
        arm();
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
      }
      return new Response(new Blob(chunks as BlobPart[]), { status: res.status, statusText: res.statusText, headers: res.headers });
    } catch (e) {
      last = e;
    } finally {
      window.clearTimeout(timer);
    }
  }
  throw last;
}

/** A call that got no complete answer in time, on any of its tries. */
export class NoAnswerError extends Error {}

/**
 * fetch() for a call to a server (the guide, the voice): the whole answer, body included, must arrive within `limitMs`,
 * or the call is dropped and sent again, `attempts` times in all. A lost connection is also tried again; an answer
 * with an error status is returned as it is. Throws NoAnswerError when time ran out on the last try, and the abort at
 * once when the caller's own `signal` ends it.
 */
export async function askServer(url: string, init: RequestInit, limitMs: number, attempts = 2): Promise<Response> {
  const outer = init.signal;
  let last: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    outer?.throwIfAborted();
    const ctl = new AbortController();
    const cancel = () => ctl.abort(outer?.reason);
    outer?.addEventListener('abort', cancel);
    let late = false;
    const timer = window.setTimeout(() => {
      late = true;
      ctl.abort();
    }, limitMs);
    try {
      const res = await fetch(url, { ...init, signal: ctl.signal });
      const body = await res.blob();
      return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
    } catch (e) {
      if (outer?.aborted) throw e;
      last = late ? new NoAnswerError(`no answer in ${limitMs} ms: ${url}`) : e;
    } finally {
      window.clearTimeout(timer);
      outer?.removeEventListener('abort', cancel);
    }
  }
  throw last;
}

/** The same for the small files loaded when first needed (buses, places, narration list): 5 s without a byte is a stall. */
export const fetchData = (url: string) => fetchWithTimeout(url, 5_000, 4);
