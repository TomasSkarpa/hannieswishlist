import assert from "node:assert/strict"
import { test } from "node:test"
import { clearLoginFailures, isLoginBlocked, recordLoginFailure } from "./login-limit.ts"
import { isPublicAddress, resolvePublicHost } from "./public-url.ts"
import { createSession, isCorrectLogin, isValidSession } from "./session.ts"

test("links into the home network are refused", async () => {
  for (const address of ["127.0.0.1", "10.0.1.5", "172.18.0.2", "192.168.0.176", "169.254.169.254", "100.126.43.60", "0.0.0.0", "::1", "::ffff:192.168.0.1", "::ffff:c0a8:1", "fd00::1", "fe80::1"]) {
    assert.equal(isPublicAddress(address), false, address)
  }
  for (const address of ["1.1.1.1", "91.109.38.74", "2606:4700::1111"]) {
    assert.equal(isPublicAddress(address), true, address)
  }
  for (const url of ["http://localhost:3000", "http://192.168.0.176:8123", "http://[::1]/", "http://2130706433/", "file:///etc/passwd"]) {
    await assert.rejects(resolvePublicHost(url), url)
  }
})

test("sessions cannot be forged and end when the password changes", () => {
  Object.assign(process.env, { AUTH_USERNAME: "hannie", AUTH_PASSWORD: "one", SESSION_SECRET: "s" })
  const session = createSession()!
  assert.equal(isValidSession(session), true)
  assert.equal(isValidSession(session.replace(/^\d/, "9")), false)
  assert.equal(isValidSession(session, Date.now() + 31 * 86_400_000), false)
  assert.equal(isCorrectLogin("hannie", "one"), true)
  assert.equal(isCorrectLogin("hannie", "two"), false)
  process.env.AUTH_PASSWORD = "two"
  assert.equal(isValidSession(session), false)
  delete process.env.SESSION_SECRET
  assert.equal(createSession(), null)
})

test("guessing passwords is stopped after ten failures", () => {
  for (let i = 0; i < 10; i++) {
    assert.equal(isLoginBlocked("a"), false)
    recordLoginFailure("a")
  }
  assert.equal(isLoginBlocked("a"), true)
  assert.equal(isLoginBlocked("b"), false)
  assert.equal(isLoginBlocked("a", Date.now() + 16 * 60_000), false)
  clearLoginFailures("a")
  assert.equal(isLoginBlocked("a"), false)
})
