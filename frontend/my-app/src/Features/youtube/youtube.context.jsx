import { useCallback, useRef, useState } from 'react'
import { searchYouTubeVideos } from './service/youtube.service';
import { youtubeContext } from './youtube.context'

export function YoutubeContextProvider({ children }) {
  const [videos, setVideos] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const requestId = useRef(0)

  const clearVideos = useCallback(() => {
    requestId.current += 1
    setVideos([])
    setLoading(false)
    setError('')
  }, [])

  const searchVideos = useCallback(async (query) => {
    const currentRequestId = ++requestId.current
    setVideos([])
    setError('')
    setLoading(true)

    try {
      const results = await searchYouTubeVideos(query)
      if (currentRequestId === requestId.current) {
        setVideos(results)
      }
      return results;
    } catch (requestError) {
      if (currentRequestId === requestId.current) {
        setError(
          requestError.response?.data?.message ||
          requestError.message ||
          'Unable to load videos right now.'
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
