const assert = require("node:assert/strict");
const test = require("node:test");
const { createChatbotService } = require("../src/service/ChatbotService");

const events = [
  {
    _id: "event-later",
    name: "Future Tech Summit",
    category: "Technology",
    date: "2026-01-05",
    time: "10:00",
    location: "Violet Hall",
    description: "A conference about emerging technology.",
    status: "Upcoming",
  },
  {
    _id: "event-next",
    name: "Cultural Gala",
    category: "Cultural",
    date: "2026-01-02",
    time: "18:30",
    location: "Garden Stage",
    description: "An evening celebrating local art and music.",
    status: "Upcoming",
  },
];

const createEventModel = (records) => ({
  find() {
    return {
      select() {
        return {
          lean: async () => records,
        };
      },
    };
  },
});

const createService = (records, overrides = {}) =>
  createChatbotService({
    eventModel: createEventModel(records),
    apiKey: "",
    now: () => new Date("2026-01-01T04:00:00.000Z"),
    fetchImpl: async () => {
      throw new Error("Unexpected provider request.");
    },
    ...overrides,
  });

test("answers common next-event questions with the nearest upcoming event", async () => {
  const service = createService(events);
  const answers = await Promise.all(
    [
      "When is the next event?",
      "What's the next event?",
      "Which event is happening next?",
    ].map((message) =>
      service.ask({ message, timeZone: "Asia/Kolkata" })
    )
  );

  for (const result of answers) {
    assert.match(result.answer, /Cultural Gala is the next upcoming event/);
    assert.match(result.answer, /2026-01-02, 18:30/);
    assert.deepEqual(result.events.map((event) => event._id), ["event-next"]);
  }
});

test("event search excludes past dates but keeps today after its start time", async () => {
  const service = createService(
    [
      {
        ...events[0],
        _id: "expired",
        name: "Expired Conference",
        date: "2026-12-03",
      },
      {
        ...events[0],
        _id: "today",
        name: "Today Workshop",
        date: "2026-12-04",
        time: "09:00",
      },
      {
        ...events[1],
        _id: "future",
        name: "Future Workshop",
        date: "2026-12-10",
      },
    ],
    { now: () => new Date("2026-12-04T06:00:00.000Z") }
  );

  const result = await service.ask({
    message: "show all events",
    timeZone: "Asia/Kolkata",
  });

  assert.deepEqual(
    result.events.map((event) => event._id),
    ["today", "future"]
  );
  assert.doesNotMatch(result.answer, /Expired Conference/);
});

test("does not describe event duration as time remaining", async () => {
  let providerRequest;
  const service = createService(events, {
    apiKey: "test-key",
    fetchImpl: async (_url, options) => {
      providerRequest = JSON.parse(options.body);
      return {
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [{ text: "The event record does not list its duration." }],
              },
            },
          ],
        }),
      };
    },
  });

  const result = await service.ask({
    message: "How long is Future Tech Summit?",
    timeZone: "Asia/Kolkata",
  });

  assert.equal(
    result.answer,
    "The event record does not list its duration."
  );
  assert.equal(
    providerRequest.contents[0].parts[0].text,
    "How long is Future Tech Summit?"
  );
  assert.match(
    providerRequest.systemInstruction.parts[0].text,
    /Verified event record:.*Future Tech Summit/
  );
});
