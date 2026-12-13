import {inspect} from 'node:util';
import {describe, expect, test, vi} from 'vitest';
import {BoostMail, BoostMailApiError, BoostMailConnectionError, BoostMailError, validateEmailFailOpen} from '../src';
import {API_KEY, client, json, recordingFetch} from './helpers';

async function caught(promise: Promise<unknown>): Promise<unknown> {
    try {
        await promise;
    } catch (error) {
        return error;
    }
    throw new Error('expected a rejection');
}

/** Every way a consumer might log an error: util.inspect at full depth and the default console depth. */
function logged(value: unknown): string {
    return inspect(value, {depth: Infinity, showHidden: true, getters: true}) + inspect(value);
}

/** A fetch that records the init it was given, then behaves like `respond`. */
function initRecordingFetch(respond: (init: RequestInit | undefined) => Promise<Response>) {
    const inits: Array<RequestInit | undefined> = [];
    const fetchImpl = ((_input: string | URL | Request, init?: RequestInit) => {
        inits.push(init);
        return respond(init);
    }) as typeof fetch;
    return {inits, fetch: fetchImpl};
}

describe('fail-open checks the answer (deep review 1)', () => {
    test.each([[null], [{}], [[]], ['ok'], [42], [{verdict: 'maybe'}], [{error: {code: 'x', message: 'y'}}]])('a 200 with %j is unknown/server_error', async (body: unknown) => {
        const {fetch} = recordingFetch(() => json(200, body));
        const result = await validateEmailFailOpen(client(fetch), 'jane@example.com');
        expect(result).toMatchObject({verdict: 'unknown', cause: 'server_error'});
        expect((result as {error: unknown}).error).toBeInstanceOf(BoostMailError);
    });

    test.each(['ok', 'suggest', 'reject'])('a 200 with verdict %s is passed through untouched', async (verdict) => {
        const answer = {email: 'jane@gmial.com', verdict, reason: 'ok', suggestion: null, domain: 'gmial.com', email_key: 'jane@gmial.com'};
        const {fetch} = recordingFetch(() => json(200, answer));
        expect(await validateEmailFailOpen(client(fetch), 'jane@gmial.com')).toEqual(answer);
    });
});

describe('a cause never keeps the original object (deep review 2)', () => {
    const carriers: Array<[string, () => unknown]> = [
        ['a Request on the error', () => Object.assign(new TypeError('HTTP failed'), {request: new Request('https://example.com', {headers: {authorization: `Bearer ${API_KEY}`}})})],
        ['a Headers object', () => Object.assign(new TypeError('failed'), {headers: new Headers({authorization: `Bearer ${API_KEY}`})})],
        ['a Map', () => Object.assign(new TypeError('failed'), {map: new Map([['authorization', `Bearer ${API_KEY}`]])})],
        ['a symbol-keyed property', () => Object.assign(new TypeError('failed'), {[Symbol('auth')]: `Bearer ${API_KEY}`})],
        ['a plain object six levels deep', () => Object.assign(new TypeError('failed'), {a: {b: {c: {d: {e: {f: `Bearer ${API_KEY}`}}}}}})],
        ['a nested cause', () => new TypeError('failed', {cause: new Error(`Bearer ${API_KEY}`)})],
        ['a non-string name and message', () => Object.assign(new Error('x'), {name: 42, message: {text: `Bearer ${API_KEY}`}})],
    ];

    test.each(carriers)('%s', async (_name, make) => {
        const failure = make();
        //  The thrown values are deliberately odd; some are not Errors.
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
        const rejecting = (() => Promise.reject(failure)) as typeof fetch;
        const error = await caught(client(rejecting).segments.list());
        expect(error).toBeInstanceOf(BoostMailConnectionError);
        expect((error as Error).cause).not.toBe(failure);
        expect(logged(error)).not.toContain(API_KEY);
        const result = await validateEmailFailOpen(client(rejecting), 'jane@example.com');
        expect(result).toMatchObject({verdict: 'unknown', cause: 'network'});
        expect(logged(result)).not.toContain(API_KEY);
    });
});

