export type CarvedErrorCode =
  | 'INVALID_INPUT'
  | 'USER_NOT_FOUND'
  | 'ORGANIZATION'
  | 'RATE_LIMITED'
  | 'UNAUTHORIZED'
  | 'GITHUB_API'
  | 'BAD_RESPONSE'
  | 'UNKNOWN_RULES';

/** An expected failure with a stable code and a message that is safe to show to users. */
export class CarvedError extends Error {
  override readonly name = 'CarvedError';

  constructor(
    readonly code: CarvedErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
  }
}
