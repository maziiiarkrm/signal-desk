import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants';
import { config } from 'dotenv';

config({ path: '../../.env' });

const nextConfig = (phase: string): NextConfig => ({
  distDir: phase === PHASE_DEVELOPMENT_SERVER ? '.next-dev' : '.next',
  transpilePackages: ['@cti/shared'],
});
export default nextConfig;
