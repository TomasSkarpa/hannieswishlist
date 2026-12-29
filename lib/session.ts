import { createHmac, timingSafeEqual } from "node:crypto"
import type { NextRequest } from "next/server"

export const SESSION_COOKIE = "wishlist-auth"
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30

function sign(payload: string): string | null {
  const { AUTH_USERNAME, AUTH_PASSWORD, SESSION_SECRET } = process.env
  if (!AUTH_USERNAME || !AUTH_PASSWORD || !SESSION_SECRET) return null
  // The password is part of the key, so changing it signs everyone out.
  return createHmac("sha256", `${SESSION_SECRET}\n${AUTH_USERNAME}\n${AUTH_PASSWORD}`)
    .update(`wishlist-session:${payload}`)
    .digest("base64url")
}

export function isCorrectLogin(username: unknown, password: unknown): boolean {
  const { AUTH_USERNAME, AUTH_PASSWORD } = process.env
  if (!AUTH_USERNAME || !AUTH_PASSWORD) return false
  const userMatches = sameText(String(username), AUTH_USERNAME)
  return sameText(String(password), AUTH_PASSWORD) && userMatches
}

function sameText(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

export function createSession(now = Date.now()): string | null {
  const signature = sign(String(now))
  return signature && `${now}.${signature}`
}

export function isValidSession(token: string | undefined, now = Date.now()): boolean {
  const [issuedAt, signature] = (token ?? "").split(".")
  if (!issuedAt || !signature) return false
  const expected = sign(issuedAt)
  if (!expected || !sameText(signature, expected)) return false
  const age = now - Number(issuedAt)
  return age >= 0 && age < SESSION_MAX_AGE_SECONDS * 1000
}

export function isSignedIn(request: NextRequest): boolean {
  return isValidSession(request.cookies.get(SESSION_COOKIE)?.value)
}
