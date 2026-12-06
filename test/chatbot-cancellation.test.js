const assert = require("node:assert/strict");
const express = require("express");
const test = require("node:test");
const bookingRouter = require("../src/router/BookTicketRouter");
const authMiddleware = require("../src/middleware/authmiddleware");
const {
  createChatbotController,
} = require("../src/controller/ChatbotController");
const {
  createChatbotService,
  normalizeEvent,
} = require("../src/service/ChatbotService");
const {
  cancelBookingData,
} = require("../src/service/BookTicketService");

const userId = "507f1f77bcf86cd799439011";
const bookingId = "507f1f77bcf86cd799439012";
const eventId = "507f1f77bcf86cd799439013";
const event = {
  _id: eventId,
  name: "Tech Fest",
  category: "Technology",
  date: "2099-12-20",
  time: "10:00 AM",
  location: "Chennai",
  description: "Technology event",
  status: "Upcoming",
};
const booking = {
  _id: bookingId,
  userId,
  eventId,
  eventName: "Tech Fest",
  status: "Confirmed",
  numberOfTickets: 1,
};

function createEventModel(events = [event]) {
  return {
    find() {
      return {
        select() {
          return {
            lean: async () => events,
          };
        },
      };
    },
  };
}

function createBookingModel(bookings = [booking], onFind = () => {}) {
  return {
    find(query) {
      onFind(query);
      return {
        select() {
          return {
            lean: async () => bookings,
          };
        },
      };
    },
  };
}

function createService({
  events = [event],
  bookings = [booking],
  onBookingFind = () => {},
  now = "2099-11-20T00:00:00.000Z",
} = {}) {
  return createChatbotService({
    eventModel: createEventModel(events),
    bookingModel: createBookingModel(bookings, onBookingFind),
    apiKey: "",
    now: () => new Date(now),
    fetchImpl: async () => {
      assert.fail("Cancellation responses must not call Gemini.");
    },
  });
}

function queryEventModel(record) {
  return {
    findById(id) {
      assert.equal(String(id), eventId);
      return {
        select() {
          return {
            lean: async () => record,
          };
        },
      };
    },
  };
}

test("does not mark a date-only event completed before its local date ends", () => {
  const eventToday = normalizeEvent(
    { ...event, date: "2099-12-20", time: "" },
    new Date("2099-12-20T15:00:00.000Z"),
    "UTC"
  );

  assert.equal(eventToday.status, "Upcoming");
});

