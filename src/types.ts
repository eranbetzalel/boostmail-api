import type {components} from './generated/openapi';

type Schemas = components['schemas'];

export type Subscriber = Schemas['V1SubscriberDto'];
export type CreateSubscriberBody = Schemas['V1CreateSubscriberBody'];
export type UpdateSubscriberBody = Schemas['V1PatchSubscriberBody'];
export type ImportSubscribersBody = Schemas['V1ImportSubscribersBody'];
export type ImportSubscribersResult = Schemas['V1ImportSubscribersResult'];
export type Segment = Schemas['V1SegmentDto'];
export type Campaign = Schemas['V1CampaignDto'];
export type CreateCampaignBody = Schemas['V1CreateCampaignBody'];
export type CampaignSendReceipt = Schemas['V1CampaignSendReceiptDto'];
export type Template = Schemas['V1TemplateDto'];
export type SendTransactionalBody = Schemas['V1SendTransactionalBody'];
export type TransactionalReceipt = Schemas['V1TransactionalReceiptDto'];
export type CampaignStats = Schemas['V1CampaignStatsDto'];
export type CampaignReport = Schemas['V1CampaignReportDto'];
export type EmailValidation = Schemas['V1EmailValidationDto'];
export type ErrorDetail = Schemas['V1ErrorDetailDto'];
export type ErrorEnvelope = Schemas['V1ErrorEnvelopeDto'];

/** One page of a list route. `next_cursor` is null on the last page. */
export interface Page<T> {
    data: T[];
    next_cursor: string | null;
}

//  POST /emails/validate-batch is not in the committed spec yet; these are written to its documented shape and are
//  swapped for the generated types (under the same names) once the spec carries it.
/** One address's answer in a batch, in the order the addresses were sent. */
export type EmailBatchValidationResult = EmailValidation & {email: string};

/** The answer to `emails.validateBatch`: one result per address, in input order. */
export interface EmailBatchValidation {
    results: EmailBatchValidationResult[];
}
