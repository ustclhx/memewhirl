import { z } from 'zod'
import { defineSetting } from './setting-definition.ts'

const nonnegative = z.number().int().min(0).max(2147483647)

export default {
  'meme.freeLaneRule': defineSetting({
    schema: z.enum(['has_valid_payment', 'no_purchased_credits_in_hold']),
    default: 'has_valid_payment',
    description:
      '默认按购买记录排队。买过任意积分包且仍有一笔有效付款的用户，以后用赠送积分也优先。全额退款或拒付的订单不算。也可设为仅本次使用购买积分时优先。',
  }),
  'meme.freeConcurrency': defineSetting({
    schema: z.number().int().min(1).max(2147483647),
    default: 2,
    description: '同时运行的免费生成任务上限',
  }),
  'meme.freeGenerationEnabled': defineSetting({
    schema: z.boolean(),
    default: true,
    description: '是否接受新的免费生成请求',
  }),
  'meme.freeDailySiteLimit': defineSetting({
    schema: nonnegative,
    default: 200,
    description: '全站每天可以免费生成的次数，按 UTC 日期计算',
  }),
  'meme.freeDailyNetworkLimit': defineSetting({
    schema: nonnegative,
    default: 3,
    description: '同一网段每天可以免费生成的次数，按 UTC 日期计算',
  }),
  'meme.signupBonusOverride': defineSetting({
    schema: nonnegative.nullable(),
    default: null,
    description: '注册赠送积分数，留空沿用项目默认值，填 0 停止赠送',
  }),
  'meme.signupBonusPerNetwork': defineSetting({
    schema: nonnegative,
    default: 3,
    description: '同一网段在最近 30 天可领取注册赠送的账号数',
  }),
  'moderation.visionModel': defineSetting({
    schema: z
      .string()
      .max(200)
      .regex(/^@[a-z0-9-]+\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/),
    default: '@cf/google/gemma-4-26b-a4b-it',
    description: '用于审核上传图片的 Workers AI 视觉模型',
  }),
  'moderation.cooldownThreshold': defineSetting({
    schema: z.number().int().min(1).max(1000),
    default: 5,
    description:
      '同一账号在一小时内被拦截多少次后暂停上传和生成。只计受限或无法判断的内容，审核服务故障不计入。',
  }),
  'moderation.cooldownMinutes': defineSetting({
    schema: z.number().int().min(1).max(10080),
    default: 60,
    description: '触发冷却后暂停上传和生成新视频的时长（分钟）',
  }),
}
