const assert = require("node:assert/strict");
const test = require("node:test");
const SignupModel = require("../src/model/SignupModel");
const { signupUserdata } = require("../src/service/SignupServices");

test("signup does not log the request body or password", async () => {
  const originalFindOne = SignupModel.findOne;
  const originalCreate = SignupModel.create;
  const originalConsoleLog = console.log;
  const logs = [];

  SignupModel.findOne = async () => null;
  SignupModel.create = async (data) => ({
    _id: "test-user-id",
    ...data,
    role: "user",
    phone: data.phone,
  });
  console.log = (...args) => logs.push(args);

  try {
    const result = await signupUserdata({
      name: "Test User",
      email: "test@example.com",
      password: "do-not-log-this-password",
    });

    assert.equal(result.success, true);
    assert.deepEqual(logs, []);
  } finally {
    SignupModel.findOne = originalFindOne;
    SignupModel.create = originalCreate;
    console.log = originalConsoleLog;
  }
});
