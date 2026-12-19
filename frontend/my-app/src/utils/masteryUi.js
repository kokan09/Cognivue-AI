export const STATE_LABELS = {
  not_assessed: 'Unexplored',
  unexplored: 'Unexplored',
  emerging: 'Emerging',
  developing: 'Developing',
  mastered: 'Mastered',
}

export const STATE_CLASS_NAMES = {
  not_assessed: 'mastery-unexplored',
  unexplored: 'mastery-unexplored',
  emerging: 'mastery-emerging',
  developing: 'mastery-developing',
  mastered: 'mastery-mastered',
}

export function hasMasteryEvidence(record) {
  if (!record || typeof record !== 'object') return false
  if (record.state === 'not_assessed') return false
  if (record.m === null || record.m === undefined || !Number.isFinite(Number(record.m))) {
    return false
  }
  return true
}

export function getMasteryClassName(recordOrState) {
  const rawState =
    typeof recordOrState === 'string'
      ? recordOrState
      : recordOrState?.state || 'not_assessed'
  return STATE_CLASS_NAMES[rawState] || STATE_CLASS_NAMES.unexplored
}

export function getMasteryDisplay(record) {
  if (!hasMasteryEvidence(record)) {
    return {
      label: STATE_LABELS.not_assessed,
      tag: 'No evidence yet',
      className: STATE_CLASS_NAMES.unexplored,
      hasEvidence: false,
      scoreText: formatMasteryScore(null),
    }
  }

  const state = record.state || 'unexplored'
  const label = STATE_LABELS[state] || STATE_LABELS.unexplored
  const tag = record.insufficientData ? 'No evidence yet' : null

  return {
    label,
    tag,
    className: getMasteryClassName(state),
    hasEvidence: true,
    scoreText: formatMasteryScore(record.m),
  }
}

export function formatMasteryScore(value, { fallback = '—', suffix = '%' } = {}) {
  if (value === null || value === undefined || value === '') return fallback
  const num = Number(value)
  if (!Number.isFinite(num)) return fallback
  return `${Math.round(num)}${suffix}`
}
