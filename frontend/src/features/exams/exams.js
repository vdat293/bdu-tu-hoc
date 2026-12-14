export const fields = { date: 'Ngày thi', time: 'Giờ thi', location: 'Địa điểm', room: 'Phòng thi' };
export const display = value => value || 'Chưa công bố';

const vietnamDate = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric'
});

export function examDay(now = new Date()) {
  return vietnamDate.format(now);
}

export function compareExams(previous, current) {
  const remaining = [...previous];
  const changes = [];
  const details = item => Object.keys(fields).map(k => display(item[k])).join(' · ');
  const unmatched = current.filter(item => {
    const index = remaining.findIndex(old => old.key === item.key && old.subject === item.subject &&
      Object.keys(fields).every(k => old[k] === item[k]));
    if (index < 0) return true;
    remaining.splice(index, 1);
    return false;
  });
  for (const item of unmatched) {
    const index = remaining.findIndex(old => old.key === item.key);
    if (index < 0) {
      changes.push({ subject: item.subject, lines: ['Đã thêm', details(item)] });
      continue;
    }
    const [old] = remaining.splice(index, 1);
    const lines = Object.entries({ subject: 'Môn thi', ...fields })
      .filter(([key]) => old[key] !== item[key])
      .map(([key, label]) => `${label}: ${display(old[key])} → ${display(item[key])}`);
    changes.push({ subject: item.subject, lines });
  }
  for (const old of remaining) changes.push({ subject: old.subject, lines: ['Không còn trong lịch', details(old)] });
  return changes;
}
