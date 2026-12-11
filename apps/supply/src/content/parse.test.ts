import { describe, expect, it } from "vite-plus/test"
import { parseItem, renderNotes, shortAuthor } from "./parse"

const images =
  (...files: string[]) =>
  (file: string) =>
    files.includes(file) ? `/images/${file}` : undefined

const item = (front: string, notes = "") => `---\n${front}\n---\n${notes}`

describe("content items", () => {
  it("parses front matter and renders notes", () => {
    const parsed = parseItem(
      "desk-lamp",
      item(
        'brand: Anglepoise\nname: "Desk Lamp: Mk 2"\nvariant: Brass\nstatus: owned\ntag: office\nlink: https://example.com/lamp',
        "- **Bulb:** LED"
      ),
      images("image.webp")
    )
    expect(parsed).toEqual({
      slug: "desk-lamp",
      brand: "Anglepoise",
      author: null,
      name: "Desk Lamp: Mk 2",
      status: "owned",
      tag: "office",
      group: null,
      order: null,
      variant: "Brass",
      link: "https://example.com/lamp",
      image: "/images/image.webp",
      notes: "<ul>\n<li><strong>Bulb:</strong> LED</li>\n</ul>"
    })
  })

  it("rejects unknown or multiple tags, statuses and keys, missing images and bad folder names", () => {
    const parse =
      (slug: string, front: string, files = ["image.webp"]) =>
      () =>
        parseItem(slug, item(front), images(...files))
    expect(parse("lamp", "brand: Acme\nname: Lamp\nstatus: owned\ntag: lamps")).toThrow(/tag/)
    expect(parse("lamp", "brand: Acme\nname: Lamp\nstatus: owned\ntag: [office, carry]")).toThrow(
      /tag/
    )
    expect(parse("lamp", "brand: Acme\nname: Lamp\nstatus: owned")).toThrow(/tag/)
    expect(parse("lamp", "brand: Acme\nname: Lamp\nstatus: lent\ntag: office")).toThrow(/status/)
    expect(
      parse("serum", "brand: Acme\nname: Serum\nstatus: owned\ntag: bathroom\ngroup: skin")()
    ).toMatchObject({
      group: "skin"
    })
    expect(
      parse("lamp", "brand: Acme\nname: Lamp\nstatus: owned\ntag: office\ngroup: skin")
    ).toThrow(/group/)
    expect(
      parse("lamp", "brand: Acme\nname: Lamp\nstatus: owned\ntag: bathroom\ngroup: shaving")
    ).toThrow(/group/)
    expect(
      parse("lamp", "brand: Acme\nname: Lamp\nstatus: owned\ntag: office\norder: 1")()
    ).toMatchObject({
      order: 1
    })
    for (const order of ["0", "-1", "1.5", '"1"', "first"])
      expect(
        parse("lamp", `brand: Acme\nname: Lamp\nstatus: owned\ntag: office\norder: ${order}`)
      ).toThrow(/order/)
    expect(parse("lamp", "brand: Acme\nname: Lamp\nstatus: owned\ntags: [office]")).toThrow(/tags/)
    expect(
      parse(
        "lamp",
        "brand: Acme\nname: Lamp\nstatus: owned\ntag: office\nlink: javascript:alert(1)"
      )
    ).toThrow(/link/)
    expect(parse("lamp", "brand: Acme\nname: Lamp\nstatus: owned\ntag: office", [])).toThrow(
      "missing image.webp"
    )
    expect(parse("Desk_Lamp", "brand: Acme\nname: Lamp\nstatus: owned\ntag: office")).toThrow(
      /folder name/
    )
    expect(() => parseItem("lamp", "name: Lamp", images("image.webp"))).toThrow(/front matter/)
  })

  it("requires a brand on everything but books, which have none", () => {
    const parse =
      (front: string, notes = "- Author: Frank Herbert") =>
      () =>
        parseItem("item", item(front, notes), images("image.webp"))
    expect(parse("name: Dune\nstatus: owned\ntag: books")()).toMatchObject({
      brand: null,
      name: "Dune"
    })
    expect(parse("brand: Ace\nname: Dune\nstatus: owned\ntag: books")).toThrow(/brand/)
    expect(parse("name: Lamp\nstatus: owned\ntag: office")).toThrow(/brand/)
    expect(parse('brand: " "\nname: Lamp\nstatus: owned\ntag: office')).toThrow(/brand/)
  })

  it("takes a book's author from its notes' Author spec, and requires one", () => {
    const parse =
      (notes: string, tag = "books") =>
      () =>
        parseItem(
          "item",
          item(
            `${tag === "books" ? "" : "brand: Acme\n"}name: Dune\nstatus: owned\ntag: ${tag}`,
            notes
          ),
          images("image.webp")
        )
    const notes = "- Author: Frank Herbert; introduced by Neil Gaiman\n- Pages: 896\n\nSpice."
    expect(parse(notes)()).toMatchObject({ author: "Frank Herbert" })
    // The notes keep the full line.
    expect(parse(notes)().notes).toContain("Author: Frank Herbert; introduced by Neil Gaiman")
    expect(parse("- Pages: 896")).toThrow(/Author/)
    expect(parse("- Author: \n- Pages: 896")).toThrow(/Author/)
    expect(parse("")).toThrow(/Author/)
    expect(parse("- Author: Someone", "office")()).toMatchObject({ author: null })
  })

  it("shortens an Author spec to the names on the cover", () => {
    expect(shortAuthor("George Orwell")).toBe("George Orwell")
    expect(shortAuthor("Toshikazu Kawaguchi; translated by Geoffrey Trousselot")).toBe(
      "Toshikazu Kawaguchi"
    )
    expect(
      shortAuthor("Fyodor Dostoevsky; translated by Richard Pevear and Larissa Volokhonsky")
    ).toBe("Fyodor Dostoevsky")
    expect(shortAuthor("Charles T. Munger, edited by Peter D. Kaufman")).toBe("Charles T. Munger")
    expect(shortAuthor("Ed Catmull with Amy Wallace")).toBe("Ed Catmull")
    expect(shortAuthor("Katie Hafner and Matthew Lyon")).toBe("Katie Hafner & Matthew Lyon")
    expect(shortAuthor("Will Bulsiewicz, MD, MSCI")).toBe("Will Bulsiewicz")
    expect(shortAuthor("Robert B. Cialdini, PhD")).toBe("Robert B. Cialdini")
    expect(shortAuthor("Dr. Ian Dunbar")).toBe("Ian Dunbar")
    expect(shortAuthor("Tim Berners-Lee")).toBe("Tim Berners-Lee")
    expect(shortAuthor("横井軍平 (Gunpei Yokoi) and 牧野武文 (Takefumi Makino)")).toBe(
      "横井軍平 & 牧野武文"
    )
    expect(shortAuthor("Hal Abelson, Ken Ledeen and Harry Lewis")).toBe("Hal Abelson et al.")
    expect(shortAuthor("Hal Abelson, Ken Ledeen, and Harry Lewis")).toBe("Hal Abelson et al.")
    expect(shortAuthor("Martin Luther King, Jr. & Coretta Scott King")).toBe(
      "Martin Luther King & Coretta Scott King"
    )
  })

  it("shifts headings under the page's Notes heading and keeps links and HTML safe", () => {
    const html = renderNotes(
      "## Specs\n\n[Site](https://example.com) [bad](javascript:alert(1)) <script>x</script>",
      images()
    )
    expect(html).toContain("<h3>Specs</h3>")
    expect(html).toContain(
      '<a href="https://example.com" target="_blank" rel="noreferrer">Site</a>'
    )
    expect(html).not.toContain("javascript:")
    expect(html).toContain("&lt;script&gt;")
  })

  it("resolves note images from the item folder and fails on missing ones", () => {
    expect(renderNotes("![Receipt](notes-1.webp)", images("notes-1.webp"))).toContain(
      '<img src="/images/notes-1.webp" alt="Receipt" loading="lazy">'
    )
    expect(() => renderNotes("![Receipt](notes-2.webp)", images())).toThrow(/notes-2.webp/)
  })
})
