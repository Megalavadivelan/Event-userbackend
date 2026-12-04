
const mongoose = require("mongoose");

const SignupSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },

    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },

    password: {
      type: String,
      default: null,
    },

    googleId: {
      type: String,
      default: null,
    },

    role: {
      type: String,
      enum: ["user", "admin", "organizer"],
      default: "user",
    },

    phone: {
      type: String,
      default: "",
    },

    location: {
      type: String,
      default: "",
    },

    aboutMe: {
      type: String,
      default: "",
    },

    profileImage: {
      type: String,
      default: "",
    },

    avatarType: {
      type: String,
      enum: ["person", "boy", "girl"],
    },

    bio: {
      type: String,
      default: "",
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model("Signup", SignupSchema);
