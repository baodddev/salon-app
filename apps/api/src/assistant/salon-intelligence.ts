export interface StockUsageInput {
  productId: number;
  sku: string;
  name: string;
  unit: string;
  stock: number;
  minStock: number;
  usedLast30Days: number;
}

export interface StockForecastRow {
  productId: number;
  sku: string;
  name: string;
  unit: string;
  stock: number;
  dailyBurn: number;
  daysRemaining: number | null;
  risk: 'CRITICAL' | 'WARNING' | 'OK';
}

export interface StaffAnomalyInput {
  employeeId: number;
  code: string;
  fullName: string;
  totalAppointments: number;
  cancelledCount: number;
  noShowCount: number;
  complaintCount: number;
  warrantyReworkCount: number;
}

export interface StaffAnomalyAlert {
  employeeId: number;
  code: string;
  fullName: string;
  cancelRate: number;
  noShowRate: number;
  complaintCount: number;
  warrantyReworkCount: number;
  reasons: string[];
  severity: 'HIGH' | 'MEDIUM';
}

/** Dự báo số ngày còn lại đến khi hết thuốc/vật tư dựa trên tốc độ tiêu hao 30 ngày gần nhất. */
export function forecastStockDepletion(items: StockUsageInput[], windowDays = 30): StockForecastRow[] {
  const days = Math.max(1, windowDays);
  return items
    .map((item) => {
      const dailyBurn = Math.round((Math.max(0, item.usedLast30Days) / days) * 100) / 100;
      const daysRemaining = dailyBurn > 0 ? Math.floor(Math.max(0, item.stock) / dailyBurn) : null;
      const risk: 'CRITICAL' | 'WARNING' | 'OK' =
        item.stock <= 0 || (daysRemaining !== null && daysRemaining <= 7)
          ? 'CRITICAL'
          : (daysRemaining !== null && daysRemaining <= 14) || item.stock <= item.minStock
            ? 'WARNING'
            : 'OK';
      return {
        productId: item.productId,
        sku: item.sku,
        name: item.name,
        unit: item.unit,
        stock: item.stock,
        dailyBurn,
        daysRemaining,
        risk,
      };
    })
    .sort((a, b) => {
      const rank = { CRITICAL: 0, WARNING: 1, OK: 2 };
      if (rank[a.risk] !== rank[b.risk]) return rank[a.risk] - rank[b.risk];
      return (a.daysRemaining ?? 9999) - (b.daysRemaining ?? 9999);
    });
}

/** Phát hiện bất thường vận hành theo thợ (tỷ lệ hủy, vắng mặt, khiếu nại, bảo hành sửa lại). */
export function detectStaffAnomalies(stats: StaffAnomalyInput[]): StaffAnomalyAlert[] {
  const alerts: StaffAnomalyAlert[] = [];
  const totalApptsAll = stats.reduce((s, x) => s + x.totalAppointments, 0);
  const avgCancel = totalApptsAll > 0
    ? stats.reduce((s, x) => s + x.cancelledCount, 0) / totalApptsAll
    : 0;

  for (const s of stats) {
    const cancelRate = s.totalAppointments > 0 ? s.cancelledCount / s.totalAppointments : 0;
    const noShowRate = s.totalAppointments > 0 ? s.noShowCount / s.totalAppointments : 0;
    const reasons: string[] = [];

    if (s.totalAppointments >= 5 && (cancelRate >= 0.3 || (avgCancel > 0 && cancelRate >= avgCancel * 2 && cancelRate >= 0.2))) {
      reasons.push(`Tỷ lệ hủy cao (${Math.round(cancelRate * 100)}%)`);
    }
    if (s.totalAppointments >= 5 && noShowRate >= 0.2) {
      reasons.push(`Tỷ lệ vắng mặt cao (${Math.round(noShowRate * 100)}%)`);
    }
    if (s.complaintCount >= 2) {
      reasons.push(`${s.complaintCount} khiếu nại trong 30 ngày`);
    }
    if (s.warrantyReworkCount >= 2) {
      reasons.push(`${s.warrantyReworkCount} ca bảo hành sửa lại`);
    }

    if (reasons.length > 0) {
      const severity: 'HIGH' | 'MEDIUM' = s.complaintCount >= 3 || s.warrantyReworkCount >= 3 || cancelRate >= 0.45 ? 'HIGH' : 'MEDIUM';
      alerts.push({
        employeeId: s.employeeId,
        code: s.code,
        fullName: s.fullName,
        cancelRate: Math.round(cancelRate * 1000) / 10,
        noShowRate: Math.round(noShowRate * 1000) / 10,
        complaintCount: s.complaintCount,
        warrantyReworkCount: s.warrantyReworkCount,
        reasons,
        severity,
      });
    }
  }
  return alerts.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'HIGH' ? -1 : 1));
}
