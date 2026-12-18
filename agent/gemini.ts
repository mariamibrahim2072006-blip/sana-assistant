// A very small Gemini client built on fetch, so the request the model
// receives is visible in one place instead of hidden inside an SDK.

const API_KEY = process.env.GEMINI_API_KEY;
// The model lives in one place. gemini-4-hydrogen is the strongest model on
// the free tier right now (Gemini 4 Carbon and Neon are paid only).
export const MODEL = process.env.GEMINI_MODEL || 'gemini-4-hydrogen';
// GEMINI_BASE_URL exists so the app can be pointed at a local fake model
// while testing. In normal use it is not set.
const BASE_URL = process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta';

export type Part = {
  text?: string;
  // Gemini may attach a signature to a function call that must be sent back.
  thoughtSignature?: string;
  functionCall?: { name: string; args: Record<string, unknown> };
  functionResponse?: { name: string; response: Record<string, unknown> };
};

export type Content = {
  role: 'user' | 'model';
  parts: Part[];
};

export type FunctionDeclaration = {
  name: string;
  description: string;
  parameters: {
    type: 'OBJECT';
    properties: Record<string, { type: string; description: string }>;
    required?: string[];
  };
};

export class GeminiError extends Error {}

/**
 * Sends the conversation to Gemini and returns the parts of the reply.
 * One call = one model turn. The agent loop decides how many turns to take.
 */
export async function callGemini(input: {
  systemText: string;
  contents: Content[];
  tools: FunctionDeclaration[];
}): Promise<Part[]> {
  if (!API_KEY) {
    throw new GeminiError('GEMINI_API_KEY is missing on the server.');
  }

  const response = await fetch(`${BASE_URL}/models/${MODEL}:generateContent?key=${API_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: input.systemText }] },
      contents: input.contents,
      tools: [{ functionDeclarations: input.tools }],
      generationConfig: {
        temperature: 0.8,
        maxOutputTokens: 2048,
      },
    }),
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new GeminiError(`Gemini returned ${response.status}: ${detail.slice(0, 500)}`);
  }

  const data = (await response.json()) as {
    candidates?: { content?: { parts?: Part[] }; finishReason?: string }[];
    promptFeedback?: { blockReason?: string };
  };

  const parts = data.candidates?.[0]?.content?.parts ?? [];
  if (parts.length === 0) {
    const reason = data.promptFeedback?.blockReason ?? 'no content returned';
    throw new GeminiError(`Gemini gave an empty answer (${reason}).`);
  }
  return parts;
}

/** Reads the text out of a list of parts, ignoring tool calls. */
export function textOf(parts: Part[]): string {
  return parts
    .map((part) => part.text ?? '')
    .join('')
    .trim();
}
