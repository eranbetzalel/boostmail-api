import {BoostMailApiError, BoostMailConnectionError, BoostMailError} from './errors';
import type {
    Campaign,
    CampaignReport,
    CampaignSendReceipt,
    CampaignStats,
    CreateCampaignBody,
    CreateSubscriberBody,
    EmailBatchValidation,
    EmailValidation,
    ErrorDetail,
    ImportSubscribersBody,
    ImportSubscribersResult,
    Page,
    Segment,
    SendTransactionalBody,
    Subscriber,
    Template,
    TransactionalReceipt,
    UpdateSubscriberBody,
} from './types';
import {VERSION} from './version';

/** The production API, as the BoostMail OpenAPI document's `servers` entry names it. */
export const DEFAULT_BASE_URL = 'https://api.boostmail.app/v1';
export const DEFAULT_TIMEOUT_MS = 10_000;

export interface BoostMailOptions {
    /** An API key (`bm_live_...`) created in the BoostMail dashboard. */
    apiKey: string;
    /** Defaults to `https://api.boostmail.app/v1`. Used as given; a trailing `/` is ignored. */
    baseUrl?: string | undefined;
    /** Per-request timeout in milliseconds, covering the whole call including the response body. Defaults to 10,000. */
    timeoutMs?: number | undefined;
    /** A `fetch` implementation; defaults to the platform's global `fetch`. */
    fetch?: typeof fetch | undefined;
}

/** Options every method takes as its last argument. */
export interface RequestOptions {
    /** Aborts the request when this signal aborts. */
    signal?: AbortSignal | undefined;
    /** Overrides the client's timeout for this call. */
    timeoutMs?: number | undefined;
}

export interface ListParams {
    /** The `next_cursor` of the previous page. */
    cursor?: string | undefined;
    /** Page size, 1 to 100 (the API's default is 25). */
    limit?: number | undefined;
}

export interface CampaignReportParams {
    /** Include subscribers who opted out of tracking. */
    include_opted_out?: boolean | undefined;
}

export interface TransactionalSendOptions extends RequestOptions {
    /**
     * Required. A key you generate (a UUID, say) and keep for this message: a retry with the same key returns the
     * first receipt instead of sending twice.
     */
    idempotencyKey: string;
}

type Query = Record<string, string | undefined>;

interface Call {
    method: 'GET' | 'POST' | 'PATCH';
    path: string;
    query?: Query;
    body?: unknown;
    headers?: Record<string, string>;
}

const PRINTABLE_NO_SPACE = /^[\x21-\x7e]+$/;
//  An HTTP field value that the header carries unchanged: printable ASCII or Latin-1, inner spaces and tabs allowed,
//  no leading or trailing whitespace (which Headers would trim) and no control characters.
const FIELD_VALUE = /^[\x21-\x7e\x80-\xff](?:[\x20-\x7e\x80-\xff\t]*[\x21-\x7e\x80-\xff])?$/;
//  setTimeout's largest delay; a larger one fires after 1 ms.
const MAX_TIMEOUT_MS = 2_147_483_647;

function positiveTimeout(value: number, name: string): number {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > MAX_TIMEOUT_MS) {
        throw new BoostMailError(`${name} must be a positive number of milliseconds, at most ${MAX_TIMEOUT_MS}`);
    }
    return value;
}

/** Encodes one path segment; refuses ids that would address a different route or cannot be encoded. */
function pathId(id: string): string {
    if (typeof id !== 'string' || id === '' || id === '.' || id === '..') {
        throw new BoostMailError('id must be a non-empty string other than "." and ".."');
    }
    try {
        return encodeURIComponent(id);
    } catch {
        throw new BoostMailError('id must be a well-formed string');
    }
}

function listQuery(params: ListParams | undefined): Query {
    return {
        cursor: params?.cursor,
        limit: params?.limit === undefined ? undefined : String(params.limit),
    };
}

function parseRetryAfter(value: string | null): number | null {
    if (value === null || !/^\d+$/.test(value.trim())) {
        return null;
    }
    const seconds = Number(value.trim());
    return Number.isSafeInteger(seconds) ? seconds : null;
}

type Redact = (text: string) => string;

