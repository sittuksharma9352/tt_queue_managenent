/**
 * Creates the first admin (or promotes an existing user) and ensures default settings exist.
 *
 * Values come from SEED_ADMIN_NAME, SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD (env vars or server/.env).
 * Anything missing is asked for in the terminal (password typed hidden), so it never has to be
 * written on a command line.
 *   npm run seed:admin   (production build: npm run seed:admin:prod)   or   start.cmd admin
 */
import { createInterface } from 'node:readline/promises';
import { ZodError } from 'zod';
import { getEnv } from '../config/env.js';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { UserModel } from '../models/User.js';
import { hashPassword } from '../services/authService.js';
import { logActivity } from '../services/activityLogService.js';
import { getSettings } from '../services/settingsService.js';
import { passwordSchema, registerSchema } from '../validators/authSchemas.js';

/** Returns the env value, or asks for it in the terminal (hidden for passwords). */
async function valueOrAsk(envKey: string, label: string, hidden = false): Promise<string> {
  const fromEnv = process.env[envKey]?.trim();
  if (fromEnv) {
    console.log(`${label}: ${hidden ? '******' : fromEnv}  (from .env)`);
    return fromEnv;
  }
  if (!process.stdin.isTTY) throw new Error(`${envKey} is not set (add it to server/.env or run this in a terminal)`);
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  let muted = false;
  if (hidden) {
    // Echo nothing while the password is typed.
    const out = rl as unknown as { _writeToOutput: (s: string) => void };
    out._writeToOutput = (s: string) => {
      if (!muted) process.stdout.write(s);
    };
  }
  process.stdout.write(`${label}: `);
  muted = true;
  const answer = await rl.question('');
  muted = false;
  if (hidden) process.stdout.write('\n');
  rl.close();
  return answer.trim();
}

async function main() {
  const env = getEnv();
  const email = await valueOrAsk('SEED_ADMIN_EMAIL', 'Admin email');
  const name = await valueOrAsk('SEED_ADMIN_NAME', 'Full name');
  let password = process.env.SEED_ADMIN_PASSWORD;
  if (password) {
    console.log('Password: ******  (from .env)');
  } else {
    password = await valueOrAsk('SEED_ADMIN_PASSWORD', 'Password (8+ chars, a letter and a number)', true);
    const again = await valueOrAsk('SEED_ADMIN_PASSWORD_CONFIRM', 'Confirm password', true);
    if (again !== password) throw new Error('Passwords do not match');
  }
  const input = registerSchema.parse({ name, email, password });
  passwordSchema.parse(input.password);

  await connectDatabase(env.MONGODB_URI, env.MONGODB_DB_NAME);
  await getSettings();

  const existing = await UserModel.findOne({ email: input.email });
  if (existing) {
    if (existing.role !== 'ADMIN') {
      existing.role = 'ADMIN';
      await existing.save();
      await logActivity({ action: 'USER_UPDATED', userId: existing._id, newState: { role: 'ADMIN' }, message: 'Promoted by seed script' });
      console.log(`[seed] promoted existing user ${existing.email} to ADMIN`);
    } else {
      console.log(`[seed] admin ${existing.email} already exists, nothing to do`);
    }
  } else {
    const admin = await UserModel.create({
      ...input,
      password: await hashPassword(input.password, env.BCRYPT_ROUNDS),
      role: 'ADMIN',
    });
    await logActivity({ action: 'USER_REGISTERED', userId: admin._id, message: 'Admin created by seed script' });
    console.log(`[seed] created admin ${admin.email}`);
  }
  await disconnectDatabase();
}

main().catch(async (err) => {
  const message = err instanceof ZodError ? err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') : err instanceof Error ? err.message : err;
  console.error('[seed] failed:', message);
  await disconnectDatabase().catch(() => undefined);
  process.exit(1);
});
