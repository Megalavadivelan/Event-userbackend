const AdminService = require("../service/AdminServices");

const sendServiceResult = (res, result) => {
  const { statusCode = 200, ...response } = result;
  return res.status(statusCode).json(response);
};

const getAllUsers = async (req, res) => {
  try {
    const result = await AdminService.getAllUsers();
    return sendServiceResult(res, result);
  } catch (error) {
    console.error("GET ALL USERS ERROR:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch users",
    });
  }
};

const addAdmin = async (req, res) => {
  try {
    const result = await AdminService.addAdmin(req.body);
    return sendServiceResult(res, result);
  } catch (error) {
    console.error("ADD ADMIN ERROR:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to create admin",
    });
  }
};

const setupFirstAdmin = async (req, res) => {
  try {
    const result = await AdminService.setupFirstAdmin(
      req.body,
      req.get("x-admin-setup-key")
    );
    return sendServiceResult(res, result);
  } catch (error) {
    console.error("ADMIN SETUP ERROR:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to set up the first admin",
    });
  }
};

const adminLogin = async (req, res) => {
  try {
    const result = await AdminService.adminLogin(req.body);
    return sendServiceResult(res, result);
  } catch (error) {
    console.error("ADMIN LOGIN ERROR:", error);
    return res.status(500).json({
      success: false,
      message: "Admin login failed",
    });
  }
};

module.exports = {
  getAllUsers,
  addAdmin,
  setupFirstAdmin,
  adminLogin,
};
