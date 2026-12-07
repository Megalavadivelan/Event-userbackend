const mongoose = require("mongoose");

// =====================================================
// ATTENDEE SCHEMA
// =====================================================

const AttendeeSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },

    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },

    phone: {
      type: String,
      required: true,
      trim: true,
    },

    seatNumber: {
      type: String,
      trim: true,
    },
  },
  {
    _id: true,
  }
);

// =====================================================
// BOOKING SCHEMA
// =====================================================

const BookTicketSchema = new mongoose.Schema(
  {
    // =================================================
    // USER DETAILS
    // =================================================

    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Signup",
      required: true,
    },

    userName: {
      type: String,
      required: true,
      trim: true,
    },

    userEmail: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },

    // =================================================
    // EVENT DETAILS
    // =================================================

    eventId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },

    eventName: {
      type: String,
      required: true,
      trim: true,
    },

    eventDate: {
      type: Date,
      required: false,
    },

    eventTime: {
      type: String,
      default: "",
      trim: true,
    },

    eventLocation: {
      type: String,
      default: "",
      trim: true,
    },

    eventCategory: {
      type: String,
      default: "Event",
      trim: true,
    },

    idempotencyKey: {
      type: String,
      required: true,
      trim: true,
      minlength: 8,
      maxlength: 128,
      match: /^[A-Za-z0-9._:-]+$/,
      select: false,
    },

    idempotencyPayloadHash: {
      type: String,
      required: true,
      match: /^[a-f0-9]{64}$/,
      select: false,
    },

    // =================================================
    // TICKET DETAILS
    // =================================================

    ticketPrice: {
      type: Number,
      default: 0,
      min: 0,
    },

    numberOfTickets: {
      type: Number,
      required: true,
      min: 1,
      max: 5,
    },

    // =================================================
    // ATTENDEES
    // =================================================

    attendees: {
      type: [AttendeeSchema],
      required: true,

      validate: {
        validator: function (value) {
          return (
            Array.isArray(value) &&
            value.length >= 1 &&
            value.length <= 5 &&
            value.length === Number(this.numberOfTickets)
          );
        },

        message:
          "Attendee count must match number of tickets.",
      },
    },

    // =================================================
    // TOTAL
    // =================================================

    totalAmount: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },

    // =================================================
    // BOOKING DATE
    // =================================================

    bookingDate: {
      type: Date,
      default: Date.now,
    },

    // =================================================
    // STATUS
    // =================================================

    status: {
      type: String,

      enum: [
        "Confirmed",
        "Cancelled",
      ],

      default: "Confirmed",
    },

    cancellationDate: {
      type: Date,
      default: null,
    },

    refundStatus: {
      type: String,
      enum: [
        "Not Requested",
        "Processing",
        "Mock Refunded",
        "Not Applicable",
        "Failed",
      ],
      default: "Not Requested",
    },

    cancellationProcessing: {
      type: Boolean,
      default: false,
      select: false,
    },

    refundAmount: {
      type: Number,
      min: 0,
      default: 0,
    },

    refundReferenceId: {
      type: String,
      default: "",
      trim: true,
    },

    cancellationEmailStatus: {
      type: String,
      enum: ["Not Sent", "Sent", "Failed"],
      default: "Not Sent",
    },

    cancellationEmailSentAt: {
      type: Date,
      default: null,
    },
  },

  {
    timestamps: true,
  }
);

BookTicketSchema.index(
  { eventId: 1, "attendees.seatNumber": 1 },
  {
    unique: true,
    partialFilterExpression: { "attendees.seatNumber": { $type: "string" } },
  }
);

BookTicketSchema.index(
  { userId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: "string" } },
    name: "uniq_booking_idempotency_per_user",
  }
);

BookTicketSchema.index({ eventId: 1, status: 1 });

module.exports = mongoose.model(
  "BookTicket",
  BookTicketSchema
);