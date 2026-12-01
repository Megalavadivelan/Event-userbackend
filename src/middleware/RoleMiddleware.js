
const roleMiddleware = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.userId || !req.userRole) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    if (!allowedRoles.includes(req.userRole)) {
      return res.status(403).json({
        success: false,
        message: "You don't have permission to perform this action",
      });
    }

    next();
  };
};

module.exports = roleMiddleware;
