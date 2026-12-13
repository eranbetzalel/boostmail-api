import {describe, expect, test} from 'vitest';
import {BoostMail, BoostMailError, DEFAULT_BASE_URL, VERSION} from '../src';
import {API_KEY, client, json, recordingFetch} from './helpers';

describe('requests (AC2)', () => {
    test('default base URL keeps /v1, and sends auth, user agent and accept headers', async () => {
        const {calls, fetch} = recordingFetch(() => json(200, {id: 'sub_1', email: 'jane@example.com'}));
        const result = await client(fetch).subscribers.get('sub_1');
        expect(DEFAULT_BASE_URL).toBe('https://api.boostmail.app/v1');
        expect(calls[0]?.url).toBe('https://api.boostmail.app/v1/subscribers/sub_1');
        expect(calls[0]?.method).toBe('GET');
        expect(calls[0]?.headers.authorization).toBe(`Bearer ${API_KEY}`);
        expect(calls[0]?.headers['user-agent']).toBe(`boostmail-api-node/${VERSION}`);
        expect(calls[0]?.headers.accept).toBe('application/json');
        expect(calls[0]?.headers['content-type']).toBeUndefined();
        expect(calls[0]?.body).toBeUndefined();
        expect(result).toEqual({id: 'sub_1', email: 'jane@example.com'});
    });

    test('a base URL with trailing slashes keeps its path', async () => {
        const {calls, fetch} = recordingFetch();
        await client(fetch, {baseUrl: 'https://staging.example.com/v1//'}).segments.list();
        expect(calls[0]?.url).toBe('https://staging.example.com/v1/segments');
    });

    test('JSON bodies, and {} for send and unsubscribe', async () => {
        const {calls, fetch} = recordingFetch();
        const c = client(fetch);
        await c.subscribers.create({email: 'jane@example.com'});
        await c.subscribers.update('sub_1', {first_name: 'Jane'});
        await c.campaigns.send('cmp_1');
        await c.subscribers.unsubscribe('sub_1');
        expect(calls.map((call) => [call.method, call.headers['content-type'], call.body])).toEqual([
            ['POST', 'application/json', {email: 'jane@example.com'}],
            ['PATCH', 'application/json', {first_name: 'Jane'}],
            ['POST', 'application/json', {}],
            ['POST', 'application/json', {}],
        ]);
    });

    test('path ids are encoded', async () => {
        const {calls, fetch} = recordingFetch();
        await client(fetch).templates.get('a/b?c#d %2e');
        expect(calls[0]?.url).toBe('https://api.boostmail.app/v1/templates/a%2Fb%3Fc%23d%20%252e');
    });

    test.each(['', '.', '..'])('id %j is rejected before any request', async (id) => {
        const {calls, fetch} = recordingFetch();
        await expect(client(fetch).campaigns.get(id)).rejects.toBeInstanceOf(BoostMailError);
        await expect(client(fetch).stats.campaignReport(id)).rejects.toBeInstanceOf(BoostMailError);
        expect(calls).toHaveLength(0);
    });

    test('list query: cursor and limit, undefined values left out', async () => {
        const {calls, fetch} = recordingFetch(() => json(200, {data: [], next_cursor: null}));
        const c = client(fetch);
        await c.campaigns.list();
        await c.campaigns.list({limit: 50});
        await c.campaigns.list({cursor: 'abc=', limit: 10});
        expect(calls.map((call) => new URL(call.url).search)).toEqual(['', '?limit=50', '?cursor=abc%3D&limit=10']);
    });

    test('campaign report query: include_opted_out as "true" or "false"', async () => {
        const {calls, fetch} = recordingFetch();
        const c = client(fetch);
        await c.stats.campaignReport('cmp_1');
        await c.stats.campaignReport('cmp_1', {include_opted_out: true});
        await c.stats.campaignReport('cmp_1', {include_opted_out: false});
        expect(calls.map((call) => call.url)).toEqual([
            'https://api.boostmail.app/v1/stats/campaigns/cmp_1/report',
            'https://api.boostmail.app/v1/stats/campaigns/cmp_1/report?include_opted_out=true',
            'https://api.boostmail.app/v1/stats/campaigns/cmp_1/report?include_opted_out=false',
        ]);
    });

    test('the API key is not on the client object', () => {
        const c = client(recordingFetch().fetch);
        expect(JSON.stringify(c)).not.toContain(API_KEY);
        expect(Object.values(c).some((value) => value === API_KEY)).toBe(false);
    });
});

