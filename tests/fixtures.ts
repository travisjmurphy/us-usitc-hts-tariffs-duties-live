// Recorded-shape fixtures mirroring the official USITC HTS REST API (hts.usitc.gov/reststop).

export const MOCK_SEARCH_COFFEE = JSON.stringify([
  {
    htsno: "0901",
    indent: "0",
    description: "Coffee, whether or not roasted or decaffeinated; coffee husks and skins; coffee substitutes containing coffee in any proportion:",
    general: null,
    special: null,
    other: null,
    footnotes: [],
    units: null,
  },
  {
    htsno: "0901.11.00",
    indent: "2",
    description: "Not decaffeinated",
    general: "Free",
    special: "",
    other: "Free",
    footnotes: [],
    units: null,
  },
  {
    htsno: "2101",
    indent: "0",
    description: "Extracts, essences and concentrates, of coffee, tea or maté:",
    general: null,
    special: null,
    other: null,
    footnotes: [],
    units: null,
  },
  {
    htsno: "8516.71.00",
    indent: "2",
    description: "Coffee or tea makers",
    general: "3.7%",
    special: "Free (A*,AU,BH,CL,CO,D,E,IL,JO,KR,MA,OM,P,PA,PE,S,SG)",
    other: "40%",
    footnotes: [],
    units: ["No."],
  },
  {
    htsno: "9902.16.58",
    indent: "0",
    description: "Electrothermic automatic drip coffee makers of a kind used for domestic purposes",
    general: "Free",
    special: "No change",
    other: "No change",
    footnotes: [],
    units: [],
  },
]);

export const MOCK_EXPORT_0901 = JSON.stringify([
  {
    htsno: "0901",
    indent: "0",
    description: "Coffee, whether or not roasted or decaffeinated; coffee husks and skins; coffee substitutes containing coffee in any proportion:",
    superior: null,
    units: [],
    general: "",
    special: "",
    other: "",
    footnotes: [],
  },
  { htsno: "", indent: "1", description: "Coffee, not roasted:", superior: "true", units: [], general: "", special: "", other: "", footnotes: null },
  {
    htsno: "0901.11.00",
    indent: "2",
    description: "Not decaffeinated",
    superior: null,
    units: [],
    general: "Free",
    special: "",
    other: "Free",
    footnotes: [],
  },
  { htsno: "", indent: "3", description: "Arabica:", superior: "true", units: [], general: "", special: "", other: "", footnotes: null },
  {
    htsno: "0901.11.00.15",
    indent: "4",
    description: "Certified organic",
    superior: null,
    units: ["kg"],
    general: "",
    special: "",
    other: "",
    footnotes: [],
  },
  {
    htsno: "0901.12.00",
    indent: "2",
    description: "Decaffeinated",
    superior: null,
    units: ["kg"],
    general: "Free",
    special: "",
    other: "Free",
    footnotes: [],
  },
]);

export const MOCK_EXPORT_2204 = JSON.stringify([
  { htsno: "2204", indent: "0", description: "Wine of fresh grapes, including fortified wines:", units: [], general: "", special: "", other: "", footnotes: [] },
  {
    htsno: "2204.10.00",
    indent: "1",
    description: "Sparkling wine",
    units: [],
    general: "19.8¢/liter",
    special: "Free (A,AU,BH,CL,CO,D,E,IL,KR,MA,OM,P,PA,PE,S,SG)8.8¢/liter(JO)",
    other: "$1.59/liter",
    footnotes: [
      {
        columns: ["general", "special", "other"],
        value: "Imports under this subheading may be subject to Federal Excise Tax (26 U.S.C. 5041). ",
        type: "endnote",
      },
    ],
  },
  {
    htsno: "2204.21.50",
    indent: "2",
    description: "Other",
    units: ["liters"],
    general: "6.3¢/liter",
    special: "Free (A,AU,BH,CL,CO,D,E,IL,KR,MA,OM,P,PA,PE,S,SG)2.8¢/liter(JO)",
    other: "33¢/liter",
    footnotes: [],
  },
]);

export const MOCK_EXPORT_6402 = JSON.stringify([
  { htsno: "6402", indent: "0", description: "Other footwear with outer soles and uppers of rubber or plastics:", units: [], general: "", special: "", other: "" },
  {
    htsno: "6402.19.50",
    indent: "2",
    description: "Other",
    units: ["prs."],
    general: "76¢/pr. + 32%",
    special: "Free (AU,BH, CL,CO,D,E,IL, JO,KR,MA, OM,P,PA,PE, R,S,SG)",
    other: "35%",
  },
]);

export const MOCK_RELEASES = JSON.stringify([
  {
    id: { timestamp: 1796320740, date: 1796320740000 },
    name: "2026HTSRev24",
    description: "2026 HTS Revision 24",
    date: "12/03/2026",
    time: "12:59:00",
    title: "Revision 24 (2026)",
    creator: "Staff Member",
    status: "current",
    target: "12/07/2026",
    releaseStartDate: "12/07/2026",
    releaseEndDate: null,
    mergedRevisions: [],
  },
  {
    id: { timestamp: 1794238035, date: 1794238035000 },
    name: "2026HTSRev23",
    description: "2026 HTS Revision 23",
    date: "11/09/2026",
    time: "10:27:15",
    title: "Revision 23 (2026)",
    creator: "Staff Member",
    status: "archive",
    target: "11/10/2026",
    releaseStartDate: "11/10/2026",
    releaseEndDate: "12/07/2026",
    mergedRevisions: [],
  },
  {
    id: { timestamp: 1793041562, date: 1793041562000 },
    name: "2026HTSRev22",
    description: "2026 HTS Revision 22",
    date: "10/26/2026",
    time: "03:06:02",
    title: "Revision 22 (2026)",
    creator: "Staff Member",
    status: "archive",
    target: "10/30/2026",
    releaseStartDate: "10/30/2026",
    releaseEndDate: "11/10/2026",
    mergedRevisions: [],
  },
]);

export function makeMockFetch(overrides: Partial<Record<"search" | "export" | "releases", () => Response>> = {}): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.includes("/reststop/releaseList")) {
      return overrides.releases ? overrides.releases() : new Response(MOCK_RELEASES, { status: 200 });
    }
    if (url.includes("/reststop/search")) {
      return overrides.search ? overrides.search() : new Response(MOCK_SEARCH_COFFEE, { status: 200 });
    }
    if (url.includes("/reststop/exportList")) {
      if (overrides.export) return overrides.export();
      if (url.includes("from=2204")) return new Response(MOCK_EXPORT_2204, { status: 200 });
      if (url.includes("from=6402")) return new Response(MOCK_EXPORT_6402, { status: 200 });
      return new Response(MOCK_EXPORT_0901, { status: 200 });
    }
    return new Response("Not Found", { status: 404 });
  }) as typeof fetch;
}
