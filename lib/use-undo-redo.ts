import { useState, useCallback, useRef } from 'react'

const MAX_STATES = 50
/** Pause in milliseconds after which typing in the same field starts a new step. */
const TYPING_PAUSE = 1000

interface UseUndoRedoReturn {
    undo: () => void
    redo: () => void
    /**
     * Keep the current state before it changes. Edits that name the same field
     * in quick succession are one step.
     */
    takeSnapshot: (field?: string) => void
    canUndo: boolean
    canRedo: boolean
}

const isSame = <T extends object>(a: T, b: T) =>
    (Object.keys(a) as (keyof T)[]).every(key => a[key] === b[key])

/**
 * Undo history over the parts of the editor state in `state`. The parts are
 * replaced, never mutated, so a snapshot can keep references to them.
 */
export function useUndoRedo<T extends object>(state: T, restore: (state: T) => void): UseUndoRedoReturn {
    const [past, setPast] = useState<T[]>([])
    const [future, setFuture] = useState<T[]>([])

    const typing = useRef({ field: '', time: 0 })

    const takeSnapshot = useCallback((field = '') => {
        const { field: lastField, time } = typing.current
        typing.current = { field, time: Date.now() }
        if (field && field === lastField && Date.now() - time < TYPING_PAUSE) return

        setPast((past) => {
            const last = past[past.length - 1]
            // One action can ask twice, e.g. when a node is deleted together with its edges
            return last && isSame(last, state) ? past : [...past.slice(1 - MAX_STATES), state]
        })
        setFuture([]) // Clear redo on new action
    }, [state])

    const undo = useCallback(() => {
        const previous = past[past.length - 1]
        if (!previous) return
        typing.current.field = ''
        setPast(past.slice(0, -1))
        setFuture([state, ...future])
        restore(previous)
    }, [past, future, state, restore])

    const redo = useCallback(() => {
        const next = future[0]
        if (!next) return
        typing.current.field = ''
        setFuture(future.slice(1))
        setPast([...past, state])
        restore(next)
    }, [past, future, state, restore])

    return {
        undo,
        redo,
        takeSnapshot,
        canUndo: past.length > 0,
        canRedo: future.length > 0
    }
}
