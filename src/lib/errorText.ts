/** The reason an error gives. The database sends plain objects with a message, not Error objects. */
export function errorText(err: unknown, fallback: string): string {
  const message = typeof err === 'object' && err !== null && 'message' in err ? err.message : undefined
  return typeof message === 'string' && message ? message : fallback
}
