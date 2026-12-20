export type AuthMode = "signin" | "signup";

export const MIN_PASSWORD_LENGTH = 8;

export interface AuthFormInput {
  mode: AuthMode;
  email: string;
  password: string;
  confirmPassword?: string;
}

export interface SupabaseAuthErrorLike {
  code?: string;
  message?: string;
  status?: number;
}

export interface SignUpDataLike {
  user?: { identities?: unknown[] | null } | null;
  session?: unknown | null;
}

/** Validate login / sign-up inputs before calling Supabase Auth. */
export function validateAuthForm(input: AuthFormInput): string | null {
  const email = input.email.trim();
  if (!email) return "Enter your email address.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return "That email address doesn't look right.";
  }
  if (!input.password) return "Enter your password.";

  if (input.mode === "signup") {
    if (input.password.length < MIN_PASSWORD_LENGTH) {
      return `Use at least ${MIN_PASSWORD_LENGTH} characters for your password.`;
    }
    if (input.confirmPassword !== undefined && input.password !== input.confirmPassword) {
      return "Your passwords don't match.";
    }
  }

  return null;
}

/**
 * Supabase protects against email enumeration when email confirmations are on
 * by returning a user object with an empty `identities` array and no session.
 */
export function isObfuscatedExistingUser(data: SignUpDataLike | null | undefined): boolean {
  return Boolean(
    data?.user &&
      !data.session &&
      Array.isArray(data.user.identities) &&
      data.user.identities.length === 0
  );
}

/** Translate Supabase Auth errors into concise, actionable messages. */
export function mapAuthError(mode: AuthMode, error: SupabaseAuthErrorLike | null | undefined): string {
  const code = (error?.code ?? "").toLowerCase();
  const msg = (error?.message ?? "").toLowerCase();
  const status = error?.status ?? 0;

  if (mode === "signup") {
    if (
      code === "user_already_exists" ||
      code === "email_exists" ||
      msg.includes("already registered") ||
      msg.includes("already exists")
    ) {
      return "There's already an account with that email. Sign in instead.";
    }
    if (code === "weak_password" || msg.includes("password should be")) {
      return "That password is too weak. Try a longer one with letters and numbers.";
    }
    if (code === "email_address_invalid" || msg.includes("invalid email")) {
      return "That email address doesn't look right.";
    }
    if (code === "signup_disabled" || msg.includes("signups not allowed")) {
      return "New accounts aren't open right now.";
    }
    if (code === "over_email_send_rate_limit" || msg.includes("rate limit")) {
      return "Too many confirmation emails were sent recently. Try again in a little while.";
    }
    if (status >= 500) {
      return "The Life OS server isn't responding right now. Try again in a minute.";
    }
    return error?.message || "Couldn't create your account. Check your details and try again.";
  }

  if (code === "email_not_confirmed" || msg.includes("email not confirmed")) {
    return "Confirm your email first, then sign in.";
  }
  if (code === "invalid_credentials" || msg.includes("invalid login credentials")) {
    return "That email and password don't match.";
  }
  if (code === "over_request_rate_limit" || status === 429) {
    return "Too many sign-in attempts. Wait a moment and try again.";
  }
  if (status >= 500) {
    return "The Life OS server isn't responding right now. Try again in a minute.";
  }
  return "That email and password don't match.";
}

/** Only allow same-origin relative paths for post-auth redirects. */
export function sanitizeNextPath(next: string | null | undefined, fallback = "/app"): string {
  if (!next) return fallback;
  if (next.startsWith("/") && !next.startsWith("//") && !next.includes("\\")) {
    return next;
  }
  return fallback;
}
