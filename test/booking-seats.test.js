const assert = require("node:assert/strict");
const test = require("node:test");
const mongoose = require("mongoose");
const { createBookingData } = require("../src/service/BookTicketService");

const userId = "507f1f77bcf86cd799439011";
const eventId = "507f1f77bcf86cd799439012";

const bookingBody = {
  eventId,
  eventName: "Untrusted client event name",
  eventDate: "2030-08-15",
  eventTime: "7:30 PM",
  eventLocation: "Moon Hall",
  eventCategory: "Music",
  numberOfTickets: 3,
  attendees: [
    { name: "Alex One", email: "shared@example.com", phone: "9876543210" },
    { name: "Alex Two", email: "SHARED@example.com", phone: "9876543211" },
    { name: "Alex Three", email: "third@example.com", phone: "9876543212" },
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

const createDependencies = ({
  allocatedSeatCount = 0,
  totalTickets = 100,
  ticketPrice = 40,
  onCreate,
  existingEvent = true,
} = {}) => {
  const event = {
    _id: eventId,
    name: "Galaxy Night",
    date: "2030-08-15",
    time: "7:30 PM",
    location: "Moon Hall",
    category: "Music",
    tickets: totalTickets,
    ticketPrice,
    allocatedSeatCount,
    ticketInventoryInitialized: true,
    seatNumberSequence: allocatedSeatCount,
  };
  const bookings = [];
  const userModel = {
    async findById(id) {
      return { _id: id, name: "Booking User", email: "user@example.com" };
    },
  };
  const bookingModel = {
    findOne(query) {
      return makeQuery(() =>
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
                  (booking.attendees || []).map((attendee) =>
                    Number(attendee.seatNumber?.slice(2)) || 0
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
                  (count, booking) => count + booking.numberOfTickets,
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
        const error = new Error("duplicate key");
        error.code = 11000;
        throw error;
      }
      if (onCreate) {
        const created = await onCreate(data);
        bookings.push(created);
        return [created];
      }
      const created = {
        ...data,
        _id: new mongoose.Types.ObjectId(),
      };
      bookings.push(created);
      return [created];
    },
  };
  const eventModel = {
    findById(id) {
      return makeQuery(() =>
        existingEvent && String(id) === eventId ? event : null
      );
    },
    async updateOne(filter, update) {
      if (
        String(filter._id) !== eventId ||
        event.ticketInventoryInitialized === true
      ) {
        return { matchedCount: 0 };
      }
      Object.assign(event, update.$set);
      return { matchedCount: 1 };
    },
    findOneAndUpdate(filter, update) {
      const requestedCount = update.$inc.allocatedSeatCount;
      let updated = null;
      if (
        String(filter._id) === eventId &&
        event.ticketInventoryInitialized === true
      ) {
        if (requestedCount > 0) {
          const nextCount = event.allocatedSeatCount + requestedCount;
          if (nextCount <= event.tickets) {
            event.allocatedSeatCount = nextCount;
            if (update.$inc.seatNumberSequence) {
              event.seatNumberSequence += update.$inc.seatNumberSequence;
            }
            updated = { ...event };
          }
        } else if (event.allocatedSeatCount >= Math.abs(requestedCount)) {
          event.allocatedSeatCount += requestedCount;
          updated = { ...event };
        }
      }
      return makeQuery(() => updated);
    },
  };
  let transactionTail = Promise.resolve();
  const runTransaction = async (callback) => {
    const previousTransaction = transactionTail;
    let releaseTransaction;
    transactionTail = new Promise((resolve) => {
      releaseTransaction = resolve;
    });
    await previousTransaction;

    const eventSnapshot = { ...event };
    const bookingsSnapshot = [...bookings];
    try {
      return await callback(null);
    } catch (error) {
      Object.assign(event, eventSnapshot);
      bookings.splice(0, bookings.length, ...bookingsSnapshot);
      throw error;
    } finally {
      releaseTransaction();
    }
  };

  return {
    bookingModel,
    userModel,
    eventModel,
    event,
    bookings,
    runTransaction,
  };
};

const createBooking = (dependencies, overrides = {}) =>
  createBookingData(
    { ...bookingBody, ...overrides },
    userId,
    {
      ...dependencies,
      idempotencyKey: "booking-attempt-0001",
    }
  );

test("stores three attendee records and uses the event price", async () => {
  const dependencies = createDependencies();
  const result = await createBooking(dependencies);

  assert.equal(result.success, true);
  assert.equal(result.booking.eventName, "Galaxy Night");
  assert.equal(result.booking.ticketPrice, 40);
  assert.equal(result.booking.numberOfTickets, 3);
  assert.equal(result.booking.totalAmount, 120);
  assert.equal(dependencies.event.allocatedSeatCount, 3);
  assert.deepEqual(
    result.booking.attendees.map(({ name, email, phone }) => ({
      name,
      email,
      phone,
    })),
    [
      { name: "Alex One", email: "shared@example.com", phone: "9876543210" },
      { name: "Alex Two", email: "shared@example.com", phone: "9876543211" },
      { name: "Alex Three", email: "third@example.com", phone: "9876543212" },
    ]
  );
  assert.deepEqual(
    result.booking.attendees.map((attendee) => attendee.seatNumber),
    ["S-0001", "S-0002", "S-0003"]
  );
  assert.deepEqual(dependencies.bookings[0].attendees, result.booking.attendees);
  assert.equal(result.booking.idempotencyKey, undefined);
  assert.equal(result.booking.idempotencyPayloadHash, undefined);
});

test("stores one and five attendee records for matching ticket quantities", async () => {
  for (const ticketCount of [1, 5]) {
    const dependencies = createDependencies();
    const attendees = Array.from({ length: ticketCount }, (_, index) => ({
      name: `Attendee ${index + 1}`,
      email: `attendee${index + 1}@example.com`,
      phone: `98765432${String(index).padStart(2, "0")}`,
    }));
    const body = {
      ...bookingBody,
      numberOfTickets: ticketCount,
      attendees,
    };
    const result = await createBooking(dependencies, body);

    assert.equal(result.success, true);
    assert.equal(result.booking.numberOfTickets, ticketCount);
    assert.equal(result.booking.attendees.length, ticketCount);
    assert.equal(result.booking.totalAmount, ticketCount * 40);
    assert.equal(dependencies.event.allocatedSeatCount, ticketCount);
    assert.deepEqual(
      result.booking.attendees.map(({ name, email, phone }) => ({
        name,
        email,
        phone,
      })),
      attendees
    );
    assert.deepEqual(
      dependencies.bookings[0].attendees,
      result.booking.attendees
    );
  }
});

test("rejects missing or mismatched attendee details", async () => {
  const cases = [
    { numberOfTickets: 1, attendees: undefined },
    { numberOfTickets: 2, attendees: [bookingBody.attendees[0]] },
    {
      numberOfTickets: 1,
      attendees: [{ name: "", email: "valid@example.com", phone: "9876543210" }],
    },
    {
      numberOfTickets: 1,
      attendees: [{ name: "Alex", email: "invalid", phone: "9876543210" }],
    },
    {
      numberOfTickets: 1,
      attendees: [{ name: "Alex", email: "valid@example.com", phone: "123" }],
    },
  ];

  for (const override of cases) {
    const dependencies = createDependencies();
    const result = await createBooking(dependencies, override);

    assert.equal(result.success, false);
    assert.equal(dependencies.bookings.length, 0);
    assert.equal(dependencies.event.allocatedSeatCount, 0);
  }

  const tooManyTickets = createDependencies();
  const result = await createBooking(tooManyTickets, {
    numberOfTickets: 6,
    attendees: Array.from({ length: 6 }, (_, index) => ({
      name: `Attendee ${index + 1}`,
      email: `attendee${index + 1}@example.com`,
      phone: `98765432${String(index).padStart(2, "0")}`,
    })),
  });
  assert.equal(result.success, false);
  assert.equal(tooManyTickets.bookings.length, 0);
  assert.equal(tooManyTickets.event.allocatedSeatCount, 0);
});

test("allows multiple bookings with separate attendee details", async () => {
  const dependencies = createDependencies();
  const oneTicketBody = {
    ...bookingBody,
    numberOfTickets: 1,
    attendees: [bookingBody.attendees[0]],
  };
  const first = await createBooking(dependencies, oneTicketBody);
  const second = await createBookingData(oneTicketBody, userId, {
    ...dependencies,
    idempotencyKey: "booking-attempt-0002",
  });

  assert.equal(first.success, true);
  assert.equal(second.success, true);
  assert.equal(first.booking.numberOfTickets, 1);
  assert.equal(second.booking.numberOfTickets, 1);
  assert.equal(dependencies.event.allocatedSeatCount, 2);
  assert.equal(first.booking.attendees.length, 1);
  assert.equal(second.booking.attendees.length, 1);
});

test("does not save a booking when the event does not exist", async () => {
  const dependencies = createDependencies({ existingEvent: false });
  const result = await createBooking(dependencies);

  assert.equal(result.success, false);
  assert.equal(result.code, "EVENT_NOT_FOUND");
  assert.equal(dependencies.bookings.length, 0);
});

test("rejects a booking that exceeds the remaining event capacity", async () => {
  const dependencies = createDependencies({
    allocatedSeatCount: 19,
    totalTickets: 20,
  });
  const result = await createBooking(dependencies);

  assert.equal(result.success, false);
  assert.equal(result.code, "INSUFFICIENT_CAPACITY");
  assert.equal(result.availableTickets, 1);
  assert.equal(dependencies.bookings.length, 0);
});

test("atomically accepts only one competing request for the final ticket", async () => {
  const dependencies = createDependencies({ totalTickets: 1 });
  const oneTicketBody = {
    ...bookingBody,
    numberOfTickets: 1,
    attendees: [bookingBody.attendees[0]],
  };
  const results = await Promise.all([
    createBookingData(oneTicketBody, userId, {
      ...dependencies,
      idempotencyKey: "competing-request-0001",
    }),
    createBookingData(oneTicketBody, "507f1f77bcf86cd799439013", {
      ...dependencies,
      idempotencyKey: "competing-request-0002",
    }),
  ]);

  assert.equal(results.filter((result) => result.success).length, 1);
  assert.equal(
    results.filter((result) => result.code === "INSUFFICIENT_CAPACITY").length,
    1
  );
  assert.equal(dependencies.event.allocatedSeatCount, 1);
});

test("rejects missing and invalid ticket prices without allocating tickets", async () => {
  const missingPriceDependencies = createDependencies();
  delete missingPriceDependencies.event.ticketPrice;
  const cases = [
    missingPriceDependencies,
    ...[null, "invalid", -1].map((ticketPrice) =>
      createDependencies({ ticketPrice })
    ),
  ];

  for (const dependencies of cases) {
    const result = await createBooking(dependencies);

    assert.equal(result.code, "TICKET_PRICE_UNAVAILABLE");
    assert.equal(result.ticketPrice, null);
    assert.equal(result.priceConfigured, false);
    assert.equal(dependencies.event.allocatedSeatCount, 0);
    assert.equal(dependencies.bookings.length, 0);
  }
});

test("allows an explicitly configured zero-price event", async () => {
  const dependencies = createDependencies({ ticketPrice: 0 });
  const result = await createBooking(dependencies);

  assert.equal(result.success, true);
  assert.equal(result.booking.ticketPrice, 0);
  assert.equal(result.booking.totalAmount, 0);
});

test("rolls back the ticket allocation when booking persistence fails", async () => {
  const dependencies = createDependencies({
    onCreate: async () => {
      throw new Error("booking insert failed");
    },
  });
  const result = await createBooking(dependencies);

  assert.equal(result.success, false);
  assert.equal(dependencies.event.allocatedSeatCount, 0);
  assert.equal(dependencies.event.seatNumberSequence, 0);
  assert.equal(dependencies.bookings.length, 0);
});
