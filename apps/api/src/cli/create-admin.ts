/**
 * Operator CLI: create an admin user (or promote an existing one).
 *
 * Usage (from repo root):
 *   pnpm --filter @streamline/api create-admin <email> <username> [--super]
 *
 * --super makes the account a SUPER_ADMIN (manages staff and sees the audit log).
 * - If a user with that email already exists, it is promoted (ADMIN or SUPER_ADMIN) and its
 *   password is left unchanged (use reset-password to change it).
 * - Otherwise a new staff user is created. The password comes from a hidden
 *   prompt, or the NEW_PASSWORD env var for non-interactive use.
 */
import dotenv from 'dotenv';
import path from 'node:path';
import { hashPassword } from '@streamline/auth';
import { prisma } from '@streamline/database';
import { emailSchema, passwordSchema, usernameSchema } from '@streamline/validation';
import { promptHidden } from './prompt.js';

dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
dotenv.config();

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  const role = args.includes('--super') ? 'SUPER_ADMIN' : 'ADMIN';
  const [rawEmail, rawUsername] = args.filter((a) => !a.startsWith('--'));
  if (!rawEmail) {
    console.error('Usage: create-admin <email> <username> [--super]');
    return 1;
  }

  const email = emailSchema.safeParse(rawEmail);
  if (!email.success) {
    console.error(email.error.issues.map((i) => i.message).join('\n'));
    return 1;
  }

  const existing = await prisma.user.findUnique({ where: { email: email.data } });
  if (existing) {
    await prisma.user.update({ where: { id: existing.id }, data: { role } });
    console.log(`Promoted existing user ${existing.email} (${existing.username}) to ${role}.`);
    return 0;
  }

  const username = usernameSchema.safeParse(rawUsername);
  if (!username.success) {
    console.error(
      rawUsername
        ? username.error.issues.map((i) => i.message).join('\n')
        : 'A username is required for a new admin.'
    );
    return 1;
  }
  if (await prisma.user.findUnique({ where: { username: username.data } })) {
    console.error(`Username "${username.data}" is already taken.`);
    return 1;
  }

  let password = process.env.NEW_PASSWORD;
  if (!password) {
    password = await promptHidden(`Password for new admin ${email.data}: `);
    const confirm = await promptHidden('Confirm password: ');
    if (password !== confirm) {
      console.error('Passwords do not match. Nothing created.');
      return 1;
    }
  }
  const parsed = passwordSchema.safeParse(password);
  if (!parsed.success) {
    console.error(parsed.error.issues.map((i) => i.message).join('\n'));
    return 1;
  }

  const user = await prisma.user.create({
    data: {
      email: email.data,
      username: username.data,
      passwordHash: await hashPassword(parsed.data),
      role
    }
  });
  console.log(`Created ${role} user ${user.email} (${user.username}).`);
  return 0;
}

main()
  .then((code) => process.exit(code))
  .catch((err) => {
    console.error('create-admin failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
