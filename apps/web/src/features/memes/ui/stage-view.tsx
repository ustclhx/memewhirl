import { Button } from '@memewhirl/ui'
import { Download, Play, Share2 } from '@memewhirl/ui/project'
import { Link } from '@tanstack/react-router'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { m } from '../../../paraglide/messages.js'
import { getQueueCopy, type resolveFreeLaneRule } from '../queue-copy.ts'
import type { ShareFeedback, ShareMode } from '../share.ts'
import { formatClipDuration, type StageState } from '../stage.ts'
import type { MemePublic } from '../types.ts'
import { AiBadge, ExampleTile } from './media.tsx'

export interface StageActions {
  /** 结果视频的播放地址（useResultShare）；未给时用下载地址 */
  readonly videoSrc?: string | null
  readonly shareMode: ShareMode
  readonly shareFeedback: ShareFeedback
  readonly onShare: () => void
  readonly onMakeAnother: () => void
  readonly onTryAgain: () => void
}

/**
 * 舞台（视觉规格第 6 节）：底色永远是近黑 --stage，浅色主题下也是。
 * 外层加 `dark` 类，里面的设计 token 与 dark: 变体都取深色值：主按钮为黄绿底黑字，描边按钮为浅色字。
 */
export function StageFrame({ children }: { children: ReactNode }) {
  return (
    <section
      aria-label={m.memes_stage_label()}
      aria-live="polite"
      className="dark flex min-h-120 flex-1 items-center justify-center rounded-lg bg-stage p-6 text-stage-foreground md:min-h-160 md:p-8"
    >
      {children}
    </section>
  )
}

/** 舞台里的竖版画面：用户图片或结果视频 */
function StageMedia({ children }: { children: ReactNode }) {
  return (
    <div className="relative aspect-9/16 w-56 shrink-0 overflow-hidden rounded-lg bg-muted md:w-72">
      {children}
    </div>
  )
}

const stageTitle = 'font-display text-poster-sm uppercase'
const stageBody = 'text-body text-stage-muted'
// 舞台上的黄绿描边按钮：「Skip the line · get credits」
const limeOutline =
  'inline-flex h-12 items-center justify-center rounded-full border-2 border-lime px-6 font-bold text-body text-lime transition-colors hover:bg-lime hover:text-lime-foreground'

export function StageView({
  stage,
  meme,
  picture,
  onPictureError,
  queueRule,
  actions,
}: {
  stage: StageState
  meme: MemePublic
  /** 当前任务的输入图；无法读取时只显示进度。 */
  picture: string | null
  onPictureError?: (() => void) | undefined
  queueRule: ReturnType<typeof resolveFreeLaneRule> | null
  actions: StageActions
}) {
  return (
    <StageFrame>
      {stage.kind === 'idle' && (
        <figure className="grid w-full justify-items-center gap-4">
          <ExampleTile meme={meme} />
          <figcaption className={stageBody}>{m.memes_idle_example({ name: meme.name })}</figcaption>
        </figure>
      )}
      {stage.kind === 'queued' && (
        <div className="grid max-w-md justify-items-center gap-4 text-center">
          <p className="font-semibold text-caption text-stage-muted tracking-widest">
            {m.memes_queue_eyebrow()}
          </p>
          <p className="font-display text-lime text-poster-2xl" data-testid="queue-ahead">
            {stage.ahead}
          </p>
          <h2 className="font-display text-poster-sm uppercase">{m.memes_queue_ahead()}</h2>
          <p className={stageBody}>{m.memes_queue_body()}</p>
          <Link to="/pricing" className={limeOutline}>
            {queueRule === 'has_valid_payment' ? m.memes_queue_skip() : m.memes_get_credits()}
          </Link>
          {queueRule && <p className="text-caption text-stage-muted">{getQueueCopy(queueRule)}</p>}
        </div>
      )}
      {stage.kind === 'priority' && (
        <div className="grid max-w-md justify-items-center gap-4 text-center">
          <p className="font-semibold text-caption text-stage-muted tracking-widest">
            {m.memes_priority_eyebrow()}
          </p>
          <h2 className={stageTitle}>{m.memes_priority_title()}</h2>
          <p className={stageBody}>{m.memes_priority_body()}</p>
        </div>
      )}
      {stage.kind === 'generating' && (
        <Generating
          picture={picture}
          onPictureError={onPictureError}
          etaSeconds={stage.etaSeconds}
        />
      )}
      {stage.kind === 'result' && (
        <Result key={stage.downloadUrl} stage={stage} actions={actions} />
      )}
      {stage.kind === 'failed' && (
        <div className="grid max-w-md justify-items-center gap-4 text-center">
          <h2 className={stageTitle}>{m.memes_failed_title()}</h2>
          <p className={stageBody}>
            {stage.code === 'MEME_QUEUE_TIMEOUT' ? m.memes_failed_timeout() : m.memes_failed_body()}
          </p>
          {stage.refunded && (
            <p className="font-semibold text-body text-lime">{m.memes_failed_refunded()}</p>
          )}
          <Button
            size="lg"
            className="h-12 rounded-full px-8 font-bold pointer-coarse:h-12"
            onClick={actions.onTryAgain}
          >
            {m.memes_try_again()}
          </Button>
        </div>
      )}
    </StageFrame>
  )
}

