import { NavigationMenu } from "@base-ui/react/navigation-menu"
import { Link } from "@tanstack/react-router"
import { categories, CATS } from "./labs"
import { Icon } from "./icons"
import { DrawerToolbar } from "./toolbar"

export const nav = [
  ["/", "Summary", "summary"],
  ["/results", "All Results", "results"],
  ["/reports", "Lab Reports", "reports"],
  ["/allergies", "Allergies & Food", "food"]
] as const

export function Sidebar({
  openPalette,
  category,
  close
}: {
  openPalette: () => void
  category?: string
  close?: () => void
}) {
  const iconSize = close ? 21 : 17
  return (
    <>
      {close && <DrawerToolbar close={close} search={openPalette} />}
      <NavigationMenu.Root orientation="vertical" aria-label="Biomarkers">
        <NavigationMenu.List>
          {nav.map(([to, label, icon]) => (
            <NavigationMenu.Item key={to}>
              <NavigationMenu.Link
                data-color={icon}
                onClick={close}
                render={<Link to={to} activeOptions={{ exact: to !== "/reports" }} />}
              >
                <Icon name={icon} size={iconSize} />
                {label}
              </NavigationMenu.Link>
            </NavigationMenu.Item>
          ))}
          <li>
            <h3>Health Categories</h3>
          </li>
          {categories.map((k) => (
            <NavigationMenu.Item key={k}>
              <NavigationMenu.Link
                data-color={k}
                active={category === k}
                onClick={close}
                render={<Link to="/categories/$category" params={{ category: k }} />}
              >
                <Icon name={k} size={iconSize} />
                {CATS[k].name}
              </NavigationMenu.Link>
            </NavigationMenu.Item>
          ))}
        </NavigationMenu.List>
      </NavigationMenu.Root>
    </>
  )
}
