/**
 * Mock Airline Cargo Tracking API
 *
 * จำลอง response เหมือน IATA e-AWB / Thai Airways Cargo API จริงๆ
 * รัน: node server.js  →  http://localhost:4000
 *
 * Endpoints:
 *   GET  /track/:awbNumber          ─ ดูสถานะ AWB
 *   POST /awb/register              ─ ลงทะเบียน AWB ใหม่ (Forwarder A เรียกตอนบรรจุสินค้า)
 *   POST /admin/advance/:awbNumber  ─ เลื่อนสถานะ (ใช้ demo เท่านั้น)
 *   GET  /admin/all                 ─ ดู AWB ทั้งหมด
 */

const express = require("express");
const cors    = require("cors");
const app     = express();
app.use(cors());
app.use(express.json());

// ── IATA Cargo Status Codes ────────────────────────────────────────────────────
// มาตรฐานที่สายการบินทั่วโลกใช้จริง
const IATA_STATUSES = [
  {
    code: "BKD",
    description: "Booked",
    descTh: "รับจองเที่ยวบินแล้ว",
    phase: 0,
  },
  {
    code: "RCS",
    description: "Received from Shipper",
    descTh: "รับสินค้าจากผู้ส่งแล้ว",
    phase: 1,
  },
  {
    code: "MAN",
    description: "Manifested",
    descTh: "บรรจุในรายการสินค้าเที่ยวบินแล้ว",
    phase: 2,
  },
  {
    code: "DEP",
    description: "Departed",
    descTh: "เครื่องออกจากต้นทางแล้ว",
    phase: 3,
  },
  {
    code: "ARR",
    description: "Arrived",
    descTh: "เครื่องลงจอดที่ปลายทางแล้ว",
    phase: 4,
  },
  {
    code: "RCF",
    description: "Received from Flight",
    descTh: "ขนสินค้าออกจากเครื่องแล้ว ─ พร้อมรับของ",
    phase: 5,
  },
  {
    code: "DLV",
    description: "Delivered",
    descTh: "ส่งมอบสินค้าให้ผู้รับแล้ว",
    phase: 6,
  },
];

// ── In-memory AWB database ─────────────────────────────────────────────────────
// key = awbNumber, value = AWBRecord
const awbDatabase = new Map();

function createAWBRecord(data) {
  return {
    awbNumber:      data.awbNumber,
    flightNumber:   data.flightNumber   || "TG401",
    origin:         data.origin         || "BKK",
    destination:    data.destination    || "SIN",
    shipper:        data.shipper        || "Freight Forwarder A Co., Ltd.",
    consignee:      data.consignee      || "Freight Forwarder B Pte. Ltd.",
    commodity:      data.commodity      || "General Cargo",
    weightKg:       data.weightKg       || 100,
    pieces:         data.pieces         || 1,
    registeredAt:   new Date().toISOString(),
    currentPhase:   0, // starts at BKD
    events:         [buildEvent("BKD", data.origin || "BKK")],
    // Auto-advance schedule: simulate real flight timeline
    scheduledDep:   data.scheduledDep   || addMinutes(new Date(), 2),
    scheduledArr:   data.scheduledArr   || addMinutes(new Date(), 4),
    scheduledRCF:   data.scheduledRCF   || addMinutes(new Date(), 6),
  };
}

function buildEvent(statusCode, location) {
  const s = IATA_STATUSES.find((x) => x.code === statusCode);
  return {
    statusCode,
    description:    s?.description || statusCode,
    descriptionTh:  s?.descTh      || statusCode,
    location,
    timestamp:      new Date().toISOString(),
    source:         "AIRLINE_SYSTEM",
  };
}

function addMinutes(date, minutes) {
  return new Date(date.getTime() + minutes * 60_000);
}

// ── Auto-advance engine ────────────────────────────────────────────────────────
// จำลอง timeline เหมือนเที่ยวบินจริง — เลื่อน status อัตโนมัติตามเวลา
setInterval(() => {
  const now = new Date();
  for (const [, rec] of awbDatabase) {
    let advanced = false;

    if (rec.currentPhase < 1) {
      rec.currentPhase = 1;
      rec.events.push(buildEvent("RCS", rec.origin));
      advanced = true;
    }
    if (rec.currentPhase < 2) {
      rec.currentPhase = 2;
      rec.events.push(buildEvent("MAN", rec.origin));
      advanced = true;
    }
    if (rec.currentPhase < 3 && now >= new Date(rec.scheduledDep)) {
      rec.currentPhase = 3;
      rec.events.push(buildEvent("DEP", rec.origin));
      advanced = true;
    }
    if (rec.currentPhase < 4 && now >= new Date(rec.scheduledArr)) {
      rec.currentPhase = 4;
      rec.events.push(buildEvent("ARR", rec.destination));
      advanced = true;
    }
    if (rec.currentPhase < 5 && now >= new Date(rec.scheduledRCF)) {
      rec.currentPhase = 5;
      rec.events.push(buildEvent("RCF", rec.destination));
      advanced = true;
    }

    if (advanced) {
      const latest = IATA_STATUSES[rec.currentPhase];
      console.log(`[AUTO] ${rec.awbNumber} → ${latest.code} (${latest.descTh})`);
    }
  }
}, 15_000); // check every 15 seconds

