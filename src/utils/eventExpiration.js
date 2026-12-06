const EVENT_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const COMPLETED_STATUSES = new Set(["completed", "complete", "ended"]);

const getIndiaDateKey = (date = new Date()) => {
  const dateParts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const parts = Object.fromEntries(
    dateParts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );

  return `${parts.year}-${parts.month}-${parts.day}`;
};

const isValidEventDate = (value) => {
  if (typeof value !== "string" || !EVENT_DATE_PATTERN.test(value)) {
    return false;
  }

  const parsedDate = new Date(`${value}T00:00:00.000Z`);
  return (
    Number.isFinite(parsedDate.getTime()) &&
    parsedDate.toISOString().slice(0, 10) === value
  );
};

const isCompletedStatus = (value) =>
  COMPLETED_STATUSES.has(
    typeof value === "string" ? value.trim().toLowerCase() : ""
  );

const isEventActive = (event, now = new Date()) => {
  if (
    !event ||
    isCompletedStatus(event.status) ||
    !isValidEventDate(event.date)
  ) {
    return false;
  }

  return event.date >= getIndiaDateKey(now);
};

const filterActiveEvents = (events, now = new Date()) =>
  Array.isArray(events)
    ? events.filter((event) => isEventActive(event, now))
    : [];

const getUpcomingEventQuery = (now = new Date()) => ({
  date: {
    $gte: getIndiaDateKey(now),
    $regex: EVENT_DATE_PATTERN,
  },
  status: { $ne: "Completed" },
});

module.exports = {
  EVENT_DATE_PATTERN,
  filterActiveEvents,
  getIndiaDateKey,
  getUpcomingEventQuery,
  isCompletedStatus,
  isEventActive,
  isValidEventDate,
};
