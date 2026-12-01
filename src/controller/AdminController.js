const AdminService = require("../service/AdminServices");

const sendServiceResult = (res, result) => {
  const { statusCode = 200, ...response } = result;
  return res.status(statusCode).json(response);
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
  addAdmin,
  adminLogin,
};
