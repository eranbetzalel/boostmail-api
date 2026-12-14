import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {describe, expect, test} from 'vitest';
import type {BoostMail, CreateCampaignBody, ImportSubscribersBody} from '../src';
import {client, recordingFetch} from './helpers';

//  AC1: every operation in the committed spec has a method. Each call below goes through a recording fetch; the
//  recorded (method, path template) set must equal the spec's operations, so a new operation in the spec without a
//  method, or a method calling a path the spec does not have, fails this test. A second test finds the client's
//  methods at runtime and fails when one is missing from CALLS, so a new method cannot skip the first check.
const ID = 'ID_PLACEHOLDER';
const CALLS: Array<(c: BoostMail) => Promise<unknown>> = [
    (c) => c.subscribers.list(),
    (c) => c.subscribers.create({email: 'jane@example.com'}),
    (c) => c.subscribers.import({} as ImportSubscribersBody),
    (c) => c.subscribers.get(ID),
    (c) => c.subscribers.update(ID, {}),
    (c) => c.subscribers.unsubscribe(ID),
    (c) => c.segments.list(),
    (c) => c.segments.get(ID),
    (c) => c.campaigns.list(),
    (c) => c.campaigns.create({} as CreateCampaignBody),
    (c) => c.campaigns.get(ID),
    (c) => c.campaigns.send(ID),
    (c) => c.templates.list(),
    (c) => c.templates.get(ID),
    (c) => c.transactional.send({campaign_id: ID, email: 'jane@example.com'}, {idempotencyKey: 'key-1'}),
    (c) => c.stats.campaign(ID),
    (c) => c.stats.campaignReport(ID),
    (c) => c.emails.validate('jane@example.com'),
    (c) => c.emails.validateBatch(['jane@example.com']),
];

function specOperations(): string[] {
    const spec = JSON.parse(readFileSync(join(__dirname, '..', 'openapi', 'openapi.json'), 'utf8')) as {
        paths: Record<string, Record<string, unknown>>;
    };
    const ops: string[] = [];
    for (const [path, item] of Object.entries(spec.paths)) {
        for (const method of Object.keys(item)) {
            if (['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'].includes(method)) {
                ops.push(`${method.toUpperCase()} ${path}`);
            }
        }
    }
    return ops;
}

//  Every function on the client's namespace objects (c.subscribers, c.emails, ...), as 'namespace.method'.
function clientMethods(c: BoostMail): string[] {
    const names: string[] = [];
    for (const [ns, value] of Object.entries(c)) {
        if (value === null || typeof value !== 'object') {
            continue;
        }
        for (const [name, fn] of Object.entries(value as Record<string, unknown>)) {
            if (typeof fn === 'function') {
                names.push(`${ns}.${name}`);
            }
        }
    }
    return names;
}

describe('coverage of the spec (AC1)', () => {
    test('the client calls exactly the spec\'s operations', async () => {
        const {calls, fetch} = recordingFetch();
        const c = client(fetch);
        for (const call of CALLS) {
            await call(c);
        }
        const called = calls.map((call) => {
            const path = new URL(call.url).pathname.replace(/^\/v1/, '').replaceAll(ID, '{id}');
            return `${call.method} ${path}`;
        });
        expect(new Set(called).size).toBe(called.length);
        expect([...called].sort()).toEqual([...specOperations()].sort());
    });

    test('CALLS exercises every method the client has', async () => {
        const {fetch} = recordingFetch();
        const c = client(fetch);
        const used: string[] = [];
        for (const name of clientMethods(c)) {
            const [ns, method] = name.split('.') as [string, string];
            const target = (c as unknown as Record<string, Record<string, (...args: unknown[]) => unknown>>)[ns]!;
            const original = target[method]!;
            target[method] = (...args: unknown[]) => {
                used.push(name);
                return original(...args);
            };
        }
        for (const call of CALLS) {
            await call(c);
        }
        expect(clientMethods(c).length).toBeGreaterThan(0);
        expect([...new Set(used)].sort()).toEqual(clientMethods(c).sort());
    });
});
