/** @type {import('next').NextConfig} */
const nextConfig = {
  // output: 'standalone', // Disabled: causes copyfile errors in monorepo; Vercel handles output
  transpilePackages: ['@coral-xyz/anchor'],
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-DNS-Prefetch-Control', value: 'on' },
          {
            key: 'Content-Security-Policy',
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
              "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
              "style-src-elem 'self' 'unsafe-inline' https://fonts.googleapis.com",
              "font-src 'self' https://fonts.gstatic.com",
              "img-src 'self' data: blob: https://raw.githubusercontent.com https://pump.fun https://tokens.jup.ag https://arweave.net https://cf-ipfs.com https://*.cloudfront.net",
              "connect-src 'self' https://*.rpcpool.com https://*.helius-rpc.com https://api.mainnet-beta.solana.com wss://*.rpcpool.com wss://*.helius-rpc.com https://tokens.jup.ag https://api.solana.fm",
              "frame-src 'none'",
              "object-src 'none'",
              "base-uri 'self'",
            ].join('; '),
          },
        ],
      },
    ];
  },
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'raw.githubusercontent.com', pathname: '/solana-labs/token-list/**' },
      { protocol: 'https', hostname: 'pump.fun' },
      { protocol: 'https', hostname: 'tokens.jup.ag' },
      { protocol: 'https', hostname: 'arweave.net' },
      { protocol: 'https', hostname: 'cf-ipfs.com' },
      { protocol: 'https', hostname: '*.cloudfront.net' },
    ],
  },
  webpack: (config, { isServer }) => {
    if (!isServer) {
      config.resolve.fallback = {
        ...config.resolve.fallback,
        crypto: 'crypto-browserify',
        stream: 'stream-browserify',
        buffer: 'buffer',
        vm: false,
        fs: false,
        path: false,
        os: false,
      };
    }
    return config;
  },
};

export default nextConfig;
