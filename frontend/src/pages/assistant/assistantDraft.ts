import { createContext, useContext } from 'react'
import type { AnswerLanguage, ChatMode, ChatReply, ChatToolInputs, ConversationSummary } from '../../api/assistant'

export type Turn = { id: string; question: string; answer: ChatReply; review_citations?: string[];
  created_at?: string;
  request?: { language: AnswerLanguage; mode: ChatMode } }

export type AssistantDraft = {
  text: string
  answerLanguage: AnswerLanguage
  conversation: ConversationSummary | null
  temporary: string
  turns: Turn[]
  before: number | null
  farm: boolean
  tools: ChatToolInputs
  uncertain: { signature: string; id: string } | null
}

export const AssistantDraftContext = createContext<{
  draft?: AssistantDraft
  remember: (draft?: AssistantDraft) => void
  retryAt?: number
  deferRetry: (until: number) => void
} | null>(null)

export function useAssistantDraft() {
  const session = useContext(AssistantDraftContext)
  if (!session) throw new Error('Assistant drafts require AssistantDraftProvider.')
  return session
}
