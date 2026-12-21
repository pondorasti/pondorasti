import Head from "next/head"
import { NextSeo } from "next-seo"

// Temporary minimal homepage. To restore the old site, revert the commit that added this file.
const blurb = "I'm a founder living in San Francisco, currently vibe coding out the kazoo."

export default function HoldingPage(): JSX.Element {
  return (
    <>
      <NextSeo
        title="Alexandru Ţurcanu"
        description={blurb}
        canonical="https://alexandru.so/"
        openGraph={{ type: "website", locale: "en_IE", url: "https://alexandru.so/", site_name: "Alexandru Ţurcanu" }}
        twitter={{ site: "@pondorasti", cardType: "summary_large_image" }}
      />
      <Head>
        <meta name="theme-color" content="#000000" />
        <style>{"html, body { background: #000 !important; }"}</style>
      </Head>
      <main className="fixed inset-0 bg-black selection:bg-neutral-700 selection:text-white">
        <p className="absolute bottom-8 left-6 max-w-[calc(100%-3rem)] text-[15px] leading-relaxed text-neutral-300 antialiased sm:bottom-10 sm:left-9 sm:text-base">
          I&apos;m a founder living in San Francisco,
          <br className="hidden sm:inline" /> currently vibe coding out the kazoo.
        </p>
      </main>
    </>
  )
}
