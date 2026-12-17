import type { CropAssessment, SuitabilityResponse } from '../../api/crop'

export function assessmentBlockers(item: CropAssessment) {
  return item.factors.filter(({ name, status, weight }) => (name === 'location' || weight > 0) &&
    (status === 'missing_input' || status === 'incompatible_input'))
}

export function fieldEvidenceToReview(item: CropAssessment) {
  if (item.status === 'outside_reference_scope') return []
  return [...assessmentBlockers(item), ...item.factors.filter(({ name, status }) => name !== 'location' && status === 'outside_reference')]
}

export function rankingExplanation(data: SuitabilityResponse) {
  if (data.ranking_status === 'different_evidence_coverage') return 'different_coverage_help'
  if (data.assessments.every(({ status }) => status === 'outside_reference_scope')) return 'ranking_no_regional_scope'
  if (data.assessments.some((item) => assessmentBlockers(item).length)) return 'ranking_evidence_incomplete'
  if (data.assessments.some(({ score }) => score === 0)) return 'ranking_no_positive_matches'
  return 'insufficient_ranking_help'
}
