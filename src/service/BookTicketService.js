
const mongoose = require("mongoose");

const BookTicketModel = require("../model/BookTicketModel");
const SignupModel = require("../model/SignupModel");

// =====================================================
// CREATE BOOKING
// =====================================================

const createBookingData = async (body, authenticatedUserId) => {
  try {
    const {
      eventId,
      eventName,
      eventDate,
      eventTime,
      eventLocation,
      eventCategory,
      ticketPrice,
      numberOfTickets,
      attendees,
    } = body;

    if (!mongoose.Types.ObjectId.isValid(authenticatedUserId)) {
      return { success: false, message: "Invalid authenticated user ID." };
    }

    const user = await SignupModel.findById(authenticatedUserId);

    if (!user) {
      return { success: false, message: "Authenticated user not found." };
    }

    const userId = user._id;
    const userName = user.name;
    const userEmail = user.email;

    if (!eventId || !eventName || numberOfTickets === undefined || !attendees) {
      return { success: false, message: "Required booking details are missing." };
    }

    if (!mongoose.Types.ObjectId.isValid(eventId)) {
      return { success: false, message: "Invalid event ID." };
    }

    const ticketCount = Number(numberOfTickets);

    if (!Number.isInteger(ticketCount) || ticketCount < 1 || ticketCount > 4) {
      return { success: false, message: "You can book maximum 4 tickets." };
    }

    if (!Array.isArray(attendees) || attendees.length !== ticketCount) {
      return {
        success: false,
        message: "Attendee details must match the number of tickets.",
      };
    }

    for (let i = 0; i < attendees.length; i++) {
      const attendee = attendees[i];

      if (!attendee || !attendee.name || !attendee.email || !attendee.phone) {
        return {
          success: false,
          message: `Name, email and phone are required for attendee ${i + 1}.`,
        };
      }

      const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

      if (!emailPattern.test(attendee.email)) {
        return {
          success: false,
          message: `Invalid email for attendee ${i + 1}.`,
        };
      }

      const phonePattern = /^[6-9]\d{9}$/;

      if (!phonePattern.test(attendee.phone)) {
        return {
          success: false,
          message: `Invalid phone number for attendee ${i + 1}.`,
        };
      }
    }

    const price = Number(ticketPrice);

    if (!Number.isFinite(price) || price < 0) {
      return { success: false, message: "Invalid ticket price." };
    }

    const totalAmount = price * ticketCount;

    const booking = await BookTicketModel.create({
      userId,
      userName,
      userEmail,
      eventId,
      eventName,
      eventDate: eventDate ? new Date(eventDate) : undefined,
      eventTime: eventTime || "",
      eventLocation: eventLocation || "",
      eventCategory: eventCategory || "Event",
      ticketPrice: price,
      numberOfTickets: ticketCount,
      attendees,
      totalAmount,
      status: "Confirmed",
    });

    return {
      success: true,
      message: "Ticket booked successfully.",
      booking,
    };
  } catch (error) {
    console.error("CREATE BOOKING ERROR:", error);
    return { success: false, message: error.message };
  }
};

// =====================================================
// GET ALL BOOKINGS - ADMIN
// =====================================================

const getBookingsData = async () => {
  try {
    const bookings = await BookTicketModel.find({})
      .sort({ createdAt: -1 })
      .lean();

    return {
      success: true,
      message: "All bookings fetched successfully.",
      bookings,
    };
  } catch (error) {
    console.error("GET ALL BOOKINGS ERROR:", error);
    return { success: false, message: error.message };
  }
};

// =====================================================
// GET INDIVIDUAL BOOKING - OWNER OR ADMIN
// =====================================================

const getIndividualBookingData = async (id, userId, isAdmin) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return { success: false, message: "Invalid booking ID." };
    }

    const query = { _id: id };

    if (!isAdmin) {
      query.userId = userId;
    }

    const booking = await BookTicketModel.findOne(query).lean();

    if (!booking) {
      return { success: false, message: "Booking not found." };
    }

    return {
      success: true,
      message: "Booking fetched successfully.",
      booking,
    };
  } catch (error) {
    console.error("GET INDIVIDUAL BOOKING ERROR:", error);
    return { success: false, message: error.message };
  }
};

// =====================================================
// GET BOOKINGS OF LOGGED-IN USER
// =====================================================

const getUserBookingsData = async (userId) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return { success: false, message: "Invalid user ID." };
    }

    const bookings = await BookTicketModel.find({ userId })
      .sort({ createdAt: -1 })
      .lean();

    return {
      success: true,
      message: "User bookings fetched successfully.",
      bookings,
    };
  } catch (error) {
    console.error("GET USER BOOKINGS ERROR:", error);
    return { success: false, message: error.message };
  }
};

// =====================================================
// CANCEL BOOKING - OWNER OR ADMIN
// =====================================================

const cancelBookingData = async (id, userId, isAdmin) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return { success: false, message: "Invalid booking ID." };
    }

    const query = { _id: id };

    if (!isAdmin) {
      query.userId = userId;
    }

    const booking = await BookTicketModel.findOne(query);

    if (!booking) {
      return { success: false, message: "Booking not found." };
    }

    if (booking.status === "Cancelled") {
      return { success: false, message: "Booking is already cancelled." };
    }

    booking.status = "Cancelled";
    await booking.save();

    return {
      success: true,
      message: "Booking cancelled successfully.",
      booking,
    };
  } catch (error) {
    console.error("CANCEL BOOKING ERROR:", error);
    return { success: false, message: error.message };
  }
};

// =====================================================
// EXPORT
// =====================================================

module.exports = {
  createBookingData,
  getBookingsData,
  getIndividualBookingData,
  getUserBookingsData,
  cancelBookingData,
};
