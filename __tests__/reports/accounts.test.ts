jest.mock("@/lib/prisma", () => ({
  prismadb: { crm_Accounts: { findMany: jest.fn() } },
}));

import { prismadb } from "@/lib/prisma";
import { getReportScope } from "@/lib/authz/scopes/report-scope";
import { getNewAccounts, getAccountsByIndustry, getTopAccountsByRevenue, getAccountsBySize } from "@/actions/reports/accounts";
import type { ReportFilters } from "@/actions/reports/types";

const baseFilters: ReportFilters = { dateFrom: new Date("2025-01-01"), dateTo: new Date("2025-12-31") };

describe("accounts report actions", () => {
  beforeEach(() => jest.clearAllMocks());

  describe("getNewAccounts", () => {
    it("groups accounts by creation month", async () => {
      (prismadb.crm_Accounts.findMany as jest.Mock).mockResolvedValue([
        { createdAt: new Date("2025-01-10") },
        { createdAt: new Date("2025-01-20") },
        { createdAt: new Date("2025-02-15") },
      ]);
      const result = await getNewAccounts(baseFilters);
      expect(result).toEqual([{ name: "2025-01", Number: 2 }, { name: "2025-02", Number: 1 }]);
    });
  });

  describe("getAccountsByIndustry", () => {
    it("groups accounts by industry type name", async () => {
      (prismadb.crm_Accounts.findMany as jest.Mock).mockResolvedValue([
        { industry_type: { name: "Technology" } },
        { industry_type: { name: "Technology" } },
        { industry_type: { name: "Healthcare" } },
        { industry_type: null },
      ]);
      const result = await getAccountsByIndustry(baseFilters);
      expect(result).toEqual([
        { name: "Technology", Number: 2 },
        { name: "Healthcare", Number: 1 },
        { name: "Unknown", Number: 1 },
      ]);
    });
  });

  describe("getTopAccountsByRevenue", () => {
    it("returns top accounts sorted by annual revenue", async () => {
      (prismadb.crm_Accounts.findMany as jest.Mock).mockResolvedValue([
        { name: "Big Corp", annual_revenue: "1000000" },
        { name: "Small LLC", annual_revenue: "50000" },
      ]);
      const result = await getTopAccountsByRevenue(baseFilters);
      expect(result).toEqual({
        rows: [
          { name: "Big Corp", Number: 1000000 },
          { name: "Small LLC", Number: 50000 },
        ],
        unclear: 0,
      });
    });
  });

  describe("scope application", () => {
    it("applies user scope to accounts query", async () => {
      (prismadb.crm_Accounts.findMany as jest.Mock).mockResolvedValue([]);
      const scope = getReportScope({ id: "u5", role: "user" });
      await getNewAccounts(baseFilters, scope);
      const arg = (prismadb.crm_Accounts.findMany as jest.Mock).mock.calls.at(-1)![0];
      expect(arg.where.OR).toEqual(
        expect.arrayContaining([
          { assigned_to: "u5" },
          { createdBy: "u5" },
          { watchers: { some: { user_id: "u5" } } },
        ]),
      );
    });
  });

  describe("getAccountsBySize", () => {
    it("groups accounts by employee count ranges", async () => {
      (prismadb.crm_Accounts.findMany as jest.Mock).mockResolvedValue([
        { employees: "5" },
        { employees: "50" },
        { employees: "500" },
        { employees: null },
      ]);
      const result = await getAccountsBySize(baseFilters);
      expect(result).toContainEqual(expect.objectContaining({ name: "1-10" }));
      expect(result).toContainEqual(expect.objectContaining({ name: "11-50" }));
    });

    const sizes = (texts: (string | null)[]) => {
      (prismadb.crm_Accounts.findMany as jest.Mock).mockResolvedValue(texts.map((employees) => ({ employees })));
      return getAccountsBySize(baseFilters);
    };

    it.each([
      // thousands separators
      ["1,000", "500+"], ["1.200", "500+"], ["1 000", "500+"], ["1\u00a0000", "500+"], ["1'000", "500+"], ["1,250,000", "500+"],
      // a range, or "and more": above its first number
      ["1-10", "1-10"], ["11-50", "11-50"], ["51-200", "51-200"], ["51 – 200", "51-200"], ["201-500", "201-500"],
      ["50-200", "51-200"], ["500-1,000", "500+"], ["1,000-5,000", "500+"], ["500+", "500+"], ["10,001+ employees", "500+"],
      // text after the number, a part-time share
      ["150 employees", "51-200"], ["1,200 people", "500+"], ["12.5", "11-50"], ["12,5", "11-50"], ["10.5", "1-10"],
      // no head count, or not a clear one
      ["0", "Unknown"], ["-5", "Unknown"], ["", "Unknown"], ["  ", "Unknown"], ["n/a", "Unknown"], ["~250", "Unknown"],
      ["approx. 40", "Unknown"], ["under 500", "Unknown"], ["10k", "Unknown"], ["10 thousand", "Unknown"], ["2M", "Unknown"],
      ["2.1 million", "Unknown"], ["1,25,000", "Unknown"],
    ])("counts %j in %s", async (text, range) => {
      expect(await sizes([text])).toEqual([{ name: range, Number: 1 }]);
    });

    it("puts every account in one range, with the same edges", async () => {
      const texts = ["1", "10", "11", "50", "51", "200", "201", "500", "501", "1,000", "20000", "0", "-1", "-5", "10k", "", null];
      const result = await sizes(texts);
      expect(result).toEqual([
        { name: "1-10", Number: 2 },
        { name: "11-50", Number: 2 },
        { name: "51-200", Number: 2 },
        { name: "201-500", Number: 2 },
        { name: "500+", Number: 3 },
        { name: "Unknown", Number: 6 },
      ]);
      expect(result.reduce((sum, r) => sum + r.Number, 0)).toBe(texts.length);
    });

    it("stays fast on a long run of spaces", async () => {
      const start = performance.now();
      expect(await sizes(["1" + " ".repeat(50_000) + "x"])).toEqual([{ name: "1-10", Number: 1 }]);
      expect(performance.now() - start).toBeLessThan(500);
    });
  });
});
