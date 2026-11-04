import { config } from 'dotenv';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const apiDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '..');
config({ path: resolve(apiDirectory, '../../.env') });

const [command, ...args] = process.argv.slice(2);
if (!command) throw new Error('A Prisma command is required.');
const isDatabaseTest = command === 'test-db';
const isProviderIntegration = command === 'test-providers';
const executable = resolve(
  apiDirectory,
  command === 'seed'
    ? 'node_modules/.bin/tsx'
    : isDatabaseTest || isProviderIntegration
      ? 'node_modules/.bin/vitest'
      : 'node_modules/.bin/prisma',
);
const commandArgs =
  command === 'seed'
    ? [resolve(apiDirectory, 'prisma/seed.ts')]
    : isDatabaseTest
      ? ['run']
      : isProviderIntegration
        ? ['run', 'src/providers/provider.integration.test.ts']
        : [command, ...args];
if (isDatabaseTest) process.env.RUN_DB_INTEGRATION = 'true';
if (isProviderIntegration) process.env.RUN_PROVIDER_INTEGRATION = 'true';
if (isDatabaseTest) {
  // Database integration tests inject requests directly and do not use the web proxy token.
  process.env.API_ACCESS_TOKEN = '';
  for (const name of [
    'PUMPFOMO_API_KEY',
    'FOMO_API_KEY',
    'X_API_BEARER_TOKEN',
    'BITQUERY_API_TOKEN',
    'PUMP_API_KEY',
    'PUMP_API_BASE_URL',
    'PUMPDEV_API_KEY',
    'PUMPDEV_STREAM_ENABLED',
    'HELIUS_API_KEY',
    'SOLANA_RPC_URL',
    'ROBINHOOD_RPC_URL',
    'X_OAUTH_CLIENT_ID',
    'X_OAUTH_CLIENT_SECRET',
    'X_OAUTH_REDIRECT_URI',
    'EMAIL_DELIVERY_ENDPOINT',
    'EMAIL_DELIVERY_TOKEN',
    'RESEND_API_KEY',
    'EMAIL_DELIVERY_PROVIDER',
    'EMAIL_FROM_ADDRESS',
    'GMAIL_USER',
    'GMAIL_APP_PASSWORD',
    'TELEGRAM_BOT_TOKEN',
  ])
    process.env[name] = '';
}
const result = spawnSync(executable, commandArgs, {
  cwd: apiDirectory,
  env: process.env,
  stdio: 'inherit',
});

if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
