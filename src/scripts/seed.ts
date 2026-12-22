// KrishiHaat seed data - repeatable and NON-DESTRUCTIVE.
//
// Usage (run inside api/):
//   npm run seed -- --help
//   npm run seed                                    # dry run, reads only
//   npm run seed -- --apply                         # insert missing crops + open batches
//   npm run seed -- --apply --include-demo-statuses # also add dispatched/delivered fixtures
//   npm run seed -- --apply --refresh-past-harvest-dates
//   npm run seed -- --operator-email=farm@example.com
//
// Safety model:
// - Dry run is the default. Every write needs --apply.
// - Inserts only ($setOnInsert). Crops upsert on their unique name, batches on
//   (operatorEmail, title). Re-running never duplicates and never overwrites
//   an existing document.
// - There is no delete anywhere in this script.
// - --refresh-past-harvest-dates is the ONLY update of existing rows. It only
//   touches status "open" batches whose harvest date already passed, is
//   previewed in dry mode, and needs --apply plus explicit approval.
// - Orders and payment records are NOT seeded: a VALID payment may only exist
//   after Stripe verification (docs/07-database-design/database-schema.md §9,
//   invariant 7). Use Stripe test-mode checkout through the app for those.
// - Demo accounts: this script never writes BetterAuth users/accounts (no
//   password hashing here). Register buyer/operator accounts through the web
//   app, let an admin verify the operator, then run this script. It picks the
//   first verified operator, or the email passed with --operator-email.
//
// Production execution strategy (do NOT run without approval):
// 1. Deploy/run this code where the production MONGODB_URI is configured.
// 2. Run the dry run first and review the planned crops/batches and the list
//    of past-dated open batches.
// 3. Take a MongoDB Atlas snapshot/backup.
// 4. Approve and run with --apply (inserts only).
// 5. Approve the harvest-date repair separately, after reviewing its preview,
//    and only then run --apply --refresh-past-harvest-dates.
// 6. Verify through the public API/UI. Rollback is a snapshot restore, or an
//    approved cleanup of the "Seed demo:" documents this run created.

import mongoose from "mongoose";
import Batch from "../modules/batch/batch.model.js";
import Crop, { type CropCategory } from "../modules/crop/crop.model.js";
import User from "../modules/user/user.model.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const daysFromNow = (days: number) => new Date(Date.now() + days * DAY_MS);

type Args = {
  apply: boolean;
  includeDemoStatuses: boolean;
  refreshPastHarvestDates: boolean;
  operatorEmail?: string;
  help: boolean;
};

const USAGE = `KrishiHaat seed script (non-destructive, dry run by default)

Options:
  --apply                         Write the missing data (default: dry run)
  --include-demo-statuses         Also seed dispatched/delivered batch fixtures
  --refresh-past-harvest-dates    Repair open batches whose harvest date passed
                                  (needs --apply; updates existing rows)
  --operator-email=<email>        Use this operator account instead of the
                                  first verified one
  --help, -h                      Show this text

No orders or payment records are created. No document is ever deleted or
overwritten; --refresh-past-harvest-dates is the only update and is opt-in.`;

const parseArgs = (argv: string[]): Args => {
  const args: Args = {
    apply: false,
    includeDemoStatuses: false,
    refreshPastHarvestDates: false,
    help: false,
  };

  for (const arg of argv) {
    if (arg === "--apply") args.apply = true;
    else if (arg === "--include-demo-statuses") args.includeDemoStatuses = true;
    else if (arg === "--refresh-past-harvest-dates") args.refreshPastHarvestDates = true;
    else if (arg === "--help" || arg === "-h") args.help = true;
    else if (arg.startsWith("--operator-email=")) {
      args.operatorEmail = arg.slice("--operator-email=".length).trim();
    } else {
      throw new Error(`Unknown argument: ${arg}. Use --help to see the options.`);
    }
  }

  return args;
};

