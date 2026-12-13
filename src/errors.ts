import type {ErrorDetail} from './types';

/** Base class of every error this client throws. */
export class BoostMailError extends Error {
    constructor(message: string, options?: {cause?: unknown}) {
        super(message, options);
        this.name = 'BoostMailError';
    }
}

/** BoostMail answered with a non-2xx status, or with a 2xx body that is not JSON (`code: "invalid_response"`). */
export class BoostMailApiError extends BoostMailError {
    /** The HTTP status. */
    readonly status: number;
    /** The API's error code (for example `validation_failed`), or `http_<status>` when the body is not the API's error envelope. */
    readonly code: string;
    /** Field-level details from the error envelope; empty when there are none. */
    readonly details: ErrorDetail[];
    /** `Retry-After` in seconds when the response carries a valid one (429 does), else null. */
    readonly retryAfterSeconds: number | null;
    /** The response headers, lower-cased (`ratelimit-limit`, `ratelimit-remaining`, `ratelimit-reset`, ...). */
    readonly headers: Record<string, string>;

    constructor(init: {
        status: number;
        code: string;
        message: string;
        details: ErrorDetail[];
        retryAfterSeconds: number | null;
        headers: Record<string, string>;
    }) {
        super(init.message);
        this.name = 'BoostMailApiError';
        this.status = init.status;
        this.code = init.code;
        this.details = init.details;
        this.retryAfterSeconds = init.retryAfterSeconds;
        this.headers = init.headers;
    }
}

/** The request did not complete: it timed out, the caller aborted it, or the network failed. Nothing was answered. */
export class BoostMailConnectionError extends BoostMailError {
    /** True when the client's own timeout ended the request. */
    readonly timedOut: boolean;
    /** True when the caller's `signal` ended the request. */
    readonly aborted: boolean;

    constructor(message: string, init: {timedOut: boolean; aborted: boolean; cause: unknown}) {
        super(message, {cause: init.cause});
        this.name = 'BoostMailConnectionError';
        this.timedOut = init.timedOut;
        this.aborted = init.aborted;
    }
}
