// One-time inventory ledger migration - DRY RUN by default.
//
// The old model deducted kg at payment time (stockDeductedOrderIds). The new
// model reserves at order time (reservedOrderIds) and consumes at payment
// (consumedOrderIds). For orders that were already paid, the kg is already
// gone, so this script only backfills the ledgers - it NEVER changes any
// availableKg and can therefore never deduct twice.
//
// Usage (inside api/):
//   npm run migrate:inventory            # report only
//   npm run migrate:inventory -- --apply # write the ledger backfill
//
// Run only after a database backup and explicit approval. It never deletes.

import mongoose from "mongoose";
import Batch from "../modules/batch/batch.model.js";
import Order from "../modules/order/order.model.js";

const USAGE = `Inventory ledger migration (dry run by default)

  --apply   Write the backfilled ledgers (never changes availableKg)
  --help    Show this text

For every paid order it:
  - keeps orders already in consumedOrderIds,
  - copies legacy stockDeductedOrderIds into reservedOrderIds + consumedOrderIds,
  - reports paid orders with no ledger entry for manual review (no guessing).
Pending orders are only reported; their reservation is handled by the
payment flow. Nothing is ever deleted and availableKg is never modified.`;

const args = process.argv.slice(2);
if (args.includes("--help") || args.includes("-h")) {
  console.log(USAGE);
  process.exit(0);
}
const apply = args.includes("--apply");
const unknown = args.filter((arg) => arg !== "--apply");
if (unknown.length > 0) {
  console.error(`Unknown argument: ${unknown[0]}. Use --help.`);
  process.exit(1);
}

const main = async () => {
  const { connectDB } = await import("../config/db.js");
  await connectDB();

  try {
    console.log(apply ? "Mode: APPLY" : "Mode: DRY RUN (no writes)");

    const paidOrders = await Order.find({ paymentStatus: "paid" }).select(
      "_id batchId quantityKg inventoryStatus"
    );

    let alreadyConsumed = 0;
    let legacyBackfilled = 0;
    let needsReview = 0;
    let orphanBatch = 0;

    for (const order of paidOrders) {
      const batch = await Batch.findById(order.batchId).select(
        "+reservedOrderIds +consumedOrderIds +stockDeductedOrderIds"
      );

      if (!batch) {
        orphanBatch += 1;
        continue;
      }

      const id = order._id;
      const isConsumed = (batch.consumedOrderIds ?? []).some((value) => value.equals(id));
      const isLegacy = (batch.stockDeductedOrderIds ?? []).some((value) => value.equals(id));

      if (isConsumed) {
        alreadyConsumed += 1;
        continue;
      }

      if (isLegacy) {
        legacyBackfilled += 1;
        console.log(`legacy paid order ${id} -> backfill ledgers (no kg change)`);

        if (apply) {
          await Batch.updateOne(
            { _id: batch._id },
            { $addToSet: { reservedOrderIds: id, consumedOrderIds: id } }
          );
          await Order.updateOne({ _id: id }, { $set: { inventoryStatus: "consumed" } });
        }
        continue;
      }

      // Paid but no ledger entry: never guess (a wrong guess would deduct or
      // release twice). A human must check it.
      needsReview += 1;
      console.log(`REVIEW: paid order ${id} has no ledger entry in batch ${batch._id}`);
    }

    const pending = await Order.find({ status: "pending" }).select(
      "_id quantityKg inventoryStatus"
    );
    const pendingReserved = pending.filter((order) => order.inventoryStatus === "reserved");
    const pendingUnreserved = pending.filter((order) => order.inventoryStatus !== "reserved");

    console.log(`
Summary (${apply ? "applied" : "dry run"}):
  paid orders:              ${paidOrders.length}
  already consumed:         ${alreadyConsumed}
  legacy to backfill:       ${legacyBackfilled}
  needs manual review:      ${needsReview}
  orphan batch reference:   ${orphanBatch}
  pending reservations:     ${pendingReserved.length}
  pending without reserve:  ${pendingUnreserved.length} (payment flow reserves them if needed)
`);

    if (legacyBackfilled > 0 && !apply) {
      console.log("Dry run: nothing written. Re-run with --apply after a backup and approval.");
    }
  } finally {
    await mongoose.disconnect();
  }
};

main().catch((error) => {
  console.error("Migration failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