function headerRecord(headers: Headers, redact: Redact): Record<string, string> {
    const record: Record<string, string> = {};
    headers.forEach((value, key) => {
        record[key] = redact(value);
    });
    return record;
}

/** True when `secret` appears in `value` or in its own properties, a few levels deep. */
function mentions(value: unknown, secret: string, depth = 0, seen = new Set<unknown>()): boolean {
    if (typeof value === 'string') {
        return value.includes(secret);
    }
    if (value === null || typeof value !== 'object' || depth > 4 || seen.has(value)) {
        return false;
    }
    seen.add(value);
    try {
        return Object.getOwnPropertyNames(value)
            .some((name) => mentions((value as Record<string, unknown>)[name], secret, depth + 1, seen));
    } catch {
        return false;
    }
}

const NOT_JSON = Symbol('not-json');

function parseJson(text: string): unknown {
    try {
        return JSON.parse(text) as unknown;
    } catch {
        return NOT_JSON;
    }
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Redacts every string and property name in a parsed JSON value. */
function redactJson(value: unknown, redact: Redact): unknown {
    if (typeof value === 'string') {
        return redact(value);
    }
    if (Array.isArray(value)) {
        return value.map((item) => redactJson(item, redact));
    }
    if (isRecord(value)) {
        const copy: Record<string, unknown> = {};
        for (const [key, item] of Object.entries(value)) {
            copy[redact(key)] = redactJson(item, redact);
        }
        return copy;
    }
    return value;
}

function redactDetails(details: unknown, redact: Redact): ErrorDetail[] {
    return Array.isArray(details) ? (redactJson(details, redact) as ErrorDetail[]) : [];
}

function apiError(response: Response, body: unknown, redact: Redact): BoostMailApiError {
    const status = response.status;
    const common = {
        status,
        retryAfterSeconds: parseRetryAfter(response.headers.get('retry-after')),
        headers: headerRecord(response.headers, redact),
    };
    const error = isRecord(body) ? body.error : undefined;
    if (isRecord(error) && typeof error.code === 'string' && typeof error.message === 'string') {
        return new BoostMailApiError({
            ...common,
            code: redact(error.code),
            message: redact(error.message),
            details: redactDetails(error.details, redact),
        });
    }
    return new BoostMailApiError({...common, code: `http_${status}`, message: `HTTP ${status}`, details: []});
}

/**
 * A client for BoostMail's public `/v1` API.
 *
 * ```ts
 * const boostmail = new BoostMail({apiKey: process.env.BOOSTMAIL_API_KEY!});
 * const answer = await boostmail.emails.validate('jane@gmial.com');
 * ```
 */
export class BoostMail {
    readonly subscribers: {
        list(params?: ListParams, options?: RequestOptions): Promise<Page<Subscriber>>;
        create(body: CreateSubscriberBody, options?: RequestOptions): Promise<Subscriber>;
        import(body: ImportSubscribersBody, options?: RequestOptions): Promise<ImportSubscribersResult>;
        get(id: string, options?: RequestOptions): Promise<Subscriber>;
        update(id: string, body: UpdateSubscriberBody, options?: RequestOptions): Promise<Subscriber>;
        unsubscribe(id: string, options?: RequestOptions): Promise<Subscriber>;
    };
    readonly segments: {
        list(params?: ListParams, options?: RequestOptions): Promise<Page<Segment>>;
        get(id: string, options?: RequestOptions): Promise<Segment>;
    };
    readonly campaigns: {
        list(params?: ListParams, options?: RequestOptions): Promise<Page<Campaign>>;
        create(body: CreateCampaignBody, options?: RequestOptions): Promise<Campaign>;
        get(id: string, options?: RequestOptions): Promise<Campaign>;
        send(id: string, options?: RequestOptions): Promise<CampaignSendReceipt>;
    };
    readonly templates: {
        list(params?: ListParams, options?: RequestOptions): Promise<Page<Template>>;
        get(id: string, options?: RequestOptions): Promise<Template>;
    };
    readonly transactional: {
        send(body: SendTransactionalBody, options: TransactionalSendOptions): Promise<TransactionalReceipt>;
    };
    readonly stats: {
        campaign(id: string, options?: RequestOptions): Promise<CampaignStats>;
        campaignReport(id: string, params?: CampaignReportParams, options?: RequestOptions): Promise<CampaignReport>;
    };
    readonly emails: {
        /** Checks one address. Requires the `emails:validate` permission. */
        validate(email: string, options?: RequestOptions): Promise<EmailValidation>;
        /** Checks 1 to 100 addresses in one request; results come back in input order. */
        validateBatch(emails: string[], options?: RequestOptions): Promise<EmailBatchValidation>;
    };

    constructor(options: BoostMailOptions) {
        const apiKey = typeof options?.apiKey === 'string' ? options.apiKey.trim() : '';
        if (!PRINTABLE_NO_SPACE.test(apiKey)) {
            //  Never echo the key: a key with a stray newline would otherwise surface inside fetch's own header error.
            throw new BoostMailError('apiKey must be a non-empty string of printable characters with no spaces');
        }
        const baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
        const defaultTimeoutMs = positiveTimeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS, 'timeoutMs');
        const fetchImpl = options.fetch ?? globalThis.fetch;
        if (typeof fetchImpl !== 'function') {
            throw new BoostMailError('No fetch implementation: use Node 22 or later, or pass options.fetch');
        }

        //  The key lives only in this closure, never on the instance, so logging the client cannot print it, and any
        //  text that reaches an error is passed through `redact` first.
        const redact: Redact = (text) => text.split(apiKey).join('[redacted]');
        const safeCause = (error: unknown): unknown => {
            if (!mentions(error, apiKey)) {
                return error;
            }
            const message = error instanceof Error ? error.message : String(error);
            const replacement = new Error(redact(message));
            replacement.name = error instanceof Error ? redact(error.name) : 'Error';
            return replacement;
        };
        //  `spec` may be a function so that argument checks (ids, the idempotency key) reject the returned promise
        //  instead of throwing synchronously.
        const request = async <T>(spec: Call | (() => Call), requestOptions: RequestOptions | undefined): Promise<T> => {
            const call = typeof spec === 'function' ? spec() : spec;
            const timeoutMs = positiveTimeout(requestOptions?.timeoutMs ?? defaultTimeoutMs, 'timeoutMs');
            const callerSignal = requestOptions?.signal;
            const search = new URLSearchParams();
            for (const [key, value] of Object.entries(call.query ?? {})) {
                if (value !== undefined) {
                    search.set(key, value);
                }
            }
            const url = `${baseUrl}${call.path}${search.size > 0 ? `?${search.toString()}` : ''}`;
            const headers: Record<string, string> = {
                'accept': 'application/json',
                'authorization': `Bearer ${apiKey}`,
                'user-agent': `boostmail-api-node/${VERSION}`,
                ...call.headers,
            };
            if (call.body !== undefined) {
                headers['content-type'] = 'application/json';
            }

            //  Race the whole request (fetch and body) against the timer and the caller's signal, so a transport that
            //  ignores the abort signal still ends on time. The first of the two decides how the request ended.
            const controller = new AbortController();
            let abortedBy: 'timeout' | 'caller' | undefined;
            let rejectAborted: (reason: unknown) => void = () => undefined;
            const aborted = new Promise<never>((_resolve, reject) => {
                rejectAborted = reject;
            });
            aborted.catch(() => undefined);
            const abort = (by: 'timeout' | 'caller', reason: unknown): void => {
                if (abortedBy === undefined) {
                    abortedBy = by;
                    controller.abort(reason);
                    rejectAborted(reason);
                }
            };
            const timer = setTimeout(() => abort('timeout', new DOMException('The request timed out', 'TimeoutError')), timeoutMs);
            const onCallerAbort = (): void => abort('caller', callerSignal?.reason);
            try {
                let response: Response;
                let text: string;
                try {
                    if (callerSignal?.aborted) {
                        abort('caller', callerSignal.reason);
                        throw callerSignal.reason;
                    }
                    callerSignal?.addEventListener('abort', onCallerAbort, {once: true});
                    const work = (async () => {
                        const answer = await fetchImpl(url, {
                            method: call.method,
                            headers,
                            body: call.body === undefined ? null : JSON.stringify(call.body),
                            signal: controller.signal,
                        });
                        return {answer, answerText: await answer.text()};
                    })();
                    //  The loser of the race must not surface as an unhandled rejection.
                    work.catch(() => undefined);
                    const settled = await Promise.race([work, aborted]);
                    response = settled.answer;
                    text = settled.answerText;
                } catch (error) {
                    const how: 'timeout' | 'caller' | undefined = abortedBy;
                    const message = how === 'timeout'
                        ? `BoostMail did not answer ${call.method} ${call.path} within ${timeoutMs} ms`
                        : how === 'caller'
                            ? `The ${call.method} ${call.path} request to BoostMail was aborted`
                            : `Could not reach BoostMail for ${call.method} ${call.path}`;
                    throw new BoostMailConnectionError(message, {
                        timedOut: how === 'timeout',
                        aborted: how === 'caller',
                        cause: safeCause(error),
                    });
                }
                const body = parseJson(text);
                if (!response.ok) {
                    throw apiError(response, body === NOT_JSON ? undefined : body, redact);
                }
                if (body === NOT_JSON) {
                    throw new BoostMailApiError({
                        status: response.status,
                        code: 'invalid_response',
                        message: `BoostMail answered ${call.method} ${call.path} with a body that is not JSON`,
                        details: [],
                        retryAfterSeconds: parseRetryAfter(response.headers.get('retry-after')),
                        headers: headerRecord(response.headers, redact),
                    });
                }
                return body as T;
            } finally {
                clearTimeout(timer);
                callerSignal?.removeEventListener('abort', onCallerAbort);
            }
        };

        this.subscribers = {
            list: (params, o) => request({method: 'GET', path: '/subscribers', query: listQuery(params)}, o),
            create: (body, o) => request({method: 'POST', path: '/subscribers', body}, o),
            import: (body, o) => request({method: 'POST', path: '/subscribers/import', body}, o),
            get: (id, o) => request(() => ({method: 'GET', path: `/subscribers/${pathId(id)}`}), o),
            update: (id, body, o) => request(() => ({method: 'PATCH', path: `/subscribers/${pathId(id)}`, body}), o),
            unsubscribe: (id, o) => request(() => ({method: 'POST', path: `/subscribers/${pathId(id)}/unsubscribe`, body: {}}), o),
        };
        this.segments = {
            list: (params, o) => request({method: 'GET', path: '/segments', query: listQuery(params)}, o),
            get: (id, o) => request(() => ({method: 'GET', path: `/segments/${pathId(id)}`}), o),
        };
        this.campaigns = {
            list: (params, o) => request({method: 'GET', path: '/campaigns', query: listQuery(params)}, o),
            create: (body, o) => request({method: 'POST', path: '/campaigns', body}, o),
            get: (id, o) => request(() => ({method: 'GET', path: `/campaigns/${pathId(id)}`}), o),
            send: (id, o) => request(() => ({method: 'POST', path: `/campaigns/${pathId(id)}/send`, body: {}}), o),
        };
        this.templates = {
            list: (params, o) => request({method: 'GET', path: '/templates', query: listQuery(params)}, o),
            get: (id, o) => request(() => ({method: 'GET', path: `/templates/${pathId(id)}`}), o),
        };
        this.transactional = {
            send: (body, o) => request(() => {
                const idempotencyKey = o?.idempotencyKey;
                if (typeof idempotencyKey !== 'string' || !FIELD_VALUE.test(idempotencyKey)) {
                    throw new BoostMailError('transactional.send needs options.idempotencyKey: a non-empty string of printable'
                        + ' characters, with no control characters and no leading or trailing whitespace');
                }
                return {method: 'POST', path: '/transactional/send', body, headers: {'idempotency-key': idempotencyKey}};
            }, o),
        };
        this.stats = {
            campaign: (id, o) => request(() => ({method: 'GET', path: `/stats/campaigns/${pathId(id)}`}), o),
            campaignReport: (id, params, o) => request(() => ({
                method: 'GET',
                path: `/stats/campaigns/${pathId(id)}/report`,
                query: {
                    include_opted_out: params?.include_opted_out === undefined ? undefined : String(params.include_opted_out),
                },
            }), o),
        };
        this.emails = {
            validate: (email, o) => request({method: 'POST', path: '/emails/validate', body: {email}}, o),
            validateBatch: (emails, o) => request({method: 'POST', path: '/emails/validate-batch', body: {emails}}, o),
        };
    }
}
