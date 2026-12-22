export const MAX_ANALYSIS_NOTE_LENGTH = 2000;
const MAX_ACTIVITY_ID_LENGTH = 120;

export function normalizeAnalysisActivityId(value) {
  if (typeof value !== 'string') return null;
  const activityId = value.trim();
  if (!activityId || activityId.length > MAX_ACTIVITY_ID_LENGTH || /[\u0000-\u001f\u007f]/.test(activityId)) return null;
  return activityId;
}

export function normalizeAnalysisNote(value) {
  if (typeof value !== 'string') return null;
  const note = value.trim();
  return note.length > 0 && note.length <= MAX_ANALYSIS_NOTE_LENGTH ? note : null;
}

export function hasAnalyzedActivity(analyses, activityId) {
  return Array.isArray(analyses) && analyses.some((analysis) => String(analysis?.activityId ?? '') === activityId);
}
