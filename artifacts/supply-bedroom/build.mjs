import { build } from "esbuild"
import fs from "node:fs"
let art = JSON.parse(fs.readFileSync("art.json"))
let bundle = await build({
  entryPoints: ["main.ts"],
  bundle: true,
  minify: true,
  write: false,
  loader: { ".bin": "binary" },
  legalComments: "inline"
})
let html = fs
  .readFileSync("page.html", "utf8")
  .replaceAll("@logo", art.logo)
  .replace("@sans", art.sans)
  .replace("@pixel", art.pixel)
  .replace("@bundle", () => bundle.outputFiles[0].text.replaceAll("</script", "<\\/script"))
fs.mkdirSync("dist", { recursive: true })
fs.writeFileSync(
  "dist/index.html",
  html +
    "\n<!--" +
    ["three", "@fontsource/jersey-10", "@fontsource-variable/geist"]
      .map((p) => fs.readFileSync("node_modules/" + p + "/LICENSE", "utf8"))
      .join("\n")
      .replaceAll("--", "—") +
    "-->"
)
