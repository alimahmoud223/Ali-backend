// scripts/seed-restaurants.js
//
// One-time bootstrap script. Run this ONCE on an empty database before
// you start testing with Bruno. It solves the "chicken-and-egg" problem:
// there's no public API to create an admin account (good — that's
// intentional security), so the very first admins have to be created
// directly through the database.
//
// After this script runs, everything else (login, products, orders,
// changing order status...) is done 100% through the real HTTP API in
// Bruno, exactly as requested — no more direct DB editing needed.
//
// Usage:
//   cd smartbite-backend
//   node scripts/seed-restaurants.js
//
// Safe to re-run: it skips any user/restaurant that already exists
// (matched by email), so you won't get duplicate-key errors.

import "dotenv/config";
import mongoose from "mongoose";
import User from "../src/models/user.model.js";
import Restaurant from "../src/models/restaurant.model.js";

const RESTAURANTS = [
  {
    admin: {
      firstName: "Mostafa",
      lastName: "Owner",
      email: "owner1@smartbite.test",
      password: "Password123!",
      phoneNumbers: ["01000000001"],
    },
    restaurant: {
      name: "Cairo Wraps",
      description: "Fast, fresh wraps and grills.",
      location: "Nasr City, Cairo",
      phone: "01000000001",
      email: "owner1@smartbite.test",
    },
  },
  {
    admin: {
      firstName: "Sara",
      lastName: "Owner",
      email: "owner2@smartbite.test",
      password: "Password123!",
      phoneNumbers: ["01000000002"],
    },
    restaurant: {
      name: "Alex Pizza House",
      description: "Wood-fired pizza and Italian classics.",
      location: "Sidi Gaber, Alexandria",
      phone: "01000000002",
      email: "owner2@smartbite.test",
    },
  },
];

const CUSTOMERS = [
  {
    firstName: "Test",
    lastName: "Customer1",
    email: "customer1@smartbite.test",
    password: "Password123!",
    phoneNumbers: ["01100000001"],
    addresses: ["12 Tahrir St, Nasr City, Cairo"],
  },
  {
    firstName: "Test",
    lastName: "Customer2",
    email: "customer2@smartbite.test",
    password: "Password123!",
    phoneNumbers: ["01100000002"],
    addresses: ["5 Corniche St, Sidi Gaber, Alexandria"],
  },
];

async function run() {
  await mongoose.connect(process.env.MONGO_URI);
  console.log("DB connected\n");

  for (const data of CUSTOMERS) {
    const exists = await User.findOne({ email: data.email });
    if (!exists) {
      await User.create({ ...data, roles: ["user"], isVerified: true });
      console.log(`✔ Created customer: ${data.email} / ${data.password}`);
    } else {
      console.log(`• Customer already exists: ${data.email}`);
    }
  }
  console.log("");

  for (const { admin, restaurant } of RESTAURANTS) {
    let user = await User.findOne({ email: admin.email });

    if (!user) {
      user = await User.create({
        ...admin,
        roles: ["admin"],
        isVerified: true, // skip email verification — this is a seeded test account
      });
      console.log(`✔ Created admin user: ${admin.email} / ${admin.password}`);
    } else {
      console.log(`• Admin user already exists: ${admin.email}`);
    }

    let rest = await Restaurant.findOne({ owner: user._id });

    if (!rest) {
      rest = await Restaurant.create({
        ...restaurant,
        owner: user._id,
        status: "active", // skip the manual super-admin approval step
      });
      console.log(`✔ Created restaurant: ${restaurant.name} (id: ${rest._id})\n`);
    } else {
      console.log(`• Restaurant already exists for ${admin.email}: ${rest.name} (id: ${rest._id})\n`);
    }
  }

  console.log("Done. You can now log in with these accounts from Bruno:");
  RESTAURANTS.forEach(({ admin }) =>
    console.log(`  - [admin]    ${admin.email} / ${admin.password}`)
  );
  CUSTOMERS.forEach((c) =>
    console.log(`  - [customer] ${c.email} / ${c.password}`)
  );

  await mongoose.disconnect();
  process.exit(0);
}

run().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
