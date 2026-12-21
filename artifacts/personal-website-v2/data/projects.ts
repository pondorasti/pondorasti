interface IProject {
  name: string
  description: string
  month: string
  year?: number
  href: string
  preview?: string
}

const projects: IProject[] = [
  {
    name: "emojis.sh",
    description: "Generate your favorite Slack emojis with just one click.",
    month: "September",
    year: 2023,
    href: "https://emojis.sh/",
    preview: "/images/projects/emojis.png",
  },
  {
    name: "instant",
    description: "QA as a service for startups, enterprises and agencies of tomorrow",
    month: "July",
    href: "https://instant.alexandru.so/",
    preview: "/images/projects/instant-qa.png",
  },
  {
    name: "chirp",
    description: "Embed your favorite tweets in Figma or FigJam",
    month: "April",
    href: "https://chirp.alexandru.so/",
    preview: "/images/projects/chirp.png",
  },
  {
    name: "Manual Pages",
    description: "Dynamically generated docs for 450+ CLIs",
    month: "February",
    year: 2022,
    href: "https://fig.io/manual",
    preview: "/images/projects/man-pages.png",
  },
  {
    name: "tailwindcss-snippets",
    description: "Collection of animation snippets made for TailwindCSS",
    month: "January",
    href: "https://snippets.alexandru.so/",
    preview: "/images/projects/tailwindcss-snippets.png",
  },
  // {
  //   name: "fishcake.io",
  //   description: "Digital hawker food",
  //   month: "November",
  //   href: "https://www.fishcake.io/",
  // },
  {
    name: "makeschool.fail",
    description: "Conservatory of Make School before it shutdown",
    month: "July",
    year: 2021,
    href: "https://makeschool.fail/",
    preview: "/images/projects/make-school.png",
  },
  {
    name: "scriptcommands",
    description: "Unofficial Marketplace for Raycast Script Commands",
    month: "April",
    href: "https://scriptcommands.alexandru.so/",
    preview: "/images/projects/script-commands.png",
  },
  // {
  //   name: "boringstocks.live",
  //   description: "Stocks for the average trader",
  //   month: "March",
  //   href: "https://boringstocks.live",
  //   preview: "/images/projects/boringstocks.png",
  // },
  {
    name: "SimonDraws!",
    description: "Swift Student Challenge recipient of WWDC2020",
    month: "June",
    year: 2020,
    href: "https://github.com/Pondorasti/SimonDraws",
    preview: "/images/projects/SimonDraws.webp",
  },
  {
    name: "StonkScorer",
    description: "FTC Scorer - Skystone (iOS)",
    month: "February",
    href: "https://github.com/Pondorasti/StonkScorer",
    preview: "/images/projects/StonkScorer.webp",
  },
  {
    name: "Envision",
    description: "Habit Tracker (iOS)",
    month: "July",
    year: 2019,
    href: "https://www.producthunt.com/posts/envision-2",
  },
  {
    name: "Memoji",
    description: "Scholarship recipient of WWDC2018",
    month: "May",
    year: 2018,
    href: "https://github.com/Pondorasti/Memoji",
    preview: "/images/projects/memoji.webp",
  },
]

export default projects
