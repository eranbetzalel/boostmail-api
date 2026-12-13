import {BoostMail} from '../src';

//  A made-up key for tests; it was never valid anywhere.
export const API_KEY = 'bm_live_test_0123456789abcdef'; // gitleaks:allow

export interface RecordedCall {
    url: string;
    method: string;
    headers: Record<string, string>;
    body: unknown;
}

export function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
    return new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json', ...headers}});
}

/** A fetch that records every call and answers with `respond` (default: 200 with `{}`). */
export function recordingFetch(respond: (call: RecordedCall) => Response | Promise<Response> = () => json(200, {})) {
    const calls: RecordedCall[] = [];
    const fetchImpl = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
        const headers: Record<string, string> = {};
        new Headers(init?.headers).forEach((value, key) => {
            headers[key] = value;
        });
        const call: RecordedCall = {
            url: input instanceof Request ? input.url : input.toString(),
            method: init?.method ?? 'GET',
            headers,
            body: typeof init?.body === 'string' ? JSON.parse(init.body) as unknown : undefined,
        };
        calls.push(call);
        return respond(call);
    };
    return {calls, fetch: fetchImpl};
}

/** A fetch that never answers until its signal aborts, then rejects like the platform fetch does. */
export function hangingFetch(): typeof fetch {
    return ((_input: string | URL | Request, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason as Error), {once: true});
    }));
}

/** A fetch whose headers arrive at once but whose body never ends until the signal aborts. */
export function slowBodyFetch(): typeof fetch {
    return ((_input: string | URL | Request, init?: RequestInit) => {
        const stream = new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(new TextEncoder().encode('{"verdict":'));
                init?.signal?.addEventListener('abort', () => controller.error(init.signal?.reason), {once: true});
            },
        });
        return Promise.resolve(new Response(stream, {status: 200}));
    });
}

export function client(fetchImpl: typeof fetch, options: {baseUrl?: string; timeoutMs?: number} = {}): BoostMail {
    return new BoostMail({apiKey: API_KEY, fetch: fetchImpl, ...options});
}
