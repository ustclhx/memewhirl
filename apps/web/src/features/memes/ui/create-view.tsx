import { Alert, AlertDescription, AlertTitle, Button, Checkbox, cn, Label } from '@memewhirl/ui'
import { BrandButton, Upload } from '@memewhirl/ui/project'
import { Link } from '@tanstack/react-router'
import { type ReactNode, useId, useRef } from 'react'
import { m } from '../../../paraglide/messages.js'
import { memePickerClass } from '../layout.ts'
import type { GenerateAction } from '../stage.ts'
import type { MemePublic } from '../types.ts'
import { MEME_UPLOAD_TYPES, type UploadBlockReason } from '../upload.ts'

/** 上传区的状态：空、上传与审核中、已通过、被拦截、其他失败 */
export type UploadState =
  | { readonly kind: 'empty' }
  | { readonly kind: 'selected'; readonly file: File; readonly previewUrl: string }
  | { readonly kind: 'uploading'; readonly name: string }
  | {
      readonly kind: 'ready'
      readonly name: string
      readonly fileId: string
      readonly previewUrl: string
    }
  | { readonly kind: 'blocked'; readonly reason: UploadBlockReason }
  | { readonly kind: 'error'; readonly code: string }

const blockMessage: Record<UploadBlockReason, () => string> = {
  public_figure: m.memes_block_public_figure,
  intimate: m.memes_block_intimate,
  adult: m.memes_block_adult,
  minor: m.memes_block_minor,
  unsure: m.memes_block_unsure,
  unavailable: m.memes_block_unavailable,
}

function uploadErrorMessage(code: string): string {
  if (code === 'UNSUPPORTED_TYPE' || code === 'UNSUPPORTED_MEDIA_TYPE') return m.memes_upload_type()
  if (code === 'MODERATION_COOLDOWN') return m.memes_cooldown()
  if (code === 'GENERATION_CLOSED') return m.memes_error_closed()
  return m.memes_upload_failed()
}

const textLink = 'underline underline-offset-4 hover:text-foreground'
export interface CreateFormProps {
  readonly memes: readonly MemePublic[]
  readonly meme: MemePublic
  readonly onSelectMeme: (id: string) => void
  readonly upload: UploadState
  readonly onPreviewError?: (() => void) | undefined
  readonly onFile: (file: File) => void
  /** 未登录时上传区改为去登录，登录后回到这个地址 */
  readonly signInHref: string | null
  readonly rights: boolean
  readonly onRights: (checked: boolean) => void
  readonly action: GenerateAction | null
  readonly submitting: boolean
  readonly onGenerate: () => void
  /** 提交失败的说明（含购买入口等），显示在主按钮下 */
  readonly error: ReactNode
  /** 真实生成暂未开放（generationClosedNotice）：表单顶部写明，上传区、使用权确认与主按钮不可用 */
  readonly closed?: { readonly title: string; readonly next: string | null } | null
}

