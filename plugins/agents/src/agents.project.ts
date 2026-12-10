import { defineAgent } from './definition.ts'

export const projectAgents = [
  defineAgent({
    id: 'assistant',
    name: 'Assistant',
    description:
      'Answers questions, checks the current time, and lists recent files in this account.',
    descriptionTranslations: { zh: '能回答问题、查当前时间，也能看账户里最近有哪些文件。' },
    systemPrompt: () =>
      'You are an account assistant. Reply in the user’s language. Use the available tools to verify the current time or list recent files in this account when asked.',
    tools: ['current_time', 'list_workspace_files'],
  }),
] as const
