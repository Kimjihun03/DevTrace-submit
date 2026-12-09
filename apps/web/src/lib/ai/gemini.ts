const kinds = ['script.changed', 'script.content_revisited', 'play.entered', 'play.exited', 'recording.started', 'recording.stopped'] as const;
type Kind = typeof kinds[number];
export type Counts = Partial<Record<Kind, number>>;
export type DraftProvider = (counts: Counts) => Promise<Kind[]>;

const failures = {
  PROVIDER_RATE_LIMIT: [429, 'Gemini 요청 한도에 도달했습니다.'],
  PROVIDER_UNAVAILABLE: [503, 'Gemini 서비스가 일시적으로 요청을 처리하지 못했습니다.'],
  PROVIDER_CONFIG: [503, 'Gemini API 키 권한 또는 모델 설정을 확인해 주세요.'],
  PROVIDER_TIMEOUT: [504, 'Gemini가 제한 시간 안에 응답하지 않았습니다.'],
  PROVIDER_NETWORK: [502, 'Gemini에 연결하지 못했습니다.'],
  PROVIDER_RESPONSE: [502, 'Gemini가 완전하고 유효한 초안을 반환하지 않았습니다.'],
} as const;

export class GeminiError extends Error {
  readonly code: keyof typeof failures;
  readonly status: number;
  readonly upstreamStatus?: number;
  readonly retryAfter: number | null;

  constructor(code: keyof typeof failures, upstreamStatus?: number, retryAfter: number | null = null) {
    super(failures[code][1]);
    this.code = code;
    this.status = failures[code][0];
    this.upstreamStatus = upstreamStatus;
    this.retryAfter = retryAfter;
  }
}

async function providerRetryAfter(response: Response): Promise<number | null> {
  const header = response.headers.get('Retry-After');
  const delay = header && (/^\d+$/.test(header) ? Number(header) : (Date.parse(header) - Date.now()) / 1000);
  if (typeof delay === 'number' && Number.isSafeInteger(Math.ceil(delay))) return Math.max(1, Math.ceil(delay));

  const reply = await response.json().catch(() => null);
  const details = reply?.error?.details;
  if (!Array.isArray(details)) return null;
  const hint = details.find(item => item?.['@type'] === 'type.googleapis.com/google.rpc.RetryInfo')?.retryDelay;
  if (typeof hint !== 'string' || !/^\d+(?:\.\d+)?s$/.test(hint)) return null;
  const seconds = Math.ceil(Number(hint.slice(0, -1)));
  return Number.isSafeInteger(seconds) ? Math.max(1, seconds) : null;
}

export function countSelectedEvents(events: { kind: string }[]): Counts {
  const counts: Counts = {};
  for (const kind of kinds) {
    const count = events.filter(row => row.kind === kind).length;
    if (count) counts[kind] = count;
  }
  return counts;
}

export function createGeminiProvider(key: string, send = fetch): DraftProvider {
  return async counts => {
    const summary = Object.fromEntries(kinds.filter(kind => Number.isInteger(counts[kind]) && counts[kind]! > 0)
      .map(kind => [kind, counts[kind]]));
    const selected = Object.keys(summary);
    const signal = AbortSignal.timeout(10000);
    const response = await send('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent', {
      method: 'POST', redirect: 'error', cache: 'no-store', signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: 'Order the observed event kinds for a development journal. Return a JSON array containing each input key exactly once, with no prose or new keys.' }] },
        contents: [{ parts: [{ text: JSON.stringify(summary) }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseJsonSchema: { type: 'array', minItems: selected.length, maxItems: selected.length, items: { type: 'string', enum: selected } },
          thinkingConfig: { thinkingLevel: 'MINIMAL' },
          maxOutputTokens: 256,
        },
      }),
    }).catch((error: unknown) => {
      if (signal.aborted || (error instanceof Error && error.name === 'TimeoutError')) throw new GeminiError('PROVIDER_TIMEOUT', undefined, 60);
      throw new GeminiError('PROVIDER_NETWORK', undefined, 60);
    });
    if (response.status === 429) throw new GeminiError('PROVIDER_RATE_LIMIT', response.status, await providerRetryAfter(response));
    if (response.status >= 500) {
      throw new GeminiError('PROVIDER_UNAVAILABLE', response.status, await providerRetryAfter(response) ?? 60);
    }
    if (!response.ok) throw new GeminiError('PROVIDER_CONFIG', response.status);

    const reply = await response.json().catch(() => {
      if (signal.aborted) throw new GeminiError('PROVIDER_TIMEOUT', response.status, 60);
      throw new GeminiError('PROVIDER_RESPONSE', response.status);
    });
    const candidate = reply?.candidates?.[0];
    const parts = candidate?.content?.parts;
    const text = candidate?.finishReason === 'STOP' && Array.isArray(parts)
      ? parts.flatMap(part => !part?.thought && typeof part?.text === 'string' ? [part.text] : []).join('')
      : '';
    let output: unknown;
    try { output = JSON.parse(text); }
    catch { throw new GeminiError('PROVIDER_RESPONSE', response.status); }
    if (!Array.isArray(output) || output.length !== selected.length || new Set(output).size !== output.length
      || !output.every(kind => typeof kind === 'string' && Object.hasOwn(summary, kind))) {
      throw new GeminiError('PROVIDER_RESPONSE', response.status);
    }
    return output;
  };
}
