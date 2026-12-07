const assert = require("node:assert/strict");
const test = require("node:test");
const { createChatbotService } = require("../src/service/ChatbotService");

const event = {
  _id: "event-music-fest",
  name: "Music Fest",
  date: "2099-12-20",
  time: "18:00",
  location: "Main Hall",
  description: "Live music",
  tickets: 50,
  status: "Upcoming",
};

function createService({
  events = [event],
  bookedTickets = 38,
  onAggregate = () => {},
} = {}) {
  return createChatbotService({
    eventModel: {
      find() {
        return {
          select() {
            return { lean: async () => events };
          },
        };
      },
    },
    bookingModel: {
      async aggregate(pipeline) {
        onAggregate(pipeline);
        return bookedTickets === null
          ? []
          : [{ _id: event._id, confirmedBookedTickets: bookedTickets }];
      },
    },
    apiKey: "",
    now: () => new Date("2099-11-20T00:00:00.000Z"),
  });
}

test("reports live event ticket availability using confirmed ticket quantities", async () => {
  let pipeline;
  const service = createService({
    onAggregate(value) {
      pipeline = value;
    },
  });

  const result = await service.ask({
    message: "How many tickets are available for Music Fest?",
  });

  assert.equal(
    result.answer,
    "Music Fest currently has 12 tickets available. A total of 38 tickets have been booked out of 50 tickets."
  );
  assert.deepEqual(pipeline[0].$match.eventId.$in, [event._id]);
  assert.equal(pipeline[0].$match.status, "Confirmed");
  assert.deepEqual(pipeline[0].$match.numberOfTickets, {
    $type: "number",
    $gt: 0,
  });
  assert.equal(pipeline[1].$group.numberOfTickets.$max, "$numberOfTickets");
});

test("answers sold-out and remaining-ticket phrasings with database values", async () => {
  const soldOut = await createService({ bookedTickets: 50 }).ask({
    message: "Is Music Fest sold out?",
  });
  const available = await createService({ bookedTickets: 41 }).ask({
    message: "Are tickets still available for Music Fest?",
  });

  assert.equal(
    soldOut.answer,
    "Yes, Music Fest is SOLD OUT. All tickets have been booked."
  );
  assert.equal(
    available.answer,
    "Music Fest currently has 9 tickets available. A total of 41 tickets have been booked out of 50 tickets."
  );
});

test("asks for the exact event name if it cannot identify an event", async () => {
  let queriedBookings = false;
  const service = createService({
    onAggregate() {
      queriedBookings = true;
    },
  });

  const result = await service.ask({
    message: "What is the current ticket availability?",
  });

  assert.match(result.answer, /exact event name/i);
  assert.equal(queriedBookings, false);
});

test("clearly reports unavailable event data instead of inventing ticket counts", async () => {
  const result = await createService({ events: [] }).ask({
    message: "How many tickets are remaining for Music Fest?",
  });

  assert.match(result.answer, /Event data is currently unavailable/);
});

test("answers cancellation and refund questions with the stated policies", async () => {
  const service = createService();
  const cancellation = await service.ask({
    message: "Can I cancel my event booking?",
  });
  const refund = await service.ask({
    message: "What is the refund policy?",
  });

  assert.equal(
    cancellation.answer,
    "Event booking cancellation is not available. This was communicated during the booking confirmation process. Once a booking is confirmed, it cannot be cancelled."
  );
  assert.equal(
    refund.answer,
    "No refund is available for confirmed event bookings."
  );
});
