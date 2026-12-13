# BoostMail API client for Node.js

[![npm](https://img.shields.io/npm/v/@adperfect/boostmail-api.svg)](https://www.npmjs.com/package/@adperfect/boostmail-api)
[![CI](https://github.com/eranbetzalel/boostmail-api/actions/workflows/ci.yml/badge.svg)](https://github.com/eranbetzalel/boostmail-api/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A small, typed client for the [BoostMail](https://boostmail.app) public API: subscribers, segments, campaigns,
templates, transactional email, campaign stats and email address validation.

- npm: [`@adperfect/boostmail-api`](https://www.npmjs.com/package/@adperfect/boostmail-api)
- Source: [github.com/eranbetzalel/boostmail-api](https://github.com/eranbetzalel/boostmail-api)

It has no runtime dependencies, uses the platform `fetch`, and ships CommonJS with TypeScript declarations. Every
request and response type is generated from BoostMail's OpenAPI document, so field names are exactly the API's
(`snake_case`).

## Install

```sh
npm install @adperfect/boostmail-api
# or
pnpm add @adperfect/boostmail-api
```

Node.js 22 or later.

## Quick start

Create an API key in the BoostMail dashboard and give it only the permissions you need. Keep it in an environment
variable or a secret store, never in code.

```ts
import {BoostMail} from '@adperfect/boostmail-api';

const boostmail = new BoostMail({apiKey: process.env.BOOSTMAIL_API_KEY!});

const subscriber = await boostmail.subscribers.create({email: 'jane@example.com'});
const answer = await boostmail.emails.validate('jane@gmial.com');
// {verdict: 'suggest', reason: 'typo_domain', suggestion: 'gmail.com', domain: 'gmial.com', email_key: 'jane@gmial.com'}
```

CommonJS works the same way: `const {BoostMail} = require('@adperfect/boostmail-api');`.

### Options

| Option | Default | |
|---|---|---|
| `apiKey` | (required) | Your API key (`bm_live_...`). Sent as `Authorization: Bearer <key>`; never put on an error or on the client object. |
| `baseUrl` | `https://api.boostmail.app/v1` | An absolute `https` (or, for a local test server, `http`) URL with no query; a trailing `/` is ignored. An empty string means the default. |
| `timeoutMs` | `10000` | Covers the whole request, including reading the response. |
| `fetch` | global `fetch` | A custom `fetch` implementation. |

Every method also takes an optional last argument, `{signal?, timeoutMs?}`, to abort it with an `AbortSignal` or to
give it its own timeout.

## Resources

Each method maps to one API operation and returns the response body.

| Method | Request | Permission |
|---|---|---|
| `subscribers.list({cursor?, limit?})` | `GET /subscribers` | `subscribers:read` |
| `subscribers.create(body)` | `POST /subscribers` | `subscribers:write` |
| `subscribers.import(body)` | `POST /subscribers/import` | `subscribers:write` |
| `subscribers.get(id)` | `GET /subscribers/{id}` | `subscribers:read` |
| `subscribers.update(id, body)` | `PATCH /subscribers/{id}` | `subscribers:write` |
| `subscribers.unsubscribe(id)` | `POST /subscribers/{id}/unsubscribe` | `subscribers:write` |
| `segments.list({cursor?, limit?})` | `GET /segments` | `segments:read` |
| `segments.get(id)` | `GET /segments/{id}` | `segments:read` |
| `campaigns.list({cursor?, limit?})` | `GET /campaigns` | `campaigns:read` |
| `campaigns.create(body)` | `POST /campaigns` | `campaigns:write` |
| `campaigns.get(id)` | `GET /campaigns/{id}` | `campaigns:read` |
| `campaigns.send(id)` | `POST /campaigns/{id}/send` | `campaigns:send` |
| `templates.list({cursor?, limit?})` | `GET /templates` | `templates:read` |
| `templates.get(id)` | `GET /templates/{id}` | `templates:read` |
| `transactional.send(body, {idempotencyKey})` | `POST /transactional/send` | `transactional:send` |
| `stats.campaign(id)` | `GET /stats/campaigns/{id}` | `stats:read` |
| `stats.campaignReport(id, {include_opted_out?})` | `GET /stats/campaigns/{id}/report` | `stats:read` |
| `emails.validate(email)` | `POST /emails/validate` | `emails:validate` |
| `emails.validateBatch(emails)` | `POST /emails/validate-batch` | `emails:validate` |

Paths are relative to the base URL. The exported types (`Subscriber`, `Campaign`, `EmailValidation`, `Page<T>` and the
rest) name the request and response shapes; the full generated `paths`, `operations` and `components` types are
exported too.

### Pagination

List methods return one page: `{data, next_cursor}`. `next_cursor` is `null` on the last page. `limit` is 1 to 100
(the API's default is 25).

```ts
let cursor: string | undefined;
do {
    const page = await boostmail.subscribers.list({cursor, limit: 100});
    for (const subscriber of page.data) {
        console.log(subscriber.email);
    }
    cursor = page.next_cursor ?? undefined;
} while (cursor);
```

### Transactional email and idempotency

`transactional.send` requires an `idempotencyKey`: a value you generate and keep for that one message (an order id
plus the message type, or a UUID). It is sent as a header, so it must be ASCII or Latin-1 text with no line breaks (ASCII is safest). If a send fails on the
network or times out, retry with the same key: BoostMail
returns the first receipt instead of sending twice. The client never invents a key and never retries on its own.

```ts
const receipt = await boostmail.transactional.send(
    {campaign_id: '507f1f77bcf86cd799439011', email: 'jane@example.com', template_data: {first_name: 'Jane'}},
    {idempotencyKey: `order-1001-confirmation`},
);
```

## Email validation

`emails.validate(email)` answers whether an address can receive mail:

- `verdict`: `ok` (accept it), `suggest` (probably a typo: offer `suggestion`) or `reject` (it cannot receive mail).
- `reason`: `ok`, `typo_domain`, `invalid_address`, `invalid_domain`, `disposable_domain`, `no_mail_server`,
  `blocked_domain` or `allowed_domain`.
- `suggestion`: the domain the address probably meant (a domain, not an address), or `null`.
- `domain` and `email_key` (the address normalized for "one per person" checks).

`emails.validateBatch(emails)` checks 1 to 100 addresses in one request and returns `{results}` in the same order,
each result carrying its `email`.

### Validating a sign-up form without blocking it

A sign-up form should not fail because the validation call was slow or failed. `validateEmailFailOpen` returns
BoostMail's answer, or `{verdict: 'unknown', cause, error}` when there is none, and never throws. Its default time
budget is 1.5 seconds.

```ts
import {BoostMail, validateEmailFailOpen} from '@adperfect/boostmail-api';

const result = await validateEmailFailOpen(boostmail, form.email);
if (result.verdict === 'suggest') {
    askDidYouMean(result.suggestion);
} else if (result.verdict === 'reject') {
    showError();
} else {
    // 'ok' or 'unknown': accept the sign-up.
    if (result.verdict === 'unknown') {
        metrics.increment('email_validation_unknown', {cause: result.cause});
    }
}
```

`cause` is `timeout`, `network`, `aborted`, `rate_limited` (429), `server_error` (5xx, or a success answer that was
not JSON or not a validation answer), `client_error` (another 4xx: for example a revoked key or one without `emails:validate`; worth an alert, since
it does not fix itself) or `unexpected` (any other status, or anything else that went wrong).

## Errors

Every error the client throws extends `BoostMailError`.

- `BoostMailApiError`: BoostMail answered with an error status.
  - `status`, `code` (for example `validation_failed`, `not_found`, `rate_limited`), `message`, and `details` (field
    errors: `{field, code, message}`).
  - `retryAfterSeconds`: from `Retry-After`, set on 429.
  - `headers`: the response headers, lower-cased (`ratelimit-limit`, `ratelimit-remaining`, `ratelimit-reset`).
  - A body that is not BoostMail's error format gives `code: 'http_<status>'`; a success answer whose body is not
    JSON gives `code: 'invalid_response'`.
- `BoostMailConnectionError`: no answer arrived. `timedOut` is `true` when the client's timeout ended the request,
  `aborted` when your `signal` did; otherwise the network failed. `cause` holds a copy of the underlying error (its
  name, message and `code`, and its own `cause`), never the original object.
- A plain `BoostMailError`: an argument was wrong (an empty id, a missing idempotency key, a body that cannot be
  sent as JSON), before any request.

Any text in an error that contains your API key is redacted to `[redacted]`. The client does not follow redirects:
a 3xx answer is a `BoostMailApiError` with `code: 'http_3xx'`, so your key and request body only go to `baseUrl`.

```ts
import {BoostMailApiError} from '@adperfect/boostmail-api';

try {
    await boostmail.subscribers.create({email: 'jane@example.com'});
} catch (error) {
    if (error instanceof BoostMailApiError && error.status === 409) {
        // already exists
    } else {
        throw error;
    }
}
```

The client does not retry. On a 429, wait `retryAfterSeconds` before trying again.

The client sends its own `User-Agent` (`boostmail-api-node/<version>`).

## Development

```sh
pnpm install
pnpm typecheck && pnpm lint && pnpm test
pnpm build
```

### Updating the API contract

`openapi/openapi.json` is BoostMail's OpenAPI document. To update it, replace the file with the new version, run
`pnpm generate` (which rewrites `src/generated/openapi.ts`), add or change client methods for any changed operations,
and commit all three. CI fails when the generated types do not match the document, and a test fails when an operation
in the document has no client method.

## Releasing

Versions follow semver; while the version is `0.x`, a breaking change bumps the minor version.

The release workflow publishes only a commit that is on `main`. It authenticates to npm through trusted publishing,
which npm can only set up for a package that already exists. So the first release is set up once by hand:

1. On npmjs.com, the owner of the `adperfect` organization creates a granular access token that can publish to it,
   expiring in a few days, and stores it as the `NPM_TOKEN` secret of this repository's `npm` environment.
2. Publish the first release as below; the workflow uses the token, with provenance.
3. On the package's settings page on npmjs.com, add a trusted publisher: this repository, workflow `release.yml`,
   environment `npm`, allowing `npm publish`. Then delete the `NPM_TOKEN` secret and the token.

Every release:

1. In a pull request, set the new version in `package.json` and `src/version.ts` (a test keeps them equal), and
   update `openapi/openapi.json` if the API changed.
2. After it merges, publish a GitHub release tagged `v<version>` from `main`, with release notes.
3. The release workflow builds the release's own commit, checks the tag against `package.json`, runs every check, and
   publishes the packed tarball to npm from a separate job, with provenance that links the npm package to the exact commit and
   workflow that built it.

## License

[MIT](LICENSE)
