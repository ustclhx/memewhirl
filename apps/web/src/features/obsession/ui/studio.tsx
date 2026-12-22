import { memeGenerationOpen } from '@memewhirl/config/meme-generation'
import { Button, Input, Label } from '@memewhirl/ui'
import {
  ArrowLeft,
  BrandButton,
  ChoiceGroup,
  CircleAlert,
  Download,
  Play,
  ProgressBar,
  RangeSlider,
  Share2,
  Square,
} from '@memewhirl/ui/project'
import { Link } from '@tanstack/react-router'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { m } from '../../../paraglide/messages.js'
import { templateConfig } from '../../../server/template-config.ts'
import { CHARACTER_IDS, type CharacterId, ICON_IDS, type IconId } from '../art.ts'
import { cleanLetter, cleanText, graphemeCount, TEXT_MAX } from '../input.ts'
import { characterNames, iconNames, levelNames, sceneLabels } from '../labels.ts'
import {
  BODY_FONT,
  type Bubble,
  DISPLAY_FONT,
  drawScene,
  layoutBubbleText,
  type SceneMode,
} from '../scene.ts'
import { OBSESSION_POSTER } from '../seo.ts'
import { gifSupported, videoSupported } from '../support.ts'
import {
  beatPulse,
  blinkAt,
  bpmAt,
  EXPORT_HEIGHT,
  EXPORT_SECONDS,
  EXPORT_WIDTH,
  exportBlinkAt,
  exportProgressAt,
  levelAt,
  RAMP_SECONDS,
} from '../timeline.ts'

// 滑块器（openspec add-obsession-animation design D1–D4）：画面全部在浏览器里画，输入只留在内存里，
// 不进地址、日志、统计或存储。服务端渲染海报与控件，挂载后画布盖住海报；导出模块点击时才加载。

type Kind = Bubble['kind']

interface Result {
  kind: 'video' | 'gif'
  url: string
  file: File
  format: string
  width: number
  height: number
  small: boolean
}

type Job =
  | { status: 'idle'; notice?: string }
  | { status: 'recording'; percent: number }
  | { status: 'encoding'; percent: number }
  | { status: 'error'; message: string; hint: string | null }
  | { status: 'done'; result: Result; saved: boolean }

const AVATAR = (id: CharacterId) => `/obsession/${id}.svg`
const ICON = (id: IconId) => `/obsession/icon-${id}.svg`

function fontsReady(): Promise<unknown> {
  if (typeof document === 'undefined' || !document.fonts) return Promise.resolve()
  return Promise.all([
    document.fonts.load(`64px ${DISPLAY_FONT}`),
    document.fonts.load(`700 32px ${BODY_FONT}`),
    document.fonts.load(`800 32px ${BODY_FONT}`),
  ]).catch(() => undefined)
}

/** 导出错误的原因：导出模块的错误带 reason；模块没加载成功等其他错误一律算失败 */
function reasonOf(error: unknown): string {
  const reason = error instanceof Error ? (error as Error & { reason?: unknown }).reason : undefined
  return typeof reason === 'string' ? reason : 'failed'
}

