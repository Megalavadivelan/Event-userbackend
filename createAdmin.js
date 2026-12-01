require("dotenv").config();

const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const AdminModel = require("./src/model/AdminModel");

const createAdmin = async () => {
  const name = (process.env.ADMIN_NAME || "").trim();
  const email = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || "";

  if (!process.env.MONGO_URI || !name || !email || !password) {
    throw new Error(
      "MONGO_URI, ADMIN_NAME, ADMIN_EMAIL, and ADMIN_PASSWORD must be configured"
    );
  }

  await mongoose.connect(process.env.MONGO_URI);

  const existingAdmin = await AdminModel.findOne({ email });
  if (existingAdmin) {
    console.log("Admin already exists");
    return;
  }

  const hashedPassword = await bcrypt.hash(password, 10);
  await AdminModel.create({
    name,
    email,
    password: hashedPassword,
    role: "admin",
  });

  console.log("Admin created successfully");
};

createAdmin()
  .catch((error) => {
    console.error("Error creating admin:", error.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