describe('transactional idempotency (AC6)', () => {
    test('sends the idempotency-key header', async () => {
        const {calls, fetch} = recordingFetch(() => json(200, {status: 'scheduled', message_id: 'm_1'}));
        const receipt = await client(fetch).transactional.send(
            {campaign_id: 'cmp_1', email: 'jane@example.com', template_data: {first_name: 'Jane'}},
            {idempotencyKey: 'order-1001-confirmation'},
        );
        expect(calls[0]?.headers['idempotency-key']).toBe('order-1001-confirmation');
        expect(calls[0]?.body).toEqual({campaign_id: 'cmp_1', email: 'jane@example.com', template_data: {first_name: 'Jane'}});
        expect(receipt).toEqual({status: 'scheduled', message_id: 'm_1'});
    });

    test('does not compile, and rejects, without an idempotency key', async () => {
        const {calls, fetch} = recordingFetch();
        const c = client(fetch);
        // @ts-expect-error idempotencyKey is required
        await expect(c.transactional.send({campaign_id: 'cmp_1', email: 'jane@example.com'})).rejects.toBeInstanceOf(BoostMailError);
        // @ts-expect-error idempotencyKey is required
        await expect(c.transactional.send({campaign_id: 'cmp_1', email: 'jane@example.com'}, {})).rejects.toBeInstanceOf(BoostMailError);
        await expect(c.transactional.send({campaign_id: 'cmp_1', email: 'jane@example.com'}, {idempotencyKey: ''}))
            .rejects.toBeInstanceOf(BoostMailError);
        expect(calls).toHaveLength(0);
    });
});

describe('emails (AC7, client part)', () => {
    test('validate sends {email} and returns the answer unchanged', async () => {
        const answer = {verdict: 'suggest', reason: 'typo_domain', suggestion: 'example.org', domain: 'example.com', email_key: 'jane.typo@example.com'};
        const {calls, fetch} = recordingFetch(() => json(200, answer));
        expect(await client(fetch).emails.validate('jane.typo@example.com')).toEqual(answer);
        expect(calls[0]?.url).toBe('https://api.boostmail.app/v1/emails/validate');
        expect(calls[0]?.body).toEqual({email: 'jane.typo@example.com'});
    });

    test('validateBatch sends {emails} and returns the answer unchanged', async () => {
        const answer = {results: [
            {email: 'a@example.com', verdict: 'ok', reason: 'ok', suggestion: null, domain: 'example.com', email_key: 'a@example.com'},
            {email: 'b@example.com', verdict: 'suggest', reason: 'typo_domain', suggestion: 'example.org', domain: 'example.com', email_key: 'b@example.com'},
        ]};
        const {calls, fetch} = recordingFetch(() => json(200, answer));
        expect(await client(fetch).emails.validateBatch(['a@example.com', 'b@example.com'])).toEqual(answer);
        expect(calls[0]?.url).toBe('https://api.boostmail.app/v1/emails/validate-batch');
        expect(calls[0]?.body).toEqual({emails: ['a@example.com', 'b@example.com']});
    });
});

describe('construction', () => {
    test.each([
        ['a newline', 'bm_live_abc\ndef'],
        ['a space', 'bm_live_abc def'],
        ['a control character', 'bm_live_abc\u0007'],
        ['an empty string', '   '],
    ])('a key with %s throws without echoing it', (_label, key) => {
        let thrown: unknown;
        try {
            new BoostMail({apiKey: key, fetch: recordingFetch().fetch});
        } catch (error) {
            thrown = error;
        }
        expect(thrown).toBeInstanceOf(BoostMailError);
        const text = JSON.stringify(thrown, Object.getOwnPropertyNames(thrown)) + String(thrown);
        expect(text).not.toContain('bm_live_abc');
    });

    test('surrounding whitespace is trimmed from the key', async () => {
        const {calls, fetch} = recordingFetch();
        await new BoostMail({apiKey: `  ${API_KEY}\n`, fetch}).segments.list();
        expect(calls[0]?.headers.authorization).toBe(`Bearer ${API_KEY}`);
    });

    test.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])('timeoutMs %s is rejected', (timeoutMs) => {
        expect(() => new BoostMail({apiKey: API_KEY, timeoutMs, fetch: recordingFetch().fetch})).toThrow(BoostMailError);
    });
});