const args = (() => {
  try {
    return parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
})();

// --help must work without any credentials: env and database are loaded
// only after this block.
if (args.help) {
  console.log(USAGE);
  process.exit(0);
}

type CropFixture = {
  name: string;
  category: CropCategory;
  season: string;
  image: string;
  description: string;
};

// Public image URLs taken from the live /api/crops response (Wikimedia hosts).
const CROP_FIXTURES: CropFixture[] = [
  {
    name: "Himsagar Mango",
    category: "Fruit",
    season: "May to July",
    image: "https://upload.wikimedia.org/wikipedia/commons/a/a2/Mango_Himsagar_Asit_ftg.jpg",
    description: "Sweet, fibreless mango from the Barind region.",
  },
  {
    name: "Bombai Lychee",
    category: "Fruit",
    season: "May to June",
    image: "https://upload.wikimedia.org/wikipedia/commons/4/46/Litchi_chinensis_fruits.JPG",
    description: "Juicy early-summer lychee.",
  },
  {
    name: "Chinigura Rice",
    category: "Rice & Grain",
    season: "Nov to Jan",
    image:
      "https://upload.wikimedia.org/wikipedia/commons/a/ae/Kalijira_-_%E0%A6%95%E0%A6%BE%E0%A6%B2%E0%A6%BF%E0%A6%9C%E0%A6%BF%E0%A6%B0%E0%A6%BE_-_Paddy_-_DSC00615.jpg",
    description: "Aromatic small-grain rice.",
  },
  {
    name: "Sundarbans Honey",
    category: "Honey & Dairy",
    season: "Nov to Apr",
    image: "https://upload.wikimedia.org/wikipedia/commons/c/cc/Runny_hunny.jpg",
    description: "Wild mangrove honey from the Sundarbans.",
  },
  {
    name: "Padma Hilsa",
    category: "Fish",
    season: "Aug to Oct",
    image: "https://upload.wikimedia.org/wikipedia/commons/d/d3/BHilsa123.jpg",
    description: "Silver hilsa from the Padma river.",
  },
  {
    name: "Bogura Potato",
    category: "Vegetable",
    season: "Dec to Feb",
    image: "https://upload.wikimedia.org/wikipedia/commons/a/ab/Patates.jpg",
    description: "Firm winter potato, graded and packed in jute sacks.",
  },
  {
    name: "Cumilla Chili",
    category: "Spice",
    season: "Dec to Mar",
    image:
      "https://upload.wikimedia.org/wikipedia/commons/5/50/Madame_Jeanette_and_other_chillies.jpg",
    description: "Sun-dried red chili.",
  },
  {
    name: "Kushtia Brinjal",
    category: "Vegetable",
    season: "Oct to Feb",
    image:
      "https://upload.wikimedia.org/wikipedia/commons/7/76/Solanum_melongena_24_08_2012_%281%29.JPG",
    description: "Glossy purple brinjal.",
  },
];

type BatchFixture = {
  title: string;
  cropName: string;
  district: string;
  harvestInDays: number;
  totalKg: number;
  pricePerKg: number;
  minOrderKg: number;
  deliveryCharge: number;
  status: "open" | "dispatched" | "delivered";
};

// Every title starts with "Seed demo:" so an approved cleanup can find them.
// Open fixtures always get a future harvest date. The dispatched/delivered
// ones are display fixtures (their harvest already happened); they have no
// orders, so they are opt-in with --include-demo-statuses.
const BATCH_FIXTURES: BatchFixture[] = [
  {
    title: "Seed demo: Himsagar Mango, early harvest",
    cropName: "Himsagar Mango",
    district: "Rajshahi",
    harvestInDays: 14,
    totalKg: 800,
    pricePerKg: 155,
    minOrderKg: 5,
    deliveryCharge: 120,
    status: "open",
  },
  {
    title: "Seed demo: Himsagar Mango, premium lot",
    cropName: "Himsagar Mango",
    district: "Rajshahi",
    harvestInDays: 30,
    totalKg: 300,
    pricePerKg: 180,
    minOrderKg: 5,
    deliveryCharge: 120,
    status: "open",
  },
  {
    title: "Seed demo: Sundarbans Honey, spring jar",
    cropName: "Sundarbans Honey",
    district: "Khulna",
    harvestInDays: 21,
    totalKg: 120,
    pricePerKg: 700,
    minOrderKg: 1,
    deliveryCharge: 150,
    status: "open",
  },
  {
    title: "Seed demo: Sundarbans Honey, mangrove jar",
    cropName: "Sundarbans Honey",
    district: "Khulna",
    harvestInDays: 40,
    totalKg: 90,
    pricePerKg: 750,
    minOrderKg: 1,
    deliveryCharge: 150,
    status: "open",
  },
  {
    title: "Seed demo: Chinigura Rice, new crop",
    cropName: "Chinigura Rice",
    district: "Naogaon",
    harvestInDays: 45,
    totalKg: 1200,
    pricePerKg: 95,
    minOrderKg: 10,
    deliveryCharge: 200,
    status: "open",
  },
  {
    title: "Seed demo: Bogura Potato, bulk",
    cropName: "Bogura Potato",
    district: "Bogura",
    harvestInDays: 60,
    totalKg: 2500,
    pricePerKg: 30,
    minOrderKg: 20,
    deliveryCharge: 200,
    status: "open",
  },
  {
    title: "Seed demo: Bombai Lychee, first pick",
    cropName: "Bombai Lychee",
    district: "Rajshahi",
    harvestInDays: 25,
    totalKg: 400,
    pricePerKg: 260,
    minOrderKg: 5,
    deliveryCharge: 130,
    status: "open",
  },
  {
    title: "Seed demo: Kushtia Brinjal, market grade",
    cropName: "Kushtia Brinjal",
    district: "Kushtia",
    harvestInDays: 18,
    totalKg: 600,
    pricePerKg: 55,
    minOrderKg: 5,
    deliveryCharge: 100,
    status: "open",
  },
  {
    title: "Seed demo: Padma Hilsa, ice-packed",
    cropName: "Padma Hilsa",
    district: "Barishal",
    harvestInDays: -10,
    totalKg: 200,
    pricePerKg: 900,
    minOrderKg: 2,
    deliveryCharge: 250,
    status: "dispatched",
  },
  {
    title: "Seed demo: Cumilla Chili, dry grade",
    cropName: "Cumilla Chili",
    district: "Cumilla",
    harvestInDays: -30,
    totalKg: 150,
    pricePerKg: 400,
    minOrderKg: 2,
    deliveryCharge: 120,
    status: "delivered",
  },
];

const findOperator = async () => {
  if (args.operatorEmail) {
    const user = await User.findOne({ email: args.operatorEmail });
    if (!user || user.role !== "operator") {
      throw new Error(`No operator account found for ${args.operatorEmail}`);
    }
    if (!user.isVerified) {
      console.warn(
        "WARNING: this operator is not verified. The API would block its writes, but the seed would still attach batches to it."
      );
    }
    return user;
  }

  const user = await User.findOne({ role: "operator", isVerified: true }).sort({ createdAt: 1 });
  if (!user) {
    throw new Error(
      "No verified operator account found. Register an operator in the web app and verify it from the admin dashboard first, or pass --operator-email=<email>."
    );
  }
  return user;
};

const main = async () => {
  // Env + DB are loaded only after --help, so the usage text needs no secrets.
  const { connectDB } = await import("../config/db.js");

  await connectDB();

  try {
    console.log(args.apply ? "Mode: APPLY (writes allowed)" : "Mode: DRY RUN (no writes)");

    const operator = await findOperator();
    console.log(`Operator: ${operator.email} (${operator.farmName ?? "no farm name"})`);

    // ---- Crops (upsert on the unique name) ----
    const cropIds = new Map<string, mongoose.Types.ObjectId>();
    let cropsExisting = 0;
    let cropsNew = 0;

    for (const fixture of CROP_FIXTURES) {
      const existing = await Crop.findOne({ name: fixture.name }).select("_id");
      if (existing) {
        cropIds.set(fixture.name, existing._id);
        cropsExisting += 1;
        console.log(`crop  keep          ${fixture.name}`);
        continue;
      }

      if (!args.apply) {
        cropsNew += 1;
        console.log(`crop  would create  ${fixture.name}`);
        continue;
      }

      await Crop.updateOne({ name: fixture.name }, { $setOnInsert: fixture }, { upsert: true });
      const created = await Crop.findOne({ name: fixture.name }).select("_id");
      if (created) cropIds.set(fixture.name, created._id);
      cropsNew += 1;
      console.log(`crop  created       ${fixture.name}`);
    }

    // ---- Batches (upsert on operatorEmail + title) ----
    let batchesExisting = 0;
    let batchesNew = 0;
    let batchesSkipped = 0;

    for (const fixture of BATCH_FIXTURES) {
      if (fixture.status !== "open" && !args.includeDemoStatuses) {
        batchesSkipped += 1;
        console.log(`batch skip          ${fixture.title} (demo status, use --include-demo-statuses)`);
        continue;
      }

      const filter = { operatorEmail: operator.email, title: fixture.title };
      const existing = await Batch.findOne(filter).select("_id");
      if (existing) {
        batchesExisting += 1;
        console.log(`batch keep          ${fixture.title}`);
        continue;
      }

      if (!args.apply) {
        batchesNew += 1;
        console.log(
          `batch would create  ${fixture.title} [${fixture.status}] harvest +${fixture.harvestInDays}d`
        );
        continue;
      }

      const cropId = cropIds.get(fixture.cropName);
      const crop = cropId ? await Crop.findById(cropId) : null;
      if (!crop) {
        throw new Error(`Crop ${fixture.cropName} is missing - cannot seed "${fixture.title}"`);
      }

      await Batch.updateOne(
        filter,
        {
          $setOnInsert: {
            cropId: crop._id,
            cropName: crop.name,
            category: crop.category,
            title: fixture.title,
            description: `Seeded demo harvest for ${crop.name}. Created by the seed script; safe to remove in an approved cleanup.`,
            image: crop.image ?? "",
            district: fixture.district,
            harvestDate: daysFromNow(fixture.harvestInDays),
            totalKg: fixture.totalKg,
            availableKg: fixture.totalKg,
            pricePerKg: fixture.pricePerKg,
            minOrderKg: fixture.minOrderKg,
            deliveryCharge: fixture.deliveryCharge,
            status: fixture.status,
            operatorName: operator.name ?? "",
            operatorEmail: operator.email,
            farmName: operator.farmName ?? "",
          },
        },
        { upsert: true }
      );

      batchesNew += 1;
      console.log(`batch created       ${fixture.title} [${fixture.status}]`);
    }

    // ---- Optional repair of open batches with a past harvest date ----
    let repaired = 0;

    if (args.refreshPastHarvestDates) {
      const stale = await Batch.find({ status: "open", harvestDate: { $lt: new Date() } })
        .select("_id title district harvestDate")
        .sort({ harvestDate: 1 });

      console.log(`\nOpen batches with a past harvest date: ${stale.length}`);
      for (const batch of stale.slice(0, 100)) {
        console.log(
          `  - ${batch.title ?? "(untitled)"} | ${batch.district ?? "-"} | ${
            batch.harvestDate?.toISOString().slice(0, 10) ?? "-"
          }`
        );
      }
      if (stale.length > 100) console.log(`  ... and ${stale.length - 100} more`);

      if (stale.length > 0 && args.apply) {
        const nextHarvest = daysFromNow(30);
        const result = await Batch.updateMany(
          { _id: { $in: stale.map((batch) => batch._id) }, status: "open" },
          { $set: { harvestDate: nextHarvest } }
        );
        repaired = result.modifiedCount;
        console.log(
          `Updated ${repaired} open batches to harvest ${nextHarvest.toISOString().slice(0, 10)}.`
        );
      } else if (stale.length > 0) {
        console.log(
          "Dry run: nothing updated. Re-run with --apply --refresh-past-harvest-dates after approval."
        );
      }
    }

    console.log(`
Summary (${args.apply ? "applied" : "dry run"}):
  crops:               ${cropsExisting} existing, ${cropsNew} ${args.apply ? "created" : "planned"}
  batches:             ${batchesExisting} existing, ${batchesNew} ${args.apply ? "created" : "planned"}, ${batchesSkipped} skipped
  harvest-date repair: ${
    args.refreshPastHarvestDates
      ? `${repaired} updated${args.apply ? "" : " (not applied)"}`
      : "not requested"
  }
`);
  } finally {
    await mongoose.disconnect();
  }
};

main().catch((error) => {
  console.error("Seed failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
