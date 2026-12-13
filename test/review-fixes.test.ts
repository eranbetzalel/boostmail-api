import {afterEach, describe, expect, expectTypeOf, test, vi} from 'vitest';
import {BoostMail, BoostMailApiError, BoostMailConnectionError, BoostMailError, validateEmailFailOpen} from '../src';
import type {FailOpenOptions, ListParams} from '../src';
import {API_KEY, client, json, recordingFetch} from './helpers';

async function caught(promise: Promise<unknown>): Promise<unknown> {
    try {
        await promise;
    } catch (error) {
        return error;
    }
    throw new Error('expected a rejection');
}

function serialized(value: unknown, seen = new Set<unknown>()): string {
    if (value === null || typeof value !== 'object' || seen.has(value)) {
        return String(value);
    }
    seen.add(value);
    return Object.getOwnPropertyNames(value)
        .map((name) => `${name}:${serialized((value as Record<string, unknown>)[name], seen)}`)
        .join(',');
}

/** A fetch that ignores its abort signal and answers `ok` after `delayMs`. */
function deafFetch(delayMs: number): typeof fetch {
    return (() => new Promise<Response>((resolve) => {
        setTimeout(() => resolve(json(200, {verdict: 'ok'})), delayMs);
    }));
}

describe('the key never reaches an error (review finding 1)', () => {
    test('a response that echoes the key is redacted in message, details and headers', async () => {
        const {fetch} = recordingFetch(() => json(401, {error: {code: 'invalid_credential', message: `bad key ${API_KEY}`,
            details: [{field: 'authorization', code: 'invalid', message: `Bearer ${API_KEY}`}]}}, {'x-echo': `Bearer ${API_KEY}`}));
        const error = await caught(client(fetch).segments.list()) as BoostMailApiError;
        expect(error).toBeInstanceOf(BoostMailApiError);
        expect(error.message).toBe('bad key [redacted]');
        expect(error.details[0]?.message).toBe('Bearer [redacted]');
        expect(error.headers['x-echo']).toBe('Bearer [redacted]');
        expect(serialized(error)).not.toContain(API_KEY);
    });

    test('nested detail values and property names are redacted too', async () => {
        const {fetch} = recordingFetch(() => json(400, {error: {code: 'invalid_request', message: 'Bad request',
            details: [{field: 'x', code: 'y', message: 'z', context: {authorization: `Bearer ${API_KEY}`, [API_KEY]: [API_KEY]}}]}}));
        const error = await caught(client(fetch).segments.list()) as BoostMailApiError;
        expect(serialized(error)).not.toContain(API_KEY);
        expect(JSON.stringify(error.details)).toContain('Bearer [redacted]');
    });

    test('a fetch failure whose name carries the key is redacted', async () => {
        const failure = new TypeError('connect failed');
        failure.name = `Fail ${API_KEY}`;
        const error = await caught(client((() => Promise.reject(failure))).segments.list());
        expect(serialized(error)).not.toContain(API_KEY);
    });

    test('a fetch failure that carries the request headers is replaced by a redacted cause', async () => {
        const failure = Object.assign(new TypeError(`connect failed for Bearer ${API_KEY}`), {request: {headers: {authorization: `Bearer ${API_KEY}`}}});
        const error = await caught(client((() => Promise.reject(failure))).segments.list());
        expect(error).toBeInstanceOf(BoostMailConnectionError);
        expect(((error as Error).cause as Error).message).toBe('connect failed for Bearer [redacted]');
        expect(serialized(error)).not.toContain(API_KEY);
        const result = await validateEmailFailOpen(client((() => Promise.reject(failure))), 'jane@example.com');
        expect(serialized(result)).not.toContain(API_KEY);
    });

    test('a cause without the key is copied with its name, message and code', async () => {
        const failure = new TypeError('fetch failed', {cause: Object.assign(new Error('connect ECONNREFUSED'), {code: 'ECONNREFUSED'})});
        const error = await caught(client((() => Promise.reject(failure))).segments.list());
        expect((error as Error).cause).toMatchObject({name: 'TypeError', message: 'fetch failed',
            cause: {message: 'connect ECONNREFUSED', code: 'ECONNREFUSED'}});
    });
});

describe('timeouts do not depend on the transport (review finding 2)', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    test('a fetch that ignores the signal still times out on time', async () => {
        vi.useFakeTimers();
        let settled: unknown;
        const pending = validateEmailFailOpen(client(deafFetch(40)), 'jane@example.com', {timeoutMs: 5});
        void pending.then((value) => {
            settled = value;
        });
        await vi.advanceTimersByTimeAsync(5);
        expect(settled).toMatchObject({verdict: 'unknown', cause: 'timeout'});
        await vi.advanceTimersByTimeAsync(100);
    });

    test('a caller abort followed by a slow rejection is an abort, not a timeout', async () => {
        vi.useFakeTimers();
        const controller = new AbortController();
        const slowReject = (() => new Promise<Response>((_resolve, reject) => {
            setTimeout(() => reject(new TypeError('late')), 1000);
        })) as typeof fetch;
        const pending = caught(client(slowReject, {timeoutMs: 100}).segments.list(undefined, {signal: controller.signal}));
        controller.abort();
        await vi.advanceTimersByTimeAsync(2000);
        expect(await pending).toMatchObject({timedOut: false, aborted: true});
    });

    test('a timeout is reported as timedOut and not aborted', async () => {
        vi.useFakeTimers();
        const pending = caught(client(deafFetch(1000), {timeoutMs: 10}).segments.list());
        await vi.advanceTimersByTimeAsync(10);
        expect(await pending).toMatchObject({timedOut: true, aborted: false});
        await vi.advanceTimersByTimeAsync(1000);
    });
});

