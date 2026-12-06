const assert = require("node:assert/strict");
const test = require("node:test");
const eventModel = require("../src/model/EventModel");
const BookTicketModel = require("../src/model/BookTicketModel");
const {
  getEvents,
  getIndiaDateKey,
  getSingleEvent,
} = require("../src/controller/EventController");
const {
  filterActiveEvents,
  isEventActive,
} = require("../src/utils/eventExpiration");

const addDays = (date, days) => {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
};

const createEvent = (id, date, createdAt) => ({
  _id: id,
  date,
  createdAt: new Date(createdAt),
});

test("uses IST calendar-day boundaries for the upcoming date key", () => {
  assert.equal(
    getIndiaDateKey(new Date("2026-01-01T18:29:59.999Z")),
    "2026-01-01"
  );
  assert.equal(
    getIndiaDateKey(new Date("2026-01-01T18:30:00.000Z")),
    "2026-01-02"
  );
});

test("keeps all events through the end of their IST calendar date", () => {
  const now = new Date("2026-12-04T06:00:00.000Z");
  const records = [
    { _id: "yesterday", date: "2026-12-03", time: "23:59" },
    { _id: "today-started", date: "2026-12-04", time: "09:00" },
    { _id: "tomorrow", date: "2026-12-05", time: "10:00" },
    { _id: "future", date: "2026-12-10", time: "10:00" },
    { _id: "invalid", date: "2026-02-30" },
  ];

  assert.deepEqual(
    filterActiveEvents(records, now).map((event) => event._id),
    ["today-started", "tomorrow", "future"]
  );
  assert.equal(isEventActive(records[1], now), true);
});

test("returns only valid today and future events, newest created first", async () => {
  const today = getIndiaDateKey();
  const events = [
    createEvent("future-old", addDays(today, 7), "2026-01-02T00:00:00.000Z"),
    createEvent("today", today, "2026-01-03T00:00:00.000Z"),
    {
      ...createEvent("completed", addDays(today, 5), "2026-01-10T00:00:00.000Z"),
      status: "Completed",
    },
    createEvent("past", addDays(today, -1), "2026-01-07T00:00:00.000Z"),
    createEvent("future-new", addDays(today, 1), "2026-01-05T00:00:00.000Z"),
    createEvent("tie-a", addDays(today, 2), "2026-01-04T00:00:00.000Z"),
    createEvent("tie-b", addDays(today, 3), "2026-01-04T00:00:00.000Z"),
    createEvent("invalid", "9999-99-99", "2026-01-06T00:00:00.000Z"),
    createEvent("missing", undefined, "2026-01-08T00:00:00.000Z"),
    createEvent("impossible", "2026-02-30", "2026-01-09T00:00:00.000Z"),
  ];

  const originalFind = eventModel.find;
  const originalAggregate = BookTicketModel.aggregate;
  let capturedFilter;
  let capturedSort;
  BookTicketModel.aggregate = () => Promise.resolve([]);
  eventModel.find = (filter) => {
    capturedFilter = filter;
    return {
      sort(sort) {
        capturedSort = sort;
        const sortedEvents = [...events].sort((left, right) => {
          const createdAtDifference =
            right.createdAt.getTime() - left.createdAt.getTime();
          return (
            createdAtDifference ||
            String(right._id).localeCompare(String(left._id))
          );
        });
        return Promise.resolve(sortedEvents);
      },
    };
  };

  try {
    const response = {
      statusCode: undefined,
      body: undefined,
      set() {
        return this;
      },
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        this.body = body;
        return this;
      },
    };

    await getEvents({}, response);

    assert.equal(response.statusCode, 200);
    assert.equal(response.body.success, true);
    assert.deepEqual(
      response.body.data.map((event) => event._id),
      ["future-new", "tie-b", "tie-a", "today", "future-old"]
    );
    assert.equal(capturedFilter.date.$gte, today);
    assert.equal(capturedFilter.date.$regex.test(addDays(today, 1)), true);
    assert.deepEqual(capturedFilter.status, { $ne: "Completed" });
    assert.deepEqual(capturedSort, { createdAt: -1, _id: -1 });
  } finally {
    eventModel.find = originalFind;
    BookTicketModel.aggregate = originalAggregate;
  }
});

test("does not return an expired event from the public event details API", async () => {
  const originalFindById = eventModel.findById;
  const response = {
    statusCode: undefined,
    body: undefined,
    set() {
      return this;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };

  eventModel.findById = async () => ({
    _id: "expired-event",
    date: addDays(getIndiaDateKey(), -1),
    time: "23:59",
    status: "Upcoming",
  });

  try {
    await getSingleEvent({ params: { id: "expired-event" } }, response);
    assert.equal(response.statusCode, 404);
    assert.equal(response.body.success, false);
  } finally {
    eventModel.findById = originalFindById;
  }
});
