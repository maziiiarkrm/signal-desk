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
const result = spawnSync(executable, commandArgs, {
  cwd: apiDirectory,
  env: process.env,
  stdio: 'inherit',
});

if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
