/**
 * ZeroLoop Pluggable LLM Adapter
 *
 * Supports:
 * - gemini      (Google AI Studio REST API)
 * - openai      (OpenAI Chat Completions API)
 * - groq        (Groq OpenAI-compatible API)
 * - openrouter  (OpenRouter OpenAI-compatible API)
 * - anthropic   (Anthropic Messages API)
 * - ollama      (Local Ollama OpenAI-compatible endpoint)
 * - custom      (Any OpenAI-compatible LLM_BASE_URL)
 *
 * Includes exponential backoff on HTTP 429 / 5xx and graceful QuotaExhaustedError.
 */

export class QuotaExhaustedError extends Error {
  constructor(message, status = 429) {
    super(message);
    this.name = 'QuotaExhaustedError';
    this.status = status;
  }
}

export const DEFAULT_MODELS = Object.freeze({
  gemini: 'gemini-3.5-flash-lite',
  groq: 'llama-3.3-70b-versatile',
  openrouter: 'meta-llama/llama-3.3-70b-instruct:free',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-3-5-haiku-latest',
  ollama: 'llama3.2',
  custom: 'gpt-4o-mini',
});

const OPENAI_COMPAT_URLS = Object.freeze({
  openai: 'https://api.openai.com/v1/chat/completions',
  groq: 'https://api.groq.com/openai/v1/chat/completions',
  openrouter: 'https://openrouter.ai/api/v1/chat/completions',
  ollama: 'http://localhost:11434/v1/chat/completions',
});

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getRetryConfig(env = process.env) {
  return {
    maxRetries: Math.max(0, Number.parseInt(env.LLM_MAX_RETRIES || '4', 10) || 4),
    baseBackoffMs: Math.max(200, Number.parseInt(env.LLM_BASE_BACKOFF_MS || '1500', 10) || 1500),
    timeoutMs: Math.max(5000, Number.parseInt(env.LLM_TIMEOUT_MS || '60000', 10) || 60000),
  };
}

/**
 * Extract JSON object from a model response that may wrap JSON in markdown fences.
 */
export function parseJsonFromModel(text) {
  const trimmed = String(text || '').trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    throw new Error('Model did not return valid JSON.');
  }
}

async function fetchWithBackoff(url, options, retryConfig) {
  const { maxRetries, baseBackoffMs, timeoutMs } = retryConfig;
  let lastError = null;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, { ...options, signal: controller.signal });
      clearTimeout(timer);

      if (response.ok) {
        return await response.json();
      }

      const bodyText = await response.text().catch(() => '');
      const retryable = response.status === 429 || (response.status >= 500 && response.status <= 599);

      if (!retryable) {
        throw new Error(`LLM HTTP ${response.status}: ${bodyText.slice(0, 300)}`);
      }

      lastError = new QuotaExhaustedError(
        `LLM rate/quota limited (HTTP ${response.status}) after ${attempt + 1} attempt(s): ${bodyText.slice(0, 200)}`,
        response.status
      );

      if (attempt < maxRetries) {
        const retryAfterHeader = Number.parseFloat(response.headers.get('retry-after') || '');
        const jitter = Math.floor(Math.random() * 400);
        const delayMs = Number.isFinite(retryAfterHeader) && retryAfterHeader > 0
          ? retryAfterHeader * 1000
          : baseBackoffMs * 2 ** attempt + jitter;
        console.warn(`[llm] HTTP ${response.status}; backing off ${Math.round(delayMs)}ms (retry ${attempt + 1}/${maxRetries})`);
        await sleep(delayMs);
        continue;
      }

      throw lastError;
    } catch (err) {
      clearTimeout(timer);
      if (err instanceof QuotaExhaustedError) {
        throw err;
      }
      lastError = err;
      if (attempt < maxRetries && (err.name === 'AbortError' || err.code === 'ECONNRESET')) {
        const delayMs = baseBackoffMs * 2 ** attempt;
        console.warn(`[llm] Transient network error (${err.message}); backing off ${delayMs}ms`);
        await sleep(delayMs);
        continue;
      }
      throw err;
    }
  }

  throw lastError || new Error('LLM request failed.');
}

/**
 * Call the configured LLM provider and return raw text content.
 * @param {{ systemPrompt: string, userPrompt: string, env?: NodeJS.ProcessEnv }} params
 */
