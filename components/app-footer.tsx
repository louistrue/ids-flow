"use client"

import Image from "next/image"
import Link from "next/link"
import { BookOpen } from "lucide-react"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"

const coffeeIcon = "/icons8-buy-me-a-coffee-100.png"

// lucide-react has no brand icons
function GitHubIcon() {
  return (
    <svg viewBox="0 0 16 16" width={16} height={16} fill="currentColor" aria-hidden="true">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8" />
    </svg>
  )
}

export function AppFooter() {
  const year = new Date().getFullYear()

  return (
    <footer className="hidden md:flex shrink-0 border-t border-border bg-background text-xs text-muted-foreground">
      <div className="flex w-full flex-col gap-2 px-4 py-1.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-4 text-foreground">
          <Link
            href="/docs"
            aria-label="View documentation"
            className="flex items-center gap-1.5 transition-colors hover:text-primary"
          >
            <BookOpen size={16} aria-hidden="true" />
            <span className="font-medium">Documentation</span>
          </Link>
          <Link
            href="https://github.com/louistrue/ids-flow"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="View the GitHub repository"
            className="flex items-center gap-1.5 transition-colors hover:text-primary"
          >
            <GitHubIcon />
            <span className="font-medium">GitHub</span>
          </Link>
          <Link
            href="https://www.lt.plus"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Visit lt.plus"
            className="transition-colors hover:text-primary hover:underline"
          >
            lt.plus
          </Link>
        </div>

        <div className="flex items-center justify-center gap-1 text-muted-foreground">
          <span className="hidden lg:inline">Built with lots of </span>
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Link
                  href="https://buymeacoffee.com/louistrue"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Support this project with a coffee"
                  className="inline-flex items-center transition-colors hover:text-primary"
                >
                  <Image src={coffeeIcon} alt="Buy me a coffee" width={20} height={20} className="rounded-sm" />
                </Link>
              </TooltipTrigger>
              <TooltipContent>
                <p>Support this project with a coffee</p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
          <span className="hidden lg:inline"> by </span>
          <Link
            href="https://www.linkedin.com/in/louistrue"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Visit Louis Trümpler's LinkedIn profile"
            className="hidden lg:inline transition-colors hover:text-primary hover:underline"
          >
            Louis Trümpler
          </Link>
        </div>

        <div className="text-center lg:text-right">
          <span className="text-muted-foreground">© {year} </span>
          <Link
            href="https://www.gnu.org/licenses/agpl-3.0.en.html"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Read the AGPL license"
            className="font-medium transition-colors hover:text-primary hover:underline"
          >
            AGPL-3.0
          </Link>
          <span className="text-muted-foreground"> licensed</span>
        </div>
      </div>

    </footer>
  )
}

