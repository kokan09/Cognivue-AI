import API from '../../../service/api'

export async function searchYouTubeVideos(query, maxResults = 6) {
  const response = await API.get('/youtube/search', {
    params: { query, maxResults }
  })

  if (!response.data?.success || !Array.isArray(response.data.videos)) {
    throw new Error(response.data?.message || 'The video search returned an invalid response.')
  }

  return response.data.videos
}
