const mongoose = require("mongoose");
const eventModel = require("../model/EventModel");
const BookTicketModel = require("../model/BookTicketModel");
const { getTicketAvailability } = require("../utils/ticketAvailability");
const {
  filterActiveEvents,
  getIndiaDateKey,
  getUpcomingEventQuery,
  isEventActive,
} = require("../utils/eventExpiration");

const getBookingMetrics = async (eventIds) => {
  if (eventIds.length === 0) {
    return new Map();
  }

  const rows = await BookTicketModel.aggregate([
    {
      $match: {
        eventId: { $in: eventIds },
        status: "Confirmed",
      },
    },
    {
      $group: {
        _id: "$eventId",
        confirmedBookedTickets: { $sum: "$numberOfTickets" },
        confirmedBookingRevenue: {
          $sum: {
            $cond: [
              {
                $in: [
                  {
                    $ifNull: ["$refundStatus", "Not Requested"],
                  },
                  ["Failed", "Processing", "Mock Refunded"],
                ],
              },
              0,
              { $ifNull: ["$totalAmount", 0] },
            ],
          },
        },
      },
    },
  ]);
  return new Map(rows.map((row) => [String(row._id), row]));
};

const publicTicketAvailability = (event, metrics) => {
  const availability = getTicketAvailability(event, metrics);
  delete availability.confirmedBookingRevenue;
  return availability;
};

// =====================================================
// CREATE EVENT
// =====================================================

const createEvent = async (req, res) => {
  try {
    console.log("=================================");
    console.log("CREATE EVENT");
    console.log("BODY:", req.body);
    console.log("FILE:", req.file);
    console.log("=================================");

    // Check image
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Event image is required",
      });
    }

    // Check required fields
    const {
      name,
      organizer,
      date,
      time,
      location,
      description,
      tickets,
      ticketPrice,
      status,
    } = req.body;
    const hasTicketPrice = Object.prototype.hasOwnProperty.call(
      req.body,
      "ticketPrice"
    );
    const normalizedTicketPrice =
      ticketPrice === null || ticketPrice === undefined
        ? null
        : typeof ticketPrice === "string" && !ticketPrice.trim()
          ? Number.NaN
          : Number(ticketPrice);

    if (
      !name ||
      !organizer ||
      !date ||
      !time ||
      !location ||
      !description ||
      tickets === undefined ||
      !Number.isInteger(Number(tickets)) ||
      Number(tickets) < 0 ||
      !status ||
      (hasTicketPrice &&
        normalizedTicketPrice !== null &&
        (!Number.isFinite(normalizedTicketPrice) ||
          normalizedTicketPrice < 0))
    ) {
      return res.status(400).json({
        success: false,
        message: "All event fields are required",
      });
    }

    // Convert image to Base64
    const imageData = `data:${req.file.mimetype};base64,${req.file.buffer.toString(
      "base64"
    )}`;

    // Create event
    const eventData = {
      name: name,
      organizer: organizer,
      date: date,
      time: time,
      location: location,
      description: description,
      tickets: Number(tickets),
      status: status,

      // Save image directly inside MongoDB
      image: imageData,
    };
    if (hasTicketPrice) {
      eventData.ticketPrice = normalizedTicketPrice;
    }

    const newEvent = new eventModel(eventData);

    // Save to MongoDB
    const savedEvent = await newEvent.save();

    console.log("EVENT SAVED:", savedEvent);

    return res.status(201).json({
      success: true,
      message: "Event created successfully",
      data: publicTicketAvailability(savedEvent),
    });
  } catch (error) {
    console.error("CREATE EVENT ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to create event",
      error: error.message,
    });
  }
};

// =====================================================
// GET UPCOMING EVENTS
// =====================================================

const getEvents = async (req, res) => {
  try {
    const now = new Date();
    let eventQuery = eventModel
      .find(getUpcomingEventQuery(now))
      .sort({
        createdAt: -1,
        _id: -1,
      });
    if (typeof eventQuery.select === "function") {
      eventQuery = eventQuery.select("+allocatedSeatCount");
    }

    const events = filterActiveEvents(await eventQuery, now);
    const metricsByEvent = await getBookingMetrics(
      events.map((event) => event._id)
    );
    res.set("Cache-Control", "no-store");
    return res.status(200).json({
      success: true,
      message: "Events fetched successfully",
      data: events.map((event) =>
        publicTicketAvailability(
          event,
          metricsByEvent.get(String(event._id)) || {
            confirmedBookedTickets: 0,
            confirmedBookingRevenue: 0,
          }
        )
      ),
    });
  } catch (error) {
    console.error("GET EVENTS ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to get events",
      error: error.message,
    });
  }
};

// =====================================================
// GET SINGLE EVENT
// =====================================================

const getSingleEvent = async (req, res) => {
  try {
    const { id } = req.params;

    let eventQuery = eventModel.findById(id);
    if (typeof eventQuery.select === "function") {
      eventQuery = eventQuery.select("+allocatedSeatCount");
    }
    const event = await eventQuery;

    if (!isEventActive(event)) {
      res.set("Cache-Control", "no-store");
      return res.status(404).json({
        success: false,
        message: "Event not found",
      });
    }

    res.set("Cache-Control", "no-store");
    return res.status(200).json({
      success: true,
      message: "Event fetched successfully",
      data: publicTicketAvailability(
        event,
        (await getBookingMetrics([event._id])).get(String(event._id)) || {
          confirmedBookedTickets: 0,
          confirmedBookingRevenue: 0,
        }
      ),
    });
  } catch (error) {
    console.error("GET SINGLE EVENT ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to get event",
      error: error.message,
    });
  }
};

