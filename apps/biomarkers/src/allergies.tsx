import { IGE_NEGS, IGG } from "./data"

// The shared allergy list combines the respiratory and food panels.
const foodStart = IGE_NEGS.indexOf("Egg white")
const reportAllergens: Record<string, string[]> = {
  "function|2025-12-18": IGE_NEGS.slice(0, foodStart),
  "function|2025-12-19": IGE_NEGS.slice(foodStart),
  "kaiser|2024-02-01": [
    "Mountain cedar",
    "Walnut tree pollen",
    "Olive pollen",
    "Elm",
    "Oak",
    "Common silver birch",
    "Lamb’s quarter",
    "Cladosporium herbarum",
    "Dog dander",
    "Dust mite (D. pteronyssinus)",
    "Western ragweed",
    "Dust mite (D. farinae)",
    "Johnson grass",
    "Ryegrass",
    "Aspergillus fumigatus",
    "Bermuda grass",
    "Alternaria alternata",
    "Mugwort",
    "Cat dander"
  ]
}

export function ReportAllergies({ reportKey }: { reportKey: string }) {
  const allergens = reportAllergens[reportKey]
  return (
    <>
      {reportKey === "function|2025-12-19" && <FoodSensitivities />}
      {allergens && <Allergens items={allergens} />}
    </>
  )
}

export function Allergies() {
  return (
    <>
      <FoodSensitivities />
      <Allergens items={IGE_NEGS} />
    </>
  )
}
function FoodSensitivities() {
  return (
    <>
      <div className="heading">
        <h2>Food Sensitivities</h2>
      </div>
      <p className="note">
        IgG · Dec 19, 2025 · Reference &lt;2.0 mcg/mL. Quest notes that IgG testing “should not be
        used for the diagnosis of allergic or atopic disease states”.
      </p>
      <div className="card group">
        {IGG.map(([name, n]) => (
          <div className="row" key={name}>
            {name}
            <span className="date">{n} mcg/mL</span>
          </div>
        ))}
      </div>
    </>
  )
}
function Allergens({ items }: { items: string[] }) {
  return (
    <>
      <div className="heading">
        <h2>Allergens Tested</h2>
      </div>
      <p className="note">All listed IgE results were below 0.10 kU/L.</p>
      <div className="card group">
        {items.map((name) => (
          <div className="row" key={name}>
            {name}
          </div>
        ))}
      </div>
    </>
  )
}
