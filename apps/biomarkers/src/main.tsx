import { createRoot } from "react-dom/client"
import { RouterProvider } from "@tanstack/react-router"
import { router } from "./router"
import "@fontsource-variable/inter/standard.css"
import "./toolbar.css"
import "./style.css"
import "./reports.css"
import "./charts.css"
import "./palette.css"

createRoot(document.getElementById("root")!).render(<RouterProvider router={router} />)
