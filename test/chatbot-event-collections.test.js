const assert = require("node:assert/strict");
const test = require("node:test");
const { createChatbotService } = require("../src/service/ChatbotService");

const events = [
  {
    _id: "music-a",
    name: "Music Fest",
    category: "Music",
    date: "2099-12-20",
    time: "18:00",
    venue: "Main Hall",
    location: "Main Hall",
    description: "Live music",
    tickets: 50,
    ticketPrice: 10,
    status: "Upcoming",
  },
  {
    _id: "music-b",
    name: "Music Night",
    category: "music",
    date: "2099-12-21",
    time: "18:00",
    venue: "Garden Stage",
    location: "Garden Stage",
    description: "An evening of music",
    tickets: 20,
    ticketPrice: 0,
    status: "Upcoming",
  },
  {
    _id: "theater-sold-out",
    name: "Theater Gala",
    category: "Theater",
    date: "2099-12-22",
    time: "19:00",
    venue: "City Theater",
    location: "City Theater",
    description: "A stage performance",
    tickets: 10,
    ticketPrice: 15,
    status: "Upcoming",
  },
  {
    _id: "unpriced",
    name: "Unpriced Exhibition",
    category: "Exhibition",
    date: "2099-12-23",
    time: "10:00",
    venue: "Gallery",
    location: "Gallery",
    description: "An exhibition",
    tickets: 5,
    status: "Upcoming",
  },
  {
    _id: "completed",
    name: "Completed Concert",
    category: "Music",
    date: "2099-12-24",
    time: "10:00",
    venue: "Hall",
    location: "Hall",
    description: "Completed",
    tickets: 10,
    ticketPrice: 10,
    status: "Completed",
  },
  {
    _id: "expired",
    name: "Expired Concert",
    category: "Music",
    date: "2099-11-19",
    time: "10:00",
    venue: "Hall",
    location: "Hall",
    description: "Expired",
    tickets: 10,
    ticketPrice: 10,
    status: "Upcoming",
  },
];

const bookedQuantities = new Map([
  ["music-a", 38],
  ["music-b", 4],
  ["theater-sold-out", 10],
]);

function createService(records = events, booked = bookedQuantities) {
  return createChatbotService({
    eventModel: {
      find() {
        return {
          select() {
            return { lean: async () => records };
          },
        };
      },
    },
    bookingModel: {
      async aggregate(pipeline) {
        assert.equal(pipeline[0].$match.status, "Confirmed");
        assert.deepEqual(pipeline[0].$match.numberOfTickets, {
          $type: "number",
          $gt: 0,
        });
        const eventIds = pipeline[0].$match.eventId.$in.map(String);
        return eventIds
          .filter((id) => booked.has(id))
          .map((id) => ({
            _id: id,
            confirmedBookedTickets: booked.get(id),
          }));
      },
    },
    apiKey: "",
    now: () => new Date("2099-11-20T00:00:00.000Z"),
  });
}

test("lists unique categories drawn from active database events", async () => {
  const service = createService();
  for (const message of [
    "What categories are available?",
    "Which categories are there on Eventora?",
    "List all event categories.",
  ]) {
    const result = await service.ask({ message });
    assert.equal(
      result.answer,
      "Available event categories:\n- Exhibition\n- Music\n- Theater"
    );
    assert.deepEqual(result.events, []);
  }
});

test("lists currently bookable events with database ticket availability", async () => {
  const service = createService();
  for (const message of [
    "What events are available?",
    "Show all available events.",
    "Which events can I book?",
    "List upcoming events.",
  ]) {
    const result = await service.ask({ message });
    assert.deepEqual(
      result.events.map((event) => [event.name, event.remainingTickets]),
      [
        ["Music Fest", 12],
        ["Music Night", 16],
      ],
      `${message}: ${result.answer}`
    );
    assert.match(result.answer, /Category: Music/);
    assert.match(result.answer, /Date: 2099-12-20/);
    assert.match(result.answer, /Venue: Main Hall/);
    assert.match(result.answer, /Tickets available: 12/);
    assert.doesNotMatch(result.answer, /Theater Gala|Unpriced Exhibition|Expired Concert|Completed Concert/);
  }
});

test("lists sold-out events and reports when none are sold out", async () => {
  const soldOut = await createService().ask({
    message: "Which events are sold out?",
  });
  const noneSoldOut = await createService(
    events.filter((event) => event._id !== "theater-sold-out"),
    new Map([["music-a", 38], ["music-b", 4]])
  ).ask({
    message: "Show sold-out events.",
  });

  assert.equal(soldOut.events.length, 1);
  assert.equal(soldOut.events[0].name, "Theater Gala");
  assert.match(soldOut.answer, /Theater Gala/);
  assert.equal(noneSoldOut.answer, "There are currently no sold-out events.");
});

test("uses the Contact page response for varied support questions", async () => {
  const service = createService([]);
  const expected =
    "You can find our support team contact details on the Contact page. Please visit the Contact section on Eventora.";

  for (const message of [
    "I need your support team ID.",
    "How can I contact support?",
    "How can I reach your team?",
    "I need customer support.",
  ]) {
    const result = await service.ask({ message });
    assert.equal(result.answer, expected);
    assert.deepEqual(result.options, [
      { label: "Contact page", value: "/contact", type: "navigation" },
    ]);
  }
});

test("uses the configured event-information fallback for unsupported event facts", async () => {
  const service = createService();
  const result = await service.ask({
    message: "Does Music Fest allow pets?",
  });

  assert.equal(
    result.answer,
    "For more information about this event, please visit the Events page on Eventora."
  );
  assert.deepEqual(result.events, []);
});
