import path from 'node:path';
import type { NextConfig } from 'next';
const nextConfig: NextConfig = { outputFileTracingRoot: process.cwd(), async rewrites() { return { beforeFiles: [{ source: '/mcp', destination: '/api/mcp' }] }; } };
export default nextConfig;