describe('error details and headers (deep review 5, 6, 11)', () => {
    test('deeply nested details are cut off instead of overflowing the stack', async () => {
        const body = `{"error":{"code":"invalid_request","message":"Bad","details":${'['.repeat(5000)}${']'.repeat(5000)}}}`;
        const {fetch} = recordingFetch(() => new Response(body, {status: 400}));
        const error = await caught(client(fetch).segments.list());
        expect(error).toBeInstanceOf(BoostMailApiError);
    });

    test('a __proto__ key in a detail stays an own property and never swaps the prototype', async () => {
        const body = '{"error":{"code":"invalid_request","message":"Bad","details":[{"__proto__":{"field":"injected"},"code":"c"}]}}';
        const {fetch} = recordingFetch(() => new Response(body, {status: 400}));
        const error = await caught(client(fetch).segments.list()) as BoostMailApiError;
        const detail = error.details[0] as unknown as Record<string, unknown>;
        expect(Object.getPrototypeOf(detail)).toBe(Object.prototype);
        expect(Object.keys(detail)).toEqual(['__proto__', 'code']);
        expect(detail.field).toBeUndefined();
    });

    test('a response header named after the key is redacted', async () => {
        const {fetch} = recordingFetch(() => json(500, {}, {[`x-${API_KEY}`]: 'v'}));
        const error = await caught(client(fetch).segments.list()) as BoostMailApiError;
        expect(Object.keys(error.headers).join()).not.toContain(API_KEY);
        expect(error.headers['x-[redacted]']).toBe('v');
    });
});

describe('arguments are checked before any request (deep review 5, 7, 8, 9)', () => {
    test('a signal that is not an AbortSignal rejects with BoostMailError', async () => {
        const {calls, fetch} = recordingFetch();
        const error = await caught(client(fetch).segments.list(undefined, {signal: {} as AbortSignal}));
        expect(error).toBeInstanceOf(BoostMailError);
        expect(error).not.toBeInstanceOf(BoostMailConnectionError);
        expect(calls).toHaveLength(0);
    });

    test.each([['a BigInt', {email: 'jane@example.com', custom_fields: {n: 10n}}], ['a circular object', (() => {
        const body: Record<string, unknown> = {email: 'jane@example.com'};
        body.self = body;
        return body;
    })()]])('a body with %s is a BoostMailError, not a network failure', async (_name, body) => {
        const {calls, fetch} = recordingFetch();
        const error = await caught(client(fetch).subscribers.create(body as never));
        expect(error).toBeInstanceOf(BoostMailError);
        expect(error).not.toBeInstanceOf(BoostMailConnectionError);
        expect(calls).toHaveLength(0);
    });

    test('the idempotency key message names the allowed characters', async () => {
        const error = await caught(client(recordingFetch().fetch).transactional.send({campaign_id: 'c', email: 'jane@example.com'}, {idempotencyKey: 'order-€'}));
        expect((error as Error).message).toContain('ASCII or Latin-1');
    });

    test('an empty baseUrl means the default', async () => {
        const {calls, fetch} = recordingFetch();
        await new BoostMail({apiKey: API_KEY, fetch, baseUrl: ''}).segments.list();
        expect(calls[0]?.url).toBe('https://api.boostmail.app/v1/segments');
    });

    test.each(['/v1', 'api.boostmail.app/v1', 'ftp://example.com/v1', 'https://example.com/v1?x=1', 'https://example.com/v1#x', 42])('baseUrl %j is refused without echoing it', (baseUrl) => {
        const make = () => new BoostMail({apiKey: API_KEY, fetch: recordingFetch().fetch, baseUrl: baseUrl as string});
        expect(make).toThrow(BoostMailError);
        expect(make).toThrow(/^baseUrl must be/);
    });

    test('an http baseUrl for a local test server is accepted', async () => {
        const {calls, fetch} = recordingFetch();
        await new BoostMail({apiKey: API_KEY, fetch, baseUrl: 'http://localhost:4010/v1'}).segments.list();
        expect(calls[0]?.url).toBe('http://localhost:4010/v1/segments');
    });

    test('a per-call timeout is validated', async () => {
        const {calls, fetch} = recordingFetch();
        for (const timeoutMs of [0, -1, Number.NaN, 2 ** 31]) {
            await expect(client(fetch).segments.list(undefined, {timeoutMs})).rejects.toBeInstanceOf(BoostMailError);
        }
        expect(calls).toHaveLength(0);
    });
});

