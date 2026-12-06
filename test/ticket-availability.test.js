const assert = require("node:assert/strict");
const test = require("node:test");
const { getTicketAvailability } = require("../src/utils/ticketAvailability");

test("returns backend ticket counts, configured ticket price, and availability labels", () => {
  const event = {
    tickets: 20,
    allocatedSeatCount: 15,
    ticketPrice: 20,
  };
  const availability = getTicketAvailability(event, {
    confirmedBookedTickets: 15,
    confirmedBookingRevenue: 300,
  });

  assert.deepEqual(
    {
      totalTickets: availability.totalTickets,
      bookedTickets: availability.bookedTickets,
      remainingTickets: availability.remainingTickets,
      ticketPrice: availability.ticketPrice,
      priceConfigured: availability.priceConfigured,
      totalTicketValue: availability.totalTicketValue,
      confirmedBookingRevenue: availability.confirmedBookingRevenue,
      availabilityLabel: availability.availabilityLabel,
    },
    {
      totalTickets: 20,
      bookedTickets: 15,
      remainingTickets: 5,
      ticketPrice: 20,
      priceConfigured: true,
      totalTicketValue: 400,
      confirmedBookingRevenue: 300,
      availabilityLabel: "Tickets Available",
    }
  );
  assert.equal(availability.allocatedSeatCount, undefined);
});

test("labels a low remaining count as filling fast and zero as sold out", () => {
  assert.equal(
    getTicketAvailability({
      tickets: 20,
      allocatedSeatCount: 18,
    }).availabilityLabel,
    "Filling Fast"
  );
  assert.equal(
    getTicketAvailability({
      tickets: 20,
      allocatedSeatCount: 20,
    }).availabilityLabel,
    "Sold Out"
  );
});

test("reports missing, null, and invalid prices as unavailable", () => {
  for (const ticketPrice of [undefined, null, "invalid", "20", -1]) {
    const availability = getTicketAvailability({
      tickets: 10,
      ticketPrice,
    });

    assert.equal(availability.ticketPrice, null);
    assert.equal(availability.priceConfigured, false);
    assert.equal(availability.priceStatus, "Price Unavailable");
    assert.match(availability.priceMessage, /not been configured/);
    assert.equal(availability.totalTicketValue, null);
  }
});

test("treats an explicitly configured zero price as a free event", () => {
  const availability = getTicketAvailability({
    tickets: 10,
    ticketPrice: 0,
  });

  assert.equal(availability.ticketPrice, 0);
  assert.equal(availability.priceConfigured, true);
  assert.equal(availability.totalTicketValue, 0);
});
