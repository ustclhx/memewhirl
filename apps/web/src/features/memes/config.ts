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
    pictureTip: 'One subject standing, head to feet in the frame.',
    landing: {
      title: 'AI Dance Generator',
      h1: ['AI DANCE', 'GENERATOR'],
      intro: 'Turn a full-body picture into a short, silent dance video.',
      description:
        'Make a short AI dance video from one full-body picture of a pet, cartoon or person. Upload, press Generate and download a silent clip to share.',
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
          q: 'Can I choose the dance moves?',
          a: 'No. The Dance meme has one built-in style, so there’s nothing to set. For a gentler move that stays in place, try Sway.',
        },
        {
          q: 'Does it work with a toy or figurine?',
          a: 'Yes, as long as the whole figure is in the frame and the picture is sharp. Results depend on the figure’s shape, so a figure with clear arms and legs works better.',
        },
        {
          q: 'Who can see my dance video?',
          a: 'Only you. Videos are saved privately in My videos. Nothing is posted anywhere unless you download or share it yourself.',
        },
        {
          q: 'What if the result looks blurry or stretched?',
          a: 'Try a sharper picture with the whole body in the frame and some space around it. Small, cropped or dark pictures give the model less to work with.',
        },
        {
          q: 'Can I make a friend dance?',
          a: 'Only if your friend is 18 or older and has agreed to appear in the video. Otherwise, use a picture of yourself, a pet or artwork.',
        },
        {
          q: 'Can I post the video on social media?',
          a: 'Yes, as long as you follow the Terms: keep the AI Generated label, don’t use the clip to mislead anyone, and only add music you’re allowed to use.',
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
        'Make an AI hug video from one picture of two people, pets or characters side by side. Upload it, press Generate and download a short, silent hug clip.',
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
          q: 'Can I use two separate photos?',
          a: 'Not directly. The hug is made from one picture. You can place both in one image with any photo editor first, as long as everyone shown agrees.',
        },
        {
          q: 'Can a pet and a person hug?',
          a: 'It can work when both are clearly visible side by side. Results vary more with pets because of their shape and size.',
        },
        {
          q: 'Can I make two cartoon characters hug?',
          a: 'Yes, if they’re your own characters or you have permission to use them. Put both in one picture, side by side.',
        },
        {
          q: 'Why didn’t the two hug the way I expected?',
          a: 'The model works from the picture as it is. If the two are far apart, very different in size or partly hidden, try a picture where they stand close together and both are fully visible.',
        },
        {
          q: 'Can I make a celebrity hug?',
          a: 'No. Pictures of public figures, including celebrities, are blocked, even in a photo you took together.',
        },
        {
          q: 'Is my picture kept after the video is made?',
          a: 'No. Uploaded pictures are deleted 24 hours after upload. The finished video stays in My videos until you delete it.',
        },
        {
          q: 'Can I post my hug video?',
          a: 'Yes. Download it and post it where you like. Keep the AI Generated label visible and don’t present the clip as a real recording.',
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
    pictureTip: 'One person or character with the whole body showing.',
    landing: {
      title: 'AI Sway Dance Generator',
      h1: ['AI SWAY', 'DANCE'],
      intro:
        'Turn one full-body picture into a short, silent side-to-side sway video. Works with one person, a cartoon, a toy figure, or a pet.',
      description:
        'Make an AI sway dance video from one full-body picture. A person, cartoon, toy figure or pet sways side to side in a short, silent clip you can share.',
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
          q: 'How is Sway different from Dance?',
          a: 'Sway keeps the subject in one spot with a relaxed side-to-side move. Dance has more movement. Both start from one full-body picture.',
        },
        {
          q: 'Can a pet sway?',
          a: 'Yes. Use a picture where the pet’s whole body is visible and easy to tell apart from the background.',
        },
        {
          q: 'How long will I wait?',
          a: 'Free videos wait in line and start on their own, and buying credits lets you skip the line. If a video hasn’t started within 30 minutes, we stop waiting and return its credits.',
        },
        {
          q: 'Can I make a sway video of myself?',
          a: 'Yes. Use a full-body photo of yourself standing, if you’re 18 or older. Arms hanging free and a plain background usually help.',
        },
        {
          q: 'Does Sway work with drawings?',
          a: 'Yes. A drawing or cartoon with a clear, full-body figure usually works well. Make sure it’s your own art or you have permission to use it.',
        },
        {
          q: 'Can I change how the sway moves?',
          a: 'No. There are no settings to adjust: every Sway video uses the same built-in move.',
        },
        {
          q: 'What if my picture is blocked?',
          a: 'No credits are used. Try a different picture, or appeal from the report page if you think the check got it wrong.',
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
    pictureTip: 'One subject facing the camera, waist up or full body.',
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
          q: 'Can I make my cat or dog head bop?',
          a: 'Yes. Use a clear photo where the pet faces the camera and its head is easy to see. A front-facing shot gives the best chance of a clean nod.',
        },
        {
          q: 'Can I use a drawing or anime-style art?',
          a: 'Yes, if it’s your own art or you have permission to use it. Drawings with a clear face and outline tend to nod cleanly.',
        },
        {
          q: 'Where do I find my head bop video later?',
          a: 'In My videos after you sign in. Only you can see it there, and you can download it again.',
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