describe('the fail-open helper never rejects (review findings 3 and 4)', () => {
    test('an options object whose getter throws gives unknown/unexpected', async () => {
        const options = {get signal(): AbortSignal {
            throw new Error('bad getter');
        }} as FailOpenOptions;
        const result = await validateEmailFailOpen(client(recordingFetch().fetch), 'jane@example.com', options);
        expect(result).toMatchObject({verdict: 'unknown', cause: 'unexpected'});
    });

    test('a thrown value whose prototype lookup throws gives unknown/unexpected', async () => {
        const hostile = new Proxy({}, {getPrototypeOf() {
            throw new Error('bad prototype getter');
        }});
        //  The point of the test is a thrown value that is not an Error.
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
        const broken = {emails: {validate: () => Promise.reject(hostile)}} as unknown as Pick<BoostMail, 'emails'>;
        const result = await validateEmailFailOpen(broken, 'jane@example.com');
        expect(result).toMatchObject({verdict: 'unknown', cause: 'unexpected'});
    });

    test('invalid_response on an error status is not server_error', async () => {
        const {fetch} = recordingFetch(() => json(404, {error: {code: 'invalid_response', message: 'odd', details: []}}));
        const result = await validateEmailFailOpen(client(fetch), 'jane@example.com');
        expect(result).toMatchObject({verdict: 'unknown', cause: 'client_error'});
    });

    test('a 3xx answer is unexpected, not client_error', async () => {
        const {fetch} = recordingFetch(() => new Response(null, {status: 302}));
        const result = await validateEmailFailOpen(client(fetch), 'jane@example.com');
        expect(result).toMatchObject({verdict: 'unknown', cause: 'unexpected'});
    });
});

describe('Retry-After (review finding 5)', () => {
    test('a value beyond the safe integer range gives null', async () => {
        const {fetch} = recordingFetch(() => json(429, {error: {code: 'rate_limited', message: 'Slow down', details: []}}, {'retry-after': '9'.repeat(310)}));
        const error = await caught(client(fetch).segments.list()) as BoostMailApiError;
        expect(error.retryAfterSeconds).toBeNull();
    });

    test('an invalid_response keeps a valid Retry-After', async () => {
        const {fetch} = recordingFetch(() => new Response('<html>busy</html>', {status: 200, headers: {'retry-after': '60'}}));
        const error = await caught(client(fetch).segments.list()) as BoostMailApiError;
        expect(error).toMatchObject({code: 'invalid_response', retryAfterSeconds: 60});
    });
});

describe('idempotency keys are HTTP field values (review finding 6)', () => {
    test.each(['order 1001', 'caf\u00e9-1001'])('%j is allowed and sent unchanged', async (key) => {
        const {calls, fetch} = recordingFetch();
        await client(fetch).transactional.send({campaign_id: 'cmp_1', email: 'jane@example.com'}, {idempotencyKey: key});
        expect(calls[0]?.headers['idempotency-key']).toBe(key);
    });

    test.each(['order\n1001', ' order-1001', 'order-1001 ', 'order\u00001001', 'order-\u20ac'])('%j is rejected before any request', async (key) => {
        const {calls, fetch} = recordingFetch();
        await expect(client(fetch).transactional.send({campaign_id: 'cmp_1', email: 'jane@example.com'}, {idempotencyKey: key}))
            .rejects.toBeInstanceOf(BoostMailError);
        expect(calls).toHaveLength(0);
    });
});

describe('arguments (review advisories)', () => {
    test('list params accept undefined values, so a cursor loop type-checks', async () => {
        const {calls, fetch} = recordingFetch(() => json(200, {data: [], next_cursor: null}));
        const first: string | undefined = undefined;
        const params: ListParams = {cursor: first, limit: undefined};
        await client(fetch).subscribers.list(params);
        expectTypeOf<{cursor: undefined}>().toExtend<ListParams>();
        expect(new URL(calls[0]?.url ?? '').search).toBe('');
        const next: string | undefined = 'next';
        await client(fetch).subscribers.list({cursor: next, limit: 100});
        expect(new URL(calls[1]?.url ?? '').search).toBe('?cursor=next&limit=100');
    });

    test('a timeout above the timer maximum is rejected', () => {
        expect(() => new BoostMail({apiKey: API_KEY, timeoutMs: 2 ** 31, fetch: recordingFetch().fetch})).toThrow(BoostMailError);
    });

    test('a malformed id rejects with BoostMailError before any request', async () => {
        const {calls, fetch} = recordingFetch();
        await expect(client(fetch).subscribers.get('\ud800')).rejects.toBeInstanceOf(BoostMailError);
        expect(calls).toHaveLength(0);
    });
});
