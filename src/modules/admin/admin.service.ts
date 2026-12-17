import { countAllBatches } from "../batch/batch.service.js";
import { getOrdersPerMonth } from "../order/order.service.js";
import { getTotalValidRevenue } from "../payment/payment.service.js";
import { getUserCounts } from "../user/user.service.js";

// Every number the admin overview needs, in one response.
export const getAdminStats = async () => {
  // These four queries are independent -> run them together.
  const [userCounts, totalBatches, totalRevenue, ordersPerMonth] = await Promise.all([
    getUserCounts(),
    countAllBatches(),
    getTotalValidRevenue(),
    getOrdersPerMonth(),
  ]);

  return {
    ...userCounts,
    totalBatches,
    totalRevenue,
    // Chart data for the admin dashboard.
    chart: { ordersPerMonth },
  };
};