function useReducedMotion(): boolean {
  const [reduce, setReduce] = useState(false)
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setReduce(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return reduce
}

const sectionLabel = 'font-semibold text-body'

export function Studio() {
  const [mode, setMode] = useState<SceneMode>('character')
  const [character, setCharacter] = useState<CharacterId>('pip')
  const [kind, setKind] = useState<Kind>('text')
  const [text, setText] = useState<string>(() => m.obsession_bubble_text_default())
  const [letter, setLetter] = useState('')
  const [icon, setIcon] = useState<IconId>('berry')
  const [target, setTarget] = useState(100)
  const [playing, setPlaying] = useState<'idle' | 'playing' | 'ended'>('idle')
  const [job, setJob] = useState<Job>({ status: 'idle' })
  const [support, setSupport] = useState({ video: true, gif: true })
  const [ready, setReady] = useState(false)
  const [tooLong, setTooLong] = useState(false)
  const reduceMotion = useReducedMotion()

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const jobId = useRef(0)
  const resultRef = useRef<Result | null>(null)
  const playStart = useRef(0)
  const dirty = useRef(true)
  const painted = useRef(false)

  const trimmed = text.trim()
  const bubble: Bubble | null =
    kind === 'icon'
      ? { kind, icon }
      : kind === 'initial'
        ? letter
          ? { kind, letter }
          : null
        : trimmed && !tooLong
          ? { kind, text: trimmed }
          : null
  const empty = mode === 'eyes' ? !letter : bubble === null
  const scene = { mode, character, bubble, letter: mode === 'eyes' ? letter : '' }
  const sceneRef = useRef({ scene, target, playing, reduceMotion })
  sceneRef.current = { scene, target, playing, reduceMotion }
  dirty.current = true

  useEffect(() => {
    setSupport({ video: videoSupported(), gif: gifSupported() })
    fontsReady().then(() => {
      dirty.current = true
    })
  }, [])

  // 气泡文字最小字号也放不下时就地提示缩短，气泡先留空
  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d')
    if (!ctx || kind !== 'text' || !trimmed) return setTooLong(false)
    setTooLong(layoutBubbleText(ctx, trimmed) === null)
  }, [kind, trimmed])

  // 预览循环：页面可见、画布在视口内时逐帧画；减少动态效果时只在输入变化或主动播放时重画
  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const resize = () => {
      const ratio = Math.min(2, window.devicePixelRatio || 1)
      canvas.width = Math.max(1, Math.round(canvas.clientWidth * ratio))
      canvas.height = Math.max(1, Math.round(canvas.clientHeight * ratio))
      dirty.current = true
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(canvas)
    let visible = true
    const intersection = new IntersectionObserver((entries) => {
      visible = entries.some((entry) => entry.isIntersecting)
    })
    intersection.observe(canvas)
    const labels = sceneLabels()
    let beats = 0
    let last = performance.now()
    let frame = 0
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick)
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      if (!visible || document.hidden) return
      const current = sceneRef.current
      const isPlaying = current.playing === 'playing'
      let progress = current.target
      let blink = current.reduceMotion ? 0 : blinkAt(now / 1000)
      let hold = false
      // 装饰时钟：空闲时随墙钟浮动；播放时与成片同为从零开始，最后一秒停在第 7 秒
      let clock = now / 1000
      if (isPlaying) {
        const elapsed = (now - playStart.current) / 1000
        clock = Math.min(elapsed, RAMP_SECONDS)
        progress = exportProgressAt(elapsed, current.target)
        blink = exportBlinkAt(elapsed, current.target)
        hold = elapsed >= RAMP_SECONDS
        if (elapsed >= EXPORT_SECONDS) {
          current.playing = 'ended'
          setPlaying('ended')
        }
      }
      const animate = !current.reduceMotion || isPlaying
      if (!animate && !dirty.current) return
      dirty.current = false
      // 心跳按当时心率前进；播放到最后一秒停住
      if (!hold) beats += (bpmAt(progress) / 60) * dt
      ctx.setTransform(canvas.width / EXPORT_WIDTH, 0, 0, canvas.height / EXPORT_HEIGHT, 0, 0)
      drawScene(
        ctx,
        {
          ...current.scene,
          progress,
          pulse: animate ? beatPulse(beats) : 0,
          blink,
          seconds: current.reduceMotion ? 0 : clock,
        },
        labels,
      )
      if (!painted.current) {
        painted.current = true
        setReady(true)
      }
    }
    frame = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      intersection.disconnect()
    }
  }, [])

  const clearResult = useCallback(() => {
    if (resultRef.current) URL.revokeObjectURL(resultRef.current.url)
    resultRef.current = null
  }, [])
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      // 离页：作废进行中的任务，取消后它的结果不再写回页面。开发模式的严格模式会在挂载后立刻模拟一次
      // 卸载再挂载；水合时重放的点击可能早于这次模拟，若当场作废，刚开始的导出会静默停在 0%。
      // 所以推迟到下一轮再看，确实没有重新挂载才作废
      setTimeout(() => {
        if (mounted.current) return
        jobId.current++
        abortRef.current?.abort()
        clearResult()
      })
    }
  }, [clearResult])

  const showResult = (result: Result) => {
    clearResult()
    resultRef.current = result
    setJob({ status: 'done', result, saved: false })
  }

  const exportOptions = (signal: AbortSignal) => ({
    state: { ...scene },
    target,
    labels: sceneLabels(),
    motion: !reduceMotion,
    signal,
  })

  /** 开始一次导出；已有任务在跑时返回 null（不重复启动）。live() 为假时该任务已被取代或离页，不再写回结果 */
  const begin = (status: 'recording' | 'encoding') => {
    if (abortRef.current) return null
    clearResult()
    setPlaying('idle')
    const controller = new AbortController()
    abortRef.current = controller
    const id = ++jobId.current
    setJob({ status, percent: 0 })
    return { controller, live: () => jobId.current === id }
  }
  const finishTask = (controller: AbortController) => {
    if (abortRef.current === controller) abortRef.current = null
  }

  const saveVideo = async () => {
    const task = begin('recording')
    if (!task) return
    try {
      await fontsReady()
      // 导出模块点击时才加载；加载失败（断网、发版后旧分包已删）按导出失败处理
      const { exportVideo } = await import('../export-video.ts')
      const result = await exportVideo({
        ...exportOptions(task.controller.signal),
        onProgress: (fraction) => {
          if (task.live()) setJob({ status: 'recording', percent: Math.round(fraction * 100) })
        },
      })
      if (!task.live()) return
      // 取消与成片完成可能同时发生：取消后不再显示结果
      if (task.controller.signal.aborted)
        return setJob({ status: 'idle', notice: m.obsession_export_cancelled() })
      const file = new File([result.blob], `obsession-animation.${result.extension}`, {
        type: result.blob.type,
      })
      showResult({
        kind: 'video',
        url: URL.createObjectURL(file),
        file,
        format: result.format,
        width: result.width,
        height: result.height,
        small: false,
      })
    } catch (error) {
      if (!task.live()) return
      const reason = reasonOf(error)
      if (reason === 'cancelled') setJob({ status: 'idle', notice: m.obsession_export_cancelled() })
      else if (reason === 'background')
        setJob({ status: 'error', message: m.obsession_export_failed_background(), hint: null })
      else if (reason === 'unsupported') {
        setSupport((value) => ({ ...value, video: false }))
        setJob({ status: 'idle' })
      } else
        setJob({
          status: 'error',
          message: m.obsession_export_failed(),
          hint: support.gif ? m.obsession_export_failed_gif_hint() : null,
        })
    } finally {
      finishTask(task.controller)
    }
  }

  const saveGif = async () => {
    const task = begin('encoding')
    if (!task) return
    try {
      await fontsReady()
      const { exportGif, preferSmallGif } = await import('../export-gif.ts')
      const run = (size: 'full' | 'small') =>
        exportGif({
          ...exportOptions(task.controller.signal),
          size,
          onProgress: (fraction) => {
            if (task.live()) setJob({ status: 'encoding', percent: Math.round(fraction * 100) })
          },
        })
      let size: 'full' | 'small' = preferSmallGif() ? 'small' : 'full'
      let result: Awaited<ReturnType<typeof run>>
      try {
        result = await run(size)
      } catch (error) {
        const reason = reasonOf(error)
        // 大尺寸分配或编码失败多半是内存不够：改出 360×640 再试一次，结果如实标明尺寸
        if (size === 'small' || (reason !== 'memory' && reason !== 'failed') || !task.live())
          throw error
        size = 'small'
        setJob({ status: 'encoding', percent: 0 })
        result = await run(size)
      }
      if (!task.live()) return
      if (task.controller.signal.aborted)
        return setJob({ status: 'idle', notice: m.obsession_export_cancelled() })
      const file = new File([result.blob], 'obsession-animation.gif', { type: 'image/gif' })
      showResult({
        kind: 'gif',
        url: URL.createObjectURL(file),
        file,
        format: 'GIF',
        width: result.width,
        height: result.height,
        small: size === 'small',
      })
    } catch (error) {
      if (!task.live()) return
      const reason = reasonOf(error)
      if (reason === 'cancelled') setJob({ status: 'idle', notice: m.obsession_export_cancelled() })
      else if (reason === 'unsupported') {
        setSupport((value) => ({ ...value, gif: false }))
        setJob({ status: 'idle' })
      } else setJob({ status: 'error', message: m.obsession_export_failed(), hint: null })
    } finally {
      finishTask(task.controller)
    }
  }

  const editAgain = () => {
    clearResult()
    setJob({ status: 'idle' })
  }

  const level = levelNames[levelAt(target)]()
  const percent = Math.round(target)
  const busy = job.status === 'recording' || job.status === 'encoding'
  const result = job.status === 'done' ? job.result : null

  return (
    <div data-clarity-mask="true" className="grid items-start gap-3 md:grid-cols-2 md:gap-6">
      <Stage
        ready={ready}
        result={result}
        canvasRef={canvasRef}
        canvasLabel={m.obsession_slider_value({ level, percent })}
      >
        {/* 导出中控制栏留空：进度、取消与提示都在右侧进度区 */}
        {busy || result ? null : (
          <>
            <Button
              type="button"
              size="icon"
              aria-label={
                playing === 'playing'
                  ? m.obsession_stop()
                  : playing === 'ended'
                    ? m.obsession_replay()
                    : m.obsession_play()
              }
              onClick={() => {
                if (playing === 'playing') setPlaying('idle')
                else {
                  playStart.current = performance.now()
                  setPlaying('playing')
                }
              }}
              className="size-11 shrink-0 rounded-full text-lime-foreground before:bg-lime before:ring-lime hover:before:bg-lime/90 hover:before:ring-lime/90 active:before:bg-lime/80 focus-visible:outline-lime pointer-coarse:size-11"
            >
              {playing === 'playing' ? (
                <Square aria-hidden="true" className="size-4 fill-current" />
              ) : (
                <Play aria-hidden="true" className="size-5 fill-current" />
              )}
            </Button>
            <RangeSlider
              label={m.obsession_slider_label()}
              valueText={m.obsession_slider_value({ level, percent })}
              min={0}
              max={100}
              step={1}
              value={target}
              className="min-w-0 flex-1 accent-lime"
              onChange={(event) => {
                setTarget(Number(event.target.value))
                if (playing !== 'idle') setPlaying('idle')
              }}
            />
            <span
              aria-hidden="true"
              className="w-12 shrink-0 text-right font-semibold text-body tabular-nums"
            >
              {percent}%
            </span>
          </>
        )}
      </Stage>

      <div className="grid content-start gap-2 md:gap-4 md:rounded-xl md:border md:bg-card md:p-6">
        {busy ? (
          <ExportProgress job={job} onCancel={() => abortRef.current?.abort()} />
        ) : job.status === 'done' ? (
          <Done
            result={job.result}
            saved={job.saved}
            onSaved={() =>
              setJob((current) =>
                current.status === 'done' ? { ...current, saved: true } : current,
              )
            }
            onEdit={editAgain}
          />
        ) : (
          <>
            <div className="grid gap-2">
              <p className={`${sectionLabel} max-md:sr-only`}>{m.obsession_mode_label()}</p>
              <ChoiceGroup
                label={m.obsession_mode_label()}
                value={mode}
                onChange={setMode}
                className="grid-cols-2"
                options={[
                  { value: 'character', label: m.obsession_mode_character() },
                  { value: 'eyes', label: m.obsession_mode_eyes() },
                ]}
              />
            </div>

            {mode === 'character' ? (
              <>
                <div className="grid gap-2">
                  <p className={`${sectionLabel} max-md:sr-only`}>
                    {m.obsession_character_label()}
                  </p>
                  {/* 手机上头像行压到 44–48 高，名字只给读屏 */}
                  <ChoiceGroup
                    label={m.obsession_character_label()}
                    value={character}
                    onChange={setCharacter}
                    variant="tile"
                    className="grid-cols-4"
                    tileClassName="max-md:p-1"
                    labelClassName="max-md:sr-only"
                    options={CHARACTER_IDS.map((id) => ({
                      value: id,
                      label: characterNames[id](),
                      media: (
                        <img
                          src={AVATAR(id)}
                          alt=""
                          width={56}
                          height={56}
                          className="size-9 md:size-14"
                        />
                      ),
                    }))}
                  />
                </div>
                <div className="grid gap-2">
                  <p className={`${sectionLabel} max-md:sr-only`}>{m.obsession_bubble_label()}</p>
                  <ChoiceGroup
                    label={m.obsession_bubble_label()}
                    value={kind}
                    onChange={setKind}
                    className="grid-cols-3"
                    options={[
                      { value: 'text', label: m.obsession_bubble_text() },
                      { value: 'initial', label: m.obsession_bubble_initial() },
                      { value: 'icon', label: m.obsession_bubble_icon() },
                    ]}
                  />
                  {kind === 'text' && (
                    <CountedInput
                      label={m.obsession_bubble_text()}
                      value={text}
                      max={TEXT_MAX}
                      placeholder={m.obsession_bubble_text_placeholder()}
                      hint={tooLong ? m.obsession_bubble_too_long() : undefined}
                      onChange={(value) => setText(cleanText(value))}
                    />
                  )}
                  {kind === 'initial' && (
                    <CountedInput
                      label={m.obsession_bubble_initial()}
                      value={letter}
                      max={1}
                      letter
                      placeholder={m.obsession_bubble_initial_placeholder()}
                      onChange={(value) => setLetter(cleanLetter(value))}
                    />
                  )}
                  {kind === 'icon' && (
                    <ChoiceGroup
                      label={m.obsession_bubble_icon_label()}
                      value={icon}
                      onChange={setIcon}
                      variant="tile"
                      showLabel={false}
                      tileClassName="max-md:p-1"
                      className="grid-cols-4"
                      options={ICON_IDS.map((id) => ({
                        value: id,
                        label: iconNames[id](),
                        media: (
                          <img src={ICON(id)} alt="" width={36} height={36} className="size-9" />
                        ),
                      }))}
                    />
                  )}
                </div>
              </>
            ) : (
              <div className="grid gap-2">
                <Label htmlFor="obsession-letter" className={`${sectionLabel} max-md:sr-only`}>
                  {m.obsession_eyes_letter_label()}
                </Label>
                <CountedInput
                  id="obsession-letter"
                  value={letter}
                  max={1}
                  letter
                  placeholder={m.obsession_bubble_initial_placeholder()}
                  onChange={(value) => setLetter(cleanLetter(value))}
                />
              </div>
            )}

            <SaveButtons
              job={job}
              support={support}
              empty={empty}
              emptyHint={
                mode === 'eyes'
                  ? m.obsession_letter_empty()
                  : tooLong && kind === 'text'
                    ? null
                    : m.obsession_bubble_empty()
              }
              onVideo={saveVideo}
              onGif={saveGif}
              notes={[
                ...(mode === 'eyes' ? [m.obsession_bubble_initial_hint()] : []),
                m.obsession_target_hint(),
                `${m.obsession_bpm_value({ bpm: bpmAt(target) })} · ${m.obsession_bpm_note()}`,
              ]}
            />
          </>
        )}
      </div>
    </div>
  )
}

