// Imported first by every test (through helpers.js), before the app reads its settings.
process.env.NODE_ENV = "test";
// @feature auth
process.env.JWT_SECRET ??= "test-secret-that-is-at-least-32-characters-long";
process.env.JWT_EXPIRES_IN ??= "1h";
// @end
process.env.MONGO_URI ??= "mongodb://placeholder/replaced-by-the-in-memory-server";
