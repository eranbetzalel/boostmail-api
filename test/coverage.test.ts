import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {describe, expect, test} from 'vitest';
import type {BoostMail, CreateCampaignBody, ImportSubscribersBody} from '../src';
import {client, recordingFetch} from './helpers';

//  AC1: every operation in the committed spec has a method. Each call below goes through a recording fetch; the
//  recorded (method, path template) set must equal the spec's operations, so a new operation in the spec without a
//  method, or a method calling a path the spec does not have, fails this test.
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

//  Typed by hand until the committed spec carries it (see src/types.ts).
const HAND_TYPED = ['POST /emails/validate-batch'];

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
        const spec = specOperations();
        const expected = [...spec, ...HAND_TYPED.filter((op) => !spec.includes(op))];
        expect(new Set(called).size).toBe(called.length);
        expect([...called].sort()).toEqual([...expected].sort());
    });
});
