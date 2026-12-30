import { Skeleton, SkeletonGroup } from '@memewhirl/ui'
import { Link, useNavigate } from '@tanstack/react-router'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { m } from '../../../paraglide/messages.js'
import { sessionEndMessage } from '../../auth/session-end.ts'
import { usePageLocale } from '../../i18n/page-locale.ts'
import { getMemeAccount, type MemeAccount } from '../account.functions.ts'
import { publishAccount } from '../account-events.ts'
import { findMeme, memes, memeTitle } from '../config.ts'
import { acceptTerms, getMemeTask, MEME_TERMS_VERSION, submitMeme } from '../generate.functions.ts'
import { createPath } from '../layout.ts'
import { fetchTaskProgress, pollMemeTask } from '../polling.ts'
import { getPublicFreeLaneRule } from '../queue-rule.functions.ts'
import {
  generateAction,
  type MemeTaskView,
  type StageState,
  selectedFormMeme,
  stageBusy,
  stageFromTask,
} from '../stage.ts'
import type { MemePublic } from '../types.ts'
import {
  isMemeUploadType,
  MemeUploadError,
  memeErrorCode,
  uploadBlockReason,
  uploadMemePicture,
} from '../upload.ts'
import { CreateForm, type UploadState } from './create-view.tsx'
import { generationClosedNotice, pageContainer } from './home.tsx'
import { StageFrame, StageView } from './stage-view.tsx'
import { useResultShare } from './use-result-share.ts'

/** 公开的排队说明只在排队舞台读取，读取中及网络失败时不承诺插队。 */
export function useQueuedRule(queued: boolean) {
  const [rule, setRule] = useState<Awaited<ReturnType<typeof getPublicFreeLaneRule>> | null>(null)
  useEffect(() => {
    if (!queued) return
    let active = true
    getPublicFreeLaneRule().then(
      (next) => {
        if (active) setRule(next)
      },
      () => {
        if (active) setRule(null)
      },
    )
    return () => {
      active = false
    }
  }, [queued])
  return rule
}

/** 生成页的布局：桌面两栏（表单 440 + 舞台），手机上表单在上、舞台在下 */
export function CreateLayout({
  title,
  form,
  stage,
}: {
  title: string
  form: ReactNode
  stage: ReactNode
}) {
  return (
    <div className={`${pageContainer} grid gap-6 py-8 md:py-12`}>
      <h1 className="font-display text-poster-md uppercase md:text-poster">{title}</h1>
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        {form}
        {stage}
      </div>
    </div>
  )
}

function submitErrorMessage(code: string): ReactNode {
  const buy = (label: string) => (
    <Link to="/pricing" className="underline underline-offset-4">
      {label}
    </Link>
  )
  switch (code) {
    case 'MEME_UNAVAILABLE':
      return m.memes_error_unavailable()
    case 'GENERATION_CLOSED':
      return m.memes_error_closed()
    case 'TERMS_NOT_ACCEPTED':
    case 'RIGHTS_NOT_CONFIRMED':
      return m.memes_error_rights()
    case 'FREE_DISABLED':
      return (
        <>
          {m.memes_error_free_disabled()} {buy(m.memes_get_credits())}
        </>
      )
    case 'FREE_LIMIT_SITE':
      return (
        <>
          {m.memes_error_free_site()} {buy(m.memes_get_credits_inline())}.
        </>
      )
    case 'FREE_LIMIT_NETWORK':
      return (
        <>
          {m.memes_error_free_network()} {buy(m.memes_get_credits_inline())}.
        </>
      )
    case 'MODERATION_COOLDOWN':
      return m.memes_cooldown()
    case 'UPLOAD_NOT_REVIEWED':
    case 'NOT_FOUND':
      return m.memes_error_reupload()
    default:
      return m.memes_error_generic()
  }
}

/**
 * 生成页：未登录可看（主按钮变「Sign in to generate」）；登录后上传图片、选梗、确认使用权后提交。
 * 任务 id 写进地址（?task=），刷新或离开再回来仍能接着看进度；轮询沿用媒体插件的退避，终态即停。
 */
