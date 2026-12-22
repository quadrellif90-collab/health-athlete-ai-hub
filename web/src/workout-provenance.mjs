const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function workoutProvenance(workout) {
  const sourceActivityId = String(workout?.sourceActivityId ?? '').trim();
  if (!sourceActivityId) return { kind: 'unknown', date: null };

  const candidate = typeof workout.measuredAt === 'string' ? workout.measuredAt.slice(0, 10) : '';
  const parsed = ISO_DATE.test(candidate) ? new Date(`${candidate}T00:00:00Z`) : null;
  const date = parsed && !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === candidate
    ? candidate
    : null;
  return { kind: 'measured', date };
}
