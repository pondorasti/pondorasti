import { SOURCES } from "./data"
import { reports, type Report } from "./labs"

const providers = {
  medlife: "MedLife",
  sutter: "Sutter Health",
  kaiser: SOURCES.kaiser.label,
  elevate: "Elevate Podiatry",
  cpo: "California Pacific Orthopaedics"
}

type Series = { title: string; images: string[] }
type StudyInfo = {
  source: keyof typeof providers
  date: string
  title: string
} & (
  | { kind: "echo" | "document"; pages: number; series?: never }
  | { kind: "xray" | "mri"; series: Series[]; pages?: number }
)

function study({ source, date, title, kind, pages, series = [] }: StudyInfo) {
  const lab = providers[source]
  const images = series.reduce((total, item) => total + item.images.length, 0)
  const documents = pages
    ? [{ title, href: encodeURI(`/pdfs/${date} - ${lab} - ${title}.pdf`) }]
    : []
  return {
    key: `${source}|${date}`,
    source,
    date,
    lab,
    title,
    kind,
    documents,
    series,
    description: images ? `${images} images` : pages === 1 ? "1 page" : `${pages} pages`
  }
}
export type Study = ReturnType<typeof study>
export type HealthRecord = Report | Study

function slices(title: string, number: number, count: number): Series {
  return {
    title,
    images: Array.from({ length: count }, (_, i) => `/images/mri/${number}/${i + 1}.jpg`)
  }
}
const studies = [
  study({
    source: "cpo",
    date: "2026-11-23",
    title: "Right Shoulder MRI",
    kind: "mri",
    pages: 2,
    series: [
      slices("Axial PD", 3, 26),
      slices("Axial T2 STIR", 4, 26),
      slices("Sagittal PD FS", 5, 22),
      slices("Sagittal PD", 6, 22),
      slices("Coronal PD", 7, 24),
      slices("Coronal T2 STIR", 8, 24),
      slices("Three-plane localizer", 1, 21)
    ]
  }),
  study({
    source: "elevate",
    date: "2026-09-29",
    title: "Bilateral Foot X-rays",
    kind: "xray",
    pages: 1,
    series: [
      "Left lateral",
      "Right lateral",
      "Left oblique",
      "Left frontal",
      "Right oblique",
      "Right frontal"
    ].map((title, i) => ({ title, images: [`/images/feet/${i + 1}.jpg`] }))
  }),
  study({
    source: "cpo",
    date: "2026-09-08",
    title: "Right Shoulder X-rays",
    kind: "xray",
    series: ["Grashey", "External rotation", "Scapular Y", "Axillary"].map((title, i) => ({
      title,
      images: [`/images/shoulder/${i + 1}/1.jpg`]
    }))
  }),
  study({ source: "sutter", date: "2026-07-30", title: "Echocardiogram", kind: "echo", pages: 4 }),
  study({
    source: "kaiser",
    date: "2026-06-05",
    title: "Patient Health Summary",
    kind: "document",
    pages: 150
  }),
  ...["2022-09-01", "2020-07-03", "2019-04-19", "2018-11-23", "2018-05-04", "2016-03-07"].map(
    (date) =>
      study({
        source: "medlife",
        date,
        title: "Echocardiogram",
        kind: "echo",
        pages: date === "2022-09-01" ? 2 : 1
      })
  )
]
export const records: HealthRecord[] = [...reports, ...studies].sort((a, b) =>
  b.date.localeCompare(a.date)
)

export function findRecord(source: string, date: string) {
  return records.find((record) => record.source === source && record.date === date)
}
