const mongoose = require("mongoose");


const organizereqSchema =
  new mongoose.Schema(
    {
      organizerUserId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Signup",
        required: true,
        index: true,
      },

      organizerName: {
        type: String,
        required: true,
      },

      email: {
        type: String,
        required: true,
      },

      phone: {
        type: String,
        required: true,
      },

      eventName: {
        type: String,
        required: true,
      },

      description: {
        type: String,
        required: true,
      },

      eventDate: {
        type: Date,
        required: true,
      },

      location: {
        type: String,
        required: true,
      },

      expectedParticipants: {
        type: Number,
        required: true,
      },

      category: {
        type: String,
        required: true,
      },

      ticketFee: {
        type: Number,
        required: true,
      },

      estimatedBudget: {
        type: Number,
        default: null,
      },

      status: {
        type: String,
        default: "Pending",
      },

      idempotencyKey: {
        type: String,
        select: false,
      },

      idempotencyPayloadHash: {
        type: String,
        select: false,
      },

      notificationEmailStatus: {
        type: String,
        enum: ["pending", "sending", "sent", "failed"],
        default: "pending",
        select: false,
      },

      notificationEmailAttemptedAt: {
        type: Date,
        select: false,
      },

      notificationEmailSentAt: {
        type: Date,
        select: false,
      },
    },
    {
      timestamps: true,
    }
  );

organizereqSchema.index(
  { organizerUserId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: "string" } },
  }
);


module.exports =
  mongoose.model(
    "OrganizerRequest",
    organizereqSchema
  );