/**
 * 生成中：用户图片压暗到 45%，黄绿进度条 12 高。服务器不给进度，进度条按已等待时间缓慢逼近 90%，
 * 只作「还在做」的提示，不向读屏报告数值；剩余秒数只在接口给出可靠估计时显示。
 */
function Generating({
  picture,
  onPictureError,
  etaSeconds,
}: {
  picture: string | null
  onPictureError?: (() => void) | undefined
  etaSeconds: number | null
}) {
  const started = useRef(Date.now())
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setElapsed((Date.now() - started.current) / 1000), 1000)
    return () => clearInterval(timer)
  }, [])
  const progress = Math.min(0.9, 0.08 + 0.82 * (1 - Math.exp(-elapsed / 40)))
  return (
    <div
      className={`grid w-full items-center justify-items-center gap-6 ${picture ? 'md:grid-cols-2 md:justify-items-stretch' : ''}`}
    >
      {picture && (
        <div className="flex justify-center">
          <StageMedia>
            <img
              src={picture}
              alt=""
              onError={onPictureError}
              className="size-full object-cover opacity-45"
            />
          </StageMedia>
        </div>
      )}
      <div className="grid w-full max-w-sm gap-4">
        <h2 className={stageTitle}>{m.memes_working_title()}</h2>
        <div
          role="progressbar"
          aria-label={m.memes_progress_label()}
          className="h-3 w-full overflow-hidden rounded-full bg-muted"
        >
          <div
            className="h-full rounded-full bg-lime transition-all duration-1000"
            style={{ width: `${Math.round(progress * 100)}%` }}
          />
        </div>
        <p className={stageBody}>
          {etaSeconds !== null && `${m.memes_working_eta({ seconds: etaSeconds })} `}
          {m.memes_working_body()}
        </p>
      </div>
    </div>
  )
}

function Result({
  stage,
  actions,
}: {
  stage: Extract<StageState, { kind: 'result' }>
  actions: StageActions
}) {
  const video = useRef<HTMLVideoElement>(null)
  const started = useRef(false)
  const wanted = actions.videoSrc ?? stage.downloadUrl
  const [videoSrc, setVideoSrc] = useState(wanted)
  // 已经有画面或已点播放时不换地址，避免闪一下或打断播放
  useEffect(() => {
    const element = video.current
    if (element && !started.current && element.readyState < 2) setVideoSrc(wanted)
  }, [wanted])
  const [playing, setPlaying] = useState(false)
  const [duration, setDuration] = useState<number | null>(null)
  // 元数据可能在水合前就已读到，事件已错过：挂载时补读一次
  useEffect(() => {
    const element = video.current
    if (element && element.readyState >= 1) setDuration(element.duration)
  }, [])
  const shareLabel =
    actions.shareFeedback === 'copied'
      ? m.memes_copied()
      : actions.shareFeedback === 'copy-failed'
        ? m.memes_copy_failed()
        : actions.shareMode === 'file'
          ? m.memes_share()
          : m.memes_copy_link()
  return (
    <div className="grid w-full items-center justify-items-center gap-6 md:grid-cols-2 md:justify-items-stretch">
      <div className="flex justify-center">
        <StageMedia>
          {/* biome-ignore lint/a11y/useMediaCaption: 生成的视频没有声音，也没有字幕 */}
          <video
            ref={video}
            src={videoSrc}
            playsInline
            loop
            controls={playing}
            preload="metadata"
            onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
            onPlay={() => setPlaying(true)}
            className="size-full object-contain"
          />
          <AiBadge className="absolute top-3 left-3" />
          {!playing && (
            <>
              <button
                type="button"
                aria-label={m.memes_play()}
                onClick={() => {
                  started.current = true
                  void video.current?.play().catch(() => {})
                }}
                className="absolute inset-0 m-auto flex size-16 items-center justify-center rounded-full bg-lime text-lime-foreground"
              >
                <Play aria-hidden="true" className="size-6 fill-current" />
              </button>
              {duration !== null && Number.isFinite(duration) && (
                <span className="pointer-events-none absolute right-3 bottom-3 rounded-xs bg-scrim px-2 py-0.5 font-bold text-micro text-stage-foreground">
                  {formatClipDuration(duration)}
                </span>
              )}
            </>
          )}
        </StageMedia>
      </div>
      <div className="grid w-full max-w-sm gap-3">
        <h2 className={stageTitle}>{m.memes_result_title()}</h2>
        <Button asChild size="lg" className="h-12 rounded-full font-bold pointer-coarse:h-12">
          <a href={`${stage.downloadUrl}&download=1`} download>
            <Download aria-hidden="true" />
            {m.memes_download()}
          </a>
        </Button>
        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="outline"
            size="lg"
            className="h-12 rounded-full font-bold pointer-coarse:h-12"
            onClick={actions.onShare}
            {...(actions.shareMode === 'file' ? { leadingIcon: Share2 } : {})}
            data-testid="share-button"
          >
            <span aria-live="polite">{shareLabel}</span>
          </Button>
          <Button
            variant="outline"
            size="lg"
            className="h-12 rounded-full font-bold pointer-coarse:h-12"
            onClick={actions.onMakeAnother}
          >
            {m.memes_make_another()}
          </Button>
        </div>
        <p className={stageBody}>{m.memes_result_saved()}</p>
      </div>
    </div>
  )
}
