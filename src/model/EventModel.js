const mongoose = require("mongoose");

const eventSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },

    organizer: {
      type: String,
      required: true,
      trim: true,
    },

    date: {
      type: String,
      required: true,
    },

    time: {
      type: String,
      required: true,
    },

    category: {
      type: String,
      trim: true,
    },

    venue: {
      type: String,
      trim: true,
    },

    location: {
      type: String,
      required: true,
      trim: true,
    },

    description: {
      type: String,
      required: true,
      trim: true,
    },

    tickets: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: "Total tickets must be a whole number.",
      },
    },

    ticketPrice: {
      type: Number,
      min: 0,
    },

    allocatedSeatCount: {
      type: Number,
      default: 0,
      select: false,
    },

    ticketInventoryInitialized: {
      type: Boolean,
      default: false,
      select: false,
    },

    seatNumberSequence: {
      type: Number,
      default: 0,
      select: false,
    },

    status: {
      type: String,
      required: true,
      enum: ["Upcoming", "Ongoing", "Completed"],
      default: "Upcoming",
    },

    image: {
      type: String,
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

const eventModel = mongoose.model("Event", eventSchema);

module.exports = eventModel;