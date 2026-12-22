import { weekPlanVsActual } from './planning.mjs';
import { normalizeWeekTag } from './week-tags.mjs';
import { sessionGoalProgress } from './week-insights.mjs';

const ARCHIVE_WEEKS = 12;
export const MAX_ARCHIVE_PAGE = 1000;
const pad = (value) => String(value).padStart(2, '0');
const addDays = (date, days) => {
  const [year, month, day] = date.split('-').map(Number);
  const next = new Date(Date.UTC(year, month - 1, day));
  next.setUTCDate(next.getUTCDate() + days);
  return `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}`;
};

function validPeriodStart(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validatePage(page) {
  if (!Number.isInteger(page) || page < 0 || page > MAX_ARCHIVE_PAGE) {
    throw new TypeError('Pagina archivio non valida.');
  }
}

export function weekArchivePeriodStarts(currentFrom = new Date().toISOString().slice(0, 10), page = 0) {
  if (!validPeriodStart(currentFrom)) throw new TypeError('Data di inizio periodo non valida.');
  validatePage(page);
  const pageOffset = page * ARCHIVE_WEEKS;
  return Array.from({ length: ARCHIVE_WEEKS }, (_, index) => addDays(currentFrom, (index - ARCHIVE_WEEKS + 1 - pageOffset) * 7));
}

export function buildWeekArchive({ currentFrom = new Date().toISOString().slice(0, 10), page = 0, events = [], activities = [], analyses = [], notes = {}, tags = {}, weeklySessionGoal = null } = {}) {
  return weekArchivePeriodStarts(currentFrom, page).map((from) => {
    const to = addDays(from, 6);
    const note = typeof notes?.[from] === 'string' ? notes[from].trim() : '';
    const comparison = weekPlanVsActual(events, activities, analyses, from, to);
    return {
      from,
      to,
      current: from === currentFrom,
      comparison,
      sessionGoal: sessionGoalProgress(comparison, weeklySessionGoal),
      tag: normalizeWeekTag(tags?.[from]) || '',
      note
    };
  });
}

export function hasOlderWeekArchiveData({ currentFrom = new Date().toISOString().slice(0, 10), page = 0, events = [], activities = [], notes = {}, tags = {} } = {}) {
  const firstWeekFrom = weekArchivePeriodStarts(currentFrom, page)[0];
  const hasOlderDatedItem = (items) => (Array.isArray(items) ? items : []).some((item) =>
    validPeriodStart(item?.date) && item.date < firstWeekFrom
  );
  const hasOlderSavedItem = (items, isSaved) => items && typeof items === 'object' && !Array.isArray(items)
    && Object.entries(items).some(([from, value]) => validPeriodStart(from) && from < firstWeekFrom && isSaved(value));

  return hasOlderDatedItem(events)
    || hasOlderDatedItem(activities)
    || hasOlderSavedItem(notes, (note) => typeof note === 'string' && Boolean(note.trim()))
    || hasOlderSavedItem(tags, (tag) => Boolean(normalizeWeekTag(tag)));
}
