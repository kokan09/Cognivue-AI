let apiPromise = null

export function loadYouTubeIframeAPI() {
  try {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return Promise.resolve(null)
    }

    if (window.YT && typeof window.YT.Player === 'function') {
      return Promise.resolve(window.YT)
    }

    if (apiPromise) return apiPromise

    apiPromise = new Promise((resolve) => {
      try {
        const previousReady = window.onYouTubeIframeAPIReady
        window.onYouTubeIframeAPIReady = () => {
          try {
            if (typeof previousReady === 'function') {
              previousReady()
            }
          } catch {
            // Ignore chained callback error
          }
          resolve(window.YT || null)
        }

        const existingScript = document.querySelector('script[src="https://www.youtube.com/iframe_api"]')
        if (!existingScript) {
          const script = document.createElement('script')
          script.src = 'https://www.youtube.com/iframe_api'
          script.async = true
          script.onerror = () => {
            apiPromise = null
            resolve(null)
          }
          document.head.appendChild(script)
        }
      } catch {
        apiPromise = null
        resolve(null)
      }
    })

    return apiPromise
  } catch {
    return Promise.resolve(null)
  }
}
