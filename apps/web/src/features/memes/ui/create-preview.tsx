import { useState } from 'react'
import { memes, memeTitle } from '../config.ts'
import type { GenerateAction, StageState } from '../stage.ts'
import { CreateLayout, useQueuedRule } from './create-page.tsx'
import { CreateForm, type UploadState } from './create-view.tsx'
import { generationClosedNotice } from './home.tsx'
import { StageView } from './stage-view.tsx'
import { useResultShare } from './use-result-share.ts'

/**
 * 生成页各状态的设计走查页（/dev/create-states?state=…，与 /dev/ui 同一开关，生产 404）：
 * 用真实的表单与舞台组件、注入固定状态，给设计师逐一看图。真实流程由 /create 驱动。
 */
export const CREATE_PREVIEW_STATES = [
  'empty',
  'signed-out',
  'uploaded',
  'blocked',
  'insufficient',
  'queued',
  'priority',
  'generating',
  'result',
  'failed',
  'closed',
] as const
export type CreatePreviewState = (typeof CREATE_PREVIEW_STATES)[number]

export function CreatePreview({ state }: { state: CreatePreviewState }) {
  const meme = memes[0]
  if (!meme) throw new Error('No memes configured')
  const [selected, setSelected] = useState(meme.id)
  const [rights, setRights] = useState(
    state !== 'empty' && state !== 'signed-out' && state !== 'closed',
  )
  const current = memes.find((item) => item.id === selected) ?? meme
  const ready: UploadState = {
    kind: 'ready',
    name: 'memewhirl-icon.png',
    fileId: '00000000-0000-7000-8000-000000000000',
    previewUrl: '/icon-512.png',
  }
  const upload: UploadState =
    state === 'empty' || state === 'signed-out' || state === 'closed'
      ? { kind: 'empty' }
      : state === 'blocked'
        ? { kind: 'blocked', reason: 'public_figure' }
        : ready
  const action: GenerateAction =
    state === 'signed-out'
      ? { kind: 'sign-in' }
      : state === 'insufficient'
        ? { kind: 'get-credits' }
        : { kind: 'generate', disabled: upload.kind !== 'ready' || !rights }
  const stage: StageState =
    state === 'queued'
      ? { kind: 'queued', ahead: 3 }
      : state === 'priority'
        ? { kind: 'priority' }
        : state === 'generating'
          ? { kind: 'generating', etaSeconds: null }
          : state === 'result'
            ? {
                kind: 'result',
                downloadUrl: `${current.example.video}?preview=1`,
                posterUrl: current.example.poster,
              }
            : state === 'failed'
              ? { kind: 'failed', code: 'MEDIA_FAILED', refunded: true }
              : { kind: 'idle' }
  const queueRule = useQueuedRule(state === 'queued')
  const shareActions = useResultShare(stage.kind === 'result' ? stage.downloadUrl : null, current)
  return (
    <CreateLayout
      title={memeTitle(current)}
      form={
        <CreateForm
          memes={memes}
          meme={current}
          onSelectMeme={setSelected}
          upload={upload}
          signInHref={state === 'signed-out' ? `/create?meme=${current.id}` : null}
          onFile={() => {}}
          rights={rights}
          onRights={setRights}
          action={action}
          submitting={false}
          onGenerate={() => {}}
          error={null}
          closed={generationClosedNotice(state !== 'closed')}
        />
      }
      stage={
        <StageView
          stage={stage}
          meme={current}
          picture={upload.kind === 'ready' ? upload.previewUrl : null}
          queueRule={queueRule}
          actions={{
            ...shareActions,
            onMakeAnother: () => {},
            onTryAgain: () => {},
          }}
        />
      }
    />
  )
}
