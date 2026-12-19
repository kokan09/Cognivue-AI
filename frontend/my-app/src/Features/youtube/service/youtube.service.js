import API from '../../../service/api'

export async function searchYouTubeVideos(query, maxResults = 6, extra = {}) {
  const params = { query, maxResults }
  if (extra?.topic) params.topic = extra.topic
  if (extra?.parentConcept) params.parentConcept = extra.parentConcept
  if (extra?.concept) params.concept = extra.concept
  if (extra?.level) params.level = extra.level

  const response = await API.get('/youtube/search', {
    params,
    ...(extra?.signal ? { signal: extra.signal } : {}),
  })

  if (!response.data?.success || !Array.isArray(response.data.videos)) {
    throw new Error(response.data?.message || 'The video search returned an invalid response.')
  }

  return response.data.videos
}
