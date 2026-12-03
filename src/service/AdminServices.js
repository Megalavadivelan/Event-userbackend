const AdminModel = require("../model/AdminModel");
const SignupModel = require("../model/SignupModel");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");

const getAllUsers = async () => {
  const users = await SignupModel.find({})
    .select(
      "name email role phone location aboutMe profileImage bio createdAt updatedAt"
    )
    .sort({ createdAt: -1 })
    .lean();

  return {
    statusCode: 200,
    success: true,
    message: "Users fetched successfully",
    count: users.length,
    users: users.map((user) => ({
      ...user,
      aboutMe: user.aboutMe || user.bio || "",
    })),
  };
};

const addAdmin = async (body = {}) => {
  body = body && typeof body === "object" ? body : {};
  const name =
    typeof body.name === "string" ? body.name.trim() : "";
  const email =
    typeof body.email === "string"
      ? body.email.trim().toLowerCase()
      : "";
  const password =
    typeof body.password === "string" ? body.password : "";

  if (!name || !email || !password) {
    return {
      statusCode: 400,
      success: false,
      message: "Name, email, and password are required",
    };
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return {
      statusCode: 400,
      success: false,
      message: "Enter a valid email address",
    };
  }

  if (password.length < 8) {
    return {
      statusCode: 400,
      success: false,
      message: "Password must be at least 8 characters",
    };
  }

  const existingAdmin = await AdminModel.findOne({ email });
  if (existingAdmin) {
    return {
      statusCode: 409,
      success: false,
      message: "An admin with this email already exists",
    };
  }

  const hashedPassword = await bcrypt.hash(password, 10);

  try {
    const admin = await AdminModel.create({
      name,
      email,
      password: hashedPassword,
      role: "admin",
    });

    return {
      statusCode: 201,
      success: true,
      message: "Admin created successfully",
      admin: {
        id: admin._id,
        name: admin.name,
        email: admin.email,
        role: admin.role,
      },
    };
  } catch (error) {
    if (error.code === 11000) {
      return {
        statusCode: 409,
        success: false,
        message: "An admin with this email already exists",
      };
    }

    throw error;
  }
};

const setupFirstAdmin = async (body = {}, setupKey) => {
  const expectedKey = process.env.ADMIN_SETUP_KEY;

  if (!expectedKey) {
    return {
      statusCode: 503,
      success: false,
      message: "Admin setup is not configured",
    };
  }

  const providedKey =
    typeof setupKey === "string" ? Buffer.from(setupKey) : Buffer.alloc(0);
  const configuredKey = Buffer.from(expectedKey);

  if (
    providedKey.length !== configuredKey.length ||
    !crypto.timingSafeEqual(providedKey, configuredKey)
  ) {
    return {
      statusCode: 401,
      success: false,
      message: "Valid admin setup key required",
    };
  }

  if (await AdminModel.exists({})) {
    return {
      statusCode: 409,
      success: false,
      message: "Admin setup is already complete",
    };
  }

  return addAdmin(body);
};

const adminLogin = async (body = {}) => {
  body = body && typeof body === "object" ? body : {};
  const email =
    typeof body.email === "string"
      ? body.email.trim().toLowerCase()
      : "";
  const password =
    typeof body.password === "string" ? body.password : "";

  if (!email || !password) {
    return {
      statusCode: 400,
      success: false,
      message: "Email and password are required",
    };
  }

  if (!process.env.JWT_SECRET) {
    throw new Error("JWT_SECRET is not configured");
  }

  const admin = await AdminModel.findOne({ email });
  if (
    !admin ||
    !(await bcrypt.compare(password, admin.password))
  ) {
    return {
      statusCode: 401,
      success: false,
      message: "Invalid admin credentials",
    };
  }

  const token = jwt.sign(
    {
      id: admin._id.toString(),
      email: admin.email,
      role: "admin",
    },
    process.env.JWT_SECRET,
    { expiresIn: "12h" }
  );

  return {
    statusCode: 200,
    success: true,
    message: "Admin login successful",
    token,
    admin: {
      id: admin._id,
      name: admin.name,
      email: admin.email,
      role: "admin",
    },
  };
};

module.exports = {
  getAllUsers,
  addAdmin,
  setupFirstAdmin,
  adminLogin,
};