export function CreatePage({
  memeId,
  taskId,
}: {
  memeId: string | undefined
  taskId: string | undefined
}) {
  const navigate = useNavigate()
  const pageLocale = usePageLocale()
  const [account, setAccount] = useState<MemeAccount | null | undefined>(undefined)
  const [draft, setDraft] = useState<{
    taskId: string | undefined
    upload: UploadState
    submitted?: boolean
  } | null>(null)
  const [unreadableUrl, setUnreadableUrl] = useState<string | null>(null)
  // 确认只对当时的图片和当时那句确认文案有效：换到照片规则不同的梗要重新勾选。上传中还没有 fileId
  const [confirmed, setConfirmed] = useState<{
    fileId: string | null
    photo: MemePublic['photo']
  } | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<ReactNode>(null)
  const [insufficient, setInsufficient] = useState(false)
  const [loaded, setLoaded] = useState<{ taskId: string; task: MemeTaskView } | null>(null)
  const task = loaded && loaded.taskId === taskId ? loaded.task : null
  const meme = selectedFormMeme(memeId, task)
  const previews = useRef<string[]>([])
  // 构建时写死，服务器与页面一致；关闭时不选图、不上传、不提交（服务器同样拒收）
  const closed = generationClosedNotice()

  const refreshAccount = useCallback(() => {
    getMemeAccount()
      .then((value) => {
        setAccount(value)
        setInsufficient(false)
        publishAccount(value)
      })
      .catch(() => setAccount(null))
  }, [])

  useEffect(() => {
    refreshAccount()
    const urls = previews.current
    return () => {
      for (const url of urls) URL.revokeObjectURL(url)
    }
  }, [refreshAccount])

  const returnPath = createPath(memeId, taskId)

  // 轮询遇到登录失效时保留任务；断网时按退避继续读取。
  useEffect(() => {
    if (!taskId) {
      setLoaded(null)
      return
    }
    const poller = pollMemeTask<MemeTaskView>({
      load: () => getMemeTask({ data: { taskId }, fetch: fetchTaskProgress }),
      onSignIn: () => {
        void navigate({ to: '/login', search: { redirect: returnPath }, replace: true })
      },
      onTask: (next) => {
        setLoaded({ taskId, task: next })
        setError(null)
        if (!['queued', 'running'].includes(next.status)) refreshAccount()
      },
      onError: (failure) => {
        if (memeErrorCode(failure) === 'NOT_FOUND') {
          void navigate({
            to: '/create',
            search: { meme: selectedFormMeme(memeId, null).id },
            replace: true,
          })
          return
        }
        setError(m.memes_poll_error())
      },
    })
    return () => poller.stop()
  }, [taskId, navigate, memeId, refreshAccount, returnPath])

  const stage: StageState = stageFromTask(task)
  const busy = stageBusy(stage) || Boolean(taskId && !task)

  const picture = task?.picture && task.picture.url !== unreadableUrl ? task.picture : null
  const restored: UploadState = picture
    ? {
        kind: 'ready',
        fileId: picture.fileId,
        previewUrl: picture.url,
        name:
          draft?.upload.kind === 'ready' && draft.upload.fileId === picture.fileId
            ? draft.upload.name
            : m.memes_upload_preview(),
      }
    : { kind: 'empty' }
  const useDraft = draft && draft.taskId === taskId && (!draft.submitted || !busy)
  const upload = useDraft ? draft.upload : restored
  const rights =
    confirmed !== null &&
    confirmed.photo === meme.photo &&
    (upload.kind === 'uploading' || (upload.kind === 'ready' && upload.fileId === confirmed.fileId))
  const setUpload = (value: UploadState) => setDraft({ taskId, upload: value })
  const pictureFailed = picture ? () => setUnreadableUrl(picture.url) : undefined

  const stageMeme = (task && findMeme(task.memeId)) || meme
  const shareActions = useResultShare(stage.kind === 'result' ? stage.downloadUrl : null, stageMeme)
  const queueRule = useQueuedRule(stage.kind === 'queued')

  function selectMeme(id: string) {
    void navigate({
      to: '/create',
      search: { meme: id, ...(taskId ? { task: taskId } : {}) },
      replace: true,
    })
  }

  function handleFile(file: File) {
    if (!account || submitting || closed) return
    setError(null)
    setConfirmed(null)
    if (!isMemeUploadType(file.type)) {
      setUpload({ kind: 'error', code: 'UNSUPPORTED_TYPE' })
      return
    }
    const previewUrl = URL.createObjectURL(file)
    previews.current.push(previewUrl)
    setUpload({ kind: 'selected', file, previewUrl })
  }

  async function handleRights(checked: boolean) {
    if (!checked) {
      setConfirmed(null)
      return
    }
    if (!account || submitting || closed || (upload.kind !== 'selected' && upload.kind !== 'ready'))
      return
    setError(null)
    setSubmitting(true)
    const { photo } = meme
    const accept = (fileId: string) =>
      acceptTerms({
        data: {
          fileId,
          version: MEME_TERMS_VERSION,
          rightsConfirmed: checked,
          ...(photo === 'self' ? { selfConfirmed: checked } : {}),
        },
      })
    try {
      if (upload.kind === 'ready') {
        await accept(upload.fileId)
        setConfirmed({ fileId: upload.fileId, photo })
        return
      }
      const { file, previewUrl } = upload
      setConfirmed({ fileId: null, photo })
      setUpload({ kind: 'uploading', name: file.name })
      const fileId = await uploadMemePicture(account.workspaceId, file, checked)
      const ready: UploadState = { kind: 'ready', name: file.name, fileId, previewUrl }
      if (photo === 'self') {
        try {
          await accept(fileId)
        } catch (failure) {
          // 图片已传好，只是专用确认没记上：留着图片，重新勾选即可
          setConfirmed(null)
          setUpload(ready)
          setError(
            sessionEndMessage(failure, pageLocale) ?? submitErrorMessage(memeErrorCode(failure)),
          )
          return
        }
      }
      setConfirmed({ fileId, photo })
      setUpload(ready)
    } catch (failure) {
      // 登录失效转登录页、封禁或换号时留在本页提示，已选的图片保持原样
      const ended = sessionEndMessage(failure, pageLocale)
      if (ended !== null) {
        setUpload(upload)
        setError(ended)
      } else if (failure instanceof MemeUploadError && failure.code === 'UPLOAD_BLOCKED')
        setUpload({ kind: 'blocked', reason: failure.reason ?? 'unsure' })
      else if (upload.kind === 'ready') {
        const code = memeErrorCode(failure)
        if (code === 'UPLOAD_NOT_REVIEWED' || code === 'NOT_FOUND') setUpload({ kind: 'empty' })
        setError(submitErrorMessage(code))
      } else
        setUpload({
          kind: 'error',
          code: failure instanceof MemeUploadError ? failure.code : 'UPLOAD_FAILED',
        })
    } finally {
      setSubmitting(false)
    }
  }

  async function handleGenerate() {
    if (closed) {
      setError(m.memes_error_closed())
      return
    }
    if (upload.kind !== 'ready' || busy || submitting) return
    if (!rights) {
      setError(m.memes_error_rights())
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      const result = await submitMeme({
        data: {
          memeId: meme.id,
          fileId: upload.fileId,
          rightsConfirmed: rights,
          ...(meme.photo === 'self' ? { selfConfirmed: rights } : {}),
        },
      })
      setDraft({ taskId: result.taskId, upload, submitted: true })
      setLoaded(null)
      await navigate({ to: '/create', search: { meme: meme.id, task: result.taskId } })
      refreshAccount()
    } catch (failure) {
      const ended = sessionEndMessage(failure, pageLocale)
      if (ended !== null) {
        setError(ended)
        return
      }
      const code = memeErrorCode(failure)
      if (code === 'INSUFFICIENT_CREDITS') {
        setInsufficient(true)
        refreshAccount()
      } else if (code === 'TERMS_NOT_ACCEPTED') setConfirmed(null)
      else if (code === 'UPLOAD_BLOCKED')
        setUpload({ kind: 'blocked', reason: uploadBlockReason(failure) })
      else if (code === 'UPLOAD_NOT_REVIEWED' || code === 'NOT_FOUND') setUpload({ kind: 'empty' })
      setError(
        code === 'INSUFFICIENT_CREDITS' || code === 'UPLOAD_BLOCKED'
          ? null
          : submitErrorMessage(code),
      )
    } finally {
      setSubmitting(false)
    }
  }

  function resetStage() {
    setDraft({ taskId: undefined, upload })
    setLoaded(null)
    void navigate({ to: '/create', search: { meme: meme.id } })
  }

  const action =
    account === undefined
      ? null
      : generateAction({
          signedIn: account !== null,
          balance: account?.balance ?? null,
          credits: meme.credits,
          uploaded: upload.kind === 'ready' && rights,
          busy,
          insufficient,
        })

  return (
    <CreateLayout
      title={memeTitle(meme)}
      form={
        <CreateForm
          memes={memes}
          meme={meme}
          onSelectMeme={selectMeme}
          upload={account === null ? { kind: 'empty' } : upload}
          signInHref={account === null ? returnPath : null}
          onPreviewError={useDraft ? undefined : pictureFailed}
          onFile={handleFile}
          rights={rights}
          onRights={(checked) => void handleRights(checked)}
          action={action}
          submitting={submitting}
          onGenerate={() => void handleGenerate()}
          error={error}
          closed={closed}
        />
      }
      stage={
        taskId && !task ? (
          <StageFrame>
            <SkeletonGroup label={m.memes_progress_label()}>
              <Skeleton className="h-3 w-48" />
            </SkeletonGroup>
          </StageFrame>
        ) : (
          <StageView
            stage={stage}
            meme={stageMeme}
            picture={picture?.url ?? null}
            onPictureError={pictureFailed}
            queueRule={queueRule}
            actions={{
              ...shareActions,
              onMakeAnother: resetStage,
              onTryAgain: () => {
                if (upload.kind === 'ready' && rights) void handleGenerate()
                else resetStage()
              },
            }}
          />
        )
      }
    />
  )
}
