import { z } from 'zod';

// bcrypt only uses the first 72 bytes, so we cap length to avoid silent truncation.
export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .refine((v) => Buffer.byteLength(v, 'utf8') <= 72, 'Password is too long (max 72 bytes)')
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), 'Password must contain at least one letter and one number');

/** Digits only. Indian numbers are stored without +91 / leading 0 so every way of typing them matches. */
export function normalizePhone(raw: string): string {
  let d = raw.replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return d;
}

const blankToUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);

export const registerSchema = z
  .object({
    name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
    email: z.preprocess(blankToUndefined, z.string().trim().toLowerCase().max(254).email('Invalid email address').optional()),
    phone: z.preprocess(
      blankToUndefined,
      z
        .string()
        .max(25)
        .transform(normalizePhone)
        .refine((v) => /^\d{10,15}$/.test(v), 'Enter a valid phone number')
        .optional(),
    ),
    password: passwordSchema,
  })
  .refine((v) => v.email || v.phone, { message: 'Enter an email or a phone number', path: ['email'] });
export type RegisterInput = z.infer<typeof registerSchema>;

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(20).max(200),
  password: passwordSchema,
});
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const loginSchema = z.object({
  // Email or phone number (older accounts may also use their employee ID).
  identifier: z.string().trim().min(2).max(254),
  password: z.string().min(1).max(200),
});
export type LoginInput = z.infer<typeof loginSchema>;
