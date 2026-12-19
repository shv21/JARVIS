import { execSync } from 'node:child_process';

/** Recreate a clean SQLite schema for the E2E database before the suite runs. */
export default function globalSetup() {
  execSync('npx prisma db push --skip-generate --force-reset', {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: 'file:./test.db' },
  });
}
