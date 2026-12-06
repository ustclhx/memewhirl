import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'
import { memeForPath } from '../src/features/memes/seo.ts'
import { assertSeoPages } from '../src/features/seo/linking.ts'
import { ogImagePath, SITE_OG_IMAGE } from '../src/features/seo/metadata.ts'
import { publicPages } from '../src/features/seo/pages.ts'
import { defaultShareCardLayout } from '../src/features/share-cards/layout.tsx'
import { defaultShareCardSite, resolveShareCardSite } from '../src/features/share-cards/site.ts'
import { resolveShareCardTheme } from '../src/features/share-cards/theme.ts'
import { createNodeShareCardRenderer } from '../src/node/share-card-renderer.ts'
import { templateConfig } from '../src/server/template-config.ts'
import { renderMemeOgImage } from './meme-og-card.tsx'

const root = new URL('..', import.meta.url)
// 与运行时分享卡片共用字体目录与渲染核心；构建期逐页串行渲染，不触及并发上限。
const renderer = createNodeShareCardRenderer(
  fileURLToPath(new URL('../public/fonts/share-card', import.meta.url)),
)

function pages() {
  // content-collections 输出是 JSON 数组的默认导出；每次读取避免 dev 热更新沿用 ESM 缓存。
  const read = <T>(name: string): T =>
    JSON.parse(
      readFileSync(new URL(`.content-collections/generated/${name}.js`, root), 'utf8')
        .replace(/^\s*export default\s*/, '')
        .trim()
        .replace(/;$/, ''),
    ) as T
  type Content = Parameters<typeof publicPages>[0]
  return publicPages({
    posts: read<Content['posts']>('allPosts'),
    legal: read<Content['legal']>('allLegalPages'),
    docs: read<Content['docs']>('allDocs'),
    guides: read<NonNullable<Content['guides']>>('allGuides'),
  })
}

/**
 * 设计稿 `default` 变体（浅色主题 token），取代原先写死的深蓝渐变。站点按 app.url 的域名与页面的
 * locale / pathname 解析（构建期没有请求 host；静态图按路径输出，各站点共用同一路径的图片）。
 */
export function renderOgImage(
  title: string,
  page: { locale?: string; path?: string } = {},
): Promise<Uint8Array> {
  const { site, themeOverride } = resolveShareCardSite({
    host: defaultShareCardSite().host,
    locale: page.locale,
    pathname: page.path,
  })
  return renderer.render(
    defaultShareCardLayout(title, resolveShareCardTheme('light', themeOverride), site),
  )
}

const publicDir = fileURLToPath(new URL('../public', import.meta.url))

/**
 * 本项目的分享图：梗页按设计师模板生成专属图（meme-og-card.tsx），其余页面共用 public/og.png，不单独渲染。
 * 返回 null 表示该页不需要构建期图片。
 */
function renderPageImage(page: { path: string; locale: string; title: string }) {
  if (ogImagePath(page) === SITE_OG_IMAGE) return null
  const meme = memeForPath(page.path)
  return meme
    ? renderMemeOgImage(meme.og, { publicDir, siteName: templateConfig.app.name })
    : renderOgImage(page.title, page)
}

/** WASM 与完整字体只在 Node 构建阶段使用，PNG 作为客户端静态资源输出。 */
export function ogImages(): Plugin {
  return {
    name: 'saas:og-images',
    enforce: 'pre',
    applyToEnvironment: (environment) => environment.name === 'client',
    async generateBundle() {
      const list = pages()
      // 页面层级与主词的静态校验（openspec seo-internal-linking 1.5）：两种构建目标都经过这里，失败时中止构建
      try {
        assertSeoPages(list, (message) => this.warn(message))
      } catch (error) {
        this.error(error instanceof Error ? error.message : String(error))
      }
      for (const page of list) {
        const image = renderPageImage(page)
        if (!image) continue
        this.emitFile({
          type: 'asset',
          fileName: decodeURIComponent(ogImagePath(page).slice(1)),
          source: await image,
        })
      }
      this.emitFile({
        type: 'asset',
        fileName: '_headers',
        source:
          '/og/*\n  Cache-Control: public, max-age=86400\n  X-Robots-Tag: noindex\n  X-Content-Type-Options: nosniff\n' +
          // 分享卡片字体：文件名不变但内容稳定，长期缓存；不被索引
          '/fonts/share-card/*\n  Cache-Control: public, max-age=31536000, immutable\n  X-Robots-Tag: noindex\n  X-Content-Type-Options: nosniff\n',
      })
    },
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        const path = new URL(request.url ?? '/', 'http://localhost').pathname
        if (!path.startsWith('/og/')) return next()
        try {
          const page = pages().find((page) => ogImagePath(page) === path)
          const image = page && renderPageImage(page)
          if (!image) {
            response.statusCode = 404
            response.end('Not Found')
            return
          }
          response.setHeader('Content-Type', 'image/png')
          response.end(await image)
        } catch (error) {
          next(error)
        }
      })
    },
  }
}
