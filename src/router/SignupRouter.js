const express = require("express");

const router = express.Router();

const {
  signupuser,
  getSignupUsers,
} = require("../controller/SignupController");
const { updateProfile: updateUser } = require("../controller/ProfileController");
const authMiddleware = require("../middleware/authmiddleware");

// CREATE SIGNUP
router.post("/create", signupuser);

// GET ALL SIGNUP USERS
router.get("/get", getSignupUsers);

router.put("/update/:id", updateUser);

module.exports = router;