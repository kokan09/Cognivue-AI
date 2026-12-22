export const FRONTIER_ZONE_ORDER = ['mastered', 'solid', 'frontier', 'blocked', 'beyond']

export const FRONTIER_ZONE_CLASS = {
  mastered: 'frontier-zone-mastered',
  solid: 'frontier-zone-solid',
  frontier: 'frontier-zone-frontier',
  blocked: 'frontier-zone-blocked',
  beyond: 'frontier-zone-beyond',
}

export const FRONTIER_ZONE_LABELS = {
  mastered: 'Mastered',
  solid: 'Solid',
  frontier: 'Ready to learn',
  blocked: 'Locked',
  beyond: 'Further ahead',
}

export function getZoneClassName(zone) {
  return FRONTIER_ZONE_CLASS[zone] || ''
}

export function getZoneLabel(zone, unmetPrereqTitle = '') {
  if (zone === 'blocked' && unmetPrereqTitle) {
    return `Locked until ${unmetPrereqTitle}`
  }
  return FRONTIER_ZONE_LABELS[zone] || 'Not assessed'
}

export function formatFrontierReason(item) {
  if (!item) return ''
  if (item.explanation) return item.explanation
  if (item.reason) return item.reason
  return getZoneLabel(item.zone)
}

export function formatFrontierMastery(mEff) {
  if (mEff === null || mEff === undefined || !Number.isFinite(Number(mEff))) {
    return 'no evidence yet'
  }
  return `${Math.round(Number(mEff))}%`
}

export function toFrontierPctBucket(value, max) {
  if (!max || !value || value <= 0) return 0
  const raw = Math.min(100, Math.max(0, (value / max) * 100))
  return Math.round(raw / 5) * 5
}
