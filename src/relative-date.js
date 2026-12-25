const minute = 60 * 1000;
const hour = 60 * minute;
const day = 24 * hour;
const relative = new Intl.RelativeTimeFormat();
const natural = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });

export function relativeDate(timestamp, now = Date.now()) {
    const elapsed = now - timestamp;
    if (elapsed < 0)
        return null;
    if (elapsed < minute)
        return natural.format(0, 'second');
    if (elapsed < hour)
        return relative.format(-Math.floor(elapsed / minute), 'minute');
    if (elapsed < day)
        return relative.format(-Math.floor(elapsed / hour), 'hour');
    const days = Math.floor(elapsed / day);
    if (days === 1)
        return natural.format(-1, 'day');
    if (days < 7)
        return relative.format(-days, 'day');
    if (days < 30)
        return relative.format(-Math.floor(days / 7), 'week');
    return relative.format(-Math.floor(days / 30), 'month');
}
