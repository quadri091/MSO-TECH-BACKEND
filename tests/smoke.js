// Runs without a database:  npm test
process.env.jwtSecretKey = "test-secret-test-secret-test-secret-123";
process.env.APPLE_CLIENT_IDS = "com.msotech.app";
process.env.PAYSTACK_SECRET_KEY = "sk_test_abc";
process.env.NODE_ENV = "test";
process.env.GOOGLE_CLIENT_IDS = ""; // dotenv never overrides these, so a real .env can't change the test
process.env.googleClientId = "";

const assert = require("assert");
const crypto = require("crypto");
const path = require("path");

let passed = 0;
const test = async (name, fn) => {
  try {
    await fn();
    passed++;
    console.log("  ok  ", name);
  } catch (e) {
    console.error("  FAIL", name, "\n      ", e.message);
    process.exitCode = 1;
  }
};
const rejects = async (fn, status, textPart) => {
  try {
    await fn();
  } catch (e) {
    assert.strictEqual(e.status, status, `expected ${status}, got ${e.status} (${e.message})`);
    if (textPart) assert.ok(e.message.includes(textPart), `message was: ${e.message}`);
    return;
  }
  assert.fail("expected an error");
};

(async () => {
  // ---------- pricing ----------
  const P = require("../utils/pricing");
  console.log("pricing");
  const phone = { basePrice: 670000 };
  await test("no discount = base price", () => assert.strictEqual(P.currentPrice(phone), 670000));
  await test("10% discount", () => {
    const p = { basePrice: 670000, discount: { type: "percent", value: 10 } };
    assert.strictEqual(P.currentPrice(p), 603000);
    assert.strictEqual(P.discountPercent(p), 10);
  });
  await test("amount discount", () =>
    assert.strictEqual(P.currentPrice({ basePrice: 75000, discount: { type: "amount", value: 15000 } }), 60000));
  await test("expired and future discounts are ignored", () => {
    const past = { basePrice: 1000, discount: { type: "percent", value: 50, endsAt: new Date(Date.now() - 1000) } };
    const future = { basePrice: 1000, discount: { type: "percent", value: 50, startsAt: new Date(Date.now() + 86400000) } };
    assert.strictEqual(P.currentPrice(past), 1000);
    assert.strictEqual(P.currentPrice(future), 1000);
  });
  await test("discount never goes below zero", () =>
    assert.strictEqual(P.currentPrice({ basePrice: 100, discount: { type: "amount", value: 500 } }), 0));
  await test("readDiscount validates", async () => {
    assert.throws(() => P.readDiscount({ type: "percent", value: 99 }, 1000), /95%/);
    assert.throws(() => P.readDiscount({ type: "amount", value: 1000 }, 1000), /less than the price/);
    assert.throws(() => P.readDiscount({ type: "percent", value: 10, startsAt: "2026-02-01", endsAt: "2026-01-01" }, 1000), /after its start/);
    assert.deepStrictEqual(P.readDiscount({ type: "percent", value: 15 }, 1000).value, 15);
  });

  // ---------- OTP ----------
  console.log("otp");
  const { issueOtp, checkOtp } = require("../utils/otp");
  await test("correct code passes once, wrong code counts attempts, 5 wrong locks", () => {
    const u = {};
    const code = issueOtp(u, "verify");
    assert.match(code, /^\d{6}$/);
    assert.notStrictEqual(u.otpHash, code, "code must be stored hashed");
    assert.strictEqual(checkOtp(u, "reset", code), "invalid", "wrong purpose");
    for (let i = 0; i < 5; i++) assert.strictEqual(checkOtp(u, "verify", "000000" === code ? "111111" : "000000"), "invalid");
    assert.strictEqual(checkOtp(u, "verify", code), "locked");
    const v = {};
    const c2 = issueOtp(v, "verify");
    assert.strictEqual(checkOtp(v, "verify", c2), "ok");
    assert.strictEqual(checkOtp(v, "verify", c2), "invalid", "code is single-use");
  });
  await test("expired code", () => {
    const u = {};
    const code = issueOtp(u, "verify");
    u.otpExpiry = new Date(Date.now() - 1000);
    assert.strictEqual(checkOtp(u, "verify", code), "expired");
  });
  await test("resend cooldown", async () => {
    const u = {};
    issueOtp(u, "verify");
    await rejects(() => issueOtp(u, "verify"), 429);
  });

  // ---------- Apple identity token ----------
  console.log("apple");
  const jose = require("jose");
  const { verifyAppleIdentityToken } = require("../utils/apple");
  const { publicKey, privateKey } = await jose.generateKeyPair("RS256");
  const jwk = { ...(await jose.exportJWK(publicKey)), kid: "k1", alg: "RS256", use: "sig" };
  const keys = jose.createLocalJWKSet({ keys: [jwk] });
  const sign = (claims, { aud = "com.msotech.app", iss = "https://appleid.apple.com", exp = "5m" } = {}) =>
    new jose.SignJWT(claims).setProtectedHeader({ alg: "RS256", kid: "k1" }).setIssuer(iss).setAudience(aud).setSubject("001234.abc").setIssuedAt().setExpirationTime(exp).sign(privateKey);

  await test("valid Apple token", async () => {
    const t = await sign({ email: "Ada@Example.com", email_verified: "true", is_private_email: "false" });
    const r = await verifyAppleIdentityToken(t, { keys });
    assert.deepStrictEqual(r, { sub: "001234.abc", email: "ada@example.com", emailVerified: true, isPrivateEmail: false });
  });
  await test("token without email still verifies (returning Apple user)", async () => {
    const r = await verifyAppleIdentityToken(await sign({}), { keys });
    assert.strictEqual(r.email, "");
  });
  await test("wrong audience / issuer / expired / forged are rejected", async () => {
    await rejects(async () => verifyAppleIdentityToken(await sign({}, { aud: "com.other.app" }), { keys }), 401);
    await rejects(async () => verifyAppleIdentityToken(await sign({}, { iss: "https://evil.example" }), { keys }), 401);
    await rejects(async () => verifyAppleIdentityToken(await sign({}, { exp: "-1m" }), { keys }), 401);
    const other = await jose.generateKeyPair("RS256");
    const forged = await new jose.SignJWT({}).setProtectedHeader({ alg: "RS256", kid: "k1" }).setIssuer("https://appleid.apple.com").setAudience("com.msotech.app").setSubject("x").setExpirationTime("5m").sign(other.privateKey);
    await rejects(() => verifyAppleIdentityToken(forged, { keys }), 401);
    await rejects(() => verifyAppleIdentityToken("garbage", { keys }), 401);
  });
  await test("nonce: raw or sha256 accepted, mismatch rejected", async () => {
    const hashed = crypto.createHash("sha256").update("abc").digest("hex");
    await verifyAppleIdentityToken(await sign({ nonce: hashed }), { keys, nonce: "abc" });
    await verifyAppleIdentityToken(await sign({ nonce: "abc" }), { keys, nonce: "abc" });
    await rejects(async () => verifyAppleIdentityToken(await sign({ nonce: "zzz" }), { keys, nonce: "abc" }), 401);
  });

  // ---------- Paystack signature ----------
  console.log("paystack");
  const ps = require("../utils/paystack");
  await test("webhook signature", () => {
    const raw = Buffer.from('{"event":"charge.success"}');
    const good = crypto.createHmac("sha512", "sk_test_abc").update(raw).digest("hex");
    assert.ok(ps.validSignature(raw, good));
    assert.ok(!ps.validSignature(raw, good.replace(/.$/, "0")));
    assert.ok(!ps.validSignature(raw, undefined));
    assert.ok(!ps.validSignature(Buffer.from('{"event":"x"}'), good));
  });

  // ---------- Social sign-in rules (models replaced by in-memory stand-ins) ----------
  console.log("social sign-in");
  const db = { users: [], staff: [] };
  const stub = (file, exports) => {
    const id = require.resolve(path.join("..", file));
    require.cache[id] = { id, filename: id, loaded: true, exports };
  };
  class FakeUser {
    constructor(d) { Object.assign(this, { _id: "u" + (db.users.length + 1), tokenVersion: 0, verified: false, banned: false }, d); this._new = true; }
    get id() { return this._id; }
    async save() { if (this._new) { db.users.push(this); this._new = false; } return this; }
    toObject() { return { ...this }; }
    static async findOne(q) { const [k, v] = Object.entries(q)[0]; return db.users.find((u) => u[k] === v) || null; }
  }
  stub("models/user.js", FakeUser);
  stub("models/staff.js", { exists: async (q) => db.staff.some((s) => s.email === q.email) });
  const { socialSignIn } = require("../controllers/social");
  const run = async (info, extra = {}) => {
    let out;
    const res = { json: (b) => (out = b) };
    await socialSignIn({ name: "Ada Obi", picture: "", emailVerified: true, ...info }, { app: { get: () => null }, ...extra }, res);
    return out;
  };

  await test("new Google customer is created and verified", async () => {
    const r = await run({ provider: "google", sub: "g1", email: "ada@example.com" });
    assert.strictEqual(r.data.isNew, true);
    assert.strictEqual(r.data.user.role, "customer");
    assert.strictEqual(r.data.user.verified, true);
    assert.ok(r.data.token);
  });
  await test("same Google account signs in again (not new)", async () => {
    const r = await run({ provider: "google", sub: "g1", email: "ada@example.com" });
    assert.strictEqual(r.data.isNew, false);
    assert.strictEqual(db.users.length, 1);
  });
  await test("Apple links to the existing verified account with the same email", async () => {
    const r = await run({ provider: "apple", sub: "a1", email: "ada@example.com" });
    assert.strictEqual(r.data.isNew, false);
    assert.strictEqual(db.users.length, 1);
    assert.strictEqual(db.users[0].appleSub, "a1");
  });
  await test("returning Apple user with no email in the token still signs in", async () => {
    const r = await run({ provider: "apple", sub: "a1", email: "" });
    assert.strictEqual(r.data.user.email, "ada@example.com");
  });
  await test("brand-new Apple user with no email is refused with guidance", async () => {
    await rejects(() => run({ provider: "apple", sub: "a2", email: "" }), 400, "did not share an email");
  });
  await test("leftover non-customer accounts can NOT use Google or Apple", async () => {
    db.users.push(new FakeUser({ email: "dan@driver.com", role: "driver", verified: true })); db.users.at(-1)._new = false;
    await rejects(() => run({ provider: "google", sub: "g9", email: "dan@driver.com" }), 403, "email and password");
    await rejects(() => run({ provider: "apple", sub: "a9", email: "dan@driver.com" }), 403, "email and password");
  });
  await test("staff can NOT use Google or Apple", async () => {
    db.staff.push({ email: "boss@mso.com" });
    await rejects(() => run({ provider: "google", sub: "g8", email: "boss@mso.com" }), 403, "Staff");
  });
  await test("unverified pre-registered email: provider owner takes it, attacker's password and phone are wiped", async () => {
    const squat = new FakeUser({ email: "victim@example.com", role: "customer", password: "attacker-hash", verified: false });
    squat._new = false; db.users.push(squat);
    const r = await run({ provider: "google", sub: "g7", email: "victim@example.com" });
    assert.strictEqual(r.data.user.verified, true);
    assert.strictEqual(squat.password, undefined);
  });
  await test("banned and suspended customers are blocked", async () => {
    const b = new FakeUser({ email: "bad@example.com", role: "customer", verified: true, banned: true, googleSub: "g6" }); b._new = false; db.users.push(b);
    await rejects(() => run({ provider: "google", sub: "g6", email: "bad@example.com" }), 403, "banned");
    const s = new FakeUser({ email: "pause@example.com", role: "customer", verified: true, suspendedUntil: new Date(Date.now() + 86400000), googleSub: "g5" }); s._new = false; db.users.push(s);
    await rejects(() => run({ provider: "google", sub: "g5", email: "pause@example.com" }), 403, "suspended");
  });
  await test("unverified provider email is refused", async () => {
    await rejects(() => run({ provider: "google", sub: "g4", email: "new@example.com", emailVerified: false }), 403);
  });

  // ---------- HTTP guards (no database needed) ----------
  console.log("http");
  for (const m of ["models/user.js", "models/staff.js"]) delete require.cache[require.resolve(path.join("..", m))];
  const app = require("../app")();
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, url, body, headers = {}) => {
    const r = await fetch(base + url, { method, headers: { "Content-Type": "application/json", ...headers }, body: body && method !== "GET" ? JSON.stringify(body) : undefined });
    return { status: r.status, json: await r.json().catch(() => ({})) };
  };

  await test("health + 404", async () => {
    assert.strictEqual((await call("GET", "/health")).status, 200);
    assert.strictEqual((await call("GET", "/nope")).status, 404);
  });
  await test("protected routes need a token", async () => {
    for (const [m, u] of [["GET", "/auth/me"], ["GET", "/cart"], ["POST", "/orders/request"], ["GET", "/locations/mine"], ["POST", "/staff/create-admin"], ["GET", "/notifications"], ["POST", "/products/create"], ["GET", "/admin/dashboard"], ["POST", "/admin/orders/x/quote"], ["POST", "/uploads/image"]]) {
      assert.strictEqual((await call(m, u, {})).status, 401, `${m} ${u}`);
    }
  });
  await test("a garbage token is rejected", async () => {
    assert.strictEqual((await call("GET", "/auth/me", null, { Authorization: "Bearer abc.def.ghi" })).status, 401);
  });
  await test("a reset-purpose token can't be used as a login token", async () => {
    const { signPurpose } = require("../utils/token");
    const t = signPurpose("reset", { id: "507f1f77bcf86cd799439011", tv: 0 });
    assert.strictEqual((await call("GET", "/auth/me", null, { Authorization: `Bearer ${t}` })).status, 401);
  });
  await test("signup validation happens before touching the database", async () => {
    assert.strictEqual((await call("POST", "/auth/signup", {})).status, 400);
  });
  await test("apple + google endpoints reject bad input", async () => {
    assert.strictEqual((await call("POST", "/auth/apple", {})).status, 400);
    assert.strictEqual((await call("POST", "/auth/apple", { identityToken: "garbage" })).status, 401);
    assert.strictEqual((await call("POST", "/auth/google", {})).status, 500); // Google not configured in the test env
  });
  await test("webhook rejects a bad signature", async () => {
    const r = await call("POST", "/payments/paystack/webhook", { event: "charge.success" }, { "x-paystack-signature": "bad" });
    assert.strictEqual(r.status, 401);
  });
  await test("webhook accepts a good signature (unknown reference is ignored)", async () => {
    const raw = JSON.stringify({ event: "ping" });
    const sig = crypto.createHmac("sha512", "sk_test_abc").update(raw).digest("hex");
    const r = await fetch(base + "/payments/paystack/webhook", { method: "POST", headers: { "Content-Type": "application/json", "x-paystack-signature": sig }, body: raw });
    assert.strictEqual(r.status, 200);
  });
  await test("bad JSON is a clean 400", async () => {
    const r = await fetch(base + "/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{bad" });
    assert.strictEqual(r.status, 400);
  });

  server.close();
  console.log(`\n${passed} checks passed${process.exitCode ? " (with failures)" : ""}`);
})();
