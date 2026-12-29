// Slows down password guessing. Kept in memory: there is one server process.
const WINDOW_MS = 15 * 60_000
const MAX_FAILURES = 10

const failures = new Map<string, { count: number; until: number }>()

export function isLoginBlocked(client: string, now = Date.now()): boolean {
  const entry = failures.get(client)
  return entry !== undefined && entry.until > now && entry.count >= MAX_FAILURES
}

export function recordLoginFailure(client: string, now = Date.now()) {
  for (const [key, entry] of failures) if (entry.until <= now) failures.delete(key)
  const entry = failures.get(client)
  if (entry) entry.count++
  else failures.set(client, { count: 1, until: now + WINDOW_MS })
}

export function clearLoginFailures(client: string) {
  failures.delete(client)
}
