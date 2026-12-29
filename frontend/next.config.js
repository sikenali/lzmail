const nextConfig = {
  outputFileTracingRoot: process.cwd(),
  output: 'export',
  images: {
    unoptimized: true,
  },
  // 限制 next build 的 worker 数：本机内存 commit 余量有限（Committed_AS 接近 CommitLimit），
  // 默认按 os.cpus() 起满量 worker 会在编译/导出阶段内存尖峰被系统 SIGKILL。
  // 2 个 worker 显著降低峰值内存，产物不变，仅构建稍慢但稳定可靠。
  experimental: {
    cpus: 2,
  },
}

module.exports = nextConfig
