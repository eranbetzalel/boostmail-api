import type {BoostMail} from './client';
import {BoostMailApiError, BoostMailConnectionError} from './errors';
import type {EmailValidation} from './types';

/** The fail-open helper's default time budget. */
export const FAIL_OPEN_TIMEOUT_MS = 1500;

/**
 * Why the helper could not get an answer:
 * - `timeout`: no answer within the time budget.
 * - `network`: the request failed before an answer (DNS, connection reset, ...).
 * - `aborted`: the caller's signal aborted the request.
 * - `rate_limited`: 429; see `error.retryAfterSeconds`.
 * - `server_error`: 5xx, or a 2xx whose body was not JSON.
 * - `client_error`: any other 4xx, such as a wrong API key (401), a key without `emails:validate` (403) or an
 *   address longer than 320 characters (422). Worth an alert: it does not fix itself.
 * - `unexpected`: anything else that was thrown.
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
    timeoutMs?: number;
    /** Aborts the call early; the result is then `{verdict: "unknown", cause: "aborted"}`. */
    signal?: AbortSignal;
}

function causeOf(error: unknown, signal: AbortSignal | undefined): FailOpenCause {
    if (error instanceof BoostMailConnectionError) {
        if (error.timedOut) {
            return 'timeout';
        }
        return signal?.aborted ? 'aborted' : 'network';
    }
    if (error instanceof BoostMailApiError) {
        if (error.status === 429) {
            return 'rate_limited';
        }
        if (error.status >= 500 || error.code === 'invalid_response') {
            return 'server_error';
        }
        return 'client_error';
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
    options: FailOpenOptions = {},
): Promise<FailOpenEmailValidation> {
    try {
        return await client.emails.validate(email, {
            timeoutMs: options.timeoutMs ?? FAIL_OPEN_TIMEOUT_MS,
            ...(options.signal === undefined ? {} : {signal: options.signal}),
        });
    } catch (error) {
        return {verdict: 'unknown', cause: causeOf(error, options.signal), error};
    }
}
