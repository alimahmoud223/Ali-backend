// scripts/seed-demo-data.js
//
// One-shot demo-data bootstrap. Populates a single restaurant with
// everything needed to see a "real" looking dashboard:
//   1. One owner (admin) + their restaurant
//   2. 15 customer users
//   3. A handful of menu products across categories
//   4. Paid, delivered orders (mix of customers/products)
//   5. Reviews on some of those orders (ratings 1-5)
//
// Safe to re-run: skips anything that already exists (matched by email /
// restaurant owner / order+customer combo), so no duplicate-key errors.
//
// Usage:
//   cd smartbite-api
//   node scripts/seed-demo-data.js

import "dotenv/config";
import mongoose from "mongoose";
import User from "../src/models/user.model.js";
import Restaurant from "../src/models/restaurant.model.js";
import Product from "../src/models/product.model.js";
import Order from "../src/models/order.model.js";
import Review from "../src/models/review.model.js";
import { ORDER_STATUS } from "../src/utils/orderStatus.js";

const OWNER = {
  firstName: "Hossam",
  lastName: "Owner",
  email: "owner-demo@smartbite.test",
  password: "Password123!",
  phoneNumbers: ["01000000099"],
};

const RESTAURANT = {
  name: { en: "Demo Bites", ar: "ديمو بايتس" },
  image: "https://images.unsplash.com/photo-1517248135467-4c7edcad34c4",
  description: {
    en: "Demo restaurant seeded for dashboard testing.",
    ar: "مطعم تجريبي لاختبار الداشبورد.",
  },
  location: { en: "Nasr City, Cairo", ar: "مدينة نصر، القاهرة" },
  phone: "01000000099",
  email: "owner-demo@smartbite.test",
};

const PRODUCTS = [
  { name: "Beef Burger", ar: "برجر لحم", category: "Burgers", price: 120 },
  { name: "Chicken Burger", ar: "برجر فراخ", category: "Burgers", price: 100 },
  {
    name: "Margherita Pizza",
    ar: "بيتزا مارجريتا",
    category: "Pizza",
    price: 150,
  },
  { name: "Chicken Wrap", ar: "راب فراخ", category: "Wraps", price: 90 },
  { name: "French Fries", ar: "بطاطس", category: "Sides", price: 40 },
  { name: "Soft Drink", ar: "مشروب غازي", category: "Drinks", price: 20 },
  {
    name: "Chocolate Cake",
    ar: "كيك شوكولاتة",
    category: "Desserts",
    price: 60,
  },
];

const REVIEW_COMMENTS = [
  { rating: 5, comment: "Amazing food, fast delivery!" },
  { rating: 4, comment: "Really good, will order again." },
  { rating: 3, comment: "It was okay, nothing special." },
  { rating: 2, comment: "Order arrived cold." },
  { rating: 5, comment: "Best burger in town." },
  { rating: 4, comment: "Great taste, portion could be bigger." },
  { rating: 1, comment: "Wrong item delivered." },
  { rating: 5, comment: "Perfect as always." },
];