/** 生成页左侧的表单卡片（视觉规格第 6 节）：图片、梗、使用权确认、条款提示与主按钮 */
export function CreateForm(props: CreateFormProps) {
  const { meme, upload, closed } = props
  const ids = useId()
  const input = useRef<HTMLInputElement>(null)
  const pickFile = () => input.current?.click()
  const uploadLabel = (
    <>
      <Upload aria-hidden="true" className="size-4" />
      {m.memes_upload_cta()}
    </>
  )
  const describedBy = `${ids}-picture ${ids}-upload-hint`
  return (
    <form
      aria-label={m.memes_form_label()}
      className="grid w-full shrink-0 content-start gap-6 rounded-lg border bg-card p-4 md:p-6 lg:w-110"
      onSubmit={(event) => {
        event.preventDefault()
        props.onGenerate()
      }}
    >
      {closed && (
        <Alert data-testid="generation-closed">
          {/* 窄屏允许换行，不截成省略号 */}
          <AlertTitle className="line-clamp-none font-bold">{closed.title}</AlertTitle>
          {closed.next && <AlertDescription>{closed.next}</AlertDescription>}
        </Alert>
      )}
      <div className="grid gap-2">
        <p id={`${ids}-picture`} className="font-bold text-body">
          {m.memes_picture()}
        </p>
        <input
          ref={input}
          type="file"
          accept={MEME_UPLOAD_TYPES.join(',')}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0]
            event.currentTarget.value = ''
            if (file) props.onFile(file)
          }}
        />
        {upload.kind === 'ready' || upload.kind === 'selected' ? (
          <div className="flex items-center gap-3 rounded-lg bg-muted p-2">
            <img
              src={upload.previewUrl}
              onError={props.onPreviewError}
              alt={m.memes_upload_preview()}
              className="size-14 shrink-0 rounded-md object-cover"
            />
            <div className="grid min-w-0 flex-1">
              <span className="truncate text-body">
                {upload.kind === 'selected' ? upload.file.name : upload.name}
              </span>
              <span className="text-caption text-muted-foreground">
                {upload.kind === 'selected' ? m.memes_upload_selected() : m.memes_upload_deleted()}
              </span>
            </div>
            <Button
              type="button"
              variant="outline"
              className="rounded-full font-bold"
              disabled={props.submitting || Boolean(closed)}
              onClick={pickFile}
            >
              {m.memes_upload_replace()}
            </Button>
          </div>
        ) : (
          <div className="flex min-h-32 flex-col items-center justify-center gap-2 rounded-lg border-2 border-control-border border-dashed p-4 text-center">
            {upload.kind === 'uploading' ? (
              <span role="status" className="text-body text-muted-foreground">
                {m.memes_uploading()}
              </span>
            ) : (
              <>
                {props.signInHref && !closed ? (
                  <Button variant="outline" asChild>
                    <Link
                      to="/login"
                      search={{ redirect: props.signInHref }}
                      aria-describedby={describedBy}
                    >
                      {uploadLabel}
                    </Link>
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    aria-describedby={describedBy}
                    disabled={props.submitting || Boolean(closed)}
                    onClick={pickFile}
                  >
                    {uploadLabel}
                  </Button>
                )}
                <span id={`${ids}-upload-hint`} className="text-caption text-muted-foreground">
                  {m.memes_upload_hint()}
                </span>
              </>
            )}
          </div>
        )}
        {upload.kind === 'blocked' && (
          <p role="alert" className="text-body text-destructive" data-testid="upload-blocked">
            {blockMessage[upload.reason]()}
            {/* 审核服务暂时不可用不是图片的问题：只请用户稍后再试，不引导换图或申诉 */}
            {upload.reason !== 'unavailable' && (
              <>
                {' '}
                {m.memes_block_next()}{' '}
                <Link to="/report" className="underline underline-offset-4">
                  {m.memes_block_appeal()}
                </Link>
                .
              </>
            )}
          </p>
        )}
        {upload.kind === 'error' && (
          <p role="alert" className="text-body text-destructive">
            {uploadErrorMessage(upload.code)}
          </p>
        )}
      </div>

      <Label htmlFor={`${ids}-rights`} className="min-h-11 font-normal text-body leading-normal">
        <Checkbox
          id={`${ids}-rights`}
          className="data-[state=checked]:border-foreground data-[state=checked]:bg-foreground enabled:hover:data-[state=checked]:border-foreground disabled:opacity-100 data-[state=checked]:[&>svg]:text-background data-[state=unchecked]:[&>svg]:hidden"
          disabled={
            (upload.kind !== 'selected' && upload.kind !== 'ready') ||
            props.submitting ||
            Boolean(closed)
          }
          checked={props.rights}
          onCheckedChange={(checked) => props.onRights(checked)}
        />
        {meme.photo === 'self' ? m.memes_rights_self() : m.memes_rights()}
      </Label>

      <p className="text-caption text-muted-foreground">
        {m.memes_terms_note()}{' '}
        <Link to="/legal/$slug" params={{ slug: 'terms' }} className={textLink}>
          {m.memes_terms_link()}
        </Link>
        {' · '}
        <Link to="/legal/$slug" params={{ slug: 'privacy' }} className={textLink}>
          {m.memes_privacy_link()}
        </Link>
        {' · '}
        <Link to="/report" className={textLink}>
          {m.memes_report_link()}
        </Link>
      </p>

      <fieldset className="grid gap-2">
        <legend className="mb-2 font-bold text-body">{m.memes_meme()}</legend>
        <div className={cn('grid gap-2', memePickerClass(props.memes.length))}>
          {props.memes.map((item) => (
            <label key={item.id} className="relative">
              <input
                type="radio"
                name={`${ids}-meme`}
                value={item.id}
                checked={item.id === meme.id}
                onChange={() => props.onSelectMeme(item.id)}
                className="peer sr-only"
              />
              <span className="flex h-11 cursor-pointer items-center justify-center rounded-full border border-control-border px-3 font-bold text-body transition-colors hover:bg-hover peer-checked:border-foreground peer-checked:bg-foreground peer-checked:text-background peer-focus-visible:outline-2 peer-focus-visible:outline-(--focus-ring) peer-focus-visible:outline-offset-2">
                {item.name}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-2">
        <GenerateButton
          action={closed ? null : props.action}
          submitting={props.submitting}
          credits={meme.credits}
          signInHref={props.signInHref}
        />
        {props.error && (
          <p role="alert" className="text-body text-destructive" data-testid="generate-error">
            {props.error}
          </p>
        )}
      </div>
    </form>
  )
}

function GenerateButton({
  action,
  submitting,
  credits,
  signInHref,
}: {
  action: GenerateAction | null
  submitting: boolean
  credits: number
  signInHref: string | null
}) {
  const wide = 'w-full'
  if (action?.kind === 'sign-in' && signInHref)
    return (
      <BrandButton asChild className={wide}>
        <Link to="/login" search={{ redirect: signInHref }}>
          {m.memes_sign_in()}
        </Link>
      </BrandButton>
    )
  if (action?.kind === 'get-credits')
    return (
      <BrandButton asChild className={cn(wide, 'transition-none before:transition-none')}>
        <Link to="/pricing">{m.memes_get_credits()}</Link>
      </BrandButton>
    )
  return (
    <BrandButton
      type="submit"
      className={wide}
      // 账户还在读取时先不可点，避免未登录访客先看到「Generate」再变成登录按钮时误点
      disabled={action?.kind !== 'generate' || action.disabled || submitting}
      loading={submitting}
    >
      {m.memes_generate({ count: credits })}
    </BrandButton>
  )
}