const getEventAvailability = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid event ID.",
      });
    }

    let eventQuery = eventModel.findById(req.params.id);
    if (typeof eventQuery.select === "function") {
      eventQuery = eventQuery.select(
        "+allocatedSeatCount +ticketInventoryInitialized +seatNumberSequence"
      );
    }
    const event = await eventQuery;
    if (!event) {
      return res.status(404).json({
        success: false,
        message: "Event not found.",
      });
    }

    const metrics = (
      await getBookingMetrics([event._id])
    ).get(String(event._id)) || {
      confirmedBookedTickets: 0,
      confirmedBookingRevenue: 0,
    };
    res.set("Cache-Control", "no-store");
    return res.status(200).json({
      success: true,
      data: getTicketAvailability(event, metrics),
    });
  } catch (error) {
    console.error("GET EVENT AVAILABILITY ERROR:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to get event availability.",
    });
  }
};

// =====================================================
// UPDATE EVENT
// =====================================================

const updateEvent = async (req, res) => {
  try {
    const { id } = req.params;

    console.log("=================================");
    console.log("UPDATE EVENT");
    console.log("ID:", id);
    console.log("BODY:", req.body);
    console.log("FILE:", req.file);
    console.log("=================================");

    let existingEventQuery = eventModel.findById(id);
    if (typeof existingEventQuery.select === "function") {
      existingEventQuery = existingEventQuery.select("+allocatedSeatCount");
    }
    const existingEvent = await existingEventQuery;

    if (!existingEvent) {
      return res.status(404).json({
        success: false,
        message: "Event not found",
      });
    }

    // Update text fields
    if (req.body.name !== undefined) {
      existingEvent.name = req.body.name;
    }

    if (req.body.organizer !== undefined) {
      existingEvent.organizer = req.body.organizer;
    }

    if (req.body.date !== undefined) {
      existingEvent.date = req.body.date;
    }

    if (req.body.time !== undefined) {
      existingEvent.time = req.body.time;
    }

    if (req.body.location !== undefined) {
      existingEvent.location = req.body.location;
    }

    if (req.body.description !== undefined) {
      existingEvent.description = req.body.description;
    }

    if (req.body.tickets !== undefined) {
      const tickets = Number(req.body.tickets);
      if (!Number.isInteger(tickets) || tickets < 0) {
        return res.status(400).json({
          success: false,
          message: "Total tickets must be a non-negative whole number.",
        });
      }

      const metrics = (
        await getBookingMetrics([existingEvent._id])
      ).get(String(existingEvent._id));
      const confirmedBookedTickets =
        metrics?.confirmedBookedTickets || 0;
      if (tickets < confirmedBookedTickets) {
        return res.status(409).json({
          success: false,
          message:
            "Total tickets cannot be lower than the number of confirmed tickets.",
          confirmedBookedTickets,
        });
      }
      existingEvent.tickets = tickets;
    }

    if (Object.prototype.hasOwnProperty.call(req.body, "ticketPrice")) {
      const input = req.body.ticketPrice;
      const ticketPrice =
        input === null
          ? null
          : typeof input === "string" && !input.trim()
            ? Number.NaN
            : Number(input);
      if (
        ticketPrice !== null &&
        (!Number.isFinite(ticketPrice) || ticketPrice < 0)
      ) {
        return res.status(400).json({
          success: false,
          message: "Ticket price must be a non-negative number.",
        });
      }
      existingEvent.ticketPrice = ticketPrice;
    }

    if (req.body.status !== undefined) {
      existingEvent.status = req.body.status;
    }

    // Update image only when a new image is uploaded
    if (req.file) {
      const imageData = `data:${
        req.file.mimetype
      };base64,${req.file.buffer.toString("base64")}`;

      existingEvent.image = imageData;
    }

    // Save updated event
    const updatedEvent = await existingEvent.save();

    console.log("UPDATED EVENT:", updatedEvent);

    return res.status(200).json({
      success: true,
      message: "Event updated successfully",
      data: publicTicketAvailability(
        updatedEvent,
        (await getBookingMetrics([updatedEvent._id])).get(
          String(updatedEvent._id)
        )
      ),
    });
  } catch (error) {
    console.error("UPDATE EVENT ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update event",
      error: error.message,
    });
  }
};

// =====================================================
// DELETE EVENT
// =====================================================

const deleteEvent = async (req, res) => {
  try {
    const { id } = req.params;

    const deletedEvent =
      await eventModel.findByIdAndDelete(id);

    if (!deletedEvent) {
      return res.status(404).json({
        success: false,
        message: "Event not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Event deleted successfully",
      data: deletedEvent,
    });
  } catch (error) {
    console.error("DELETE EVENT ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to delete event",
      error: error.message,
    });
  }
};

// =====================================================
// EXPORT
// =====================================================

module.exports = {
  createEvent,
  getEvents,
  getSingleEvent,
  getEventAvailability,
  updateEvent,
  deleteEvent,
  getIndiaDateKey,
};