async function run() {
  await mongoose.connect(process.env.MONGO_URI);
  console.log("DB connected\n");

  /* 1) Owner + Restaurant ------------------------------------------------ */
  let owner = await User.findOne({ email: OWNER.email });
  if (!owner) {
    owner = await User.create({ ...OWNER, roles: ["admin"], isVerified: true });
    console.log(`✔ Created owner: ${OWNER.email} / ${OWNER.password}`);
  } else {
    console.log(`• Owner already exists: ${OWNER.email}`);
  }

  let restaurant = await Restaurant.findOne({ owner: owner._id });
  if (!restaurant) {
    restaurant = await Restaurant.create({
      ...RESTAURANT,
      owner: owner._id,
      status: "active",
    });
    console.log(
      `✔ Created restaurant: ${RESTAURANT.name.en} (id: ${restaurant._id})\n`,
    );
  } else {
    console.log(`• Restaurant already exists: ${restaurant._id}\n`);
  }

  /* 2) 15 customers -------------------------------------------------------- */
  const customers = [];
  for (let i = 1; i <= 15; i++) {
    const email = `customer${i}@smartbite.test`;
    let user = await User.findOne({ email });
    if (!user) {
      user = await User.create({
        firstName: "Customer",
        lastName: `No${String(i).padStart(2, "0")}`,
        email,
        password: "Password123!",
        phoneNumbers: [`0110000${String(i).padStart(4, "0")}`],
        addresses: [`${i} Test St, Nasr City, Cairo`],
        roles: ["user"],
        isVerified: true,
      });
      console.log(`✔ Created customer: ${email}`);
    }
    customers.push(user);
  }
  console.log(`${customers.length} customers ready\n`);

  /* 3) Products ------------------------------------------------------------ */
  const products = [];
  for (const p of PRODUCTS) {
    let product = await Product.findOne({
      restaurant: restaurant._id,
      "name.en": p.name,
    });
    if (!product) {
      product = await Product.create({
        restaurant: restaurant._id,
        name: { en: p.name, ar: p.ar },
        description: {
          en: `${p.name} - demo item`,
          ar: `${p.ar} - صنف تجريبي`,
        },
        category: { en: p.category, ar: p.category },
        price: p.price,
        basePrice: p.price,
        stock: 100,
        isAvailable: true,
      });
      console.log(`✔ Created product: ${p.name} (${p.category})`);
    }
    products.push(product);
  }
  console.log(`${products.length} products ready\n`);

  /* 4) Orders (paid + delivered) -------------------------------------------- */
  const orders = [];
  for (let i = 0; i < customers.length; i++) {
    const customer = customers[i];

    const already = await Order.findOne({
      user: customer._id,
      restaurant: restaurant._id,
    });
    if (already) {
      orders.push(already);
      continue;
    }

    // 2-3 random items per order
    const itemCount = 2 + (i % 2);
    const chosen = [];
    for (let j = 0; j < itemCount; j++) {
      chosen.push(products[(i + j) % products.length]);
    }

    const items = chosen.map((p) => ({
      product: p._id,
      name: p.name,
      quantity: 1 + (i % 2),
      price: p.price,
    }));

    const subtotal = items.reduce((sum, it) => sum + it.price * it.quantity, 0);
    const deliveryFee = 20;
    const tax = Math.round(subtotal * 0.14);
    const totalAmount = subtotal + deliveryFee + tax;

    const order = await Order.create({
      user: customer._id,
      restaurant: restaurant._id,
      customerName: `${customer.firstName} ${customer.lastName}`,
      customerPhone: customer.phoneNumbers[0],
      address: customer.addresses[0],
      items,
      subtotal,
      deliveryFee,
      tax,
      totalAmount,
      status: "paid",
      orderStatus: ORDER_STATUS.DELIVERED,
      paidAt: new Date(),
      inventoryStatus: "deducted",
    });

    orders.push(order);
    console.log(
      `✔ Created paid+delivered order #${order.orderNumber} for ${customer.email}`,
    );
  }
  console.log(`${orders.length} orders ready\n`);

  /* 5) Reviews (on a subset of orders) --------------------------------------- */
  let reviewCount = 0;
  for (let i = 0; i < orders.length; i++) {
    // Skip a few orders so not every order has a review (more realistic)
    if (i % 3 === 2) continue;

    const order = orders[i];
    const already = await Review.findOne({ order: order._id });
    if (already) continue;

    const rc = REVIEW_COMMENTS[i % REVIEW_COMMENTS.length];

    await Review.create({
      restaurant: restaurant._id,
      customer: order.user,
      order: order._id,
      rating: rc.rating,
      comment: rc.comment,
      wouldOrderAgain: rc.rating >= 4,
    });
    reviewCount++;
  }
  console.log(`✔ Created ${reviewCount} reviews\n`);

  await Restaurant.recalculateRating(restaurant._id);
  console.log("✔ Recalculated restaurant rating\n");

  console.log("Done. Log in to the dashboard with:");
  console.log(`  - [owner] ${OWNER.email} / ${OWNER.password}`);

  await mongoose.disconnect();
  process.exit(0);
}

run().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
