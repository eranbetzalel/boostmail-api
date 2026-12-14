import {describe, expectTypeOf, test} from 'vitest';
import type {
    BoostMail,
    components,
    Campaign,
    CampaignReport,
    CampaignSendReceipt,
    CampaignStats,
    EmailBatchValidation,
    EmailValidation,
    ImportSubscribersResult,
    operations,
    Page,
    Segment,
    Subscriber,
    Template,
    TransactionalReceipt,
} from '../src';

//  The generated success body of an operation. Each method's declared return type must accept it, so a change in the
//  spec's response shapes shows up here as a type error.
type Ok<Op extends keyof operations, Status extends number> =
    operations[Op]['responses'] extends Record<Status, {content: {'application/json': infer Body}}> ? Body : never;
type Returns<F> = F extends (...args: never[]) => Promise<infer R> ? R : never;

describe('return types follow the generated schema (AC2)', () => {
    test('each method returns the spec\'s success body', () => {
        expectTypeOf<Ok<'V1SubscribersController_listSubscribers', 200>>().toExtend<Returns<BoostMail['subscribers']['list']>>();
        expectTypeOf<Ok<'V1SubscribersController_createSubscriber', 201>>().toExtend<Returns<BoostMail['subscribers']['create']>>();
        expectTypeOf<Ok<'V1SubscribersController_importSubscribers', 200>>().toExtend<Returns<BoostMail['subscribers']['import']>>();
        expectTypeOf<Ok<'V1SubscribersController_getSubscriber', 200>>().toExtend<Returns<BoostMail['subscribers']['get']>>();
        expectTypeOf<Ok<'V1SubscribersController_patchSubscriber', 200>>().toExtend<Returns<BoostMail['subscribers']['update']>>();
        expectTypeOf<Ok<'V1SubscribersController_unsubscribe', 200>>().toExtend<Returns<BoostMail['subscribers']['unsubscribe']>>();
        expectTypeOf<Ok<'V1SegmentsController_listSegments', 200>>().toExtend<Returns<BoostMail['segments']['list']>>();
        expectTypeOf<Ok<'V1SegmentsController_getSegment', 200>>().toExtend<Returns<BoostMail['segments']['get']>>();
        expectTypeOf<Ok<'V1CampaignsController_listCampaigns', 200>>().toExtend<Returns<BoostMail['campaigns']['list']>>();
        expectTypeOf<Ok<'V1CampaignsController_createCampaign', 201>>().toExtend<Returns<BoostMail['campaigns']['create']>>();
        expectTypeOf<Ok<'V1CampaignsController_getCampaign', 200>>().toExtend<Returns<BoostMail['campaigns']['get']>>();
        expectTypeOf<Ok<'V1CampaignsController_sendCampaign', 202>>().toExtend<Returns<BoostMail['campaigns']['send']>>();
        expectTypeOf<Ok<'V1TemplatesController_listTemplates', 200>>().toExtend<Returns<BoostMail['templates']['list']>>();
        expectTypeOf<Ok<'V1TemplatesController_getTemplate', 200>>().toExtend<Returns<BoostMail['templates']['get']>>();
        expectTypeOf<Ok<'V1TransactionalController_send', 200>>().toExtend<Returns<BoostMail['transactional']['send']>>();
        expectTypeOf<Ok<'V1StatsController_getCampaignStats', 200>>().toExtend<Returns<BoostMail['stats']['campaign']>>();
        expectTypeOf<Ok<'V1StatsController_getCampaignReport', 200>>().toExtend<Returns<BoostMail['stats']['campaignReport']>>();
        expectTypeOf<Ok<'V1EmailsController_validate', 200>>().toExtend<Returns<BoostMail['emails']['validate']>>();
        expectTypeOf<Ok<'V1EmailsController_validateBatch', 200>>().toExtend<Returns<BoostMail['emails']['validateBatch']>>();
    });

    test('each method returns nothing wider than the spec\'s success body', () => {
        //  The generic Paginated schema types `data` as Record<string, never>[]; items are checked by the equality test below.
        expectTypeOf<Returns<BoostMail['subscribers']['list']>['next_cursor']>().toEqualTypeOf<components['schemas']['Paginated']['next_cursor']>();
        expectTypeOf<Returns<BoostMail['subscribers']['create']>>().toExtend<Ok<'V1SubscribersController_createSubscriber', 201>>();
        expectTypeOf<Returns<BoostMail['subscribers']['import']>>().toExtend<Ok<'V1SubscribersController_importSubscribers', 200>>();
        expectTypeOf<Returns<BoostMail['subscribers']['get']>>().toExtend<Ok<'V1SubscribersController_getSubscriber', 200>>();
        expectTypeOf<Returns<BoostMail['subscribers']['update']>>().toExtend<Ok<'V1SubscribersController_patchSubscriber', 200>>();
        expectTypeOf<Returns<BoostMail['subscribers']['unsubscribe']>>().toExtend<Ok<'V1SubscribersController_unsubscribe', 200>>();
        //  The generic Paginated schema types `data` as Record<string, never>[]; items are checked by the equality test below.
        expectTypeOf<Returns<BoostMail['segments']['list']>['next_cursor']>().toEqualTypeOf<components['schemas']['Paginated']['next_cursor']>();
        expectTypeOf<Returns<BoostMail['segments']['get']>>().toExtend<Ok<'V1SegmentsController_getSegment', 200>>();
        //  The generic Paginated schema types `data` as Record<string, never>[]; items are checked by the equality test below.
        expectTypeOf<Returns<BoostMail['campaigns']['list']>['next_cursor']>().toEqualTypeOf<components['schemas']['Paginated']['next_cursor']>();
        expectTypeOf<Returns<BoostMail['campaigns']['create']>>().toExtend<Ok<'V1CampaignsController_createCampaign', 201>>();
        expectTypeOf<Returns<BoostMail['campaigns']['get']>>().toExtend<Ok<'V1CampaignsController_getCampaign', 200>>();
        expectTypeOf<Returns<BoostMail['campaigns']['send']>>().toExtend<Ok<'V1CampaignsController_sendCampaign', 202>>();
        //  The generic Paginated schema types `data` as Record<string, never>[]; items are checked by the equality test below.
        expectTypeOf<Returns<BoostMail['templates']['list']>['next_cursor']>().toEqualTypeOf<components['schemas']['Paginated']['next_cursor']>();
        expectTypeOf<Returns<BoostMail['templates']['get']>>().toExtend<Ok<'V1TemplatesController_getTemplate', 200>>();
        expectTypeOf<Returns<BoostMail['transactional']['send']>>().toExtend<Ok<'V1TransactionalController_send', 200>>();
        expectTypeOf<Returns<BoostMail['stats']['campaign']>>().toExtend<Ok<'V1StatsController_getCampaignStats', 200>>();
        expectTypeOf<Returns<BoostMail['stats']['campaignReport']>>().toExtend<Ok<'V1StatsController_getCampaignReport', 200>>();
        expectTypeOf<Returns<BoostMail['emails']['validate']>>().toExtend<Ok<'V1EmailsController_validate', 200>>();
        expectTypeOf<Returns<BoostMail['emails']['validateBatch']>>().toExtend<Ok<'V1EmailsController_validateBatch', 200>>();
    });

    test('the short names are the methods\' return types', () => {
        expectTypeOf<Returns<BoostMail['subscribers']['list']>>().toEqualTypeOf<Page<Subscriber>>();
        expectTypeOf<Returns<BoostMail['segments']['get']>>().toEqualTypeOf<Segment>();
        expectTypeOf<Returns<BoostMail['campaigns']['get']>>().toEqualTypeOf<Campaign>();
        expectTypeOf<Returns<BoostMail['campaigns']['send']>>().toEqualTypeOf<CampaignSendReceipt>();
        expectTypeOf<Returns<BoostMail['templates']['get']>>().toEqualTypeOf<Template>();
        expectTypeOf<Returns<BoostMail['transactional']['send']>>().toEqualTypeOf<TransactionalReceipt>();
        expectTypeOf<Returns<BoostMail['stats']['campaign']>>().toEqualTypeOf<CampaignStats>();
        expectTypeOf<Returns<BoostMail['stats']['campaignReport']>>().toEqualTypeOf<CampaignReport>();
        expectTypeOf<Returns<BoostMail['subscribers']['import']>>().toEqualTypeOf<ImportSubscribersResult>();
        expectTypeOf<Returns<BoostMail['emails']['validate']>>().toEqualTypeOf<EmailValidation>();
        expectTypeOf<Returns<BoostMail['emails']['validateBatch']>>().toEqualTypeOf<EmailBatchValidation>();
        expectTypeOf<EmailValidation['verdict']>().toEqualTypeOf<'ok' | 'reject' | 'suggest'>();
    });
});
