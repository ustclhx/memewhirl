import { memeDisplayName } from '@memewhirl/plugin-media/client'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Button,
  cn,
  DropdownContent,
  DropdownMenu,
  DropdownTrigger,
  MenuItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from '@memewhirl/ui'
import { Ellipsis, ImageIcon } from '@memewhirl/ui/icons'
import { Link } from '@tanstack/react-router'
import { TopbarPageTitle } from '@web/features/app-shell/bar.tsx'
import { FormAlert, StatusAlert } from '@web/features/auth/auth-layout.tsx'
import { AiBadge } from '@web/features/memes/ui/media.tsx'
import { m } from '@web/paraglide/messages.js'
import { useState } from 'react'
import type { StudioKind } from '../../kinds.ts'
import {
  deleteStudioWorkFn,
  getStudioWorks,
  type StudioWorkItem,
  type StudioWorksPage,
  unpublishStudioWorkFn,
} from '../works.functions.ts'
import { type PublishTarget, PublishWorkDialog } from './publish-dialog.tsx'
import { formatDuration, formatWorkTime, studioWorkBadge, studioWorkState } from './work-state.ts'

export interface StudioWorksFilters {
  kind?: StudioKind | undefined
  visibility?: 'public' | 'private' | undefined
}

type Visibility = NonNullable<StudioWorksFilters['visibility']>

/**
 * 我的作品（设计稿 media-studio/Works.dc.html、WorksMobile.dc.html）：网格、类型 / 公开状态筛选、状态徽标、
 * 发布 / 取消发布 / 删除。只读成员只看不写；按钮禁用只是提示，服务端同样拒绝。
 */
