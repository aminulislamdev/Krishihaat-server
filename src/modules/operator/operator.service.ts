import { getOperatorBatchStats } from "../batch/batch.service.js";
import { getOperatorRevenue } from "../payment/payment.service.js";

// Numbers for the operator dashboard cards:
// batch stats come from the batch module, revenue from the payment module.
// This module only combines them - it never queries another collection.
export const getOperatorStats = async (operatorEmail: string) => {
  const [batchStats, totalRevenue] = await Promise.all([
    getOperatorBatchStats(operatorEmail),
    getOperatorRevenue(operatorEmail),
  ]);

  return { ...batchStats, totalRevenue };
};
