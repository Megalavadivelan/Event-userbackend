const getTicketAvailability = (event, bookingMetrics = {}) => {
  const source =
    event && typeof event.toObject === "function"
      ? event.toObject()
      : event || {};
  const publicEvent = { ...source };
  delete publicEvent.allocatedSeatCount;
  delete publicEvent.ticketInventoryInitialized;
  delete publicEvent.seatNumberSequence;
  const totalTickets = Number(source.tickets ?? source.totalTickets);
  const bookedTickets = Number(
    bookingMetrics.confirmedBookedTickets ??
      source.confirmedBookedTickets ??
      source.bookedTickets ??
      source.allocatedSeatCount ??
      0
  );
  const validCounts =
    Number.isInteger(totalTickets) &&
    totalTickets >= 0 &&
    Number.isInteger(bookedTickets) &&
    bookedTickets >= 0;
  const remainingTickets = validCounts
    ? Math.max(0, totalTickets - bookedTickets)
    : null;
  const rawTicketPrice = source.ticketPrice;
  const priceConfigured =
    typeof rawTicketPrice === "number" &&
    Number.isFinite(rawTicketPrice) &&
    rawTicketPrice >= 0;
  const ticketPrice = priceConfigured ? rawTicketPrice : null;
  const totalTicketValue =
    validCounts && priceConfigured
      ? totalTickets * ticketPrice
      : null;
  const confirmedBookingRevenue = Number(
    bookingMetrics.confirmedBookingRevenue ??
      source.confirmedBookingRevenue ??
      0
  );

  let availabilityLabel = "Availability unavailable";
  if (validCounts) {
    if (remainingTickets === 0) {
      availabilityLabel = "Sold Out";
    } else if (
      remainingTickets <= Math.max(1, Math.ceil(totalTickets * 0.1))
    ) {
      availabilityLabel = "Filling Fast";
    } else {
      availabilityLabel = "Tickets Available";
    }
  }

  return {
    ...publicEvent,
    totalTickets: validCounts ? totalTickets : null,
    bookedTickets: validCounts ? bookedTickets : null,
    remainingTickets,
    availabilityLabel,
    ticketPrice,
    priceConfigured,
    priceStatus: priceConfigured ? "Configured" : "Price Unavailable",
    priceMessage: priceConfigured
      ? null
      : "Ticket price has not been configured for this event.",
    totalTicketValue,
    confirmedBookingRevenue:
      Number.isFinite(confirmedBookingRevenue) &&
      confirmedBookingRevenue >= 0
        ? confirmedBookingRevenue
        : null,
  };
};

module.exports = { getTicketAvailability };
