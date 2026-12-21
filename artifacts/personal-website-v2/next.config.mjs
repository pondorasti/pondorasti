import rehypeHighlight from "rehype-highlight"
import remarkFrontmatter from "remark-frontmatter"
import nextMDX from "@next/mdx"
import PalettePlugin from "@palette.dev/webpack-plugin"

const withMDX = nextMDX({
  options: {
    remarkPlugins: [remarkFrontmatter],
    rehypePlugins: [rehypeHighlight],
  },
})

export default withMDX({
  images: {
    domains: ["alexandru.so"],
    // Static export for Cloudflare: no image optimization server.
    unoptimized: true,
  },

  // Support MDX files as pages:
  pageExtensions: ["mdx", "tsx", "ts", "jsx", "js"],

  // Palette config
  webpack(config) {
    config.plugins.push(
      new PalettePlugin({
        key: process.env.PALETTE_ASSET_KEY,
        include: [".next/static"],
      })
    )
    return config
  },
})
