const requireBearerToken = (req, res, next) => {
  const match =
    typeof req.headers.authorization === "string"
      ? req.headers.authorization.match(/^Bearer\s+(\S+)$/i)
      : null;

  if (!match) {
    return res.status(401).json({
      success: false,
      message: "A Bearer token is required.",
    });
  }

  req.headers.authorization = `Bearer ${match[1]}`;
  return next();
};

module.exports = requireBearerToken;
