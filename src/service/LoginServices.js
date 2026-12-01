
const SignupModel = require("../model/SignupModel");
const LoginHistoryModel = require("../model/LoginHistoryModel");

const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

// =====================================================
// POST LOGIN
// =====================================================

const loginUserdata = async (body) => {
  try {
    const { email, password } = body;

    if (!email || !password) {
      return {
        success: false,
        message: "Email and Password are required",
      };
    }

    if (!process.env.JWT_SECRET) {
      throw new Error("JWT_SECRET is not configured");
    }

    const user = await SignupModel.findOne({
      email: email.trim().toLowerCase(),
    });

    if (!user) {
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
