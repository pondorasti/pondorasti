import { createFileRoute, redirect } from "@tanstack/react-router"

// Days used to have their own page; they're now shown on the dashboard.
export const Route = createFileRoute("/days/$date")({
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/", search: { day: params.date }, statusCode: 301 })
  }
})
