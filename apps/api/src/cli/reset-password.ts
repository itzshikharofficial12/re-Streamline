/**
 * Operator CLI: reset a user's password directly in the database.
 *
 * Usage (from repo root):
 *   pnpm --filter @streamline/api reset-password <email-or-username>
 *
 * The new password is read from a hidden prompt (or the NEW_PASSWORD env var for
 * non-interactive use). It is never accepted as a CLI argument so it does not
 * end up in shell history. All existing refresh sessions for the user are revoked.
 */
import dotenv from 'dotenv';
import path from 'node:path';
import { hashPassword } from '@streamline/auth';
import { prisma } from '@streamline/database';
import { passwordSchema } from '@streamline/validation';
import { promptHidden } from './prompt.js';

dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
dotenv.config();

async function main(): Promise<number> {
  const identifier = process.argv[2]?.trim().toLowerCase();
  if (!identifier) {
    console.error('Usage: reset-password <email-or-username>');
    return 1;
  }

  const user = await prisma.user.findFirst({
    where: { OR: [{ email: identifier }, { username: process.argv[2].trim() }] }
  });
  if (!user) {
    console.error(`No user found for "${identifier}".`);
    return 1;
  }

  let password = process.env.NEW_PASSWORD;
  if (!password) {
    password = await promptHidden(`New password for ${user.email}: `);
    const confirm = await promptHidden('Confirm new password: ');
    if (password !== confirm) {
      console.error('Passwords do not match. Nothing changed.');
      return 1;
    }
  }

  const parsed = passwordSchema.safeParse(password);
  if (!parsed.success) {
    console.error(parsed.error.issues.map((i) => i.message).join('\n'));
    return 1;
  }

  const passwordHash = await hashPassword(parsed.data);
  const [, revoked] = await prisma.$transaction([
    prisma.user.update({ where: { id: user.id }, data: { passwordHash } }),
    prisma.refreshSession.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: new Date() }
    })
  ]);

  console.log(
    `Password reset for ${user.email} (${user.username}). Revoked ${revoked.count} active session(s).`
  );
  return 0;
}

main()
  .then((code) => process.exit(code))
  .catch((err) => {
    console.error('Reset failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
