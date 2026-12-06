const assert = require("node:assert/strict");
const test = require("node:test");
const {
  createCancelBookingHandler,
} = require("../src/controller/BookTicketController");
const {
  cancelBookingData,
} = require("../src/service/BookTicketService");
const {
  createBookingCancellationEmail,
} = require("../src/service/BookingConfirmationEmailService");

const userId = "507f1f77bcf86cd799439011";
const bookingId = "507f1f77bcf86cd799439012";
const eventId = "507f1f77bcf86cd799439013";
const booking = {
  _id: bookingId,
  userId,
  userName: "Eventora User",
  userEmail: "owner@example.com",
  eventId,
  eventName: "Future Tech Summit",
  eventDate: new Date("2099-12-20T00:00:00.000Z"),
  numberOfTickets: 2,
  ticketPrice: 600,
  totalAmount: 1200,
  status: "Confirmed",
  attendees: [{ seatNumber: "S-0001" }, { seatNumber: "S-0002" }],
};
const event = {
  date: "2099-12-20",
  time: "10:00 AM",
  status: "Upcoming",
};

const makeModels = (initialBooking = booking, eventRecord = event) => {
  const storedBooking = { ...initialBooking };
  const storedEvent = {
    _id: eventId,
    ...eventRecord,
    tickets: 20,
    allocatedSeatCount: 2,
    ticketInventoryInitialized: true,
    seatNumberSequence: 2,
  };
  const makeQuery = (getValue) => ({
    select() {
      return this;
    },
    session() {
      return this;
    },
    lean() {
      return this;
    },
    then(resolve, reject) {
      return Promise.resolve().then(getValue).then(resolve, reject);
    },
  });
  const bookingModel = {
    findOne(query) {
      return makeQuery(() => {
        if (
          String(query._id) !== String(storedBooking._id) ||
          (query.userId &&
            String(query.userId) !== String(storedBooking.userId))
        ) {
          return null;
        }
        return storedBooking;
      });
    },
    findOneAndUpdate(query, update) {
      return makeQuery(() => {
        const isClaim = query.cancellationProcessing?.$ne === true;
        const matchesProcessing = isClaim
          ? storedBooking.cancellationProcessing !== true
          : query.cancellationProcessing !== true ||
            storedBooking.cancellationProcessing === true;
        if (
          storedBooking.status !== query.status ||
          !matchesProcessing ||
          String(query._id) !== String(storedBooking._id) ||
          (query.userId &&
            String(query.userId) !== String(storedBooking.userId))
        ) {
          return null;
        }
        Object.assign(storedBooking, update.$set);
        return storedBooking;
      });
    },
    aggregate(pipeline) {
      const result = pipeline.some((stage) => stage.$unwind)
        ? [{ maxSequence: 2 }]
        : [
            {
              ticketCount:
                storedBooking.status === "Confirmed"
                  ? storedBooking.numberOfTickets
                  : 0,
            },
          ];
      return makeQuery(() => result);
    },
    async updateOne(query, update) {
      if (
        String(query._id) !== String(storedBooking._id) ||
        (query.status && storedBooking.status !== query.status) ||
        (query.userId &&
          String(query.userId) !== String(storedBooking.userId))
      ) {
        return { matchedCount: 0 };
      }
      if (
        query.cancellationProcessing === true &&
        storedBooking.cancellationProcessing !== true
      ) {
        return { matchedCount: 0 };
      }
      Object.assign(storedBooking, update.$set);
      return { matchedCount: 1 };
    },
  };
  const eventModel = {
    findById(id) {
      assert.equal(String(id), String(eventId));
      return makeQuery(() => storedEvent);
    },
    async updateOne(filter, update) {
      if (storedEvent.ticketInventoryInitialized === true) {
        return { matchedCount: 0 };
      }
      Object.assign(storedEvent, update.$set);
      return { matchedCount: 1 };
    },
    findOneAndUpdate(filter, update) {
      return makeQuery(() => {
        const decrement = update.$inc.allocatedSeatCount;
        if (
          String(filter._id) !== String(eventId) ||
          storedEvent.allocatedSeatCount < Math.abs(decrement)
        ) {
          return null;
        }
        storedEvent.allocatedSeatCount += decrement;
        return storedEvent;
      });
    },
  };

  return {
    bookingModel,
    eventModel,
    storedBooking,
    storedEvent,
    runTransaction: async (callback) => callback(null),
  };
};

