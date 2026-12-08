import bcrypt from "bcryptjs";
import mongoose from "mongoose";

export const ROLES = ["user", "admin"];

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    // Never returned by queries unless asked for with .select("+password").
    password: { type: String, required: true, select: false },
    role: { type: String, enum: ROLES, default: "user" },
    // Stored in every login token. Raising it (on a password change) makes all older
    // tokens invalid at once: requireAuth compares the two on every request.
    tokenVersion: { type: Number, default: 0, select: false },
  },
  {
    timestamps: true,
    toJSON: {
      // Responses get `id` instead of `_id`, and never the password.
      transform(_doc, ret) {
        ret.id = ret._id.toString();
        delete ret._id;
        delete ret.__v;
        delete ret.password;
        delete ret.tokenVersion;
        return ret;
      },
    },
  },
);

userSchema.pre("save", async function hashPassword() {
  if (!this.isModified("password")) return;
  this.password = await bcrypt.hash(this.password, 12);
  if (!this.isNew) this.tokenVersion = (this.tokenVersion ?? 0) + 1; // signs out other sessions
});

userSchema.methods.checkPassword = function checkPassword(candidate) {
  return bcrypt.compare(candidate, this.password);
};

export const User = mongoose.model("User", userSchema);
