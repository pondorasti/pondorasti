import { Menu } from "@base-ui/react/menu"
import { Toolbar } from "@base-ui/react/toolbar"
import { Icon } from "./icons"
import type { Report } from "./labs"

export default function DocumentMenu({ report }: { report: Report }) {
  return (
    <Menu.Root>
      <Toolbar.Button
        tabIndex={0}
        render={<Menu.Trigger />}
        className="tool source-button"
        aria-label="Open Original PDFs"
      >
        <span>
          <span className="pdf-prefix">Original </span>PDFs
        </span>
        <Icon name="next" size={14} />
      </Toolbar.Button>
      <Menu.Portal>
        <Menu.Positioner className="pdf-positioner" align="end" sideOffset={6}>
          <Menu.Popup className="pdf-menu" aria-label="Original PDFs">
            {report.documents.map(({ href, title }) => (
              <Menu.LinkItem key={href} href={href} target="_blank" rel="noreferrer">
                {title}
                <Icon name="external" size={15} />
              </Menu.LinkItem>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  )
}
