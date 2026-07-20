import mongoose from "mongoose";
import bcrypt from "bcrypt";

const passwordRegex =
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;

const phoneRegex = /^01[0125][0-9]{8}$/;

const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const userSchema = new mongoose.Schema(
  {
    firstName: {
      type: String,
      required: [true, "First name is required"],
      trim: true,
      minlength: [2, "First name must be at least 2 characters"],
    },

    lastName: {
      type: String,
      required: [true, "Last name is required"],
      trim: true,
      minlength: [2, "Last name must be at least 2 characters"],
    },

    email: {
      type: String,
      required: [true, "Email is required"],
      unique: true,
      lowercase: true,
      trim: true,
      validate: {
        validator: (value) => emailRegex.test(value),
        message: "Invalid email format",
      },
    },

    img: {
      type: String,
      default: process.env.DEFAULT_IMAGE_URL,
    },

    password: {
      type: String,
      required: function () {
        return !this.googleId;
      },
      validate: {
        validator(value) {
          if (this.googleId && !value) return true;
          return passwordRegex.test(value);
        },
        message:
          "Password must contain uppercase, lowercase, number and special character",
      },
      select: false,
    },

    addresses: {
      type: [String],
      default: [],
    },

    phoneNumbers: {
      type: [String],
      default: [],
      validate: {
        validator: (numbers) =>
          numbers.every((phone) => phoneRegex.test(phone)),
        message: "Invalid phone number",
      },
    },

    roles: {
      type: [String],
      enum: ["user", "admin", "super-admin", "seller"],
      default: ["user"],
    },

    status: {
      type: String,
      enum: ["active", "suspended", "banned"],
      default: "active",
    },

    googleId: {
      type: String,
      unique: true,
      sparse: true,
    },

    provider: {
      type: String,
      enum: ["local", "google"],
      default: "local",
    },

    isVerified: {
      type: Boolean,
      default: false,
    },

    verificationCode: String,
    verificationCodeExpires: Date,
    passwordResetCode: String,
    passwordResetExpires: Date,

    preferences: {
      dietary: {
        type: [String],
        default: [],
      },
      aiAssistant: {
        tone: {
          type: String,
          default: "balanced",
          trim: true,
        },
        goals: {
          type: [String],
          default: [],
        },
        avoidIngredients: {
          type: [String],
          default: [],
        },
      },
    },
  },
  { timestamps: true },
);

// hash password
userSchema.pre("save", async function () {
  if (!this.isModified("password")) return;

  this.password = await bcrypt.hash(this.password, 10);
});

// compare password
userSchema.methods.comparePassword = async function (password) {
  if (!this.password) return false;
  return bcrypt.compare(password, this.password);
};
userSchema.methods.toJSON = function () {
  const user = this.toObject();

  delete user.password;
  delete user.__v;
  delete user.verificationCode;
  delete user.verificationCodeExpires;
  delete user.googleId;
  delete user.passwordResetCode;
  delete user.passwordResetExpires;

  return user;
};

export default mongoose.model("User", userSchema);