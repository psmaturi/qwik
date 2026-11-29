/** Business-rule errors. The API maps `status` straight to the HTTP status code. */
export class DomainError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export const domainNotFound = (what: string) => new DomainError(404, "NOT_FOUND", `${what} not found`);
