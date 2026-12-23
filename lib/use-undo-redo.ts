import { useState, useCallback } from 'react'

const MAX_STATES = 50

interface UseUndoRedoReturn {
    undo: () => void
    redo: () => void
    takeSnapshot: () => void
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

    const takeSnapshot = useCallback(() => {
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
        setPast(past.slice(0, -1))
        setFuture([state, ...future])
        restore(previous)
    }, [past, future, state, restore])

    const redo = useCallback(() => {
        const next = future[0]
        if (!next) return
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
