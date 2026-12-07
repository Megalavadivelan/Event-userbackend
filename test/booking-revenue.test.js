const assert = require("node:assert/strict");
const test = require("node:test");
const BookTicketModel = require("../src/model/BookTicketModel");
const EventModel = require("../src/model/EventModel");
const { getEventAvailability } = require("../src/controller/EventController");

const eventId = "507f1f77bcf86cd799439012";

test("event revenue and availability use confirmed ticket quantity and booking amount", async () => {
  const originalFindById = EventModel.findById;
  const originalAggregate = BookTicketModel.aggregate;
  const event = {
    _id: eventId,
    tickets: 50,
    allocatedSeatCount: 3,
    ticketInventoryInitialized: true,
    ticketPrice: 40,
  };
  let bookingPipeline;
  EventModel.findById = () => ({
    select() {
      return this;
    },
    then(resolve, reject) {
      return Promise.resolve(event).then(resolve, reject);
    },
  });
  BookTicketModel.aggregate = async (pipeline) => {
    bookingPipeline = pipeline;
    return [
      {
        _id: eventId,
        confirmedBookedTickets: 3,
        confirmedBookingRevenue: 120,
      },
    ];
  };

  const response = {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    set() {
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };

  try {
    await getEventAvailability({ params: { id: eventId } }, response);
  } finally {
    EventModel.findById = originalFindById;
    BookTicketModel.aggregate = originalAggregate;
  }

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.data.bookedTickets, 3);
  assert.equal(response.body.data.remainingTickets, 47);
  assert.equal(response.body.data.confirmedBookingRevenue, 120);
  assert.equal(
    bookingPipeline[1].$group.confirmedBookedTickets.$sum,
    "$numberOfTickets"
  );
  assert.deepEqual(
    bookingPipeline[1].$group.confirmedBookingRevenue.$sum.$cond[2],
    { $ifNull: ["$totalAmount", 0] }
  );
});