// ── Routes ─────────────────────────────────────────────────────────────────────

/**
 * GET /track/:awbNumber
 * Response format เหมือน IATA Cargo XML REST standard
 */
app.get("/track/:awbNumber", (req, res) => {
  const rec = awbDatabase.get(req.params.awbNumber);

  if (!rec) {
    return res.status(404).json({
      success: false,
      error: "AWB_NOT_FOUND",
      message: `AWB ${req.params.awbNumber} not found in system`,
    });
  }

  const currentStatus = IATA_STATUSES[rec.currentPhase];

  res.json({
    success: true,
    data: {
      awbNumber:      rec.awbNumber,
      flightNumber:   rec.flightNumber,
      origin:         rec.origin,
      destination:    rec.destination,
      shipper:        rec.shipper,
      consignee:      rec.consignee,
      commodity:      rec.commodity,
      weightKg:       rec.weightKg,
      pieces:         rec.pieces,
      currentStatus: {
        code:          currentStatus.code,
        description:   currentStatus.description,
        descriptionTh: currentStatus.descTh,
        phase:         rec.currentPhase,
        totalPhases:   IATA_STATUSES.length,
        isReleased:    currentStatus.code === "RCF" || currentStatus.code === "DLV",
      },
      events:    rec.events.slice().reverse(), // newest first
      timestamps: {
        registered:   rec.registeredAt,
        scheduledDep: rec.scheduledDep,
        scheduledArr: rec.scheduledArr,
        scheduledRCF: rec.scheduledRCF,
      },
    },
  });
});

/**
 * POST /awb/register
 * Forwarder A เรียกตอนรับสินค้าเพื่อลงทะเบียน AWB ในระบบสายการบิน
 */
app.post("/awb/register", (req, res) => {
  const { awbNumber } = req.body;
  if (!awbNumber) {
    return res.status(400).json({ success: false, error: "awbNumber required" });
  }
  if (awbDatabase.has(awbNumber)) {
    return res.status(409).json({ success: false, error: "AWB_ALREADY_EXISTS" });
  }

  const rec = createAWBRecord(req.body);
  awbDatabase.set(awbNumber, rec);

  console.log(`[REGISTER] ${awbNumber} — ${rec.flightNumber} ${rec.origin}→${rec.destination}`);
  console.log(`  RCF จะเกิดขึ้นใน: ${new Date(rec.scheduledRCF).toLocaleTimeString("th-TH")}`);

  res.status(201).json({
    success: true,
    message: "AWB registered successfully",
    data: {
      awbNumber:    rec.awbNumber,
      flightNumber: rec.flightNumber,
      currentStatus: IATA_STATUSES[0].code,
      scheduledRCF: rec.scheduledRCF,
    },
  });
});

/**
 * POST /admin/advance/:awbNumber
 * บังคับเลื่อน status — ใช้สำหรับ demo / testing เท่านั้น
 */
app.post("/admin/advance/:awbNumber", (req, res) => {
  const rec = awbDatabase.get(req.params.awbNumber);
  if (!rec) return res.status(404).json({ success: false, error: "NOT_FOUND" });

  if (rec.currentPhase >= IATA_STATUSES.length - 1) {
    return res.json({ success: false, message: "Already at final status (DLV)" });
  }

  rec.currentPhase += 1;
  const next = IATA_STATUSES[rec.currentPhase];
  const location = rec.currentPhase >= 4 ? rec.destination : rec.origin;
  rec.events.push(buildEvent(next.code, location));

  console.log(`[ADMIN] ${rec.awbNumber} manually advanced → ${next.code}`);

  res.json({
    success: true,
    awbNumber:     rec.awbNumber,
    newStatus:     next.code,
    description:   next.description,
    descriptionTh: next.descTh,
  });
});

/**
 * GET /admin/all
 * ดู AWB ทั้งหมดในระบบ
 */
app.get("/admin/all", (req, res) => {
  const all = [...awbDatabase.values()].map((rec) => ({
    awbNumber:     rec.awbNumber,
    flightNumber:  rec.flightNumber,
    route:         `${rec.origin}→${rec.destination}`,
    currentStatus: IATA_STATUSES[rec.currentPhase].code,
    phase:         `${rec.currentPhase}/${IATA_STATUSES.length - 1}`,
    scheduledRCF:  new Date(rec.scheduledRCF).toLocaleTimeString("th-TH"),
  }));
  res.json({ success: true, count: all.length, data: all });
});

// ── Start ──────────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 4000;
app.listen(PORT, () => {
  console.log("╔════════════════════════════════════════════╗");
  console.log("║   Mock Airline Cargo Tracking API          ║");
  console.log(`║   http://localhost:${PORT}                     ║`);
  console.log("╠════════════════════════════════════════════╣");
  console.log("║  GET  /track/:awbNumber                    ║");
  console.log("║  POST /awb/register                        ║");
  console.log("║  POST /admin/advance/:awbNumber            ║");
  console.log("║  GET  /admin/all                           ║");
  console.log("╚════════════════════════════════════════════╝\n");
  console.log("IATA Status codes: BKD→RCS→MAN→DEP→ARR→RCF→DLV\n");
});
