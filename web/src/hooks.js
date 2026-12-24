import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from './api'

/**
 * Loads data with fn() and reloads it every `intervalMs` (0 = never).
 * The live queue uses 10 seconds, as in the plan.
 */
export function usePoll(fn, deps, intervalMs = 0) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(true)
  const fnRef = useRef(fn)
  useEffect(() => {
    fnRef.current = fn
  })

  const reload = useCallback(async () => {
    try {
      setData(await fnRef.current())
      setError(null)
    } catch (e) {
      setError(e)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    reload()
    if (!intervalMs) return undefined
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') reload()
    }, intervalMs)
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, intervalMs])

  return { data, error, loading, reload, setData }
}

let districtCache = null

/** The 8 divisions and 64 districts (with hospital counts), loaded once per page visit. */
export function useDistricts() {
  const { data } = usePoll(async () => {
    if (!districtCache) districtCache = await api('/hospitals/meta/districts')
    return districtCache
  }, [])
  return data || []
}
