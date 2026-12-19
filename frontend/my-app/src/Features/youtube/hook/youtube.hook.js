import { useCallback, useContext, useEffect } from 'react'
import { youtubeContext } from '../youtube.context.js'

export function useYoutubeVideos(query, extra = {}) {
  const context = useContext(youtubeContext)
  const topic = extra?.topic || ''
  const parentConcept = extra?.parentConcept || ''
  const concept = extra?.concept || ''
  const level = extra?.level || ''

  if (!context) {
    throw new Error('useYoutubeVideos must be used within a YoutubeContextProvider.')
  }

  const { videos, loading, error, searchVideos, clearVideos } = context

  useEffect(() => {
    if (!query) {
      clearVideos()
      return
    }

    searchVideos(query, { topic, parentConcept, concept, level }).catch(() => {
      // The provider exposes request failures through its error state.
    })
  }, [query, topic, parentConcept, concept, level, searchVideos, clearVideos])

  const retry = useCallback(() => {
    if (query) {
      searchVideos(query, { topic, parentConcept, concept, level }).catch(() => {
        // The provider exposes request failures through its error state.
      })
    }
  }, [query, topic, parentConcept, concept, level, searchVideos])

  return { videos, loading, error, retry }
}
