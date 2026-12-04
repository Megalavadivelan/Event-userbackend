const assert = require("node:assert/strict");
const test = require("node:test");
const { createBookingData } = require("../src/service/BookTicketService");

const userId = "507f1f77bcf86cd799439011";
const eventId = "507f1f77bcf86cd799439012";

const bookingBody = {
  eventId,
  eventName: "Galaxy Night",
  eventDate: "2030-08-15",
  eventTime: "7:30 PM",
  eventLocation: "Moon Hall",
  eventCategory: "Music",
  ticketPrice: 40,
  numberOfTickets: 2,
  attendees: [
    { name: "Alex One", email: "shared@example.com", phone: "9876543210" },
    { name: "Alex Two", email: "SHARED@example.com", phone: "9876543211" },
  ],
};

const createDependencies = ({ allocatedSeatCount = 0, onCreate } = {}) => {
  let seatCount = allocatedSeatCount;

  return {
    userModel: {
      async findById(id) {
        return { _id: id, name: "Booking User", email: "user@example.com" };
      },
    },
    bookingModel: {
      async findOne() {
        return null;
      },
      async create(data) {
        if (onCreate) {
          return onCreate(data);
        }
        return { ...data, _id: "booking-id" };
      },
    },
    eventModel: {
      findOneAndUpdate(_filter, update) {
        seatCount += update.$inc.allocatedSeatCount;
        return {
          select(selection) {
            assert.equal(selection, "+allocatedSeatCount");
            return Promise.resolve({ allocatedSeatCount: seatCount });
          },
        };
      },
    },
  };
};

test("persists unique seat numbers with the booking", async () => {
  let savedBooking;
  const dependencies = createDependencies({
    onCreate: async (data) => {
      savedBooking = { ...data, _id: "booking-id" };
      return savedBooking;
    },
  });

  const result = await createBookingData(
    bookingBody,
    userId,
    dependencies
  );

  assert.equal(result.success, true);
  assert.equal(result.booking, savedBooking);
  assert.deepEqual(
    savedBooking.attendees.map((attendee) => attendee.seatNumber),
    ["S-0001", "S-0002"]
  );
  assert.equal(savedBooking.attendees[1].email, "shared@example.com");
});

test("continues the event seat sequence across separate bookings", async () => {
  const dependencies = createDependencies();
  const oneTicketBody = {
    ...bookingBody,
    numberOfTickets: 1,
    attendees: [bookingBody.attendees[0]],
  };
  const first = await createBookingData(oneTicketBody, userId, dependencies);
  const second = await createBookingData(
    oneTicketBody,
    "507f1f77bcf86cd799439013",
    dependencies
  );

  assert.equal(first.success, true);
  assert.equal(second.success, true);
  assert.equal(first.booking.attendees[0].seatNumber, "S-0001");
  assert.equal(second.booking.attendees[0].seatNumber, "S-0002");
});

test("does not save a booking when the event does not exist", async () => {
  let bookingWasSaved = false;
  const dependencies = createDependencies();
  dependencies.eventModel.findOneAndUpdate = () => ({
    select() {
      return Promise.resolve(null);
    },
  });
  dependencies.bookingModel.create = async () => {
    bookingWasSaved = true;
  };

  const result = await createBookingData(
    bookingBody,
    userId,
    dependencies
  );

  assert.equal(result.success, false);
  assert.equal(result.message, "Event not found.");
  assert.equal(bookingWasSaved, false);
});
