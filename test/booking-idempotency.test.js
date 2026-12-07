const assert = require("node:assert/strict");
const test = require("node:test");
const mongoose = require("mongoose");
const crypto = require("node:crypto");
const BookTicketModel = require("../src/model/BookTicketModel");
const {
  createBookingData,
} = require("../src/service/BookTicketService");

const userId = "507f1f77bcf86cd799439011";
const eventId = "507f1f77bcf86cd799439012";
const bookingBody = {
  eventId,
  numberOfTickets: 1,
  attendees: [
    { name: "Alex One", email: "alex@example.com", phone: "9876543210" },
  ],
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

const createHarness = () => {
  const event = {
    _id: eventId,
    name: "Galaxy Night",
    date: "2030-08-15",
    time: "7:30 PM",
    location: "Moon Hall",
    category: "Music",
    tickets: 10,
    ticketPrice: 40,
    allocatedSeatCount: 0,
    ticketInventoryInitialized: true,
    seatNumberSequence: 0,
  };
  const bookings = [];
  let transactionTail = Promise.resolve();

  const bookingModel = {
    findOne(query) {
      return makeQuery(
        () =>
          bookings.find(
            (booking) =>
              String(booking.userId) === String(query.userId) &&
              booking.idempotencyKey === query.idempotencyKey
          ) || null
      );
    },
    aggregate(pipeline) {
      const result = pipeline.some((stage) => stage.$unwind)
        ? [
            {
              maxSequence: Math.max(
                0,
                ...bookings.flatMap((booking) =>
                  booking.attendees.map((attendee) =>
                    Number(attendee.seatNumber.slice(2))
                  )
                )
              ),
            },
          ]
        : [
            {
              ticketCount: bookings
                .filter((booking) => booking.status === "Confirmed")
                .reduce(
                  (total, booking) => total + booking.numberOfTickets,
                  0
                ),
            },
          ];
      return makeQuery(() => result);
    },
    async create(docs) {
      const [data] = docs;
      if (
        bookings.some(
          (booking) =>
            String(booking.userId) === String(data.userId) &&
            booking.idempotencyKey === data.idempotencyKey
        )
      ) {
        const error = new Error("duplicate idempotency key");
        error.code = 11000;
        throw error;
      }
      const booking = {
        ...data,
        _id: new mongoose.Types.ObjectId(),
      };
      bookings.push(booking);
      return [booking];
    },
  };

  const eventModel = {
    findById(id) {
      return makeQuery(() => (String(id) === eventId ? event : null));
    },
    async updateOne(filter, update) {
      if (event.ticketInventoryInitialized === true) {
        return { matchedCount: 0 };
      }
      Object.assign(event, update.$set);
      return { matchedCount: 1 };
    },
    findOneAndUpdate(filter, update) {
      const count = update.$inc.allocatedSeatCount;
      let updated = null;
      if (filter.ticketInventoryInitialized === true) {
        const nextCount = event.allocatedSeatCount + count;
        if (nextCount <= event.tickets) {
          event.allocatedSeatCount = nextCount;
          event.seatNumberSequence += update.$inc.seatNumberSequence;
          updated = { ...event };
        }
      }
      return makeQuery(() => updated);
    },
  };

  const runTransaction = async (callback) => {
    const previousTransaction = transactionTail;
    let releaseTransaction;
    transactionTail = new Promise((resolve) => {
      releaseTransaction = resolve;
    });
    await previousTransaction;
    const eventSnapshot = { ...event };
    const bookingSnapshot = [...bookings];
    try {
      return await callback(null);
    } catch (error) {
      Object.assign(event, eventSnapshot);
      bookings.splice(0, bookings.length, ...bookingSnapshot);
      throw error;
    } finally {
      releaseTransaction();
    }
  };

  const dependencies = {
    bookingModel,
    eventModel,
    userModel: {
      async findById(id) {
        return { _id: id, name: "Eventora User", email: "user@example.com" };
      },
    },
    runTransaction,
  };
  return { dependencies, bookings, event };
};

const submit = (harness, idempotencyKey, body = bookingBody) =>
  createBookingData(body, userId, {
    ...harness.dependencies,
    idempotencyKey,
  });

test("replays the original booking for the same key and payload", async () => {
  const harness = createHarness();
  const first = await submit(harness, "retry-key-0001");
  const retry = await submit(harness, "retry-key-0001");

  assert.equal(first.success, true);
  assert.equal(retry.success, true);
  assert.equal(retry.idempotentReplay, true);
  assert.equal(String(retry.booking._id), String(first.booking._id));
  assert.equal(harness.bookings.length, 1);
  assert.equal(harness.event.allocatedSeatCount, 1);
});

test("concurrent retries with one key create exactly one booking", async () => {
  const harness = createHarness();
  const [first, retry] = await Promise.all([
    submit(harness, "concurrent-key-0001"),
    submit(harness, "concurrent-key-0001"),
  ]);

  assert.equal(first.success, true);
  assert.equal(retry.success, true);
  assert.equal(harness.bookings.length, 1);
  assert.equal(harness.event.allocatedSeatCount, 1);
  assert.equal(String(first.booking._id), String(retry.booking._id));
});

test("rejects reuse of one key for a different request payload", async () => {
  const harness = createHarness();
  await submit(harness, "reused-key-0001");
  const result = await submit(harness, "reused-key-0001", {
    ...bookingBody,
    attendees: [
      { name: "Different Attendee", email: "other@example.com", phone: "9876543211" },
    ],
  });

  assert.equal(result.success, false);
  assert.equal(result.code, "IDEMPOTENCY_KEY_REUSED");
  assert.equal(harness.bookings.length, 1);
  assert.equal(harness.event.allocatedSeatCount, 1);
});

test("replays a historical quantity-only booking with attendee details", async () => {
  const harness = createHarness();
  const first = await submit(harness, "legacy-retry-0001");
  harness.bookings[0].idempotencyPayloadHash = crypto
    .createHash("sha256")
    .update(JSON.stringify({ eventId, numberOfTickets: 1 }))
    .digest("hex");
  delete harness.bookings[0].attendees;

  const retry = await submit(harness, "legacy-retry-0001");

  assert.equal(first.success, true);
  assert.equal(retry.success, true);
  assert.equal(retry.idempotentReplay, true);
  assert.equal(harness.bookings.length, 1);
  assert.equal(retry.booking.attendees, undefined);
});

test("allows an intentional repeat booking with a new key", async () => {
  const harness = createHarness();
  const first = await submit(harness, "intentional-key-0001");
  const second = await submit(harness, "intentional-key-0002");

  assert.equal(first.success, true);
  assert.equal(second.success, true);
  assert.equal(harness.bookings.length, 2);
  assert.equal(harness.event.allocatedSeatCount, 2);
  assert.notEqual(
    String(first.booking._id),
    String(second.booking._id)
  );
});

test("defines a partial unique database index scoped to user and key", () => {
  const idempotencyIndex = BookTicketModel.schema.indexes().find(
    ([fields]) =>
      fields.userId === 1 && fields.idempotencyKey === 1
  );

  assert.ok(idempotencyIndex);
  assert.equal(idempotencyIndex[1].unique, true);
  assert.deepEqual(idempotencyIndex[1].partialFilterExpression, {
    idempotencyKey: { $type: "string" },
  });
});

test("validates attendee quantities in booking documents", async () => {
  const requiredBookingFields = {
    userId,
    userName: "Eventora User",
    userEmail: "user@example.com",
    eventId,
    eventName: "Galaxy Night",
    numberOfTickets: 3,
    totalAmount: 120,
    attendees: [
      { name: "Alex One", email: "alex@example.com", phone: "9876543210" },
      { name: "Alex Two", email: "second@example.com", phone: "9876543211" },
      { name: "Alex Three", email: "third@example.com", phone: "9876543212" },
    ],
    idempotencyKey: "schema-check-0001",
    idempotencyPayloadHash: "a".repeat(64),
  };
  const newBooking = new BookTicketModel(requiredBookingFields);
  await newBooking.validate();
  assert.equal(newBooking.attendees.length, 3);

  const historicalBooking = new BookTicketModel({
    ...requiredBookingFields,
  });
  await historicalBooking.validate();
  assert.equal(historicalBooking.attendees.length, 3);

  const mismatchedBooking = new BookTicketModel({
    ...requiredBookingFields,
    attendees: requiredBookingFields.attendees.slice(0, 2),
  });
  await assert.rejects(mismatchedBooking.validate());

  const fiveAttendees = Array.from({ length: 5 }, (_, index) => ({
    name: `Attendee ${index + 1}`,
    email: `attendee${index + 1}@example.com`,
    phone: `98765432${String(index).padStart(2, "0")}`,
  }));
  const fiveTicketBooking = new BookTicketModel({
    ...requiredBookingFields,
    numberOfTickets: 5,
    attendees: fiveAttendees,
  });
  await fiveTicketBooking.validate();
  assert.equal(fiveTicketBooking.attendees.length, 5);
});
