import passport from "passport";
import { Strategy as GoogleStrategy } from "passport-google-oauth20";
import User from "../models/user.model.js";

passport.use(
  new GoogleStrategy(
    {
      clientID: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      callbackURL: process.env.GOOGLE_CALLBACK_URL || "http://localhost:3000/auth/google/callback",
    },

    async (accessToken, refreshToken, profile, done) => {
      try {
      const email = profile.emails[0].value;

        let user = await User.findOne({
          $or: [
            { email },
            { googleId: profile.id }
          ]
        });

        if (user) {
          if (!user.googleId) {
            user.googleId = profile.id;
            user.provider = "google";
            user.isVerified = true;

            user.firstName = profile.name.givenName || user.firstName;
            user.lastName = profile.name.familyName || user.lastName;
            user.img = profile.photos?.[0]?.value || user.img;

            await user.save();
          }

          return done(null, user);
        }

        const newUser = await User.create({
          firstName: profile.name.givenName || "Google",
          lastName: profile.name.familyName || "User",
          email,
          googleId: profile.id,
          provider: "google",
          isVerified: true,
          img: profile.photos?.[0]?.value,
        });

        return done(null, newUser);

      // } catch (error) {
      //   return done(error, null);
      // }
      } catch (error) {
  console.log("GOOGLE ERROR =>", error);
  return done(error, null);
}
    }
  )
);

passport.serializeUser((user, done) => {
  done(null, user.id);
});

passport.deserializeUser(async (id, done) => {
  const user = await User.findById(id);
  done(null, user);
});