/** 黑色舞台：9:16 画面居中，底部一条控制栏；导出完成后画面换成成片预览 */
function Stage({
  ready,
  result,
  canvasRef,
  canvasLabel,
  children,
}: {
  ready: boolean
  result: Result | null
  canvasRef: React.RefObject<HTMLCanvasElement | null>
  canvasLabel: string
  children: ReactNode
}) {
  const media = useRef<HTMLVideoElement>(null)
  const [gifKey, setGifKey] = useState(0)
  return (
    <div className="grid gap-1 rounded-xl bg-stage p-2 pb-1 text-stage-foreground md:gap-3 md:p-4">
      <div className="relative mx-auto aspect-9/16 h-68 overflow-hidden rounded-sm md:h-96 lg:h-132">
        {/* 服务端首帧海报：挂载后画布画出第一帧即隐藏 */}
        {!ready && (
          <img
            src={OBSESSION_POSTER}
            alt={m.obsession_poster_alt()}
            width={EXPORT_WIDTH}
            height={EXPORT_HEIGHT}
            fetchPriority="high"
            className="absolute inset-0 size-full"
          />
        )}
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={canvasLabel}
          className="absolute inset-0 size-full"
        />
        {result &&
          (result.kind === 'video' ? (
            <video
              ref={media}
              src={result.url}
              muted
              playsInline
              autoPlay
              className="absolute inset-0 size-full bg-stage"
            />
          ) : (
            <img
              key={gifKey}
              src={result.url}
              alt=""
              className="absolute inset-0 size-full bg-stage"
            />
          ))}
      </div>
      <div className="flex min-h-11 items-center gap-3">
        {result ? (
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              if (result.kind === 'gif') setGifKey((value) => value + 1)
              else if (media.current) {
                media.current.currentTime = 0
                void media.current.play()
              }
            }}
            className="h-11 rounded-full px-2 font-semibold text-stage-foreground hover:bg-stage-foreground/10 hover:text-stage-foreground focus-visible:outline-lime"
          >
            <Play aria-hidden="true" className="size-5 fill-current" />
            {m.obsession_replay()}
          </Button>
        ) : (
          children
        )}
      </div>
    </div>
  )
}

