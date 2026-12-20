import test from "node:test";
import assert from "node:assert/strict";
import {
  isObfuscatedExistingUser,
  mapAuthError,
  sanitizeNextPath,
  validateAuthForm,
} from "./auth-errors";

test("validateAuthForm rejects empty or malformed emails", () => {
  assert.match(validateAuthForm({ mode: "signin", email: "  ", password: "secret" }) ?? "", /email/i);
  assert.match(validateAuthForm({ mode: "signup", email: "not-an-email", password: "password123", confirmPassword: "password123" }) ?? "", /email/i);
});

test("validateAuthForm enforces 8-char password and matching confirmation on signup", () => {
  assert.match(
    validateAuthForm({ mode: "signup", email: "ada@example.com", password: "short", confirmPassword: "short" }) ?? "",
    /at least 8/i
  );
  assert.match(
    validateAuthForm({ mode: "signup", email: "ada@example.com", password: "password123", confirmPassword: "password999" }) ?? "",
    /don't match/i
  );
  assert.equal(
    validateAuthForm({ mode: "signup", email: "ada@example.com", password: "password123", confirmPassword: "password123" }),
    null
  );
  // Sign-in allows any non-empty password (legacy accounts may be shorter)
  assert.equal(validateAuthForm({ mode: "signin", email: "ada@example.com", password: "short" }), null);
});

test("isObfuscatedExistingUser detects Supabase anti-enumeration empty identities", () => {
  assert.equal(isObfuscatedExistingUser({ user: { identities: [] }, session: null }), true);
  assert.equal(isObfuscatedExistingUser({ user: { identities: [{ id: "1" }] }, session: null }), false);
  assert.equal(isObfuscatedExistingUser({ user: { identities: [] }, session: { access_token: "ok" } }), false);
});

test("mapAuthError translates signup and signin error codes cleanly", () => {
  assert.match(mapAuthError("signup", { code: "user_already_exists" }), /already an account/i);
  assert.match(mapAuthError("signup", { code: "weak_password" }), /weak/i);
  assert.match(mapAuthError("signup", { code: "over_email_send_rate_limit" }), /confirmation emails/i);
  assert.match(mapAuthError("signin", { code: "email_not_confirmed" }), /confirm your email/i);
  assert.match(mapAuthError("signin", { code: "invalid_credentials" }), /don't match/i);
  assert.match(mapAuthError("signin", { status: 503 }), /server isn't responding/i);
});

test("sanitizeNextPath blocks open redirects and preserves safe relative routes", () => {
  assert.equal(sanitizeNextPath("/gate/abc/dashboard"), "/gate/abc/dashboard");
  assert.equal(sanitizeNextPath("/app"), "/app");
  assert.equal(sanitizeNextPath("//evil.com/phish"), "/app");
  assert.equal(sanitizeNextPath("https://evil.com"), "/app");
  assert.equal(sanitizeNextPath("/\\evil.com"), "/app");
  assert.equal(sanitizeNextPath(null), "/app");
});
