import { useState } from 'react'
import useSavedItems from '../hooks/useSavedItems'
import '../styles/behavior.css'

function SaveButton({ topic, nodeId = null, nodeTitle }) {
  const { isLoggedIn, isSaved, toggleSave } = useSavedItems()
  const [busy, setBusy] = useState(false)

  if (!isLoggedIn || !topic) return null

  const saved = isSaved(topic, nodeId)

  const handleClick = async (e) => {
    e.stopPropagation()
    if (busy) return
    setBusy(true)
    try {
      await toggleSave({ topic, nodeId, nodeTitle })
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      type="button"
      className={`behavior-save-btn${saved ? ' is-saved' : ''}`}
      onClick={handleClick}
      aria-pressed={saved}
      aria-label={saved ? `Remove ${nodeTitle || topic} from saved` : `Save ${nodeTitle || topic}`}
      title={saved ? 'Remove from saved' : 'Save'}
      disabled={busy}
    >
      <span className="behavior-save-btn-icon" aria-hidden="true">
        {saved ? '★' : '☆'}
      </span>
      <span>{saved ? 'Saved' : 'Save'}</span>
    </button>
  )
}

export default SaveButton
