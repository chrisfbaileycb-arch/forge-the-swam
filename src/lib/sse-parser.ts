import { safeJsonParse } from '../vendor/ruflo/json-security';

export interface ParsedSseEvent {
  textDelta?: string;
  done?: boolean;
  error?: string;
}

/**
 * Parses incremental SSE buffers for both OpenAI-compatible (OpenRouter, Groq, Custom)
 * and native Cohere v2 streaming responses.
 */
export class IncrementalSseParser {
  private buffer = '';
  private currentEventType: string | null = null;
  private finishedCleanly = false;
  private sawAnyContent = false;

  get isFinishedCleanly(): boolean {
    return this.finishedCleanly;
  }

  get hasContent(): boolean {
    return this.sawAnyContent;
  }

  pushChunk(chunk: string): ParsedSseEvent[] {
    this.buffer += chunk.replace(/\r\n/g, '\n');
    const events: ParsedSseEvent[] = [];

    let boundary = this.buffer.indexOf('\n\n');
    while (boundary !== -1) {
      const rawBlock = this.buffer.slice(0, boundary);
      this.buffer = this.buffer.slice(boundary + 2);
      const parsed = this.parseBlock(rawBlock);
      if (parsed) {
        events.push(parsed);
      }
      boundary = this.buffer.indexOf('\n\n');
    }

    return events;
  }

  flush(): ParsedSseEvent[] {
    const events: ParsedSseEvent[] = [];
    const remaining = this.buffer.trim();
    this.buffer = '';
    if (remaining) {
      const parsed = this.parseBlock(remaining);
      if (parsed) {
        events.push(parsed);
      }
    }
    return events;
  }

  private parseBlock(block: string): ParsedSseEvent | null {
    const lines = block.split('\n');
    const dataLines: string[] = [];
    let eventName: string | null = null;

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith(':')) continue;
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }

    this.currentEventType = eventName;
    if (dataLines.length === 0) return null;

    const payload = dataLines.join('\n');
    if (payload === '[DONE]') {
      this.finishedCleanly = true;
      return { done: true };
    }

    try {
      const json = safeJsonParse<Record<string, unknown>>(payload);

      // Upstream error envelope
      if (json.error) {
        const errObj = json.error as Record<string, unknown> | string;
        const msg =
          typeof errObj === 'string'
            ? errObj
            : typeof errObj.message === 'string'
              ? errObj.message
              : 'Upstream provider returned a stream error.';
        return { error: msg };
      }

      // Native Cohere v2 streaming format
      const eventType = (typeof json.type === 'string' ? json.type : this.currentEventType) ?? '';
      if (eventType === 'content-delta') {
        const delta = json.delta as { message?: { content?: { text?: string } } } | undefined;
        const text = delta?.message?.content?.text;
        if (typeof text === 'string' && text.length > 0) {
          this.sawAnyContent = true;
          return { textDelta: text };
        }
        return null;
      }
      if (eventType === 'message-end') {
        this.finishedCleanly = true;
        return { done: true };
      }

      // OpenAI-compatible format (OpenRouter, Groq, Custom)
      const choices = json.choices as Array<{
        delta?: { content?: string };
        finish_reason?: string | null;
      }> | undefined;

      if (Array.isArray(choices) && choices.length > 0) {
        const first = choices[0];
        const content = first?.delta?.content;
        const finishReason = first?.finish_reason;
        if (finishReason) {
          this.finishedCleanly = true;
        }
        if (typeof content === 'string' && content.length > 0) {
          this.sawAnyContent = true;
          return { textDelta: content, done: Boolean(finishReason) };
        }
        if (finishReason) {
          return { done: true };
        }
      }
    } catch {
      return { error: 'Malformed SSE chunk received from provider stream.' };
    }

    return null;
  }
}
