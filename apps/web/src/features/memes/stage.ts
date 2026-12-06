import { findMeme, memes } from './config.ts'

/**
 * 生成页舞台的状态（视觉规格第 6 节）：由 getMemeTask 的返回值推出，页面只按这里的结果渲染。
 * 规则（design D2/D3）：
 * - 排队中的免费任务 aheadCount > 0 才显示排队；为 0 时直接显示生成中（不显示 0）。
 * - aheadCount 为 null 的排队任务不在免费队（付费或优先队），显示「在优先队里」，不显示排队数字。
 * - etaSeconds 为 null 时不写秒数。
 */
export type MemeTaskStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'canceled'

export interface MemeTaskView {
  readonly status: MemeTaskStatus
  readonly memeId: string
  readonly aheadCount: number | null
  readonly etaSeconds: number | null
  readonly picture: { readonly fileId: string; readonly url: string } | null
  readonly video: {
    readonly fileId: string
    readonly downloadUrl: string
    readonly posterUrl?: string | undefined
  } | null
  readonly error: { readonly code: string; readonly refunded: boolean } | null
}

/** 裸任务链接沿用任务的梗，表单上重新选择的梗以地址为准。 */
export function selectedFormMeme(memeId: string | undefined, task: MemeTaskView | null) {
  const id = memeId ?? task?.memeId
  const meme = (id && findMeme(id)) || memes[0]
  if (!meme) throw new Error('No memes configured')
  return meme
}

export type StageState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'queued'; readonly ahead: number }
  | { readonly kind: 'priority' }
  | { readonly kind: 'generating'; readonly etaSeconds: number | null }
  | { readonly kind: 'result'; readonly downloadUrl: string; readonly posterUrl: string | null }
  | { readonly kind: 'failed'; readonly code: string; readonly refunded: boolean }

export function stageFromTask(task: MemeTaskView | null): StageState {
  if (!task) return { kind: 'idle' }
  switch (task.status) {
    case 'queued':
      if (task.aheadCount === null) return { kind: 'priority' }
      if (task.aheadCount > 0) return { kind: 'queued', ahead: task.aheadCount }
      return { kind: 'generating', etaSeconds: task.etaSeconds }
    case 'running':
      return { kind: 'generating', etaSeconds: task.etaSeconds }
    case 'succeeded':
      // 成功却没有视频文件（转存失败等）按失败显示，不留在空白结果页
      return task.video
        ? {
            kind: 'result',
            downloadUrl: task.video.downloadUrl,
            posterUrl: task.video.posterUrl ?? null,
          }
        : { kind: 'failed', code: 'MEDIA_FAILED', refunded: false }
    default:
      return {
        kind: 'failed',
        code: task.error?.code ?? 'MEDIA_FAILED',
        refunded: task.error?.refunded ?? false,
      }
  }
}

/** 舞台是否还在等结果：期间不允许再次提交 */
export function stageBusy(stage: StageState): boolean {
  return stage.kind === 'queued' || stage.kind === 'priority' || stage.kind === 'generating'
}

/** 视频时长显示为 m:ss */
export function formatClipDuration(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

/** 主按钮：未登录、积分不足、正常三种（规格第 6 节「补充状态」） */
export type GenerateAction =
  | { readonly kind: 'sign-in' }
  | { readonly kind: 'get-credits' }
  | { readonly kind: 'generate'; readonly disabled: boolean }

export function generateAction(input: {
  readonly signedIn: boolean
  readonly balance: number | null
  readonly credits: number
  readonly uploaded: boolean
  readonly busy: boolean
  readonly insufficient: boolean
}): GenerateAction {
  if (!input.signedIn) return { kind: 'sign-in' }
  if (input.insufficient || (input.balance !== null && input.balance < input.credits))
    return { kind: 'get-credits' }
  return { kind: 'generate', disabled: !input.uploaded || input.busy }
}
