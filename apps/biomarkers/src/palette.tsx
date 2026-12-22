import { useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react"
import { Dialog } from "@base-ui/react/dialog"
import { Autocomplete } from "@base-ui/react/autocomplete"
import { useRouter } from "@tanstack/react-router"
import { nav } from "./sidebar"
import { categories, CATS, formatDate, searchMarkers } from "./labs"
import { records, type HealthRecord } from "./records"
import { ProviderLogo, Icon, type SymbolName } from "./icons"

type Command = {
  label: string
  hint?: string
  icon: SymbolName
  report?: HealthRecord
  run: () => void
}

function handleNavigation(event: ReactKeyboardEvent<HTMLInputElement>) {
  if (
    !event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.shiftKey ||
    event.nativeEvent.isComposing
  )
    return
  const key = event.key.toLowerCase()
  if (key !== "j" && key !== "k") return

  // Share Autocomplete's arrow-key navigation and scrolling.
  event.preventDefault()
  event.stopPropagation()
  event.currentTarget.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: key === "j" ? "ArrowDown" : "ArrowUp",
      bubbles: true,
      cancelable: true,
      repeat: event.repeat
    })
  )
}

export default function CommandPalette({ close }: { close: () => void }) {
  const router = useRouter()
  const [query, setQuery] = useState("")
  const filter = query.trim().toLowerCase()
  const words = filter.split(/\s+/)
  const matches = (...parts: string[]) => {
    const text = parts.join(" ").toLowerCase()
    return words.every((word) => text.includes(word))
  }
  const pages: Command[] = nav
    .filter(([to, label]) => matches(label, to === "/reports" ? "lab reports" : ""))
    .map(([to, label, icon]) => ({ icon, label, run: () => router.navigate({ to }) }))
  const matchingRecords: Command[] = records
    .filter((r) =>
      matches(
        r.title,
        r.lab,
        r.date,
        "kind" in r ? r.kind : "lab",
        formatDate(r.date),
        ...r.documents.map((doc) => doc.title)
      )
    )
    .map((report) => ({
      label: report.title,
      hint: report.lab + " · " + formatDate(report.date),
      icon: "reports",
      report,
      run: () =>
        router.navigate({
          to: "/reports/$source/$date",
          params: { source: report.source, date: report.date }
        })
    }))
  const sections: Command[] = categories
    .filter((cat) => matches(CATS[cat].name))
    .map((category) => ({
      label: CATS[category].name,
      icon: category,
      run: () => router.navigate({ to: "/categories/$category", params: { category } })
    }))
  const results: Command[] = filter
    ? searchMarkers(filter).map((m) => ({
        label: m.name,
        hint: CATS[m.cat].name,
        icon: m.cat,
        run: () => router.navigate({ to: "/results/$id", params: { id: m.id } })
      }))
    : []
  const groups = [
    { label: "Pages", items: pages },
    { label: "Categories", items: sections },
    { label: "Biomarkers", items: results },
    { label: "Records", items: matchingRecords }
  ].filter((group) => group.items.length)
  const input = useRef<HTMLInputElement>(null)
  return (
    <Dialog.Popup className="palette" aria-label="Search Biomarkers" initialFocus={input}>
      <Autocomplete.Root
        inline
        open
        autoHighlight="always"
        keepHighlight
        loopFocus={false}
        items={groups}
        filter={null}
        value={query}
        onValueChange={setQuery}
        itemToStringValue={(item) => item.label}
      >
        <div className="palette-search">
          <Icon name="search" size={22} />
          <Autocomplete.Input
            ref={input}
            onKeyDown={handleNavigation}
            aria-label="Search Biomarkers"
            placeholder="Search biomarkers, records, and pages…"
          />
        </div>
        <Autocomplete.Empty className="palette-empty">No matching results</Autocomplete.Empty>
        <Autocomplete.List className="commands">
          {(group: (typeof groups)[number]) => (
            <Autocomplete.Group key={group.label} items={group.items}>
              <Autocomplete.GroupLabel className="command-heading">
                {group.label}
              </Autocomplete.GroupLabel>
              <Autocomplete.Collection>
                {(item: Command) => (
                  <Autocomplete.Item
                    className="command"
                    key={item.report?.key ?? item.label}
                    value={item}
                    data-color={item.icon}
                    onClick={() => {
                      close()
                      item.run()
                    }}
                  >
                    {item.report ? (
                      <ProviderLogo source={item.report.source} />
                    ) : (
                      <Icon name={item.icon} size={19} />
                    )}
                    <span>
                      {item.label}
                      {item.hint && <small>{item.hint}</small>}
                    </span>
                    <Icon name="next" size={14} />
                  </Autocomplete.Item>
                )}
              </Autocomplete.Collection>
            </Autocomplete.Group>
          )}
        </Autocomplete.List>
      </Autocomplete.Root>
    </Dialog.Popup>
  )
}