const makeResponse = () => ({
  statusCode: undefined,
  body: undefined,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test("cancels the owned booking, records a mock refund, and preserves booking details", async () => {
  const models = makeModels();
  const result = await cancelBookingData(bookingId, userId, false, {
    ...models,
    now: () => new Date("2099-11-20T06:00:00.000Z"),
  });

  assert.equal(result.success, true);
  assert.equal(models.storedBooking.status, "Cancelled");
  assert.equal(models.storedBooking.refundStatus, "Mock Refunded");
  assert.equal(models.storedBooking.refundAmount, 1200);
  assert.equal(
    models.storedBooking.refundReferenceId,
    `MOCK-REFUND-${bookingId}`
  );
  assert.equal(models.storedBooking.eventId, eventId);
  assert.equal(models.storedEvent.allocatedSeatCount, 0);
  assert.deepEqual(
    models.storedBooking.attendees.map((attendee) => attendee.seatNumber),
    ["S-0001", "S-0002"]
  );
  assert.equal(result.remainingCancellationDays, 25);
});

test("does not cancel after the five-day cancellation deadline", async () => {
  const models = makeModels();
  let refundCalled = false;
  const result = await cancelBookingData(bookingId, userId, false, {
    ...models,
    now: () => new Date("2099-12-16T06:00:00.000Z"),
    refundProcessor: async () => {
      refundCalled = true;
      return { success: true };
    },
  });

  assert.equal(result.code, "CANCELLATION_DEADLINE_PASSED");
  assert.equal(result.cancellationDeadline, "2099-12-15");
  assert.equal(refundCalled, false);
  assert.equal(models.storedBooking.status, "Confirmed");
});

test("allows cancellation on the deadline day", async () => {
  const models = makeModels();
  const result = await cancelBookingData(bookingId, userId, false, {
    ...models,
    now: () => new Date("2099-12-15T06:00:00.000Z"),
  });

  assert.equal(result.success, true);
  assert.equal(result.cancellationDeadline, "2099-12-15");
  assert.equal(result.remainingCancellationDays, 0);
});

test("records a failed refund without cancelling the booking", async () => {
  const models = makeModels();
  const result = await cancelBookingData(bookingId, userId, false, {
    ...models,
    now: () => new Date("2099-11-20T06:00:00.000Z"),
    refundProcessor: async () => {
      throw new Error("mock refund failed");
    },
  });

  assert.equal(result.code, "REFUND_FAILED");
  assert.equal(models.storedBooking.status, "Confirmed");
  assert.equal(models.storedBooking.refundStatus, "Failed");
});

test("returns already cancelled on repeat requests without repeating the refund", async () => {
  const models = makeModels();
  let refundCalls = 0;
  const options = {
    ...models,
    now: () => new Date("2099-11-20T06:00:00.000Z"),
    refundProcessor: async () => {
      refundCalls += 1;
      return {
        success: true,
        status: "Mock Refunded",
        amount: 1200,
        referenceId: `MOCK-REFUND-${bookingId}`,
      };
    },
  };

  const first = await cancelBookingData(bookingId, userId, false, options);
  const second = await cancelBookingData(bookingId, userId, false, options);

  assert.equal(first.success, true);
  assert.equal(second.code, "BOOKING_ALREADY_CANCELLED");
  assert.equal(refundCalls, 1);
  assert.equal(models.storedEvent.allocatedSeatCount, 0);
});

test("concurrent cancellation requests only refund and release inventory once", async () => {
  const models = makeModels();
  let refundCalls = 0;
  const options = {
    ...models,
    now: () => new Date("2099-11-20T06:00:00.000Z"),
    refundProcessor: async () => {
      refundCalls += 1;
      return {
        success: true,
        status: "Mock Refunded",
        amount: 1200,
        referenceId: `MOCK-REFUND-${bookingId}`,
      };
    },
  };

  const results = await Promise.all([
    cancelBookingData(bookingId, userId, false, options),
    cancelBookingData(bookingId, userId, false, options),
  ]);

  assert.equal(results.filter((result) => result.success).length, 1);
  assert.equal(refundCalls, 1);
  assert.equal(models.storedEvent.allocatedSeatCount, 0);
});

test("does not cancel a booking owned by another user", async () => {
  const foreignBooking = { ...booking, userId: "507f1f77bcf86cd799439099" };
  const models = makeModels(foreignBooking);
  let refundCalled = false;
  const result = await cancelBookingData(bookingId, userId, false, {
    ...models,
    refundProcessor: async () => {
      refundCalled = true;
      return { success: true };
    },
  });

  assert.equal(result.code, "BOOKING_NOT_FOUND");
  assert.equal(refundCalled, false);
  assert.equal(models.storedBooking.status, "Confirmed");
});

test("preserves cancellation when the confirmation email fails", async () => {
  const models = makeModels();
  const handler = createCancelBookingHandler({
    cancelData: (id, authenticatedUserId, isAdmin) =>
      cancelBookingData(id, authenticatedUserId, isAdmin, {
        ...models,
        now: () => new Date("2099-11-20T06:00:00.000Z"),
      }),
    bookingModel: models.bookingModel,
    sendCancellationEmail: async () => {
      const error = new Error("mail service unavailable");
      error.code = "MAIL_CONFIGURATION";
      throw error;
    },
  });
  const response = makeResponse();

  await handler({ userId, params: { id: bookingId } }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.success, true);
  assert.equal(response.body.emailSent, false);
  assert.equal(response.body.emailError, "Email service is not configured.");
  assert.equal(models.storedBooking.status, "Cancelled");
  assert.equal(models.storedBooking.refundStatus, "Mock Refunded");
  assert.equal(models.storedBooking.cancellationEmailStatus, "Failed");
});

test("records email delivery after successful cancellation", async () => {
  const models = makeModels();
  const handler = createCancelBookingHandler({
    cancelData: (id, authenticatedUserId, isAdmin) =>
      cancelBookingData(id, authenticatedUserId, isAdmin, {
        ...models,
        now: () => new Date("2099-11-20T06:00:00.000Z"),
      }),
    bookingModel: models.bookingModel,
    sendCancellationEmail: async (savedBooking) => {
      assert.equal(savedBooking.userEmail, "owner@example.com");
      assert.equal(savedBooking.refundStatus, "Mock Refunded");
    },
  });
  const response = makeResponse();

  await handler({ userId, params: { id: bookingId } }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.emailSent, true);
  assert.equal(response.body.emailError, null);
  assert.equal(models.storedBooking.cancellationEmailStatus, "Sent");
  assert.ok(models.storedBooking.cancellationEmailSentAt instanceof Date);
});

test("returns a gateway error when refund processing fails", async () => {
  const handler = createCancelBookingHandler({
    cancelData: async () => ({
      success: false,
      code: "REFUND_FAILED",
      message: "Refund failed.",
    }),
  });
  const response = makeResponse();

  await handler({ userId, params: { id: bookingId } }, response);

  assert.equal(response.statusCode, 502);
  assert.equal(response.body.success, false);
});

test("rejects unauthenticated cancellation before looking up a booking", async () => {
  const handler = createCancelBookingHandler({
    cancelData: async () => {
      assert.fail("Unauthenticated requests must not reach cancellation logic.");
    },
  });
  const response = makeResponse();

  await handler({ params: { id: bookingId } }, response);

  assert.equal(response.statusCode, 401);
  assert.equal(response.body.success, false);
});

test("cancellation email explicitly labels mock refunds", () => {
  const email = createBookingCancellationEmail({
    ...booking,
    cancellationDate: new Date("2099-11-20T06:00:00.000Z"),
    refundStatus: "Mock Refunded",
    refundAmount: 1200,
    refundReferenceId: `MOCK-REFUND-${bookingId}`,
  });

  assert.equal(
    email.subject,
    "Event Booking Cancellation & Refund Confirmation – Eventora"
  );
  assert.match(email.text, /Future Tech Summit/);
  assert.match(email.text, /Mock Refunded/);
  assert.match(email.text, /no real payment gateway refund was processed/i);
});
