"use client"

import { useEffect, useState } from "react"
import { ExternalLink, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { SearchableSelect } from "@/components/ui/searchable-select"
import { loadDictionaries, searchClasses, type BsddClass, type BsddDictionary } from "@/lib/bsdd"

interface BsddLookupDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Name of the classification system the facet already asks for, to start in its dictionary. */
  system: string
  onSelect: (found: BsddClass) => void
}

const ALL = "all"

export function BsddLookupDialog({ open, onOpenChange, system, onSelect }: BsddLookupDialogProps) {
  const [dictionaries, setDictionaries] = useState<BsddDictionary[]>([])
  const [picked, setPicked] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  const [results, setResults] = useState<BsddClass[] | null>(null)
  const [error, setError] = useState("")
  const [searching, setSearching] = useState(false)

  // Until the user picks a dictionary, the facet's own system decides
  const known = dictionaries.find(dictionary => dictionary.name.toLowerCase() === system.trim().toLowerCase())
  const dictionaryUri = picked ?? known?.uri ?? ALL

  useEffect(() => {
    if (!open || dictionaries.length > 0) return
    const controller = new AbortController()
    loadDictionaries(controller.signal).then(setDictionaries).catch(() => {
      // Searching all dictionaries still works without the list
    })
    return () => controller.abort()
  }, [open, dictionaries.length])

  const trimmed = query.trim()
  useEffect(() => {
    if (!open || trimmed.length < 2) {
      setResults(null)
      setError("")
      setSearching(false)
      return
    }
    const controller = new AbortController()
    setSearching(true)
    const timer = setTimeout(() => {
      searchClasses(trimmed, dictionaryUri === ALL ? "" : dictionaryUri, controller.signal)
        .then(found => {
          setResults(found)
          setError("")
          setSearching(false)
        })
        .catch(reason => {
          if (controller.signal.aborted) return
          setResults(null)
          setError(reason instanceof Error ? reason.message : "The search failed.")
          setSearching(false)
        })
    }, 300)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [open, trimmed, dictionaryUri])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Find a classification code</DialogTitle>
          <DialogDescription>
            Searches the buildingSMART Data Dictionary (bSDD). Picking a class fills in the system, code and URI.
          </DialogDescription>
        </DialogHeader>
        <div className="grid min-w-0 gap-4 sm:grid-cols-2">
          <div className="min-w-0 space-y-2">
            <Label>Dictionary</Label>
            <SearchableSelect
              options={[
                { value: ALL, label: "All dictionaries" },
                ...dictionaries.map(({ uri, name, version, owner }) => ({ value: uri, label: `${name} ${version}`, description: owner })),
              ]}
              value={dictionaryUri}
              onValueChange={value => setPicked(value || ALL)}
              placeholder="All dictionaries"
              searchPlaceholder="Search dictionaries..."
              emptyText="No dictionary found"
              maxHeight={300}
            />
          </div>
          <div className="min-w-0 space-y-2">
            <Label htmlFor="bsdd-query">Name or code</Label>
            <Input
              id="bsdd-query"
              autoFocus
              value={query}
              onChange={event => setQuery(event.target.value)}
              placeholder="e.g. window"
              maxLength={100}
            />
          </div>
        </div>
        <div className="h-72 min-w-0 overflow-y-auto rounded-md border border-border" aria-live="polite" aria-busy={searching}>
          {searching ? (
            <p className="flex items-center gap-2 p-3 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Searching...
            </p>
          ) : error ? (
            <p role="alert" className="p-3 text-sm text-destructive">{error}</p>
          ) : !results ? (
            <p className="p-3 text-sm text-muted-foreground">Type at least two characters.</p>
          ) : results.length === 0 ? (
            <p className="p-3 text-sm text-muted-foreground">No class with a code found. Try another word or dictionary.</p>
          ) : (
            <ul className="divide-y divide-border">
              {results.map(found => (
                <li key={found.uri} className="flex items-center gap-1 pr-2">
                  <button
                    type="button"
                    className="min-w-0 flex-1 px-3 py-2 text-left hover:bg-accent/20 focus-visible:bg-accent/20 focus-visible:outline-none"
                    onClick={() => {
                      onSelect(found)
                      onOpenChange(false)
                    }}
                  >
                    <span className="block truncate text-sm text-foreground">{found.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      <span className="font-mono">{found.code}</span> · {found.dictionaryName}
                    </span>
                  </button>
                  <Button asChild variant="ghost" size="sm" className="h-8 w-8 p-0">
                    <a href={found.uri} target="_blank" rel="noopener noreferrer" aria-label={`Open ${found.name} in bSDD`}>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
