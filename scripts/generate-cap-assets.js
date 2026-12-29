#!/usr/bin/env node
/**
 * 从 favicon.svg 生成 Capacitor 移动端应用图标资源（assets/ 三件套）。
 *
 * 产物供 @capacitor/assets 的 `npx capacitor-assets generate --android|--ios`
 * 使用，替换 Capacitor 模板默认的旧红信封图标为「白猫红信封」新设计。
 *
 * 用法:
 *   node scripts/generate-cap-assets.js [输出目录] [源svg路径]
 *
 * 默认: 输出到 ./assets，源为 ../frontend/public/favicon.svg（相对脚本所在仓库根）。
 * 输出目录应位于 Capacitor 工程根（含 capacitor.config.json）下，即 CI 的 mobile/ 目录。
 *
 * sharp 从当前工作目录解析（CI 中 mobile/node_modules 已含 @capacitor/assets -> sharp 依赖），
 * 因此本脚本可在任意位置执行，只要 cwd 是安装了 @capacitor/assets 的工程目录。
 */
'use strict'

const path = require('path')
const fs = require('fs')
const { createRequire } = require('module')

// 基于 cwd 解析依赖，避免受脚本自身位置影响
const req = createRequire(path.join(process.cwd(), '__cap_noop__.js'))

// 与 PWA manifest 背景色保持一致
const BG = { r: 244, g: 247, b: 250, alpha: 1 } // #F4F7FA
// 自适应图标前景安全区：内容缩小到画布约 58%，避免 Android 圆形/圆角遮罩裁到猫耳/信封
const FOREGROUND_SCALE = 590

async function main() {
  const outDir = path.resolve(process.argv[2] || 'assets')
  const svgPath = path.resolve(process.argv[3] || path.join(__dirname, '..', 'frontend', 'public', 'favicon.svg'))

  if (!fs.existsSync(svgPath)) {
    console.error(`[generate-cap-assets] 源 SVG 不存在: ${svgPath}`)
    process.exit(1)
  }
  const sharp = req('sharp')
  const svg = fs.readFileSync(svgPath)

  fs.mkdirSync(outDir, { recursive: true })

  // icon-background: 纯色背景
  await sharp({ create: { width: 1024, height: 1024, channels: 4, background: BG } })
    .png()
    .toFile(path.join(outDir, 'icon-background.png'))

  // icon-foreground: 透明背景 + 内容居中缩小（adaptive safe zone）
  const fg = await sharp(svg).resize(FOREGROUND_SCALE, FOREGROUND_SCALE).png().toBuffer()
  await sharp({ create: { width: 1024, height: 1024, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: fg, gravity: 'center' }])
    .png()
    .toFile(path.join(outDir, 'icon-foreground.png'))

  // icon-only: 全幅图标 + 背景色（旧版 Android / legacy iOS）
  const full = await sharp(svg).resize(1024, 1024).png().toBuffer()
  await sharp({ create: { width: 1024, height: 1024, channels: 4, background: BG } })
    .composite([{ input: full, gravity: 'center' }])
    .png()
    .toFile(path.join(outDir, 'icon-only.png'))

  console.log(`[generate-cap-assets] 已生成图标资源到 ${outDir}（来源 ${svgPath}）`)
}

main().catch((e) => {
  console.error('[generate-cap-assets] 失败:', e)
  process.exit(1)
})
