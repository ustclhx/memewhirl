import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import appConfig from '../vite.config.ts'

const offlineNetwork: Plugin = {
  name: 'smoke-offline-network',
  enforce: 'pre',
  resolveId(source) {
    if (source === 'virtual:e2e-smoke-network')
      return fileURLToPath(new URL('./smoke-network.ts', import.meta.url))
  },
  transform(code, id) {
    if (this.environment.name === 'ssr' && id.endsWith('/packages/auth/src/protection.ts'))
      return { code: `import 'virtual:e2e-smoke-network'\n${code}`, map: null }
  },
}

export default defineConfig(async (env) => {
  if (env.command !== 'serve' || process.env.STAGING_URL || process.env.CLOUDFLARE_ENV)
    throw new Error('Smoke fixtures only support local vite dev')
  const config = typeof appConfig === 'function' ? await appConfig(env) : await appConfig
  return { ...config, plugins: [offlineNetwork, ...(config.plugins ?? [])] }
})
