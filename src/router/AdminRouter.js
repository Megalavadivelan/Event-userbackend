const express = require("express");
const router = express.Router();
const AdminController = require("../controller/AdminController");
const authMiddleware = require("../middleware/authmiddleware");
const roleMiddleware = require("../middleware/RoleMiddleware");

router.get(
  "/users",
  authMiddleware,
  roleMiddleware("admin"),
  AdminController.getAllUsers
);
router.post(
  "/add",
  authMiddleware,
  roleMiddleware("admin"),
  AdminController.addAdmin
);
router.post("/setup", AdminController.setupFirstAdmin);
router.post("/login", AdminController.adminLogin);
module.exports = router;