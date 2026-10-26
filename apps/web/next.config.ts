import type { NextConfig } from 'next';
import { config } from 'dotenv';

config({ path: '../../.env' });

const nextConfig: NextConfig = {
  transpilePackages: ['@cti/shared'],
};
export default nextConfig;