test("asks which event before retrieving bookings", async () => {
  let bookingQuery;
  const service = createService({
    onBookingFind(query) {
      bookingQuery = query;
    },
  });

  const result = await service.ask({
    message: "How can I cancel my event booking?",
    userId,
  });

  assert.match(result.answer, /which event you want to cancel/i);
  assert.doesNotMatch(result.answer, /Have a wonderful day|Happy exploring with Eventora/);
  assert.deepEqual(result.events, []);
  assert.equal(bookingQuery, undefined);

  const ending = await service.ask({
    message: "No, that's all. Thank you!",
    history: [{ role: "assistant", content: result.answer }],
    userId,
  });
  assert.match(ending.answer, /^You're welcome!/);
  assert.match(ending.answer, /Have a wonderful day!$/);
});

test("matches the user's own booking and calculates the cancellation deadline", async () => {
  let bookingQuery;
  const service = createService({
    onBookingFind(query) {
      bookingQuery = query;
    },
  });

  const result = await service.ask({
    message: "tech fest",
    history: [
      {
        role: "assistant",
        content: "Sure! Could you please tell me which event you want to cancel?",
      },
    ],
    timeZone: "Asia/Kolkata",
    userId,
  });

  assert.deepEqual(bookingQuery, { userId });
  assert.match(result.answer, /Tech Fest/);
  assert.match(result.answer, /Tech Fest/);
  assert.match(result.answer, /15 December 2099/);
  assert.match(result.answer, /days remaining/i);
  assert.match(result.answer, /Would you like me to proceed with cancelling your booking\?/);
  assert.doesNotMatch(result.answer, /Have a wonderful day|Happy exploring with Eventora/);
  assert.equal(result.events[0].bookingId, bookingId);
});

test("does not imply a booking exists when the user has none", async () => {
  const service = createService({ bookings: [] });
  const result = await service.ask({
    message: "Tech Fest",
    history: [
      {
        role: "assistant",
        content: "Sure! Could you please tell me which event you want to cancel?",
      },
    ],
    userId,
  });

  assert.match(result.answer, /couldn't find a confirmed booking/i);
  assert.deepEqual(result.events, []);
});

test("asks for clarification when multiple booked events match", async () => {
  const firstEvent = {
    ...event,
    name: "Tech Fest 2026",
  };
  const secondEvent = {
    ...event,
    _id: "507f1f77bcf86cd799439014",
    name: "Tech Fest 2027",
    date: "2099-12-21",
  };
  const service = createService({
    events: [firstEvent, secondEvent],
    bookings: [
      {
        ...booking,
        eventId: firstEvent._id,
        eventName: firstEvent.name,
      },
      {
        ...booking,
        _id: "507f1f77bcf86cd799439015",
        eventId: secondEvent._id,
        eventName: secondEvent.name,
      },
    ],
  });

  const result = await service.ask({
    message: "tech fest",
    history: [
      {
        role: "assistant",
        content: "Sure! Could you please tell me which event you want to cancel?",
      },
    ],
    userId,
  });

  assert.match(result.answer, /Which event booking would you like to cancel/i);
  assert.doesNotMatch(result.answer, /Have a wonderful day|Happy exploring with Eventora/);
  assert.equal(result.events.length, 2);
  assert.notEqual(result.events[0].bookingId, result.events[1].bookingId);

  const selected = await service.ask({
    message: "Tech Fest 2026",
    history: [
      {
        role: "assistant",
        content: result.answer,
        bookingIds: result.events.map((item) => item.bookingId),
      },
    ],
    userId,
  });
  assert.match(selected.answer, /Would you like me to proceed with cancelling/i);
  assert.equal(selected.events[0].bookingId, "507f1f77bcf86cd799439012");
});

test("does not offer cancellation for an event that has already taken place", async () => {
  const completedEvent = {
    ...event,
    date: "2020-12-20",
    status: "Completed",
  };
  const service = createService({
    events: [completedEvent],
    now: "2021-01-01T00:00:00.000Z",
  });
  const result = await service.ask({
    message: "Tech Fest",
    history: [
      {
        role: "assistant",
        content: "Sure! Could you please tell me which event you want to cancel?",
      },
    ],
    userId,
  });

  assert.match(result.answer, /already taken place/i);
  assert.deepEqual(result.events, []);
});

test("only explicit confirmation returns a cancellation action", async () => {
  const service = createService();
  const history = [
    {
      role: "assistant",
      content:
        "Your booking is confirmed. Would you like me to proceed with cancelling your booking?",
      bookingIds: [bookingId],
    },
  ];

  const confirmed = await service.ask({
    message: "Yes, please",
    history,
    userId,
  });
  const declined = await service.ask({
    message: "No",
    history,
    userId,
  });

  assert.equal(confirmed.events[0].cancellationAction, "cancel");
  assert.equal(confirmed.events[0].bookingId, bookingId);
  assert.match(declined.answer, /won't cancel/i);
  assert.match(declined.answer, /Have a wonderful day!$/);
  assert.deepEqual(declined.events, []);
});

test("chatbot controller passes only its verified user identity to the service", async () => {
  let serviceInput;
  const controller = createChatbotController({
    async ask(input) {
      serviceInput = input;
      return { answer: "ok", events: [] };
    },
  });
  const response = {
    statusCode: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };

  await controller.ask(
    {
      userId,
      body: { message: "hello", userId: "attacker-controlled-id" },
    },
    response
  );

  assert.equal(serviceInput.userId, userId);
  assert.equal(response.statusCode, 200);
});

test("registers an authenticated cancellation route", () => {
  const route = bookingRouter.stack.find(
    (layer) => layer.route?.path === "/cancel/:id"
  )?.route;

  assert.ok(route);
  assert.equal(route.methods.patch, true);
  assert.equal(route.stack[0].handle, authMiddleware);
});

test("rejects cancellation requests without a token", async (t) => {
  const app = express();
  app.use(express.json());
  app.use("/booking", bookingRouter);
  const server = app.listen(0);
  t.after(
    () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      })
  );
  await new Promise((resolve) => server.once("listening", resolve));

  const response = await fetch(
    `http://127.0.0.1:${server.address().port}/booking/cancel/${bookingId}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ timeZone: "UTC" }),
    }
  );

  assert.equal(response.status, 401);
  assert.equal((await response.json()).success, false);
});

test("cancels only the authenticated user's booking and checks the event date", async () => {
  let bookingQuery;
  let updateQuery;
  const savedBooking = { ...booking };
  const eventForCancellation = {
    ...event,
    tickets: 20,
    allocatedSeatCount: 1,
    ticketInventoryInitialized: true,
    seatNumberSequence: 1,
  };
  const cancellationEventModel = queryEventModel(eventForCancellation);
  cancellationEventModel.findOneAndUpdate = async () => ({
    ...eventForCancellation,
    allocatedSeatCount: 0,
  });
  const result = await cancelBookingData(
    bookingId,
    userId,
    false,
    {
      bookingModel: {
        async findOne(query) {
          bookingQuery = query;
          return savedBooking;
        },
        async findOneAndUpdate(query, update) {
          updateQuery = query;
          Object.assign(savedBooking, update.$set);
          return savedBooking;
        },
      },
      eventModel: cancellationEventModel,
      now: () => new Date("2099-11-20T00:00:00.000Z"),
      runTransaction: async (callback) => callback(null),
    }
  );

  assert.deepEqual(bookingQuery, { _id: bookingId, userId });
  assert.deepEqual(updateQuery, {
    _id: bookingId,
    userId,
    status: "Confirmed",
    cancellationProcessing: true,
  });
  assert.equal(savedBooking.status, "Cancelled");
  assert.equal(savedBooking.refundStatus, "Not Applicable");
  assert.equal(savedBooking.cancellationDate.toISOString(), "2099-11-20T00:00:00.000Z");
  assert.equal(result.remainingCancellationDays, 25);
  assert.equal(result.success, true);
});

test("does not cancel when the event date is unavailable", async () => {
  let saved = false;
  const result = await cancelBookingData(
    bookingId,
    userId,
    false,
    {
      bookingModel: {
        async findOne() {
          return { ...booking };
        },
        async findOneAndUpdate() {
          saved = true;
        },
      },
      eventModel: queryEventModel({ ...event, date: "" }),
    }
  );

  assert.equal(result.code, "EVENT_DATE_UNAVAILABLE");
  assert.equal(saved, false);
});

test("does not cancel completed events or bookings not owned by the user", async () => {
  let saved = false;
  const completedResult = await cancelBookingData(
    bookingId,
    userId,
    false,
    {
      bookingModel: {
        async findOne() {
          return { ...booking };
        },
        async findOneAndUpdate() {
          saved = true;
        },
      },
      eventModel: queryEventModel({ ...event, status: "Completed" }),
      now: () => new Date("2099-11-20T00:00:00.000Z"),
    }
  );

  const ownerQueryResult = await cancelBookingData(
    bookingId,
    "507f1f77bcf86cd799439099",
    false,
    {
      bookingModel: {
        async findOne(query) {
          assert.equal(query.userId, "507f1f77bcf86cd799439099");
          return null;
        },
        async findOneAndUpdate() {
          assert.fail("Unowned bookings must not be updated.");
        },
      },
    }
  );

  assert.equal(completedResult.code, "EVENT_COMPLETED");
  assert.equal(ownerQueryResult.code, "BOOKING_NOT_FOUND");
  assert.equal(saved, false);
});

test("reports persistence failures without returning a successful cancellation", async () => {
  const previousError = console.error;
  console.error = () => {};
  let result;
  try {
    result = await cancelBookingData(
      bookingId,
      userId,
      false,
      {
        bookingModel: {
          async findOne() {
            return { ...booking };
          },
          async findOneAndUpdate() {
            throw new Error("database details");
          },
        },
        eventModel: queryEventModel(event),
        now: () => new Date("2099-11-20T00:00:00.000Z"),
      }
    );
  } finally {
    console.error = previousError;
  }

  assert.equal(result.success, false);
  assert.equal(result.code, "CANCELLATION_FAILED");
  assert.doesNotMatch(result.message, /database details/);
});
