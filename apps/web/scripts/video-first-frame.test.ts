import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const root = fileURLToPath(new URL('../../../', import.meta.url))

function sources(dir: string): string[] {
  return readdirSync(dir, { recursive: true })
    .map(String)
    .filter((file) => file.endsWith('.tsx') && !/\.test\.tsx$|(?:^|\/)node_modules\//.test(file))
    .map((file) => join(dir, file))
}

// Safari 在点播放前不画没有封面的视频（packages/ui/src/lib/video.ts）
it('视频标签都有封面、起始片段或自动播放，点播放前不是一块底色', () => {
  const plugins = readdirSync(join(root, 'plugins')).map((id) => join(root, 'plugins', id, 'src'))
  const files = [join(root, 'apps/web/src'), ...plugins].flatMap(sources)
  const tags = files.flatMap((file) =>
    [...readFileSync(file, 'utf8').matchAll(/<video\s[\s\S]*?\/>/g)].map(([tag]) => ({
      file: relative(root, file),
      tag,
    })),
  )
  expect(tags.length).toBeGreaterThan(0)
  const missing = tags.filter(
    ({ tag }) =>
      !/\bposter=|firstFrameSrc\(|src=\{videoSrc\}|videoPreviewSrc\(|\bautoPlay\b/.test(tag),
  )
  expect(
    missing.map(({ file }) => file),
    '没有封面图时用 @memewhirl/ui 的 firstFrameSrc(地址) 作为 src',
  ).toEqual([])
})
