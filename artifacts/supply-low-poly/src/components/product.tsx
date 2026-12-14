import { byline, type ProductSummary } from "../lib/product"

/**
 * The brand (or a book's author) on its own smaller, muted line above the name. Both sit in the
 * heading, so it still reads "Brand Name".
 */
export function ProductTitle({
  product,
  as: Heading,
  className,
  brandClassName,
  nameClassName
}: {
  product: Pick<ProductSummary, "brand" | "author" | "name">
  as: "h1" | "h2"
  className?: string
  brandClassName?: string
  nameClassName?: string
}) {
  const line = byline(product)
  return (
    <Heading className={className}>
      {line && (
        <>
          <span className={`brand block ${brandClassName ?? ""}`}>{line}</span>{" "}
        </>
      )}
      <span className={`block ${nameClassName ?? ""}`}>{product.name}</span>
    </Heading>
  )
}
