import { memeNetworkHash } from '@memewhirl/shared/meme-network'
import { consumeFreeUsage } from '@web/features/memes/free-usage.server.ts'
import {
  prepareMemeParams,
  type SubmitMemeMedia,
  validateMemeUpload,
} from '@web/features/memes/generate.server.ts'
import { getWebRuntime } from '@web/server/runtime.ts'
import { submitWorkspaceMedia } from './media-tasks.ts'
import { getFileMediaHttpDeps } from './runtime.ts'

export const submitMemeMedia: SubmitMemeMedia = async (meme, fileId, workspace) => {
  const deps = getFileMediaHttpDeps()
  const runtime = getWebRuntime()
  const network = await memeNetworkHash(
    runtime.requestMeta.clientIp,
    runtime.config.BETTER_AUTH_SECRET,
  )
  const task = await submitWorkspaceMedia(
    { modelKey: meme.modelKey, params: {}, userPrompt: `meme:${meme.id}` },
    workspace,
    {
      ...deps,
      callbackOrigin: new URL(deps.env.APP_URL).origin,
      meme: {
        id: meme.id,
        activity: deps.memeQueueActivity,
        consumeFreeUsage: (tx) => consumeFreeUsage(tx, network),
      },
      prepareParams: (model) => prepareMemeParams(meme, fileId, model),
      validateInputFile: (upload) => validateMemeUpload(upload, workspace.member.userId),
    },
  )
  return { taskId: task.id, lane: task.priority }
}
