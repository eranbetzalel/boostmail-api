export {BoostMail, DEFAULT_BASE_URL, DEFAULT_TIMEOUT_MS} from './client';
export type {
    BoostMailOptions,
    CampaignReportParams,
    ListParams,
    RequestOptions,
    TransactionalSendOptions,
} from './client';
export {BoostMailApiError, BoostMailConnectionError, BoostMailError} from './errors';
export {FAIL_OPEN_TIMEOUT_MS, validateEmailFailOpen} from './fail-open';
export type {FailOpenCause, FailOpenEmailValidation, FailOpenOptions, UnknownEmailValidation} from './fail-open';
export type {
    Campaign,
    CampaignReport,
    CampaignSendReceipt,
    CampaignStats,
    CreateCampaignBody,
    CreateSubscriberBody,
    EmailBatchValidation,
    EmailBatchValidationResult,
    EmailValidation,
    ErrorDetail,
    ErrorEnvelope,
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
export type {components, operations, paths} from './generated/openapi';
export {VERSION} from './version';
