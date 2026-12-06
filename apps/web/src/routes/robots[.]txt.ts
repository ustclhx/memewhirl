import { createFileRoute } from '@tanstack/react-router'
import { robots } from '../features/seo/crawlers.ts'
import { NOINDEX_ROBOTS_TXT, searchIndexingAllowed } from '../features/seo/indexing.ts'
import webPlugins from '../plugins.gen.ts'
import { getWebRuntime } from '../server/runtime.ts'

const pluginSitemaps = webPlugins.flatMap(({ entry }) => entry.sitemaps ?? [])

export const Route = createFileRoute('/robots.txt')({
  server: {
    handlers: {
      GET: () =>
        new Response(
          searchIndexingAllowed(getWebRuntime().config.SEARCH_INDEXING)
            ? robots(getWebRuntime().config.APP_URL, pluginSitemaps)
            : NOINDEX_ROBOTS_TXT,
          {
            headers: {
              'content-type': 'text/plain; charset=utf-8',
              'cache-control': 'public, max-age=300',
            },
          },
        ),
    },
  },
})
