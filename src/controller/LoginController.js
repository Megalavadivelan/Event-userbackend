
const {
  loginUserdata,
  getUsersData,getIndividualUserData,
} = require("../service/LoginServices");
const { reportLoginEvent } = require("../service/LoginEventService");

// =====================================================
// POST LOGIN
// =====================================================

const loginuser = async (req, res) => {
  try {
    const body = req.body || {};
    const result = await loginUserdata(body);

    await reportLoginEvent({
      request: req,
      userId: result.user?.id || null,
      userEmail: result.user?.email || body.email,
      status: result.success ? "success" : "failure",
      loginMethod: "password",
    });

    if (result.success) {
      return res.status(200).json(result);
    }

    return res.status(400).json(result);

  } catch (error) {
    await reportLoginEvent({
      request: req,
      userId: null,
      userEmail: req.body?.email,
      status: "failure",
      loginMethod: "password",
    });

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// =====================================================
// GET ALL USERS
// =====================================================

const getUsers = async (req, res) => {
  try {
    const result = await getUsersData();

    if (result.success) {
      return res.status(200).json(result);
    }

    return res.status(400).json(result);

  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

const getIndividualUser = async (req, res) => {
  try {
    const { id } = req.params;

    const result = await getIndividualUserData(id);

    if (result.success) {
      return res.status(200).json(result);
    }

    return res.status(404).json(result);

  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

module.exports = {
  loginuser,
  getUsers,
  getIndividualUser,
};

