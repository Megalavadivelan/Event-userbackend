const processMockRefund = async (booking) => {
  const totalAmount =
    booking.totalAmount === undefined || booking.totalAmount === null
      ? Number.NaN
      : Number(booking.totalAmount);
  const ticketPrice =
    booking.ticketPrice === undefined || booking.ticketPrice === null
      ? Number.NaN
      : Number(booking.ticketPrice);
  const ticketCount =
    booking.numberOfTickets === undefined ||
    booking.numberOfTickets === null
      ? 1
      : Number(booking.numberOfTickets);
  const amount = Number.isFinite(totalAmount)
    ? totalAmount
    : Number.isFinite(ticketPrice)
      ? ticketPrice * ticketCount
      : 0;

  if (!Number.isFinite(amount) || amount < 0) {
    const error = new Error("Booking refund amount is invalid.");
    error.code = "REFUND_AMOUNT_INVALID";
    throw error;
  }

  if (amount === 0) {
    return {
      success: true,
      status: "Not Applicable",
      amount: 0,
      referenceId: "",
    };
  }

  return {
    success: true,
    status: "Mock Refunded",
    amount,
    referenceId: `MOCK-REFUND-${String(booking._id)}`,
  };
};

module.exports = { processMockRefund };
