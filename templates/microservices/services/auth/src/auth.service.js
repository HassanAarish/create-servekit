import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { ApiError, EVENTS } from "@microservices-backend/shared";
import { User } from "./user.model.js";

/** Business logic: no req/res here. */
export function createAuthService({ env, broker, logger }) {
  const signToken = (user) =>
    jwt.sign({ sub: user._id.toString(), role: user.role }, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN });

  // Checked against when the email is unknown, so the response time doesn't reveal which emails exist.
  const dummyHash = bcrypt.hash("timing-equaliser", 12);

  return {
    async signup({ name, email, password }) {
      if (await User.exists({ email })) {
        throw ApiError.conflict("An account with this email already exists.", { code: "EMAIL_TAKEN" });
      }
      const user = await User.create({ name, email, password });

      // Other services react to new users (notes creates a welcome note). The account
      // exists either way, so a broker problem is logged rather than failing the signup.
      // For guaranteed delivery, save events in the same transaction and publish them
      // afterwards (the "transactional outbox" pattern).
      try {
        await broker.publish(
          EVENTS.USER_REGISTERED,
          { userId: user.id, email: user.email, name: user.name },
          { key: user.id }, // a user's events share a key, so a broker that partitions by key keeps them in order
        );
      } catch (err) {
        logger.error({ err, userId: user.id }, "Couldn't publish user.registered");
      }
      return { user, token: signToken(user) };
    },

    async login({ email, password }) {
      const user = await User.findOne({ email }).select("+password");
      const valid = user
        ? await user.checkPassword(password)
        : (await bcrypt.compare(password, await dummyHash), false);
      if (!user || !valid)
        throw ApiError.unauthorized("Email or password is incorrect.", { code: "INVALID_CREDENTIALS" });
      return { user, token: signToken(user) };
    },

    async me(userId) {
      const user = await User.findById(userId);
      if (!user) throw ApiError.unauthorized("This account no longer exists.", { code: "USER_NOT_FOUND" });
      return user;
    },
  };
}
