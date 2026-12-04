const assert = require("node:assert/strict");
const test = require("node:test");
const jwt = require("jsonwebtoken");
const authMiddleware = require("../src/middleware/authmiddleware");
const { createCommentHandler } = require("../src/controller/CommentController");

process.env.JWT_SECRET = "comments-test-secret";

const validBody = {
  name: "  Alex Example  ",
  email: "  alex@example.com ",
  role: "user",
  comment: "  A useful comment.  ",
};

const response = () => ({
  statusCode: null,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test("creates a comment using the verified token user ID", async () => {
  const userId = "507f1f77bcf86cd799439011";
  const token = jwt.sign({ id: userId }, process.env.JWT_SECRET);
  let savedData;
  const handler = createCommentHandler({
    async create(data) {
      savedData = data;
      return { ...data, _id: "comment-id", createdAt: new Date() };
    },
  });
  const req = {
    headers: { authorization: `Bearer ${token}` },
    body: { ...validBody, userId: "507f1f77bcf86cd799439099" },
  };
  const res = response();
  let handlerPromise;

  authMiddleware(req, res, () => {
    handlerPromise = handler(req, res);
  });
  await handlerPromise;

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.success, true);
  assert.equal(savedData.userId, userId);
  assert.equal(savedData.name, "Alex Example");
  assert.equal(savedData.email, "alex@example.com");
  assert.equal(savedData.comment, "A useful comment.");
  assert.equal(Object.hasOwn(savedData, "createdAt"), false);
  assert.equal(res.body.comment.createdAt instanceof Date, true);
});

test("rejects a role other than user or organizer", async () => {
  const handler = createCommentHandler({
    create() {
      assert.fail("Database should not be called for invalid input");
    },
  });
  const res = response();

  await handler(
    { userId: "507f1f77bcf86cd799439011", body: { ...validBody, role: "admin" } },
    res
  );

  assert.equal(res.statusCode, 400);
  assert.match(res.body.errors.role, /exactly/);
});

test("rejects comments longer than 100 words", async () => {
  const handler = createCommentHandler({
    create() {
      assert.fail("Database should not be called for invalid input");
    },
  });
  const res = response();

  await handler(
    {
      userId: "507f1f77bcf86cd799439011",
      body: { ...validBody, comment: Array(101).fill("word").join(" ") },
    },
    res
  );

  assert.equal(res.statusCode, 400);
  assert.match(res.body.errors.comment, /100 words/);
});

test("returns 401 when the token is missing", () => {
  const req = { headers: {}, body: validBody };
  const res = response();
  let nextCalled = false;

  authMiddleware(req, res, () => {
    nextCalled = true;
  });

  assert.equal(res.statusCode, 401);
  assert.equal(nextCalled, false);
});

test("returns 500 when comment persistence fails", async () => {
  const handler = createCommentHandler({
    async create() {
      throw new Error("database unavailable");
    },
  });
  const res = response();

  await handler(
    { userId: "507f1f77bcf86cd799439011", body: validBody },
    res
  );

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, {
    success: false,
    message: "Unable to create comment.",
  });
});