function CountedInput({
  id,
  label,
  value,
  max,
  letter = false,
  placeholder,
  hint,
  onChange,
}: {
  id?: string
  label?: string
  value: string
  max: number
  letter?: boolean
  placeholder: string
  hint?: string | undefined
  onChange: (value: string) => void
}) {
  const hintId = id ? `${id}-hint` : `obsession-hint-${letter ? 'letter' : 'text'}`
  return (
    <div className="grid gap-1">
      <div className="relative">
        <Input
          id={id}
          aria-label={label}
          aria-describedby={hint ? hintId : undefined}
          autoComplete="off"
          autoCapitalize={letter ? 'characters' : 'sentences'}
          spellCheck={false}
          className="h-11 pr-16 md:h-12"
          placeholder={placeholder}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-caption text-muted-foreground tabular-nums"
        >
          {m.obsession_text_count({ count: graphemeCount(value), max })}
        </span>
      </div>
      {hint && (
        <p id={hintId} className="text-caption text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  )
}

function SaveButtons({
  job,
  support,
  empty,
  emptyHint,
  onVideo,
  onGif,
  notes,
}: {
  job: Job
  support: { video: boolean; gif: boolean }
  empty: boolean
  emptyHint: string | null
  onVideo: () => void
  onGif: () => void
  /** 模式相关的说明（字母提示、结尾档位、模拟心率），放在保存按钮下，不挤占手机首屏 */
  notes: readonly string[]
}) {
  const error = job.status === 'error' ? job : null
  return (
    <section
      aria-labelledby="obsession-export-title"
      className="mt-1 grid gap-3 md:mt-0 md:border-t md:pt-4"
    >
      <h2 id="obsession-export-title" className="sr-only">
        {m.obsession_export_heading()}
      </h2>
      <div role="status" aria-live="polite" className="grid gap-1 empty:hidden">
        {error && (
          <>
            <p className="flex items-center gap-2 font-display text-heading-lg uppercase">
              <CircleAlert aria-hidden="true" className="size-6 shrink-0 text-destructive" />
              {error.message}
            </p>
            {error.hint && <p className="text-body text-muted-foreground">{error.hint}</p>}
          </>
        )}
        {job.status === 'idle' && job.notice && <p className="text-body">{job.notice}</p>}
        {empty && emptyHint && <p className="text-body text-muted-foreground">{emptyHint}</p>}
      </div>
      <div className="grid grid-cols-2 gap-3">
        {support.video && (
          <BrandButton
            type="button"
            disabled={empty}
            onClick={onVideo}
            className="h-12 w-full px-4"
          >
            <Download aria-hidden="true" />
            {m.obsession_export_video()}
          </BrandButton>
        )}
        {support.gif && (
          <BrandButton
            type="button"
            // 不能录视频时 GIF 是唯一的保存方式，用主按钮样式
            variant={support.video ? 'outline' : 'default'}
            disabled={empty}
            onClick={onGif}
            className={support.video ? 'h-12 w-full px-4' : 'col-span-2 h-12 w-full px-4'}
          >
            {m.obsession_export_gif()}
          </BrandButton>
        )}
      </div>
      {!support.video && (
        <p className="text-body">
          {m.obsession_export_unsupported_video()}
          {support.gif && ` ${m.obsession_export_unsupported_video_gif_hint()}`}
        </p>
      )}
      {!support.gif && <p className="text-body">{m.obsession_export_unsupported_gif()}</p>}
      <div className="grid gap-1 text-center text-caption text-muted-foreground">
        {notes.map((note) => (
          <p key={note}>{note}</p>
        ))}
        <p>{m.obsession_export_note()}</p>
        <p>{m.obsession_watermark_note()}</p>
        {support.video && <p>{m.obsession_format_note()}</p>}
      </div>
    </section>
  )
}

/** 导出状态替换编辑区后，把状态区滚进视口（上方留 16 像素），手机上不让标题贴着屏幕顶 */
function useInView() {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.scrollIntoView({ block: 'nearest' })
  }, [])
  return ref
}

function ExportProgress({ job, onCancel }: { job: Job; onCancel: () => void }) {
  const ref = useInView()
  if (job.status !== 'recording' && job.status !== 'encoding') return null
  const heading =
    job.status === 'recording'
      ? m.obsession_export_recording({ percent: job.percent })
      : m.obsession_export_gif_progress({ percent: job.percent })
  return (
    <div ref={ref} className="grid scroll-mt-4 gap-4" role="status" aria-live="polite">
      <div className="grid gap-1">
        <p className="font-display text-poster-sm uppercase">{heading}</p>
        {job.status === 'recording' && (
          <p className="text-body text-muted-foreground">{m.obsession_export_recording_hint()}</p>
        )}
      </div>
      <ProgressBar value={job.percent} label={heading} />
      <Button type="button" variant="outline" size="lg" className="w-full" onClick={onCancel}>
        {m.obsession_export_cancel()}
      </Button>
    </div>
  )
}

function Done({
  result,
  saved,
  onSaved,
  onEdit,
}: {
  result: Result
  saved: boolean
  onSaved: () => void
  onEdit: () => void
}) {
  const ref = useInView()
  const [canShare, setCanShare] = useState(false)
  useEffect(() => {
    setCanShare(
      typeof navigator.canShare === 'function' && navigator.canShare({ files: [result.file] }),
    )
  }, [result])
  const share = async () => {
    try {
      await navigator.share({ files: [result.file] })
      onSaved()
    } catch {
      // 访客关掉分享菜单：结果仍在页面上，可再次保存
    }
  }
  return (
    <div ref={ref} className="grid scroll-mt-4 gap-4" role="status" aria-live="polite">
      <div className="grid gap-1">
        <p className="font-display text-poster-sm uppercase">
          {m.obsession_export_done({ format: result.format })}
        </p>
        <p className="text-body text-muted-foreground">
          {result.small
            ? m.obsession_export_gif_small_ready({ width: result.width, height: result.height })
            : m.obsession_export_format({
                format: result.format,
                width: result.width,
                height: result.height,
              })}
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <BrandButton asChild className={canShare ? 'w-full px-4' : 'col-span-2 w-full px-4'}>
          <a href={result.url} download={result.file.name} onClick={onSaved}>
            <Download aria-hidden="true" />
            {saved ? m.obsession_export_save_again() : m.obsession_export_download()}
          </a>
        </BrandButton>
        {canShare && (
          <BrandButton type="button" variant="outline" onClick={share} className="w-full px-4">
            <Share2 aria-hidden="true" />
            {m.obsession_export_share()}
          </BrandButton>
        )}
      </div>
      <Button
        type="button"
        variant="ghost"
        leadingIcon={ArrowLeft}
        onClick={onEdit}
        className="justify-self-center"
      >
        {m.obsession_export_edit_again()}
      </Button>
      {canShare && (
        <p className="text-caption text-muted-foreground">{m.obsession_export_mobile_hint()}</p>
      )}
      {saved && memeGenerationOpen() && (
        <div className="grid gap-2 border-t pt-4 text-body">
          <Link
            to="/create"
            preload={false}
            className="font-semibold text-primary-text underline-offset-4 hover:underline"
          >
            {m.obsession_upsell_link()}
          </Link>
          <p className="text-muted-foreground">{m.obsession_upsell_body()}</p>
          {templateConfig.billing.enabled && (
            <Link
              to="/pricing"
              preload={false}
              className="font-semibold text-primary-text underline-offset-4 hover:underline"
            >
              {m.obsession_upsell_pricing()}
            </Link>
          )}
        </div>
      )}
    </div>
  )
}
