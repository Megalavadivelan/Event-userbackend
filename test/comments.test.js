const assert = require("node:assert/strict");
const test = require("node:test");
const jwt = require("jsonwebtoken");
const authMiddleware = require("../src/middleware/authmiddleware");
const requireBearerToken = require("../src/middleware/requireBearerToken");
const {
  createCommentHandler,
  getPublicCommentsHandler,
} = require("../src/controller/CommentController");
const { MAX_PROFILE_IMAGE_BYTES } = require("../src/utils/avatarValidation");

process.env.JWT_SECRET = "comments-test-secret";

const validBody = {
  name: "  Alex Example  ",
  email: "  alex@example.com ",
  role: "user",
  comment: "  A useful comment.  ",
  profileImage: "https://example.com/avatar.png",
  avatarType: "boy",
};

const userModel = (user = null) => ({
  findById() {
    return {
      select() {
        return Promise.resolve(user);
      },
    };
  },
});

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
    },
  }, userModel({
    name: "Account Profile Name",
    email: "account@example.com",
  }));
  const submittedName = "Edited Comment Name";
  const submittedEmail = "edited.contact@example.com";
  const req = {
    headers: { authorization: `Bearer ${token}` },
    body: {
      ...validBody,
      name: `  ${submittedName}  `,
      email: `  ${submittedEmail}  `,
      userId: "507f1f77bcf86cd799439099",
    },
  };
  const res = response();
  let handlerPromise;

  requireBearerToken(req, res, () => {
    authMiddleware(req, res, () => {
      handlerPromise = handler(req, res);
    });
  });
  await handlerPromise;

  assert.equal(res.statusCode, 201);
  assert.deepEqual(res.body, { success: true });
  assert.equal(savedData.userId, userId);
  assert.equal(savedData.name, submittedName);
  assert.equal(savedData.email, submittedEmail);
  assert.equal(savedData.comment, "A useful comment.");
  assert.equal(savedData.profileImage, validBody.profileImage);
  assert.equal(savedData.avatarType, "boy");
});

test("prefers saved profile avatar values over submitted values", async () => {
  let savedData;
  const handler = createCommentHandler(
    {
      async create(data) {
        savedData = data;
      },
    },
    userModel({
      profileImage: "https://profiles.example.com/saved.png",
      avatarType: "girl",
    })
  );
  const res = response();

  await handler({ userId: "507f1f77bcf86cd799439011", body: validBody }, res);

  assert.equal(res.statusCode, 201);
  assert.equal(savedData.profileImage, "https://profiles.example.com/saved.png");
  assert.equal(savedData.avatarType, "girl");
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

test("rejects an empty name and malformed email", async () => {
  const handler = createCommentHandler({
    create() {
      assert.fail("Database should not be called for invalid input");
    },
  });

  for (const { body, field } of [
    { body: { ...validBody, name: "   " }, field: "name" },
    { body: { ...validBody, email: "not-an-email" }, field: "email" },
    { body: { ...validBody, email: "   " }, field: "email" },
  ]) {
    const res = response();
    await handler(
      { userId: "507f1f77bcf86cd799439011", body },
      res
    );

    assert.equal(res.statusCode, 400);
    assert.ok(res.body.errors[field]);
  }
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

  requireBearerToken(req, res, () => {
    nextCalled = true;
  });

  assert.equal(res.statusCode, 401);
  assert.equal(nextCalled, false);
});

test("returns 401 for a malformed bearer token", () => {
  const req = { headers: { authorization: "Bearer not-a-valid-jwt" } };
  const res = response();
  let nextCalled = false;

  requireBearerToken(req, res, () => {
    authMiddleware(req, res, () => {
      nextCalled = true;
    });
  });

  assert.equal(res.statusCode, 401);
  assert.equal(nextCalled, false);
});

test("rejects a malformed or oversized avatar image", async () => {
  const handler = createCommentHandler({
    create() {
      assert.fail("Database should not be called for invalid avatar data");
    },
  });

  for (const profileImage of [
    "javascript:alert(1)",
    `data:image/png;base64,${"a".repeat(MAX_PROFILE_IMAGE_BYTES)}`,
  ]) {
    const res = response();
    await handler(
      {
        userId: "507f1f77bcf86cd799439011",
        body: { ...validBody, profileImage },
      },
      res
    );

    assert.equal(res.statusCode, 400);
    assert.ok(res.body.errors.profileImage);
  }
});

test("returns all public comments without private fields, newest first", async () => {
  const publicComment = {
    _id: "comment-id",
    name: "Alex Example",
    role: "user",
    comment: "A useful comment.",
    profileImage: "/uploads/avatar.png",
    avatarType: "person",
    createdAt: "2026-12-04T00:00:00.000Z",
  };
  const handler = getPublicCommentsHandler({
    find(filter) {
      assert.deepEqual(filter, {});
      return {
        select(fields) {
          assert.equal(fields.includes("email"), false);
          assert.equal(fields.includes("userId"), false);
          return {
            sort(order) {
              assert.deepEqual(order, { createdAt: -1 });
              return {
                lean: async () => [{ ...publicComment, email: "private@example.com", userId: "private-id" }],
              };
            },
          };
        },
      };
    },
  });
  const res = response();

  await handler({}, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { success: true, comments: [publicComment] });
});

test("returns 500 when comment persistence fails", async () => {
  const handler = createCommentHandler({
    async create() {
      throw new Error("database unavailable");
    },
  }, userModel());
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
