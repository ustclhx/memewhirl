import { createFileRoute, notFound } from '@tanstack/react-router'
import { ConversationList } from '../../../../features/ai/conversation-list.tsx'
import { listConversations } from '../../../../features/ai/conversations.functions.ts'
import { aiTextEnabled } from '../../../../features/ai/text-enabled.ts'
import { documentTitle } from '../../../../features/seo/document-title.ts'
import { m } from '../../../../paraglide/messages.js'

export const Route = createFileRoute('/app/$slug/chat/')({
  // 文字对话关闭时登录用户直达地址也按不存在处理（服务端入口同样返回 404）
  beforeLoad: () => {
    if (!aiTextEnabled()) throw notFound()
  },
  loader: ({ params }) => listConversations({ data: { slug: params.slug } }),
  staleTime: 0,
  head: () => ({ meta: [{ title: documentTitle(m.chat_ui_chats()) }] }),
  component: ConversationsPage,
})

function ConversationsPage() {
  const page = Route.useLoaderData()
  const { slug } = Route.useParams()
  return <ConversationList slug={slug} page={page} />
}
