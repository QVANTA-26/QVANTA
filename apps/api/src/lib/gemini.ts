import axios from 'axios';

export interface GeminiPart {
  text?: string;
  inline_data?: { mime_type: string; data: string };
}

export interface GeminiContent {
  role?: 'user' | 'model';
  parts: GeminiPart[];
}

/**
 * Preferred model first (GEMINI_MODEL, else the rolling `gemini-flash-latest`
 * alias), then fallbacks. Free-tier keys frequently see 503 "high demand" and
 * retired model names, so trying the next candidate keeps replies working.
 */
export function geminiModelCandidates(): string[] {
  const preferred = process.env.GEMINI_MODEL?.trim() || 'gemini-flash-latest';
  return Array.from(
    new Set([preferred, 'gemini-flash-latest', 'gemini-3.8-flash', 'gemini-flash-lite-latest'])
  );
}

/**
 * True when the request never produced an HTTP response — DNS failure, refused
 * or dropped connection, or a timeout. Worth retrying on the next model because
 * these are usually transient, unlike a real API error.
 */
export function isGeminiTransportError(error: unknown): boolean {
  return axios.isAxiosError(error) && !error.response;
}

/**
 * Calls the Generative Language REST API for a single turn, retrying the next
 * candidate model whenever Google reports the current one as missing or
 * overloaded, or the call fails at the transport layer. Returns the
 * concatenated text of the first successful response.
 */
export async function generateGeminiText(options: {
  contents: GeminiContent[];
  systemInstruction?: string;
  maxOutputTokens: number;
  temperature: number;
  timeoutMs: number;
  /** When set, ask Gemini for that MIME type (e.g. application/json). */
  responseMimeType?: string;
  /**
   * Optional ceiling across every model attempt. Each attempt is capped at the
   * smaller of `timeoutMs` and the time left, so a slow provider cannot run
   * past the caller's own timeout.
   */
  overallTimeoutMs?: number;
}): Promise<string> {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) {
    throw new Error('GEMINI_API_KEY is not configured');
  }

  const startedAt = Date.now();
  const remainingBudget = () =>
    options.overallTimeoutMs
      ? options.overallTimeoutMs - (Date.now() - startedAt)
      : Number.POSITIVE_INFINITY;

  let lastError: unknown;
  for (const model of geminiModelCandidates()) {
    const budget = remainingBudget();
    if (budget <= 1000) {
      break;
    }
    const attemptTimeout = Math.min(options.timeoutMs, budget);

    try {
      const res = await axios.post(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`,
        {
          contents: options.contents,
          ...(options.systemInstruction
            ? { systemInstruction: { role: 'system', parts: [{ text: options.systemInstruction }] } }
            : {}),
          generationConfig: {
            maxOutputTokens: options.maxOutputTokens,
            temperature: options.temperature,
            ...(options.responseMimeType ? { responseMimeType: options.responseMimeType } : {}),
          },
        },
        { timeout: attemptTimeout, headers: { 'Content-Type': 'application/json' } }
      );

      const text = res.data?.candidates?.[0]?.content?.parts
        ?.map((part: GeminiPart) => part.text ?? '')
        .join('\n')
        .trim();

      if (text) {
        return text;
      }
      lastError = new Error(`Gemini (${model}) returned an empty response`);
    } catch (error) {
      lastError = error;
      const status = axios.isAxiosError(error) ? error.response?.status : undefined;
      // Retry the next model on availability errors and transient transport
      // failures; surface anything else.
      const retryable =
        status === 404 || status === 429 || status === 503 || isGeminiTransportError(error);
      if (!retryable) {
        break;
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}
