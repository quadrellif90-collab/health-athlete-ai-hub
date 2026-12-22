const pad = (value) => String(value).padStart(2, '0');
const formatDate = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

export function analysisDatePreset(preset, now = new Date()) {
  const toDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const fromDate = new Date(toDate);
  if (preset === 'year') fromDate.setMonth(0, 1);
  else fromDate.setDate(fromDate.getDate() - preset + 1);
  return { from: formatDate(fromDate), to: formatDate(toDate) };
}
