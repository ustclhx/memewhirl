import { AppError } from '@memewhirl/shared'
import { log } from '@memewhirl/shared/log'
import type { MemeId } from './types.ts'

function unavailable(memeId: MemeId, reason: string): never {
  log.error('meme.prompt_unavailable', { memeId, reason })
  throw new AppError(
    'MEME_UNAVAILABLE',
    "This meme isn't available right now. No credits were used. Try another meme or try again later.",
    { status: 503 },
  )
}

export function readMemePrompt(memeId: MemeId, secret: string | undefined): string {
  if (!secret) return unavailable(memeId, 'missing_secret')
  let prompts: unknown
  try {
    prompts = JSON.parse(secret)
  } catch {
    // JSON 解析异常可能带有原文片段，仅记录固定原因。
    return unavailable(memeId, 'invalid_json')
  }
  if (!prompts || typeof prompts !== 'object' || Array.isArray(prompts))
    return unavailable(memeId, 'expected_object')
  if (!Object.hasOwn(prompts, memeId)) return unavailable(memeId, 'missing_meme')
  const prompt = (prompts as Record<string, unknown>)[memeId]
  if (typeof prompt !== 'string' || !prompt.trim()) return unavailable(memeId, 'invalid_prompt')
  return prompt
}
