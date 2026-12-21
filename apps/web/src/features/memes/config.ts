import type { HostedMeme, LandingMeme, MemePublic } from './types.ts'

// 梗配置（openspec add-meme-generator-v1）。顺序即首页和生成页的展示顺序。
// 示例与卡片图只用虚构或卡通形象；正式上线前换成项目自己的示例，保留 AI GENERATED 标注。
const peopleFaq = {
  q: 'Can I use a photo of a person?',
  a: 'Use a photo you have the right to use. Everyone shown must be 18 or older and agree to appear in the AI video. Even with permission, we block public figures (including celebrities), anyone who is or looks under 18, sexual content, nudity and intimate images. If we can’t tell, we block the picture. You can appeal at /report.',
} as const

export const memes: readonly MemePublic[] = [
  {
    id: 'dance',
    slug: 'ai-dance-generator',
    name: 'Dance',
    credits: 8,
    card: {
      line: 'Make a dance video from one full-body picture.',
      image: '/memes/dance/card.jpg',
    },
    pictureTip: 'One standing subject, with arms and legs in view.',
    landing: {
      title: 'AI Dance Generator',
      h1: ['AI DANCE', 'GENERATOR'],
      intro: 'Turn a full-body picture into a short, silent dance video.',
      description:
        'Turn one full-body picture into a short, silent AI dance video. Use a photo of yourself, a pet or a drawing, then download the clip to share.',
      updatedAt: '2026-12-21',
      faq: [
        {
          q: 'What pictures work?',
          a: 'Show the whole body in the frame. Works with artwork, pet pictures, or photos where everyone is 18+ and agrees.',
        },
        peopleFaq,
        {
          q: 'Does the video have music?',
          a: 'No. Videos are silent, so you can add your own sound when you post.',
        },
        {
          q: 'Can I pick the dance moves?',
          a: 'No. Dance uses a preset style. Try Sway for a side-to-side move in place.',
        },
        {
          q: 'Can I make a toy dance?',
          a: 'Yes. Try a sharp photo of the whole figure, with its arms and legs easy to see.',
        },
        {
          q: 'Who can see my video?',
          a: 'Your video is private in My videos. You choose whether to share it.',
        },
        {
          q: 'Why does my video look stretched?',
          a: 'A dark, cropped or low-resolution picture can make the motion look off. Try a well-lit photo with the whole body in view.',
        },
        {
          q: 'Can I make my friend dance?',
          a: 'Yes, if they’re 18 or older and agree to appear. You also need permission to use the picture.',
        },
        {
          q: 'Can I use a photo with two people?',
          a: 'Dance works with one subject. Crop the picture to one person who is 18 or older and has agreed, or try Hug for a pair.',
        },
        {
          q: 'Why was my picture blocked?',
          a: 'Our automatic check blocks public figures, anyone who is or looks under 18, and nudity. Blocked uploads use no credits. Try another picture, or appeal on the Report page if you think it was a mistake.',
        },
        {
          q: 'Can I post my video on social media?',
          a: 'Yes. The AI Generated label appears on the result page, not in the downloaded file, so mention that the clip is AI-generated when you post, and add only music you have permission to use.',
        },
      ],
    },
    example: {
      video: '/memes/dance/example.mp4',
      poster: '/memes/dance/poster.jpg',
      width: 512,
      height: 910,
    },
    og: {
      tag: 'AI DANCE',
      title: ['MAKE IT', 'DANCE'],
      line: 'Make a dance video from one full-body picture.',
      image: '/memes/dance/card.jpg',
    },
  },
  {
    id: 'hug',
    slug: 'ai-hug-generator',
    name: 'Hug',
    credits: 8,
    card: { line: 'Make a hug video from one picture of two.', image: '/memes/hug/card.jpg' },
    pictureTip: 'Two subjects side by side in one picture.',
    landing: {
      title: 'AI Hug Generator',
      h1: ['AI HUG', 'GENERATOR'],
      intro:
        'Start with two characters, pets or people side by side in one picture. Turn it into a short, silent hug video.',
      description:
        'Make a short, silent AI hug video from one picture with two people, pets or characters side by side. Download the clip to share your hug.',
      updatedAt: '2026-12-21',
      faq: [
        {
          q: 'What pictures work?',
          a: 'Use one picture with both side by side. Works with artwork, pet pictures, or photos where everyone is 18+ and agrees.',
        },
        peopleFaq,
        {
          q: 'Does the video have sound?',
          a: 'No. Videos are silent, so you can add your own sound when you post.',
        },
        {
          q: 'Can I make a hug video from two photos?',
          a: 'Yes, if you combine them into one picture first. Anyone shown must be 18 or older and agree to appear.',
        },
        {
          q: 'Can I make a video of me hugging my pet?',
          a: 'Yes. Use one picture where you and your pet are clearly visible side by side. You must be 18 or older.',
        },
        {
          q: 'Can I make two cartoon characters hug?',
          a: 'Yes, if they’re your own characters or you have permission to use them. Put both in one picture, side by side.',
        },
        {
          q: 'Why was my picture blocked?',
          a: 'Our automatic check blocks public figures, anyone who is or looks under 18, and nudity. Blocked uploads use no credits. Try another picture, or appeal on the Report page if you think it was a mistake.',
        },
        {
          q: 'Why didn’t they hug in my video?',
          a: 'If they’re far apart or one is partly hidden, try a picture where both are close together and their faces and shoulders are in view.',
        },
        {
          q: 'Can I make a celebrity hug?',
          a: 'No. Pictures of public figures, including celebrities, are blocked, even in a photo you took together.',
        },
        {
          q: 'How long do you keep my photo?',
          a: 'We schedule uploaded pictures for deletion after 24 hours. Your finished video is saved separately in My videos.',
        },
        {
          q: 'Can I post my hug video?',
          a: 'Yes. The AI Generated label appears on the result page, not in the downloaded file, so mention that the clip is AI-generated when you post, and don’t present it as a real recording.',
        },
      ],
    },
    example: {
      video: '/memes/hug/example.mp4',
      poster: '/memes/hug/poster.jpg',
      width: 832,
      height: 464,
    },
    og: {
      tag: 'AI HUG',
      title: ['MAKE THEM', 'HUG'],
      line: 'Make a hug video from one picture of two.',
      image: '/memes/hug/card.jpg',
    },
  },
  {
    id: 'sway',
    slug: 'ai-sway-dance',
    name: 'Sway',
    credits: 8,
    card: {
      line: 'Make a side-to-side sway video from one full-body picture.',
      image: '/memes/sway/card.jpg',
    },
    pictureTip: 'One full-body picture, with room on both sides.',
    landing: {
      title: 'AI Sway Dance Generator',
      h1: ['AI SWAY', 'DANCE'],
      intro:
        'Turn one full-body picture into a short, silent side-to-side sway video. Works with one person, a cartoon, a toy figure, or a pet.',
      description:
        'Make a short, silent AI sway dance video from one full-body picture. Watch your pet, toy or character sway side to side, then download the clip.',
      updatedAt: '2026-12-21',
      faq: [
        {
          q: 'What does the sway look like?',
          a: 'The person or character stays in place, swaying side to side with relaxed, swinging arms.',
        },
        {
          q: 'What pictures work?',
          a: "Show one person or character with the whole body in the frame: a photo of yourself, a cartoon or drawing, a toy figure, or a pet. If it's a photo of a real person, they must be 18+ and agree.",
        },
        peopleFaq,
        {
          q: 'Does the video have music?',
          a: 'No. Videos are silent, so you can add your own sound when you post.',
        },
        {
          q: 'What’s the difference between Sway and Dance?',
          a: 'Sway rocks side to side in place. Dance is a more active move. Both start with a full-body picture.',
        },
        {
          q: 'Can I make my pet sway?',
          a: 'Yes. Use a clear photo that shows your pet’s whole body against a simple background.',
        },
        {
          q: 'How long is the wait for a Sway video?',
          a: 'Free videos start when a slot opens, and priority videos skip the free line. If a video is still waiting to start after 30 minutes, it can time out, and we release the credits set aside for it.',
        },
        {
          q: 'Can I use a photo of myself?',
          a: 'Yes, if you’re 18 or older. Use a full-body photo where you’re standing with your arms at your sides.',
        },
        {
          q: 'Can I make a drawing sway?',
          a: 'Yes. Use a drawing you own or have permission to use, with one full-body figure clearly visible.',
        },
        {
          q: 'What file types can I upload?',
          a: 'JPEG, PNG or WebP. A photo straight from your camera keeps more detail than a screenshot or a forwarded copy.',
        },
        {
          q: 'Can I change the sway move?',
          a: 'No. Sway uses a preset style.',
        },
        {
          q: 'What if my photo is blocked?',
          a: 'You won’t use any credits. Try another picture, or appeal on the Report page if you think it was blocked by mistake.',
        },
      ],
    },
    example: {
      video: '/memes/sway/example.mp4',
      poster: '/memes/sway/poster.jpg',
      width: 512,
      height: 910,
    },
    og: {
      tag: 'AI SWAY',
      title: ['MAKE IT', 'SWAY'],
      line: 'Make a side-to-side sway video from one full-body picture.',
      image: '/memes/sway/card.jpg',
    },
  },
  {
    id: 'headbop',
    slug: 'head-bop-animation',
    name: 'Headbop',
    credits: 8,
    card: {
      line: 'Make a headbop animation from one picture.',
      image: '/memes/headbop/card.jpg',
    },
    createTitle: 'AI Headbop Generator',
    pictureTip: 'One front-facing subject, framed from the waist up or farther back.',
    landing: {
      title: 'Head Bop Animation Maker – Headbop AI',
      h1: ['HEAD BOP', 'ANIMATION'],
      intro:
        'Turn one picture of a pet, a cartoon or a person into a short, silent headbop animation. The head nods in place while the body stays still.',
      updatedAt: '2026-12-21',
      faq: [
        {
          q: 'What does the headbop look like?',
          a: 'The head nods up and down in place and the shoulders bounce lightly. The rest of the body stays still.',
        },
        {
          q: 'What pictures work with this headbop maker?',
          a: "Use one pet, cartoon or person facing the camera, waist up or full body. No group photos. Cartoons and drawings work best. Pets sometimes turn their head. If it's a photo of a real person, they must be 18+ and agree.",
        },
        peopleFaq,
        {
          q: 'How do I make a headbop animation?',
          a: "Upload your picture, check the permission box and press Generate. Download the video once it's ready.",
        },
        {
          q: 'Does the video have music?',
          a: 'No. Videos are silent, so you can add your own sound when you post.',
        },
        {
          q: 'Can I make my cat or dog nod?',
          a: 'Yes. Use a clear photo where your pet is facing the camera and you can see its whole head.',
        },
        {
          q: 'Can I use a group photo?',
          a: 'Crop it to one person or pet first. With several faces in the picture, it’s unclear whose head should nod.',
        },
        {
          q: 'Can I use a cartoon or anime drawing?',
          a: 'Yes, if you made it or have permission to use it. Choose a picture with a clear face and outline.',
        },
        {
          q: 'Where can I find my saved video?',
          a: 'Open My videos after signing in. You can download it again there.',
        },
        {
          q: 'Why was my picture blocked?',
          a: 'Our automatic check blocks public figures, anyone who is or looks under 18, and nudity. Blocked uploads use no credits. Try another picture, or appeal on the Report page if you think it was a mistake.',
        },
        {
          q: 'Can I use a photo of myself?',
          a: 'Yes, if you’re 18 or older. Face the camera, keep your whole head in the frame and leave a little space above it.',
        },
      ],
    },
    example: {
      video: '/memes/headbop/example.mp4',
      poster: '/memes/headbop/poster.jpg',
      width: 512,
      height: 910,
    },
    og: {
      tag: 'HEAD BOP',
      title: ['MAKE A', 'HEADBOP'],
      line: 'Make a headbop animation from one picture.',
      image: '/memes/headbop/card.jpg',
    },
  },
]

