import {afterEach, describe, expect, test, vi} from 'vitest';
import {BoostMailApiError, BoostMailConnectionError} from '../src';
import {API_KEY, client, hangingFetch, json, recordingFetch, slowBodyFetch} from './helpers';

async function caught(promise: Promise<unknown>): Promise<unknown> {
    try {
        await promise;
    } catch (error) {
        return error;
    }
    throw new Error('expected a rejection');
}

function expectNoKey(error: unknown): void {
    const seen = new Set<unknown>();
    const walk = (value: unknown): string => {
        if (value === null || typeof value !== 'object' || seen.has(value)) {
            return String(value);
        }
        seen.add(value);
        return Object.getOwnPropertyNames(value)
            .map((name) => `${name}:${walk((value as Record<string, unknown>)[name])}`)
            .join(',');
    };
    expect(walk(error)).not.toContain(API_KEY);
}

describe('API errors (AC3)', () => {
    test('the error envelope becomes BoostMailApiError', async () => {
        const {fetch} = recordingFetch(() => json(422, {error: {code: 'validation_failed', message: 'Invalid body',
            details: [{field: 'email', code: 'invalid', message: 'must be an email'}]}}));
        const error = await caught(client(fetch).subscribers.create({email: 'nope'}));
        expect(error).toBeInstanceOf(BoostMailApiError);
        expect(error).toMatchObject({status: 422, code: 'validation_failed', message: 'Invalid body',
            details: [{field: 'email', code: 'invalid', message: 'must be an email'}], retryAfterSeconds: null});
        expectNoKey(error);
    });

    test('429 carries Retry-After and the rate limit headers', async () => {
        const {fetch} = recordingFetch(() => json(429, {error: {code: 'rate_limited', message: 'Too many requests', details: []}},
            {'retry-after': '60', 'ratelimit-limit': '60', 'ratelimit-remaining': '0', 'ratelimit-reset': '60'}));
        const error = await caught(client(fetch).emails.validate('jane@example.com')) as BoostMailApiError;
        expect(error.status).toBe(429);
        expect(error.retryAfterSeconds).toBe(60);
        expect(error.headers['ratelimit-remaining']).toBe('0');
        expect(error.headers['ratelimit-limit']).toBe('60');
        expectNoKey(error);
    });

    test.each([['a date', 'Wed, 21 Oct 2026 07:28:00 GMT'], ['a negative number', '-5'], ['garbage', 'soon']])(
        'Retry-After as %s gives null', async (_label, value) => {
            const {fetch} = recordingFetch(() => json(429, {error: {code: 'rate_limited', message: 'Slow down', details: []}}, {'retry-after': value}));
            const error = await caught(client(fetch).segments.list()) as BoostMailApiError;
            expect(error.retryAfterSeconds).toBeNull();
        });

    test.each([
        ['an HTML page', () => new Response('<html>502 Bad Gateway</html>', {status: 502})],
        ['an empty body', () => new Response('', {status: 503})],
        ['a partial envelope', () => json(500, {error: 'boom'})],
        ['an envelope without a message', () => json(400, {error: {code: 'x'}})],
    ])('a non-envelope error body (%s) gives http_<status>', async (_label, respond) => {
        const {fetch} = recordingFetch(respond);
        const error = await caught(client(fetch).segments.list()) as BoostMailApiError;
        expect(error).toBeInstanceOf(BoostMailApiError);
        expect(error.code).toBe(`http_${error.status}`);
        expect(error.message).toBe(`HTTP ${error.status}`);
        expect(error.details).toEqual([]);
    });

    test('an envelope with non-array details gives []', async () => {
        const {fetch} = recordingFetch(() => json(404, {error: {code: 'not_found', message: 'Not found', details: 'x'}}));
        const error = await caught(client(fetch).segments.get('seg_1')) as BoostMailApiError;
        expect(error).toMatchObject({status: 404, code: 'not_found', details: []});
    });

    test('a 2xx whose body is not JSON gives invalid_response', async () => {
        const {fetch} = recordingFetch(() => new Response('<html>ok</html>', {status: 200}));
        const error = await caught(client(fetch).segments.list()) as BoostMailApiError;
        expect(error).toBeInstanceOf(BoostMailApiError);
        expect(error).toMatchObject({status: 200, code: 'invalid_response', details: []});
    });
});

describe('timeouts, aborts and network errors (AC4)', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    test('a call past its timeout throws timedOut: true, and leaves no timer behind', async () => {
        vi.useFakeTimers();
        const pending = caught(client(hangingFetch(), {timeoutMs: 2000}).segments.list());
        await vi.advanceTimersByTimeAsync(1999);
        expect(vi.getTimerCount()).toBe(1);
        await vi.advanceTimersByTimeAsync(1);
        const error = await pending;
        expect(error).toBeInstanceOf(BoostMailConnectionError);
        expect(error).toMatchObject({timedOut: true});
        expect((error as Error).message).toContain('2000 ms');
        expect(vi.getTimerCount()).toBe(0);
        expectNoKey(error);
    });

    test('the per-call timeout overrides the client timeout', async () => {
        vi.useFakeTimers();
        const pending = caught(client(hangingFetch(), {timeoutMs: 60_000}).segments.list(undefined, {timeoutMs: 100}));
        await vi.advanceTimersByTimeAsync(100);
        expect(await pending).toMatchObject({timedOut: true});
    });

    test('the timeout also covers a body that never ends', async () => {
        vi.useFakeTimers();
        const pending = caught(client(slowBodyFetch(), {timeoutMs: 500}).emails.validate('jane@example.com'));
        await vi.advanceTimersByTimeAsync(500);
        const error = await pending;
        expect(error).toBeInstanceOf(BoostMailConnectionError);
        expect(error).toMatchObject({timedOut: true});
        expect(vi.getTimerCount()).toBe(0);
    });

    test('a caller abort throws timedOut: false', async () => {
        vi.useFakeTimers();
        const controller = new AbortController();
        const pending = caught(client(hangingFetch()).segments.list(undefined, {signal: controller.signal}));
        controller.abort();
        const error = await pending;
        expect(error).toBeInstanceOf(BoostMailConnectionError);
        expect(error).toMatchObject({timedOut: false});
        expect(vi.getTimerCount()).toBe(0);
    });

    test('an already aborted signal never calls fetch', async () => {
        const {calls, fetch} = recordingFetch();
        const error = await caught(client(fetch).segments.list(undefined, {signal: AbortSignal.abort()}));
        expect(error).toMatchObject({timedOut: false, aborted: true});
        expect(calls).toHaveLength(0);
    });

    test('a network failure throws timedOut: false with the cause', async () => {
        const failure = new TypeError('fetch failed');
        const error = await caught(client((() => Promise.reject(failure))).segments.list());
        expect(error).toBeInstanceOf(BoostMailConnectionError);
        expect(error).toMatchObject({timedOut: false, cause: {name: 'TypeError', message: 'fetch failed'}});
        expect((error as Error).cause).not.toBe(failure);
    });

    test('a fetch that throws synchronously is a BoostMailConnectionError too', async () => {
        const error = await caught(client((() => {
            throw new TypeError('boom');
        })).segments.list());
        expect(error).toBeInstanceOf(BoostMailConnectionError);
        expect(error).toMatchObject({timedOut: false});
    });

    test('no timer is left after a successful call', async () => {
        vi.useFakeTimers();
        const {fetch} = recordingFetch(() => json(200, {data: [], next_cursor: null}));
        await client(fetch).segments.list();
        expect(vi.getTimerCount()).toBe(0);
    });
});
