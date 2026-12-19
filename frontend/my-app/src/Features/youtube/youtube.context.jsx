import { useCallback, useRef, useState } from 'react'
import { searchYouTubeVideos } from './service/youtube.service'
import { youtubeContext } from './youtube.context'

export function YoutubeContextProvider({ children }) {
  const [videos, setVideos] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const requestId = useRef(0)
  const abortRef = useRef(null)

  const clearVideos = useCallback(() => {
    requestId.current += 1
    if (abortRef.current) {
      abortRef.current.abort()
      abortRef.current = null
    }
    setVideos([])
    setLoading(false)
    setError('')
  }, [])

  const searchVideos = useCallback(async (query, extra = {}) => {
    if (abortRef.current) {
      abortRef.current.abort()
    }
    const controller = new AbortController()
    abortRef.current = controller

    const currentRequestId = ++requestId.current
    setVideos([])
    setError('')
    setLoading(true)

    try {
      const results = await searchYouTubeVideos(query, 6, {
        ...extra,
        signal: controller.signal,
      })
      if (currentRequestId === requestId.current) {
        setVideos(results)
      }
      return results
    } catch (requestError) {
      if (
        requestError?.name === 'CanceledError' ||
        requestError?.name === 'AbortError' ||
        requestError?.code === 'ERR_CANCELED'
      ) {
        return []
      }
      if (currentRequestId === requestId.current) {
        setError(
          requestError.response?.data?.message ||
          requestError.message ||
          'YouTube search is temporarily unavailable.'
        )
      }
      throw requestError
    } finally {
      if (currentRequestId === requestId.current) {
        setLoading(false)
      }
    }
  }, [])

  return (
    <youtubeContext.Provider value={{ videos, loading, error, searchVideos, clearVideos }}>
      {children}
    </youtubeContext.Provider>
  )
}
