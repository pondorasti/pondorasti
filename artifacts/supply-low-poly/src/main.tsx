import { createRouter, RouterProvider } from "@tanstack/react-router"
import { createRoot } from "react-dom/client"
import { rootRoute } from "./routes/__root"
import { Route as collectionRoute } from "./routes/index"
import { Route as productRoute } from "./routes/items.$slug"
import "./styles.css"

const router = createRouter({
  routeTree: rootRoute.addChildren([collectionRoute, productRoute]),
  scrollRestoration: true,
  defaultPreload: "intent"
})

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}

createRoot(document.getElementById("root")!).render(<RouterProvider router={router} />)
