import type {BoostMail} from './client';
import {BoostMailApiError, BoostMailConnectionError, BoostMailError} from './errors';
import type {EmailValidation} from './types';

/** The fail-open helper's default time budget. */
export const FAIL_OPEN_TIMEOUT_MS = 1500;

/**
 * Why the helper could not get an answer:
 * - `timeout`: no answer within the time budget.
 * - `network`: the request failed before an answer (DNS, connection reset, ...).
 * - `aborted`: the caller's signal aborted the request.
 * - `rate_limited`: 429; see `error.retryAfterSeconds`.
 * - `server_error`: 5xx, or a 2xx whose body was not JSON or not a validation answer.
 * - `client_error`: another 4xx, such as a wrong API key (401), a key without `emails:validate` (403) or an
 *   address longer than 320 characters (422). Worth an alert: it does not fix itself.
 * - `unexpected`: anything else (another status, or something other than a client error was thrown).
 */
export type FailOpenCause =
    | 'timeout'
    | 'network'
    | 'aborted'
    | 'rate_limited'
    | 'server_error'
    | 'client_error'
    | 'unexpected';

/** What the helper returns when it has no answer from BoostMail. */
export interface UnknownEmailValidation {
    verdict: 'unknown';
    cause: FailOpenCause;
    /** The error behind `cause`, for logging. It never contains the API key. */
    error: unknown;
}

export type FailOpenEmailValidation = EmailValidation | UnknownEmailValidation;

export interface FailOpenOptions {
    /** Time budget for the whole call, in milliseconds. Defaults to 1,500. */
    timeoutMs?: number | undefined;
    /** Aborts the call early; the result is then `{verdict: "unknown", cause: "aborted"}`. */
    signal?: AbortSignal | undefined;
}

const VERDICTS: ReadonlySet<unknown> = new Set(['ok', 'suggest', 'reject']);

/** True when a 2xx body is a validation answer: an object whose verdict is one the API documents. */
function isAnswer(value: unknown): value is EmailValidation {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
        && VERDICTS.has((value as {verdict?: unknown}).verdict);
}

function causeOf(error: unknown): FailOpenCause {
    if (error instanceof BoostMailConnectionError) {
        return error.timedOut ? 'timeout' : error.aborted ? 'aborted' : 'network';
    }
    if (error instanceof BoostMailApiError) {
        if (error.status === 429) {
            return 'rate_limited';
        }
        const ok = error.status >= 200 && error.status <= 299;
        if ((error.status >= 500 && error.status <= 599) || (ok && error.code === 'invalid_response')) {
            return 'server_error';
        }
        if (error.status >= 400 && error.status <= 499) {
            return 'client_error';
        }
    }
    return 'unexpected';
}

/**
 * Validates one address for a form that must never be blocked by BoostMail being slow or unreachable.
 *
 * Returns BoostMail's answer (`ok`, `suggest` or `reject`, passed through untouched) or
 * `{verdict: "unknown", cause, error}`. It never throws. Count `cause` in your metrics: a steady `client_error`
 * means a configuration problem, such as a revoked key.
 */
export async function validateEmailFailOpen(
    client: Pick<BoostMail, 'emails'>,
    email: string,
    options?: FailOpenOptions,
): Promise<FailOpenEmailValidation> {
    try {
        const answer = await client.emails.validate(email, {
            timeoutMs: options?.timeoutMs ?? FAIL_OPEN_TIMEOUT_MS,
            signal: options?.signal,
        });
        if (isAnswer(answer)) {
            return answer;
        }
        //  A wrong baseUrl or a proxy page that happens to be JSON: count it instead of accepting it silently.
        return {
            verdict: 'unknown',
            cause: 'server_error',
            error: new BoostMailError('BoostMail answered POST /emails/validate with a body that is not a validation answer'),
        };
    } catch (error) {
        let cause: FailOpenCause = 'unexpected';
        try {
            cause = causeOf(error);
        } catch {
            //  An exotic thrown value (a proxy whose prototype lookup throws) stays 'unexpected'.
        }
        return {verdict: 'unknown', cause, error};
    }
}
