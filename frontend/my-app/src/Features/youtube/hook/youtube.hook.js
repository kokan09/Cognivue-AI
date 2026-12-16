import { useCallback, useContext, useEffect } from 'react'
import { youtubeContext } from '../youtube.context.js'

export function useYoutubeVideos(query) {
  const context = useContext(youtubeContext)

  if (!context) {
    throw new Error('useYoutubeVideos must be used within a YoutubeContextProvider.')
  }

  const { videos, loading, error, searchVideos, clearVideos } = context

  useEffect(() => {
    if (!query) {
      clearVideos()
      return
    }

    searchVideos(query).catch(() => {
      // The provider exposes request failures through its error state.
    })
  }, [query, searchVideos, clearVideos])

  const retry = useCallback(() => {
    if (query) {
      searchVideos(query).catch(() => {
        // The provider exposes request failures through its error state.
      })
    }
  }, [query, searchVideos])

  return { videos, loading, error, retry }
}
