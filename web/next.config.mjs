/** @type {import("next").NextConfig} */
const nextConfig = {
  async redirects() {
    return [{ source: "/world", destination: "/", permanent: true }];
  },
};

export default nextConfig;
