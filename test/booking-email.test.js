const assert = require("node:assert/strict");
const test = require("node:test");
const {
  createBookingEmailContent,
  sendBookingConfirmationEmails,
} = require("../src/service/BookingEmailService");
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

test("allocates persisted unique seats and emails only after saving the booking", async () => {
  let allocatedSeatCount = 0;
  let savedBooking;
  const calls = [];
  const result = await createBookingData(bookingBody, userId, {
    userModel: {
      async findById(id) {
        assert.equal(id, userId);
        return { _id: userId, name: "Booking User", email: "user@example.com" };
      },
    },
    bookingModel: {
      async findOne() {
        return null;
      },
      async create(data) {
        calls.push("save");
        savedBooking = { ...data, _id: "booking-id" };
        return savedBooking;
      },
    },
    eventModel: {
      findOneAndUpdate(filter, update) {
        assert.deepEqual(filter, { _id: eventId });
        allocatedSeatCount += update.$inc.allocatedSeatCount;
        return {
          select(selection) {
            assert.equal(selection, "+allocatedSeatCount");
            return Promise.resolve({ allocatedSeatCount });
          },
        };
      },
    },
    async sendBookingEmails(booking) {
      calls.push("email");
      assert.equal(booking, savedBooking);
      return { recipientCount: 1, sentCount: 1, failedCount: 0 };
    },
  });

  assert.equal(result.success, true);
  assert.deepEqual(calls, ["save", "email"]);
  assert.deepEqual(
    savedBooking.attendees.map((attendee) => attendee.seatNumber),
    ["S-0001", "S-0002"]
  );
  assert.equal(new Set(savedBooking.attendees.map((a) => a.ticketId)).size, 2);
  assert.equal(savedBooking.attendees[1].email, "shared@example.com");
  assert.equal(result.confirmationEmailsSent, true);
});

test("continues the event seat sequence across separate bookings", async () => {
  let allocatedSeatCount = 0;
  const bookingModel = {
    async findOne() {
      return null;
    },
    async create(data) {
      return data;
    },
  };
  const eventModel = {
    findOneAndUpdate(_filter, update) {
      allocatedSeatCount += update.$inc.allocatedSeatCount;
      return {
        select() {
          return Promise.resolve({ allocatedSeatCount });
        },
      };
    },
  };
  const dependencies = {
    bookingModel,
    eventModel,
    userModel: {
      async findById(id) {
        return { _id: id, name: "Booking User", email: `${id}@example.com` };
      },
    },
    async sendBookingEmails() {
      return { recipientCount: 1, sentCount: 1, failedCount: 0 };
    },
  };
  const first = await createBookingData(
    { ...bookingBody, numberOfTickets: 1, attendees: [bookingBody.attendees[0]] },
    userId,
    dependencies
  );
  const second = await createBookingData(
    { ...bookingBody, numberOfTickets: 1, attendees: [bookingBody.attendees[0]] },
    "507f1f77bcf86cd799439013",
    dependencies
  );

  assert.equal(first.success, true);
  assert.equal(second.success, true);
  assert.equal(first.booking.attendees[0].seatNumber, "S-0001");
  assert.equal(second.booking.attendees[0].seatNumber, "S-0002");
});

test("does not send tickets when booking persistence fails", async (t) => {
  t.mock.method(console, "error", () => {});
  let emailWasSent = false;
  const result = await createBookingData(
    { ...bookingBody, numberOfTickets: 1, attendees: [bookingBody.attendees[0]] },
    userId,
    {
      userModel: {
        async findById(id) {
          return { _id: id, name: "Booking User", email: "user@example.com" };
        },
      },
      bookingModel: {
        async findOne() {
          return null;
        },
        async create() {
          throw new Error("database write failed");
        },
      },
      eventModel: {
        findOneAndUpdate() {
          return {
            select() {
              return Promise.resolve({ allocatedSeatCount: 1 });
            },
          };
        },
      },
      async sendBookingEmails() {
        emailWasSent = true;
      },
    }
  );

  assert.equal(result.success, false);
  assert.equal(emailWasSent, false);
});

test("groups attendees by email and sends each recipient their own ticket set", async () => {
  const sentMessages = [];
  const booking = {
    _id: "booking-123",
    eventName: "Galaxy <Night>",
    eventDate: new Date("2030-08-15T00:00:00.000Z"),
    eventTime: "7:30 PM",
    eventLocation: "Moon Hall",
    attendees: [
      {
        name: "Alex One",
        email: "shared@example.com",
        ticketId: "ticket-one",
        seatNumber: "S-0001",
      },
      {
        name: "Alex Two",
        email: "SHARED@example.com",
        ticketId: "ticket-two",
        seatNumber: "S-0002",
      },
      {
        name: "Jordan",
        email: "jordan@example.com",
        ticketId: "ticket-three",
        seatNumber: "S-0003",
      },
    ],
  };

  const result = await sendBookingConfirmationEmails(booking, {
    transporterOptions: { from: "tickets@eventora.example" },
    transportFactory() {
      return {
        async sendMail(message) {
          sentMessages.push(message);
          return { accepted: [message.to] };
        },
      };
    },
    qrCode: {
      async toDataURL(ticketId) {
        return `data:image/png;base64,${Buffer.from(ticketId).toString("base64")}`;
      },
    },
  });

  assert.deepEqual(result, {
    recipientCount: 2,
    sentCount: 2,
    failedCount: 0,
  });
  assert.equal(sentMessages.length, 2);

  const sharedEmail = sentMessages.find(
    (message) => message.to === "shared@example.com"
  );
  const individualEmail = sentMessages.find(
    (message) => message.to === "jordan@example.com"
  );

  assert.equal(sharedEmail.attachments.length, 2);
  assert.match(sharedEmail.html, /Alex One/);
  assert.match(sharedEmail.html, /Alex Two/);
  assert.equal(individualEmail.attachments.length, 1);
  assert.match(individualEmail.html, /Jordan/);
  assert.match(sharedEmail.html, /BOOKING CONFIRMED/);
  assert.match(sharedEmail.html, /S-0001/);
  assert.match(sharedEmail.html, /booking-123/);
  assert.match(sharedEmail.html, /Galaxy &lt;Night&gt;/);
  assert.doesNotMatch(sharedEmail.html, /🚀|rocket/i);
});

test("creates a universe ticket email with event and ticket details", () => {
  const content = createBookingEmailContent(
    {
      _id: "booking-456",
      eventName: "Starlight Concert",
      eventDate: "2030-08-15",
      eventTime: "8:00 PM",
      eventLocation: "Moon Hall",
    },
    [
      {
        attendeeName: "Casey",
        ticketId: "ticket-456",
        seatNumber: "S-0004",
        cid: "ticket-ticket-456@eventora",
      },
    ]
  );

  assert.match(content.subject, /Starlight Concert/);
  assert.match(content.text, /Date: August 15, 2030/);
  assert.match(content.text, /Ticket ID: ticket-456/);
  assert.match(content.text, /Seat: S-0004/);
  assert.match(content.html, /#050711/);
  assert.match(content.html, /Eventora/);
  assert.match(content.html, /BOOKING ID/);
  assert.match(content.html, /src="cid:ticket-ticket-456@eventora"/);
  assert.doesNotMatch(content.html, /🚀|rocket/i);
});
