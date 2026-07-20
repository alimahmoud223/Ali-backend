import "dotenv/config";
import mongoose from "mongoose";

const localizedFallback = { en: "", ar: "" };

function isLocalizedObject(value) {
  return value && typeof value === "object" && !Array.isArray(value);
}

function normalizeLocalized(value) {
  if (typeof value === "string") {
    return { en: value, ar: "" };
  }

  if (isLocalizedObject(value)) {
    return {
      en: value.en ?? "",
      ar: value.ar ?? "",
    };
  }

  if (value == null) {
    return value;
  }

  return { ...localizedFallback, en: String(value) };
}

function normalizeLocalizedArray(values) {
  if (!Array.isArray(values)) {
    return values;
  }

  return values.map((value) => normalizeLocalized(value));
}

function normalizeNestedArray(values, fields) {
  if (!Array.isArray(values)) {
    return values;
  }

  return values.map((item) => {
    if (!item || typeof item !== "object") {
      return item;
    }

    const nextItem = { ...item };
    for (const field of fields) {
      if (field in nextItem) {
        nextItem[field] = normalizeLocalized(nextItem[field]);
      }
    }

    return nextItem;
  });
}

function hasChanged(before, after) {
  return JSON.stringify(before) !== JSON.stringify(after);
}

async function migrateCollection(collectionName, transform) {
  const collection = mongoose.connection.collection(collectionName);
  const operations = [];

  for await (const document of collection.find({})) {
    const update = transform(document);

    if (Object.keys(update).length === 0) {
      continue;
    }

    operations.push({
      updateOne: {
        filter: { _id: document._id },
        update: { $set: update },
      },
    });
  }

  if (operations.length === 0) {
    console.log(`${collectionName}: no changes needed`);
    return;
  }

  const result = await collection.bulkWrite(operations, { ordered: false });
  console.log(`${collectionName}: updated ${result.modifiedCount} documents`);
}

function localizedFieldUpdates(document, fields) {
  return fields.reduce((updates, field) => {
    if (!(field in document)) {
      return updates;
    }

    const nextValue = normalizeLocalized(document[field]);
    if (hasChanged(document[field], nextValue)) {
      updates[field] = nextValue;
    }

    return updates;
  }, {});
}

async function run() {
  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is required");
  }

  await mongoose.connect(process.env.MONGO_URI);

  await migrateCollection("restaurants", (document) =>
    localizedFieldUpdates(document, ["name", "description", "location"])
  );

  await migrateCollection("products", (document) => {
    const updates = localizedFieldUpdates(document, [
      "name",
      "description",
      "category",
      "allergens",
    ]);

    const ingredients = normalizeLocalizedArray(document.ingredients);
    if (hasChanged(document.ingredients, ingredients)) {
      updates.ingredients = ingredients;
    }

    const sizes = normalizeNestedArray(document.sizes, ["size"]);
    if (hasChanged(document.sizes, sizes)) {
      updates.sizes = sizes;
    }

    const addons = normalizeNestedArray(document.addons, ["name"]);
    if (hasChanged(document.addons, addons)) {
      updates.addons = addons;
    }

    return updates;
  });

  await migrateCollection("orders", (document) => {
    const items = normalizeNestedArray(document.items, ["name"]);
    return hasChanged(document.items, items) ? { items } : {};
  });

  await mongoose.disconnect();
}

run().catch(async (error) => {
  console.error("Migration failed:", error);
  await mongoose.disconnect();
  process.exit(1);
});

