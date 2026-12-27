import mongoose, { Schema, Document, Model } from "mongoose";

export interface IUser extends Document {
  username?: string;
  authCodeHash?: string;
  recoveryKeyHash?: string;
  name: string;
  email?: string;
  avatar?: string;
  googleId?: string;
  onboardingComplete: boolean;
  preparationLevel: "beginner" | "intermediate" | "advanced";
  dailyStudyMinutes: number;
  /** Questions the person aims to solve each day (drives the dashboard's daily ring). */
  dailyQuestionGoal: number;
  activeGroupId?: mongoose.Types.ObjectId;
  theme: "light" | "dark" | "system";
  studyStreak: number;
  lastStudyDate?: Date;
  lastSeenAt?: Date;
  targetCtcLpa?: number;
  targetCompany?: string;
  targetRole?: string;
  isGuest?: boolean;
  /** Email about questions assigned for the day. On unless set to false. */
  emailReminders?: boolean;
  /** Email about group mock interviews. On unless set to false. */
  mockReminders?: boolean;
  /** When the question email goes out: minutes after midnight IST, in steps of 15. */
  reminderMinutes?: number;
  /** Mock interview emails already sent, as "roundId:time", so a rescheduled round is announced again. */
  mockRemindersSent?: string[];
  /** IST day the last reminder went out, so a repeated cron run sends nothing twice. */
  lastReminderOn?: string;
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    username: { type: String, unique: true, sparse: true, lowercase: true, trim: true },
    // Left from the old code sign-in. Declared so select:false keeps stored hashes out of every response.
    authCodeHash: { type: String, select: false },
    recoveryKeyHash: { type: String, select: false },
    name: { type: String, required: true, trim: true },
    email: { type: String, trim: true, lowercase: true, unique: true, sparse: true },
    avatar: { type: String },
    googleId: { type: String, unique: true, sparse: true },
    onboardingComplete: { type: Boolean, default: false },
    preparationLevel: {
      type: String,
      enum: ["beginner", "intermediate", "advanced"],
      default: "intermediate",
    },
    dailyStudyMinutes: { type: Number, default: 120 },
    dailyQuestionGoal: { type: Number, default: 3, min: 1, max: 50 },
    activeGroupId: { type: Schema.Types.ObjectId, ref: "Group" },
    theme: { type: String, enum: ["light", "dark", "system"], default: "system" },
    studyStreak: { type: Number, default: 0 },
    lastStudyDate: { type: Date },
    lastSeenAt: { type: Date },
    targetCtcLpa: { type: Number, min: 0 },
    targetCompany: { type: String, trim: true, maxlength: 120 },
    targetRole: { type: String, trim: true, maxlength: 120 },
    isGuest: { type: Boolean, default: false },
    emailReminders: { type: Boolean },
    mockReminders: { type: Boolean },
    reminderMinutes: { type: Number, min: 0, max: 1425 },
    lastReminderOn: { type: String },
    mockRemindersSent: { type: [String], select: false },
  },
  { timestamps: true }
);

UserSchema.index({ activeGroupId: 1 });

const User: Model<IUser> =
  mongoose.models.User || mongoose.model<IUser>("User", UserSchema);

export default User;
