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

test("answers cancellation questions with the unavailable policy without reading bookings", async () => {
  let bookingQuery;
  const service = createService({
    onBookingFind(query) {
      bookingQuery = query;
    },
  });

  const expected =
    "Event booking cancellation is not available. This was communicated during the booking confirmation process. Once a booking is confirmed, it cannot be cancelled.";
  for (const message of [
    "Can I cancel my event booking?",
    "Is cancellation available?",
    "How can I cancel my ticket?",
    "Can I cancel my reservation?",
  ]) {
    const result = await service.ask({ message, userId });
    assert.equal(result.answer, expected);
    assert.deepEqual(result.events, []);
  }
  assert.equal(bookingQuery, undefined);

  const ending = await service.ask({
    message: "No, that's all. Thank you!",
    history: [{ role: "assistant", content: expected }],
    userId,
  });
  assert.match(ending.answer, /^You're welcome!/);
  assert.match(ending.answer, /Have a wonderful day!$/);
});

test("rejects old chatbot cancellation follow-ups without starting a cancellation", async () => {
  let bookingLookups = 0;
  const service = createService({
    onBookingFind() {
      bookingLookups += 1;
    },
  });

  const result = await service.ask({
    message: "Yes, please",
    history: [
      {
        role: "assistant",
        content:
          "Your booking is confirmed. Would you like me to proceed with cancelling your booking?",
        bookingIds: [bookingId],
      },
    ],
    userId,
  });

  assert.equal(
    result.answer,
    "Event booking cancellation is not available. This was communicated during the booking confirmation process. Once a booking is confirmed, it cannot be cancelled."
  );
  assert.deepEqual(result.events, []);
  assert.equal(bookingLookups, 0);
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
