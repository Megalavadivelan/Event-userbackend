
const mongoose = require("mongoose");

const BookTicketModel = require("../model/BookTicketModel");
const SignupModel = require("../model/SignupModel");
const EventModel = require("../model/EventModel");
const { getTimeParts, parseEventStart } = require("./ChatbotService");

// =====================================================
// CREATE BOOKING
// =====================================================

const createBookingData = async (
  body,
  authenticatedUserId,
  {
    bookingModel = BookTicketModel,
    userModel = SignupModel,
    eventModel = EventModel,
  } = {}
) => {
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

    const user = await userModel.findById(authenticatedUserId);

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

      if (
        !attendee ||
        typeof attendee.name !== "string" ||
        !attendee.name.trim() ||
        typeof attendee.email !== "string" ||
        !attendee.email.trim() ||
        typeof attendee.phone !== "string" ||
        !attendee.phone.trim()
      ) {
        return {
          success: false,
          message: `Name, email and phone are required for attendee ${i + 1}.`,
        };
      }

      const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

      if (!emailPattern.test(attendee.email.trim())) {
        return {
          success: false,
          message: `Invalid email for attendee ${i + 1}.`,
        };
      }

      const phonePattern = /^[6-9]\d{9}$/;

      if (!phonePattern.test(attendee.phone.trim())) {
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

    let seatAllocationQuery = eventModel.findOneAndUpdate(
      { _id: eventId },
      { $inc: { allocatedSeatCount: ticketCount } },
      { new: true }
    );
    if (typeof seatAllocationQuery.select === "function") {
      seatAllocationQuery = seatAllocationQuery.select(
        "+allocatedSeatCount"
      );
    }

    const allocatedEvent = await seatAllocationQuery;
    if (!allocatedEvent) {
      return { success: false, message: "Event not found." };
    }

    const lastAllocatedSeat = Number(allocatedEvent.allocatedSeatCount);
    if (!Number.isInteger(lastAllocatedSeat) || lastAllocatedSeat < ticketCount) {
      throw new Error("Unable to allocate seats for this event.");
    }

    const firstAllocatedSeat = lastAllocatedSeat - ticketCount + 1;
    const allocatedAttendees = attendees.map((attendee, index) => ({
      name: attendee.name.trim(),
      email: attendee.email.trim().toLowerCase(),
      phone: attendee.phone.trim(),
      seatNumber: `S-${String(firstAllocatedSeat + index).padStart(4, "0")}`,
    }));

    const booking = await bookingModel.create({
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
      attendees: allocatedAttendees,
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

const cancelBookingData = async (
  id,
  userId,
  isAdmin,
  options = {}
) => {
  try {
    const {
      bookingModel = BookTicketModel,
      eventModel = EventModel,
      timeZone = "Asia/Kolkata",
      now = () => new Date(),
    } = options;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return {
        success: false,
        code: "INVALID_BOOKING_ID",
        message: "Invalid booking ID.",
      };
    }

    const query = { _id: id };

    if (!isAdmin) {
      query.userId = userId;
    }

    const booking = await bookingModel.findOne(query);

    if (!booking) {
      return {
        success: false,
        code: "BOOKING_NOT_FOUND",
        message: "Booking not found.",
      };
    }

    if (booking.status === "Cancelled") {
      return {
        success: false,
        code: "BOOKING_ALREADY_CANCELLED",
        message: "Booking is already cancelled.",
      };
    }

    const event = await eventModel
      .findById(booking.eventId)
      .select("date time status")
      .lean();
    const eventStart = event && parseEventStart(event, timeZone);
    if (!event || !event.date || !eventStart) {
      return {
        success: false,
        code: "EVENT_DATE_UNAVAILABLE",
        message: "The event date cannot be verified; the booking was not cancelled.",
      };
    }

    if (event.status === "Completed") {
      return {
        success: false,
        code: "EVENT_COMPLETED",
        message: "The event has already taken place; the booking was not cancelled.",
      };
    }

    if (event.status !== "Ongoing") {
      const getLocalDateKey = (date) =>
        new Intl.DateTimeFormat("en-CA", {
          timeZone,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        })
          .formatToParts(date)
          .filter((part) => part.type !== "literal")
          .map((part) => part.value)
          .join("-");
      const eventDateKey = getLocalDateKey(eventStart);
      const currentTime = now();
      const todayDateKey = getLocalDateKey(currentTime);
      const eventHasTime = Boolean(getTimeParts(event.time));
      const hasPassed =
        eventDateKey < todayDateKey ||
        (eventDateKey === todayDateKey &&
          eventHasTime &&
          eventStart.getTime() <= currentTime.getTime());
      if (hasPassed) {
        return {
          success: false,
          code: "EVENT_COMPLETED",
          message: "The event has already taken place; the booking was not cancelled.",
        };
      }

      const [eventYear, eventMonth, eventDay] =
        eventDateKey.split("-").map(Number);
      const deadline = new Date(
        Date.UTC(eventYear, eventMonth - 1, eventDay - 5)
      );
      const deadlineKey = `${deadline.getUTCFullYear()}-${String(
        deadline.getUTCMonth() + 1
      ).padStart(2, "0")}-${String(deadline.getUTCDate()).padStart(2, "0")}`;
      if (todayDateKey > deadlineKey) {
        return {
          success: false,
          code: "CANCELLATION_DEADLINE_PASSED",
          message:
            "The cancellation deadline has passed; the booking was not cancelled.",
        };
      }
    }

    booking.status = "Cancelled";
    await booking.save();

    return {
      success: true,
      message: "Booking cancelled successfully.",
      booking,
    };
  } catch (error) {
    console.error("CANCEL BOOKING ERROR:", {
      name: error instanceof Error ? error.name : "UnknownError",
      ...(typeof error?.code === "string" ? { code: error.code } : {}),
    });
    return {
      success: false,
      code: "CANCELLATION_FAILED",
      message: "Unable to cancel booking. Please try again.",
    };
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