export async function callLLM({ systemPrompt, userPrompt, env = process.env, apiKeyEnv = 'LLM_API_KEY' }) {
  const provider = String(env.LLM_PROVIDER || 'gemini').trim().toLowerCase();
  const slotKey = apiKeyEnv ? String(env[apiKeyEnv] || '').trim() : '';
  const apiKey = slotKey || String(env.LLM_API_KEY || '').trim();
  const model = String(env.LLM_MODEL || DEFAULT_MODELS[provider] || '').trim();
  const baseUrl = String(env.LLM_BASE_URL || '').trim();
  const retryConfig = getRetryConfig(env);

  if (provider !== 'ollama' && !apiKey) {
    throw new Error(
      `Missing ${apiKeyEnv || 'LLM_API_KEY'} / LLM_API_KEY for provider "${provider}". Set DRY_RUN=true to run locally without keys.`
    );
  }

  const primaryKey = String(env.LLM_API_KEY || '').trim();
  const canFallback = apiKeyEnv && apiKeyEnv !== 'LLM_API_KEY' && slotKey && primaryKey && slotKey !== primaryKey;

  async function invokeWithKey(activeKey) {
    if (provider === 'gemini') {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(activeKey)}`;
      const payload = {
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.4,
          maxOutputTokens: 8192,
          responseMimeType: 'application/json',
        },
      };
      const data = await fetchWithBackoff(
        endpoint,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
        retryConfig
      );
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) throw new Error('Gemini returned empty response.');
      return text;
    }

    if (provider === 'anthropic') {
      const data = await fetchWithBackoff(
        baseUrl || 'https://api.anthropic.com/v1/messages',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': activeKey,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model,
            max_tokens: 4096,
            temperature: 0.4,
            system: systemPrompt,
            messages: [{ role: 'user', content: userPrompt }],
          }),
        },
        retryConfig
      );
      const text = data?.content?.find((c) => c.type === 'text')?.text;
      if (!text) throw new Error('Anthropic returned empty response.');
      return text;
    }

    const url = baseUrl || OPENAI_COMPAT_URLS[provider];
    if (!url) {
      throw new Error(`Unsupported LLM_PROVIDER "${provider}". Set LLM_BASE_URL for custom endpoints.`);
    }

    const headers = { 'Content-Type': 'application/json' };
    if (activeKey) headers.Authorization = `Bearer ${activeKey}`;
    if (provider === 'openrouter') {
      headers['HTTP-Referer'] = 'https://github.com/zeroloop';
      headers['X-Title'] = 'ZeroLoop';
    }

    const data = await fetchWithBackoff(
      url,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model,
          temperature: 0.4,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      },
      retryConfig
    );

    const text = data?.choices?.[0]?.message?.content;
    if (!text) throw new Error(`${provider} returned empty response.`);
    return text;
  }

  try {
    return await invokeWithKey(apiKey);
  } catch (err) {
    const isSlotDepleted =
      err instanceof QuotaExhaustedError || /LLM HTTP (401|402|403|429)/.test(err.message);
    if (canFallback && isSlotDepleted) {
      console.warn(`[llm] ${apiKeyEnv} unavailable (${err.message.slice(0, 80)}); falling back to primary LLM_API_KEY.`);
      return await invokeWithKey(primaryKey);
    }
    throw err;
  }
}

/**
 * Call LLM and parse strict JSON, retrying automatically if output JSON is malformed/truncated.
 */
export async function callLLMJson({
  systemPrompt,
  userPrompt,
  env = process.env,
  apiKeyEnv = 'LLM_API_KEY',
  maxParseRetries = 2,
}) {
  let currentPrompt = userPrompt;
  let lastErr = null;
  for (let attempt = 0; attempt <= maxParseRetries; attempt += 1) {
    const raw = await callLLM({ systemPrompt, userPrompt: currentPrompt, env, apiKeyEnv });
    try {
      return parseJsonFromModel(raw);
    } catch (err) {
      lastErr = err;
      console.warn(`[llm] Malformed JSON on attempt ${attempt + 1}/${maxParseRetries + 1}: ${err.message}`);
      currentPrompt = `${userPrompt}\n\nCRITICAL RETRY INSTRUCTION: Your previous response produced invalid JSON (${err.message}). Return ONLY compact, strictly valid JSON with properly escaped quotes and newlines, and keep each generated file concise (under 140 lines) so JSON never truncates.`;
    }
  }
  throw lastErr || new Error('Model failed to produce valid JSON after retries.');
}