describe('redirects are not followed (deep review 12)', () => {
    test('fetch is told not to follow redirects, and a 307 is an http_307 error', async () => {
        const {inits, fetch} = initRecordingFetch(() => Promise.resolve(new Response(null, {status: 307, headers: {location: 'https://example.net/'}})));
        const error = await caught(client(fetch).emails.validate('jane@example.com'));
        expect(inits[0]?.redirect).toBe('manual');
        expect(error).toMatchObject({status: 307, code: 'http_307'});
    });
});

describe('the underlying request is cancelled (deep review 10)', () => {
    test('a timeout aborts the signal fetch was given', async () => {
        vi.useFakeTimers();
        try {
            const {inits, fetch} = initRecordingFetch(() => new Promise<Response>(() => undefined));
            const pending = caught(client(fetch, {timeoutMs: 10}).segments.list());
            await vi.advanceTimersByTimeAsync(10);
            expect(await pending).toMatchObject({timedOut: true});
            expect(inits[0]?.signal?.aborted).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });

    test('a caller abort aborts the signal fetch was given, and the listener is removed', async () => {
        const controller = new AbortController();
        const remove = vi.spyOn(controller.signal, 'removeEventListener');
        const {inits, fetch} = initRecordingFetch(() => new Promise<Response>(() => undefined));
        const pending = caught(client(fetch).segments.list(undefined, {signal: controller.signal}));
        await Promise.resolve();
        controller.abort();
        expect(await pending).toMatchObject({aborted: true, timedOut: false});
        expect(inits[0]?.signal?.aborted).toBe(true);
        expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
    });

    test('a successful call removes its abort listener', async () => {
        const controller = new AbortController();
        const add = vi.spyOn(controller.signal, 'addEventListener');
        const remove = vi.spyOn(controller.signal, 'removeEventListener');
        await client(recordingFetch().fetch).segments.list(undefined, {signal: controller.signal});
        expect(add).toHaveBeenCalledTimes(1);
        expect(remove.mock.calls[0]?.[1]).toBe(add.mock.calls[0]?.[1]);
    });
});

describe('every id is encoded and every list sends its query (deep review 10)', () => {
    const id = 'a/b c?d';
    const encoded = 'a%2Fb%20c%3Fd';
    const byId: Array<[string, (c: BoostMail) => Promise<unknown>, string]> = [
        ['subscribers.get', (c) => c.subscribers.get(id), `/subscribers/${encoded}`],
        ['subscribers.update', (c) => c.subscribers.update(id, {}), `/subscribers/${encoded}`],
        ['subscribers.unsubscribe', (c) => c.subscribers.unsubscribe(id), `/subscribers/${encoded}/unsubscribe`],
        ['segments.get', (c) => c.segments.get(id), `/segments/${encoded}`],
        ['campaigns.get', (c) => c.campaigns.get(id), `/campaigns/${encoded}`],
        ['campaigns.send', (c) => c.campaigns.send(id), `/campaigns/${encoded}/send`],
        ['templates.get', (c) => c.templates.get(id), `/templates/${encoded}`],
        ['stats.campaign', (c) => c.stats.campaign(id), `/stats/campaigns/${encoded}`],
        ['stats.campaignReport', (c) => c.stats.campaignReport(id), `/stats/campaigns/${encoded}/report`],
    ];

    test.each(byId)('%s', async (_name, call, path) => {
        const {calls, fetch} = recordingFetch();
        await call(client(fetch));
        expect(calls[0]?.url).toBe(`https://api.boostmail.app/v1${path}`);
    });

    const lists: Array<[string, (c: BoostMail) => Promise<unknown>, string]> = [
        ['subscribers.list', (c) => c.subscribers.list({cursor: 'n', limit: 5}), '/subscribers'],
        ['segments.list', (c) => c.segments.list({cursor: 'n', limit: 5}), '/segments'],
        ['campaigns.list', (c) => c.campaigns.list({cursor: 'n', limit: 5}), '/campaigns'],
        ['templates.list', (c) => c.templates.list({cursor: 'n', limit: 5}), '/templates'],
    ];

    test.each(lists)('%s', async (_name, call, path) => {
        const {calls, fetch} = recordingFetch(() => json(200, {data: [], next_cursor: null}));
        await call(client(fetch));
        expect(calls[0]?.url).toBe(`https://api.boostmail.app/v1${path}?cursor=n&limit=5`);
    });
});
