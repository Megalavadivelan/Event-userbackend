
const SignupModel = require("../model/SignupModel");
const LoginHistoryModel = require("../model/LoginHistoryModel");

const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

// =====================================================
// POST LOGIN
// =====================================================

const loginUserdata = async (body, onLoginOutcome) => {
  let eventReported = false;
  let user = null;
  let attemptedEmail = null;
  const reportOutcome = async (loginStatus) => {
    if (eventReported) {
      return;
    }
    eventReported = true;

    if (typeof onLoginOutcome !== "function") {
      return;
    }

    try {
      await onLoginOutcome({
        loginStatus,
        userId: user?._id || null,
        userEmail: user?.email || attemptedEmail,
      });
    } catch {
      console.error("Password login event callback failed");
    }
  };

  try {
    const { email, password } = body;
    attemptedEmail =
      typeof email === "string" && email.trim()
        ? email.trim().toLowerCase()
        : null;

    if (!email || !password) {
      await reportOutcome("failure");
      return {
        success: false,
        message: "Email and Password are required",
      };
    }

    if (!process.env.JWT_SECRET) {
      throw new Error("JWT_SECRET is not configured");
    }

    user = await SignupModel.findOne({
      email: email.trim().toLowerCase(),
    });

    if (!user) {
      await reportOutcome("failure");
      return {
        success: false,
        message: "User not found",
      };
    }

    const isMatch = await bcrypt.compare(
      password,
      user.password
    );

    if (!isMatch) {
      await reportOutcome("failure");
      return {
        success: false,
        message: "Invalid password",
      };
    }

    // Generate a unique JWT for this login
    const token = jwt.sign(
      {
        id: user._id.toString(),
        email: user.email,
        role: user.role,
      },
      process.env.JWT_SECRET,
      {
        expiresIn: "12h",
        jwtid: require("crypto").randomUUID(),
      }
    );

    await LoginHistoryModel.create({
      userId: user._id,
      name: user.name,
      email: user.email,
      loginTime: new Date(),
      logoutTime: null,
      status: "Active",
    });

    await reportOutcome("success");

    return {
      success: true,
      message: "Login Successful",
      token: token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    };

  } catch (error) {
    await reportOutcome("failure");
    return {
      success: false,
      message: error.message,
    };
  }
};

// =====================================================
// GET ALL USERS
// =====================================================

const getUsersData = async () => {
  try {
    const users = await SignupModel.find({})
      .select("-password")
      .lean();

    return {
      success: true,
      message: "Users fetched successfully",
      users: users,
    };

  } catch (error) {
    return {
      success: false,
      message: error.message,
    };
  }
};

// =====================================================
// GET INDIVIDUAL USER
// =====================================================

const getIndividualUserData = async (id) => {
  try {
    const user = await SignupModel
      .findById(id)
      .select("-password")
      .lean();

    if (!user) {
      return {
        success: false,
        message: "User not found",
      };
    }

    return {
      success: true,
      message: "User details fetched successfully",
      user: user,
    };

  } catch (error) {
    return {
      success: false,
      message: error.message,
    };
  }
};

module.exports = {
  loginUserdata,
  getUsersData,
  getIndividualUserData,
};
