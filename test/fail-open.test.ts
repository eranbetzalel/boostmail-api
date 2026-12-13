import {afterEach, describe, expect, test, vi} from 'vitest';
import {BoostMailConnectionError, FAIL_OPEN_TIMEOUT_MS, validateEmailFailOpen} from '../src';
import type {BoostMail} from '../src';
import {client, hangingFetch, json} from './helpers';

const ANSWERS = [
    {verdict: 'ok', reason: 'ok', suggestion: null, domain: 'example.com', email_key: 'jane@example.com'},
    {verdict: 'suggest', reason: 'typo_domain', suggestion: 'gmail.com', domain: 'gmial.com', email_key: 'jane@gmial.com'},
    {verdict: 'reject', reason: 'disposable_domain', suggestion: null, domain: 'throwaway.example', email_key: 'jane@throwaway.example'},
];

const failing = (respond: () => Promise<Response>): typeof fetch => respond;

describe('validateEmailFailOpen (AC7)', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    test.each(ANSWERS)('passes a $verdict answer through untouched', async (answer) => {
        const result = await validateEmailFailOpen(client(failing(() => Promise.resolve(json(200, answer)))), 'jane@example.com');
        expect(result).toEqual(answer);
    });

    test('times out after 1,500 ms by default, whatever the client timeout', async () => {
        vi.useFakeTimers();
        expect(FAIL_OPEN_TIMEOUT_MS).toBe(1500);
        let settled = false;
        const pending = validateEmailFailOpen(client(hangingFetch(), {timeoutMs: 60_000}), 'jane@example.com');
        void pending.then(() => {
            settled = true;
        });
        await vi.advanceTimersByTimeAsync(1499);
        expect(settled).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        const result = await pending;
        expect(result).toMatchObject({verdict: 'unknown', cause: 'timeout'});
        expect((result as {error: unknown}).error).toBeInstanceOf(BoostMailConnectionError);
    });

    test('a custom time budget', async () => {
        vi.useFakeTimers();
        const pending = validateEmailFailOpen(client(hangingFetch()), 'jane@example.com', {timeoutMs: 300});
        await vi.advanceTimersByTimeAsync(300);
        expect(await pending).toMatchObject({verdict: 'unknown', cause: 'timeout'});
    });

    test.each([
        ['network', () => Promise.reject(new TypeError('fetch failed'))],
        ['rate_limited', () => Promise.resolve(json(429, {error: {code: 'rate_limited', message: 'Slow down', details: []}}, {'retry-after': '30'}))],
        ['server_error', () => Promise.resolve(json(500, {error: {code: 'internal_error', message: 'internal_error', details: []}}))],
        ['server_error', () => Promise.resolve(new Response('<html>Bad Gateway</html>', {status: 502}))],
        ['server_error', () => Promise.resolve(new Response('not json', {status: 200}))],
        ['client_error', () => Promise.resolve(json(401, {error: {code: 'invalid_credential', message: 'invalid_credential', details: []}}))],
        ['client_error', () => Promise.resolve(json(403, {error: {code: 'insufficient_scope', message: 'insufficient_scope', details: []}}))],
        ['client_error', () => Promise.resolve(json(422, {error: {code: 'validation_failed', message: 'validation_failed', details: []}}))],
    ] as Array<[string, () => Promise<Response>]>)('%s', async (cause, respond) => {
        const result = await validateEmailFailOpen(client(failing(respond)), 'jane@example.com');
        expect(result).toMatchObject({verdict: 'unknown', cause});
        expect((result as {error: unknown}).error).toBeInstanceOf(Error);
    });

    test('aborted by the caller', async () => {
        const controller = new AbortController();
        const pending = validateEmailFailOpen(client(hangingFetch()), 'jane@example.com', {signal: controller.signal});
        controller.abort();
        expect(await pending).toMatchObject({verdict: 'unknown', cause: 'aborted'});
    });

    test('anything else thrown is unexpected, and it never throws', async () => {
        const broken = {emails: {validate: () => {
            throw new RangeError('broken');
        }}} as unknown as Pick<BoostMail, 'emails'>;
        const result = await validateEmailFailOpen(broken, 'jane@example.com');
        expect(result).toMatchObject({verdict: 'unknown', cause: 'unexpected'});
        expect((result as {error: unknown}).error).toBeInstanceOf(RangeError);
    });
});
