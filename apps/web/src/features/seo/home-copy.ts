// 首页 SEO 文案（标题、描述）：staticPage('/') 与分享卡片默认分享图副标题共用。
// 独立成小模块，分享卡片版式只依赖这里，不把 metadata.ts 拉进分享卡片的服务端模块图。
export function homePageCopy(locale: string): [title: string, description: string] {
  return locale === 'zh'
    ? ['AI 梗视频生成器', '用一张图片做一段跳舞或拥抱的无声梗视频。']
    : ['AI Meme Generator', 'Turn one picture into a short, silent dance or hug meme video.']
}
