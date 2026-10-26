export class ProviderError extends Error {
  constructor(
    message: string,
    readonly statusCode = 502,
    readonly retryAfterMs?: number,
    readonly retryable = true,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  maxAttempts = 3,
  baseDelayMs = 600,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (error instanceof ProviderError) {
        const { statusCode } = error;
        if (
          !error.retryable ||
          [400, 401, 402, 403, 404].includes(statusCode)
        ) {
          throw error;
        }
      }
      if (attempt < maxAttempts - 1) {
        const jitter = 0.75 + Math.random() * 0.5;
        const retryAfterMs =
          error instanceof ProviderError ? error.retryAfterMs : undefined;
        const delayMs = Math.min(
          300_000,
          retryAfterMs ?? baseDelayMs * 2 ** attempt * jitter,
        );
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }
  throw lastError;
}