export function StudioWorksView({
  page,
  filters,
  onFiltersChange,
}: {
  page: StudioWorksPage
  filters: StudioWorksFilters
  onFiltersChange: (filters: StudioWorksFilters) => void
}) {
  const slug = page.workspaceSlug
  const [works, setWorks] = useState(page.works)
  const [nextCursor, setNextCursor] = useState(page.nextCursor)
  const [quota, setQuota] = useState(page.quota)
  const [publishTarget, setPublishTarget] = useState<PublishTarget | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<StudioWorkItem | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [notice, setNotice] = useState<{ kind: 'status' | 'error'; text: string } | null>(null)

  function update(fileId: string, change: (work: StudioWorkItem) => StudioWorkItem | null) {
    setWorks((current) =>
      current.flatMap((work) => {
        if (work.fileId !== fileId) return [work]
        const next = change(work)
        return next ? [next] : []
      }),
    )
  }

  async function loadMore() {
    if (!nextCursor || loadingMore) return
    setLoadingMore(true)
    try {
      const more = await getStudioWorks({
        data: {
          slug,
          cursor: nextCursor,
          ...(filters.kind && { kind: filters.kind }),
          ...(filters.visibility && { visibility: filters.visibility }),
        },
      })
      setWorks((current) => [...current, ...more.works])
      setNextCursor(more.nextCursor)
      setQuota(more.quota)
    } catch {
      setNotice({ kind: 'error', text: m.studio_load_error() })
    } finally {
      setLoadingMore(false)
    }
  }

  async function unpublish(item: StudioWorkItem) {
    if (busy) return
    setBusy(item.fileId)
    setNotice(null)
    try {
      const result = await unpublishStudioWorkFn({ data: { slug, fileId: item.fileId } })
      if (!result.ok) {
        setNotice({ kind: 'error', text: m.studio_action_error() })
        return
      }
      update(item.fileId, (work) =>
        'memeId' in work
          ? work
          : filters.visibility === 'public'
            ? null
            : {
                ...work,
                // 公开地址随取消发布失效，预览改回空间文件接口
                url: work.downloadUrl,
                work: work.work && { ...work.work, visibility: 'private' },
              },
      )
      setNotice({ kind: 'status', text: m.studio_unpublished() })
    } catch {
      setNotice({ kind: 'error', text: m.studio_action_error() })
    } finally {
      setBusy(null)
    }
  }

  async function remove(item: StudioWorkItem) {
    setBusy(item.fileId)
    setNotice(null)
    try {
      const result = await deleteStudioWorkFn({ data: { slug, fileId: item.fileId } })
      if (!result.ok) {
        setNotice({ kind: 'error', text: m.studio_action_error() })
        return
      }
      update(item.fileId, () => null)
      setNotice({ kind: 'status', text: m.studio_deleted() })
    } catch {
      setNotice({ kind: 'error', text: m.studio_action_error() })
    } finally {
      setBusy(null)
      setDeleteTarget(null)
    }
  }

  const kindOptions: { value: StudioKind | undefined; label: string }[] = [
    { value: undefined, label: m.studio_filter_all() },
    ...page.kinds.map((kind) => ({
      value: kind,
      label: kind === 'image' ? m.studio_mode_image() : m.studio_mode_video(),
    })),
  ]
  const visibilityOptions: { value: Visibility | undefined; label: string }[] = [
    { value: undefined, label: m.studio_filter_all() },
    { value: 'private', label: m.studio_filter_private() },
    { value: 'public', label: m.studio_filter_public() },
  ]
  const visibilityLabel =
    visibilityOptions.find((option) => option.value === filters.visibility)?.label ??
    m.studio_filter_all()
  const filtered = filters.kind !== undefined || filters.visibility !== undefined

  return (
    <div className="grid gap-6">
      {/* 顶部布局的页面 h1 用导航文案，放在筛选之上；侧边栏布局由顶部条显示标题（设计规范 §3.2、§6） */}
      <TopbarPageTitle>{m.studio_my_works()}</TopbarPageTitle>
      {page.canWrite ? null : (
        <p role="note" className="rounded-lg bg-secondary px-3 py-2 text-muted-foreground">
          {m.studio_works_readonly()}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2 md:gap-3">
        {page.kinds.length > 1 ? (
          <FilterGroup
            label={m.studio_filter_kind()}
            options={kindOptions}
            value={filters.kind}
            onChange={(kind) => onFiltersChange({ ...filters, kind })}
          />
        ) : null}
        {page.galleryEnabled && (
          <>
            <FilterGroup
              className="max-md:hidden"
              label={m.studio_filter_visibility()}
              options={visibilityOptions}
              value={filters.visibility}
              onChange={(visibility) => onFiltersChange({ ...filters, visibility })}
            />
            <div className="ml-auto md:hidden">
              <Select
                value={filters.visibility ?? 'all'}
                onValueChange={(value) =>
                  onFiltersChange({
                    ...filters,
                    visibility: value === 'all' ? undefined : (value as Visibility),
                  })
                }
              >
                <SelectTrigger
                  aria-label={m.studio_filter_visibility()}
                  placeholder={m.studio_filter_visibility()}
                  valueLabel={m.studio_filter_status_value({ value: visibilityLabel })}
                />
                <SelectContent>
                  {visibilityOptions.map((option, index) => (
                    <SelectItem key={option.label} index={index} value={option.value ?? 'all'}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </>
        )}
        {page.galleryEnabled && page.canWrite && quota ? (
          <span
            className="ml-auto text-caption text-muted-foreground max-md:hidden"
            data-testid="studio-works-quota"
          >
            {m.studio_publish_quota({ remaining: quota.remaining, limit: quota.limit })}
          </span>
        ) : null}
      </div>
      {notice ? (
        notice.kind === 'error' ? (
          <FormAlert message={notice.text} />
        ) : (
          <StatusAlert>{notice.text}</StatusAlert>
        )
      ) : null}
      {works.length > 0 ? (
        <ul
          aria-label={m.studio_my_works()}
          className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-3 xl:grid-cols-4"
        >
          {works.map((item) => (
            <li key={item.fileId}>
              <WorkCard
                item={item}
                galleryEnabled={page.galleryEnabled}
                canWrite={page.canWrite}
                busy={busy === item.fileId}
                onPublish={() =>
                  setPublishTarget({
                    fileId: item.fileId,
                    kind: item.kind,
                    url: item.url,
                    prompt: 'prompt' in item ? item.prompt : null,
                    title: item.work?.title ?? null,
                    showPrompt: item.work?.showPrompt ?? null,
                  })
                }
                onUnpublish={() => void unpublish(item)}
                onDelete={() => setDeleteTarget(item)}
              />
            </li>
          ))}
        </ul>
      ) : (
        <div className="grid justify-items-center gap-2 rounded-xl border border-border px-6 py-24 text-center">
          <h2 className="font-semibold text-subtitle">
            {filtered ? m.studio_works_empty_filtered() : m.studio_works_empty_title()}
          </h2>
          <p className="max-w-md text-muted-foreground">
            {filtered ? m.studio_works_empty_filtered_body() : m.studio_works_empty_body()}
          </p>
          {/* 第一版只有梗生成一个入口（design D0），空状态直接带到生成页 */}
          {!filtered && (
            <Button asChild className="mt-4 rounded-full font-semibold">
              <Link to="/create">{m.memes_hero_cta()}</Link>
            </Button>
          )}
        </div>
      )}
      {nextCursor ? (
        <Button
          variant="outline"
          className="justify-self-center"
          loading={loadingMore}
          onClick={() => void loadMore()}
        >
          {m.studio_load_more()}
        </Button>
      ) : null}

      <PublishWorkDialog
        slug={slug}
        target={publishTarget}
        quota={quota}
        onOpenChange={(open) => {
          if (!open) setPublishTarget(null)
        }}
        onPublished={(fileId, published) => {
          setPublishTarget(null)
          setQuota(
            (current) => current && { ...current, remaining: Math.max(0, current.remaining - 1) },
          )
          update(fileId, (work) =>
            'memeId' in work
              ? work
              : filters.visibility === 'private'
                ? null
                : {
                    ...work,
                    work: {
                      id: published.id,
                      slug: published.slug,
                      title: published.title,
                      site: published.site,
                      visibility: published.visibility,
                      moderation: published.moderation,
                      removalReason: null,
                      showPrompt: published.showPrompt,
                      version: published.version,
                    },
                  },
          )
          setNotice({ kind: 'status', text: m.studio_published() })
        }}
      />

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setDeleteTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{m.studio_delete_title()}</AlertDialogTitle>
            <AlertDialogDescription>{m.studio_delete_description()}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy !== null}>{m.studio_cancel()}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={busy !== null}
              onClick={(event) => {
                event.preventDefault()
                if (deleteTarget) void remove(deleteTarget)
              }}
            >
              {m.studio_delete_confirm()}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function FilterGroup<T extends string>({
  label,
  options,
  value,
  onChange,
  className,
}: {
  label: string
  options: { value: T | undefined; label: string }[]
  value: T | undefined
  onChange: (value: T | undefined) => void
  className?: string
}) {
  return (
    // 触屏上间距加到 8：小号按钮扩大的点击区域不盖住相邻选项（设计规范 §4 触控目标）
    <fieldset
      className={cn(
        'inline-flex gap-0.5 rounded-lg bg-secondary p-0.5 pointer-coarse:gap-2',
        className,
      )}
    >
      <legend className="sr-only">{label}</legend>
      {options.map((option) => {
        const selected = option.value === value
        return (
          <Button
            key={option.label}
            type="button"
            size="sm"
            variant="ghost"
            aria-pressed={selected}
            className={cn(
              selected ? 'bg-card text-foreground shadow-surface-2' : 'text-muted-foreground',
            )}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </Button>
        )
      })}
    </fieldset>
  )
}

export function WorkMedia({
  kind,
  url,
  label,
  className,
  showFirstFrame = false,
}: {
  kind: StudioKind
  url: string
  label: string
  className?: string
  showFirstFrame?: boolean
}) {
  if (kind === 'video')
    return (
      // 媒体片段让 iOS Safari 在暂停时也取得开头的画面，且不需要预取整个视频。
      <video
        src={showFirstFrame ? `${url}#t=0.001` : url}
        preload="metadata"
        muted
        playsInline
        loop
        aria-label={label}
        className={cn('size-full bg-secondary object-cover', className)}
        onPointerEnter={(event) => {
          if (event.pointerType === 'mouse') void event.currentTarget.play().catch(() => {})
        }}
        onPointerLeave={(event) => {
          event.currentTarget.pause()
          event.currentTarget.currentTime = 0
        }}
      />
    )
  return (
    <img
      src={url}
      alt={label}
      loading="lazy"
      decoding="async"
      className={cn('size-full bg-secondary object-cover', className)}
    />
  )
}

function WorkCard({
  item,
  canWrite,
  galleryEnabled,
  busy,
  onPublish,
  onUnpublish,
  onDelete,
}: {
  item: StudioWorkItem
  canWrite: boolean
  galleryEnabled: boolean
  busy: boolean
  onPublish: () => void
  onUnpublish: () => void
  onDelete: () => void
}) {
  const state = studioWorkState(item.work)
  const badge = studioWorkBadge(item.work)
  const title =
    'memeId' in item
      ? memeDisplayName(item.memeId)
      : item.work?.title || item.prompt || item.modelDisplayName
  const primary =
    'memeId' in item || state === 'removed' || (!galleryEnabled && state === 'private')
      ? null
      : state === 'private'
        ? { label: m.studio_publish(), action: onPublish }
        : { label: m.studio_unpublish(), action: onUnpublish }
  const download = `${item.downloadUrl}&download=1`
  const isVideo = item.kind === 'video'
  const preview = item.url || (isVideo ? item.downloadUrl : '')
  return (
    <article
      className="flex flex-col overflow-hidden rounded-xl border border-border bg-card"
      aria-label={title}
    >
      <div
        className={cn(
          'relative overflow-hidden bg-secondary',
          isVideo ? 'aspect-3/4' : 'h-37.5 sm:h-45',
        )}
      >
        {preview ? (
          <WorkMedia
            kind={item.kind}
            url={preview}
            label={title}
            {...(isVideo && { className: 'object-top' })}
            showFirstFrame={isVideo}
          />
        ) : (
          <ImageIcon aria-hidden="true" className="m-auto text-muted-foreground" />
        )}
        {/* 每个作品缩略图都带 AI GENERATED 标注（梗生成第一版 spec「公开画廊关闭」） */}
        <div className="absolute inset-x-2 top-2 flex flex-wrap items-start gap-1">
          <AiBadge />
          {(galleryEnabled || state === 'removed') && (
            <Badge
              color={badge.color}
              size="compact"
              className="max-w-full"
              data-testid="studio-work-state"
            >
              <span className="truncate">{badge.label}</span>
            </Badge>
          )}
        </div>
        {isVideo && item.duration !== null ? (
          <Badge size="compact" className="absolute right-2 bottom-2">
            {formatDuration(item.duration)}
          </Badge>
        ) : null}
      </div>
      <div className="grid gap-2 py-1 pr-1 pl-2 md:px-3 md:py-2">
        <div className="flex min-w-0 items-center gap-1">
          <span className="min-w-0 flex-1 truncate max-md:text-caption">{title}</span>
          {/* 手机：可写成员有完整操作；只读成员只有下载 */}
          <WorkMenu
            className="md:hidden"
            label={m.studio_work_actions({ title })}
            primary={canWrite ? primary : null}
            download={download}
            busy={busy}
            onDelete={canWrite ? onDelete : null}
          />
          {canWrite ? (
            <WorkMenu
              className="hidden md:block"
              label={m.studio_more_actions({ title })}
              primary={null}
              download={download}
              busy={busy}
              onDelete={onDelete}
            />
          ) : (
            <Button asChild size="compact" variant="ghost" className="max-md:hidden">
              <a href={download}>{m.studio_download()}</a>
            </Button>
          )}
        </div>
        {'createdAt' in item ? (
          <time
            dateTime={item.createdAt}
            className="truncate text-caption text-muted-foreground max-md:hidden"
            suppressHydrationWarning
          >
            {formatWorkTime(item.createdAt)}
          </time>
        ) : null}
        {canWrite && primary ? (
          <Button
            type="button"
            size="compact"
            variant="outline"
            className="justify-self-start max-md:hidden"
            loading={busy}
            onClick={primary.action}
          >
            {primary.label}
          </Button>
        ) : null}
      </div>
    </article>
  )
}

function WorkMenu({
  label,
  primary,
  download,
  busy,
  onDelete,
  className,
}: {
  label: string
  primary: { label: string; action: () => void } | null
  download: string
  busy: boolean
  /** null 时不提供删除（只读成员） */
  onDelete: (() => void) | null
  className?: string
}) {
  let index = 0
  return (
    <span className={className}>
      <DropdownMenu disabled={busy}>
        <DropdownTrigger
          render={
            <Button type="button" size="icon-sm" variant="ghost" aria-label={label}>
              <Ellipsis aria-hidden="true" />
            </Button>
          }
        />
        <DropdownContent align="end">
          {primary ? (
            <MenuItem index={index++} label={primary.label} onSelect={primary.action} />
          ) : null}
          <MenuItem index={index++} label={m.studio_download()} render={<a href={download} />} />
          {onDelete ? (
            <MenuItem index={index++} label={m.studio_delete()} onSelect={onDelete} />
          ) : null}
        </DropdownContent>
      </DropdownMenu>
    </span>
  )
}
