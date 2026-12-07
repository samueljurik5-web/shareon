import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  UPLOAD_DIR: z.string().default('uploads'),
  UPLOAD_MAX_BYTES: z.coerce.number().int().positive().default(5 * 1024 * 1024),
  STORAGE_PROVIDER: z.enum(['database', 'local']).default('database'),
  // Single-service deployment: absolute or cwd-relative path to the built client (client/dist).
  CLIENT_DIST_DIR: z.string().optional(),
  RATE_LIMIT_ENABLED: z
    .string()
    .default('true')
    .transform((v) => v === 'true'),
  // Built-in demo accounts (public password) are blocked in production unless explicitly allowed.
  ALLOW_DEMO_LOGIN: z
    .string()
    .default('false')
    .transform((v) => v === 'true'),
  // E-mail notifications (optional). Without RESEND_API_KEY no e-mails are sent.
  RESEND_API_KEY: z.string().optional(),
  MAIL_FROM: z.string().optional(),
  /** Comma-separated e-mails of accounts that are admins (set in Render). Applied at login and registration. */
  ADMIN_EMAILS: z.string().optional(),
  /** AI help chat (optional). Free key from Google AI Studio; without it the chat points users to e-mail. */
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default('gemini-flash-latest'),
  /** Public URL used in e-mail links; Render sets RENDER_EXTERNAL_URL automatically. */
  PUBLIC_APP_URL: z.string().url().optional(),
  RENDER_EXTERNAL_URL: z.string().url().optional(),
  // Payments – only "mock" exists. A real provider must be implemented before production use.
  PAYMENT_PROVIDER: z.enum(['mock']).default('mock'),
  // Real insurance – ALL of these must be set (and legally reviewed) before INSURANCE mode can be enabled.
  INSURANCE_PROVIDER_NAME: z.string().optional(),
  INSURANCE_CONTRACT_REFERENCE: z.string().optional(),
  INSURANCE_TERMS_URL: z.string().url().optional(),
  INSURANCE_LEGAL_REVIEW_APPROVED: z
    .string()
    .default('false')
    .transform((v) => v === 'true'),
});

// Treat empty strings (e.g. `INSURANCE_TERMS_URL=`) as unset.
const raw = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== ''));
const parsed = schema.safeParse(raw);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  throw new Error('Invalid environment configuration');
}

if (parsed.data.NODE_ENV === 'production' && parsed.data.JWT_SECRET.startsWith('dev-only')) {
  throw new Error('Refusing to start in production with a development JWT_SECRET');
}

export const env = parsed.data;

export const isInsuranceProviderConfigured = (): boolean =>
  Boolean(
    env.INSURANCE_PROVIDER_NAME &&
      env.INSURANCE_CONTRACT_REFERENCE &&
      env.INSURANCE_TERMS_URL &&
      env.INSURANCE_LEGAL_REVIEW_APPROVED,
  );
