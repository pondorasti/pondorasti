import { describe, expect, it } from "vite-plus/test"
import { fullName, label } from "./product"

describe("label", () => {
  it("capitalizes an id and spaces its hyphens", () => {
    expect(label("technology")).toBe("Technology")
  })

  it("uses an override where the id alone can't give the name", () => {
    expect(label("carry-accessories")).toBe("Accessories")
  })
})

describe("fullName", () => {
  it("joins the brand and name, or a book's title and author", () => {
    expect(fullName({ brand: "lululemon", author: null, name: "Smooth Spacer Jogger" })).toBe(
      "lululemon Smooth Spacer Jogger"
    )
    expect(fullName({ brand: null, author: "George Orwell", name: "1984" })).toBe(
      "1984 by George Orwell"
    )
    expect(fullName({ brand: null, author: null, name: "Untitled" })).toBe("Untitled")
  })
})