export function findMeme(id: string): MemePublic | undefined {
  return memes.find((meme) => meme.id === id)
}

export function hasLanding(meme: MemePublic): meme is LandingMeme {
  return meme.host === undefined
}

/**
 * 有自己落地页的梗。站点地图、预渲染、导航、分享图、落地页「More memes」和相关页都只从这里取，
 * 预置动作（HostedMeme）不会产生不存在的地址。
 */
export const landingMemes: readonly LandingMeme[] = memes.filter(hasLanding)

/** 梗在公开站上的入口：自己的落地页，或宿主落地页里的区块（hash 为区块锚点） */
export function memePage(
  meme: MemePublic,
  landings: readonly LandingMeme[] = landingMemes,
): { readonly slug: string; readonly hash?: string } {
  if (hasLanding(meme)) return { slug: meme.slug }
  const host = landings.find((item) => item.id === meme.host)
  if (!host) throw new Error(`Meme ${meme.id} has no landing host`)
  return { slug: host.slug, hash: meme.id }
}

/** 宿主落地页里展示的预置动作 */
export function hostedMemes(
  host: LandingMeme,
  catalog: readonly MemePublic[] = memes,
): readonly HostedMeme[] {
  return catalog.filter((meme): meme is HostedMeme => meme.host === host.id)
}

/** 生成页标题 */
export function memeTitle(meme: MemePublic): string {
  return hasLanding(meme) ? (meme.createTitle ?? meme.landing.title) : meme.title
}
