"use client"

import { useMemo, useState } from "react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import {
  clearRevisions,
  compareStates,
  loadRevisions,
  saveRevision,
  type Revision,
} from "@/lib/revisions"
import type { EditorState } from "@/lib/spec-graph"
import { cn } from "@/lib/utils"

interface RevisionsDialogProps {
  current: EditorState
  onRestore: (revision: Revision) => void
  onClose: () => void
}

const countSpecs = (revision: Revision) => revision.nodes.filter(node => node.type === "spec").length

function Names({ title, names }: { title: string; names: string[] }) {
  if (names.length === 0) return null
  return (
    <div>
      <p className="font-medium">{title} ({names.length})</p>
      <ul className="list-disc pl-5 text-muted-foreground">
        {names.map((name, index) => <li key={index} className="break-words">{name}</li>)}
      </ul>
    </div>
  )
}

/** Earlier states of the canvas, with what restoring one of them would change. */
export function RevisionsDialog({ current, onRestore, onClose }: RevisionsDialogProps) {
  const [revisions, setRevisions] = useState(() => loadRevisions())
  const [selectedId, setSelectedId] = useState(revisions[0]?.id)
  const [failed, setFailed] = useState(false)
  const selected = revisions.find(revision => revision.id === selectedId)
  const diff = useMemo(() => (selected ? compareStates(current, selected) : null), [current, selected])
  const same = diff && diff.added.length + diff.removed.length + diff.changed.length === 0

  const saveNow = () => {
    setFailed(!saveRevision(current, "Saved by you"))
    const stored = loadRevisions()
    setRevisions(stored)
    setSelectedId(stored[0]?.id)
  }

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Revisions</DialogTitle>
          <DialogDescription>
            The last 20 states, kept in this browser. One is saved whenever you import, export or restore.
          </DialogDescription>
        </DialogHeader>

        {failed && (
          <p role="alert" className="text-sm text-destructive">
            This browser has no room for the revision. Export the canvas to keep this state.
          </p>
        )}

        {revisions.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No revisions yet.</p>
        ) : (
          <div className="grid min-w-0 gap-4 sm:grid-cols-2">
            <ul className="max-h-72 space-y-1 overflow-y-auto" aria-label="Saved revisions">
              {revisions.map(revision => (
                <li key={revision.id}>
                  <button
                    type="button"
                    aria-pressed={revision.id === selectedId}
                    onClick={() => setSelectedId(revision.id)}
                    className={cn(
                      "w-full rounded-md border px-3 py-2 text-left text-sm transition-colors",
                      revision.id === selectedId ? "border-primary bg-primary/10" : "border-transparent hover:bg-muted/60",
                    )}
                  >
                    <span className="block break-words font-medium">{revision.reason}</span>
                    <span className="block text-xs text-muted-foreground">
                      {new Date(revision.savedAt).toLocaleString()} · {countSpecs(revision)}{" "}
                      {countSpecs(revision) === 1 ? "specification" : "specifications"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {diff && (
              <div className="max-h-72 space-y-3 overflow-y-auto rounded-md border border-border p-3 text-sm" aria-label="What restoring changes" role="region">
                {same ? (
                  <p>The specifications are the same as on the canvas now.</p>
                ) : (
                  <>
                    <Names title="Comes back" names={diff.added} />
                    <Names title="Goes away" names={diff.removed} />
                    <Names title="Gets its earlier content" names={diff.changed} />
                    {diff.unchanged > 0 && <p className="text-muted-foreground">{diff.unchanged} stay the same</p>}
                  </>
                )}
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          {revisions.length > 0 && (
            <Button
              variant="ghost"
              className="sm:mr-auto"
              onClick={() => {
                if (!window.confirm("Delete all revisions stored in this browser?")) return
                if (clearRevisions()) setRevisions([])
              }}
            >
              Delete all
            </Button>
          )}
          <Button variant="outline" onClick={saveNow} disabled={current.nodes.length === 0}>Save current state</Button>
          <Button
            disabled={!selected}
            onClick={() => {
              if (!selected) return
              onRestore(selected)
              onClose()
            }}
          >
            Restore
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
