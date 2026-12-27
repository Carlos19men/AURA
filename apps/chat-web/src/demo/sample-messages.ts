/** Sender role for a message in the conversation view. */
export const MessageRole = {
  USER: 'user',
  ASSISTANT: 'assistant',
} as const;

export type MessageRole = (typeof MessageRole)[keyof typeof MessageRole];

/** Single message displayed inside the conversation list. */
export interface ChatMessage {
  id: string;
  role: MessageRole;
  content: string;
}

/** Error message thrown when the demo loader simulates a failure. */
export const DEMO_LOAD_ERROR_MESSAGE = 'Simulated demo loading error.';

const DEMO_DELAY_MS = 150;

/** Static sample conversation shown before real backend integration exists. */
export const SAMPLE_MESSAGES: readonly ChatMessage[] = [
  {
    id: 'demo-1',
    role: MessageRole.ASSISTANT,
    content: 'Hola, soy AURA. Esta es una conversación de ejemplo para probar la interfaz.',
  },
  {
    id: 'demo-2',
    role: MessageRole.USER,
    content: '¿Cuándo es la próxima entrega de Computación en la Nube?',
  },
  {
    id: 'demo-3',
    role: MessageRole.ASSISTANT,
    content:
      'Cuando el servicio esté conectado, aquí verás las fechas y detalles de tus evaluaciones.',
  },
];

/** Options accepted by {@link loadSampleMessages}. */
export interface LoadSampleMessagesOptions {
  shouldFail?: boolean;
}

/**
 * Loads the sample messages asynchronously so the UI exercises loading and error states.
 * Rejects when `shouldFail` is true.
 */
export function loadSampleMessages(
  options: LoadSampleMessagesOptions = {},
): Promise<ChatMessage[]> {
  return new Promise((resolve, reject) => {
    setTimeout(() => {
      if (options.shouldFail) {
        reject(new Error(DEMO_LOAD_ERROR_MESSAGE));
        return;
      }

      resolve(SAMPLE_MESSAGES.map((message) => ({ ...message })));
    }, DEMO_DELAY_MS);
  });
}
