"use client";
import Link from "next/link";
import {
  BookOpen, ArrowLeft, Wallet, Coins, Droplet, PlusCircle, FileUp, ShieldCheck,
  Radio, Banknote, RotateCcw, TrendingUp, AlertTriangle, Info,
} from "lucide-react";
import { CONTRACT_ADDRESS, TOKEN_ADDRESS, TOKEN_SYMBOL } from "../../lib/contract";

export default function Manual() {
  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-blue-50">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-10 shadow-sm">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="bg-blue-600 text-white p-2 rounded-xl"><BookOpen size={20} /></div>
            <div>
              <h1 className="text-base font-bold text-slate-800 leading-none">คู่มือการใช้งาน</h1>
              <p className="text-xs text-slate-500">Air Freight Escrow · ทีละขั้นตอน</p>
            </div>
          </div>
          <Link href="/" className="btn-secondary text-sm"><ArrowLeft size={14} /> กลับหน้าหลัก</Link>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-6 space-y-5 text-slate-700">

        {/* Overview */}
        <Card>
          <H icon={<Info size={18} className="text-blue-600" />}>ระบบนี้คืออะไร</H>
          <p className="text-sm leading-relaxed">
            ระบบ Escrow (พักเงิน) สำหรับการขนส่งสินค้าทางอากาศบน blockchain — ผู้จ่ายล็อกเงิน (stablecoin {TOKEN_SYMBOL})
            ไว้ใน Smart Contract แล้วระบบจะปล่อยเงินให้ผู้รับ <strong>อัตโนมัติ</strong> เมื่อสายการบินยืนยันว่าสินค้าถึงปลายทาง (สถานะ RCF) —
            ไม่ต้องมีธนาคารหรือตัวกลางคอยถือเงิน
          </p>
          <div className="grid sm:grid-cols-3 gap-2 mt-3 text-xs">
            <Role color="blue" name="Forwarder B" sub="ผู้จ่ายเงิน — ล็อกเงิน, ยืนยันรับของ" />
            <Role color="indigo" name="Forwarder A" sub="ผู้รับเงิน — ส่ง AWB, ถอนเงิน" />
            <Role color="sky" name="Oracle / สายการบิน" sub="ยืนยันสถานะ RCF" />
          </div>
          <Note>
            ต้องใช้ <strong>2 wallet (MetaMask) แยกกัน</strong> สำหรับเดโม — ตัวหนึ่งเป็น B (ผู้จ่าย) อีกตัวเป็น A (ผู้รับ)
          </Note>
        </Card>

        {/* Step 0 — Setup */}
        <Card>
          <H icon={<Wallet size={18} className="text-blue-600" />}>ขั้นที่ 0 — เตรียมความพร้อม (ทำครั้งแรกครั้งเดียว)</H>
          <Step n="0.1" title="ติดตั้ง MetaMask">
            ติดตั้งส่วนขยาย MetaMask ในเบราว์เซอร์ (Chrome/Edge/Brave) จาก <a className="lnk" href="https://metamask.io" target="_blank" rel="noreferrer">metamask.io</a> แล้วสร้าง/นำเข้า wallet
          </Step>
          <Step n="0.2" title="สลับเครือข่ายเป็น Sepolia Testnet">
            เปิด MetaMask → กดเมนูเครือข่ายด้านบน → เลือก <strong>Sepolia</strong> (ถ้าไม่เห็น ให้เปิด “Show test networks” ในตั้งค่า) — ระบบนี้ทำงานบน Sepolia เท่านั้น
          </Step>
          <Step n="0.3" title="รับ Sepolia ETH ไว้จ่ายค่า gas" icon={<Droplet size={14} />}>
            ทุก wallet ที่จะ “กดทำธุรกรรม” ต้องมี Sepolia ETH ไว้จ่าย gas (เล็กน้อย ~0.01 ก็พอ). ขอฟรีจาก:
            <ul className="list-disc ml-5 mt-1 space-y-0.5">
              <li><a className="lnk" href="https://cloud.google.com/application/web3/faucet/ethereum/sepolia" target="_blank" rel="noreferrer">Google Cloud Faucet</a> (แนะนำ — ล็อกอิน Google)</li>
              <li><a className="lnk" href="https://sepolia-faucet.pk910.de/" target="_blank" rel="noreferrer">PoW Faucet (pk910)</a> (ไม่ต้องสมัคร เปิดทิ้งไว้ขุด)</li>
            </ul>
            วาง address ของ wallet ที่หน้า faucet → กดขอ → รอ ETH เข้า
          </Step>
          <Step n="0.4" title={`รับเหรียญ ${TOKEN_SYMBOL} (ใช้ล็อกเป็นค่าระวาง)`} icon={<Coins size={14} />}>
            ที่หน้าหลัก → แท็บ <b>“+ สร้างรายการใหม่”</b> → กดปุ่ม <b>“ขอ {TOKEN_SYMBOL} ฟรี”</b> → ได้ 10,000 {TOKEN_SYMBOL} เข้ากระเป๋าทันที — <b>ขอได้ไม่จำกัด เมื่อไหร่ก็ได้</b> (ระบบ mint ให้ฝั่งเซิร์ฟเวอร์ ไม่ต้องยืนยันใน MetaMask และไม่เสีย gas)
          </Step>
          <Step n="0.5" title={`เพิ่ม ${TOKEN_SYMBOL} ให้โชว์ใน MetaMask`} icon={<PlusCircle size={14} />}>
            กดปุ่ม <b>“เพิ่มใน MetaMask”</b> (ข้างปุ่มขอ {TOKEN_SYMBOL}) → MetaMask เด้งถาม → กด Add — หรือ import เองด้วย address: <Code>{TOKEN_ADDRESS}</Code>
          </Step>
        </Card>

        {/* Step 1 — B create */}
        <Card>
          <H icon={<Banknote size={18} className="text-blue-600" />}>ขั้นที่ 1 — ผู้จ่าย (B) สร้างรายการ + ล็อกเงิน</H>
          <Step n="1.1" title="เชื่อม MetaMask ด้วย wallet ของ B">
            ที่หน้าหลักกด <b>“เชื่อมต่อ MetaMask”</b> มุมขวาบน → เลือก wallet ของ Forwarder B
          </Step>
          <Step n="1.2" title="กรอกฟอร์มสร้างรายการ">
            แท็บ <b>“+ สร้างรายการใหม่”</b> → กรอก:
            <ul className="list-disc ml-5 mt-1 space-y-0.5">
              <li><b>AWB Number</b> — เลขใบตราส่งสินค้า เช่น <Code>603-7064 4221</Code></li>
              <li><b>Flight Number</b> + <b>วันบิน</b> (กดเลือกจากปฏิทิน)</li>
              <li><b>Forwarder A Address</b> — address wallet ของผู้รับเงิน (สำคัญ! ต้องถูก)</li>
              <li>ต้นทาง/ปลายทาง (IATA), รายละเอียดสินค้า, <b>จำนวนเงิน ({TOKEN_SYMBOL})</b></li>
            </ul>
          </Step>
          <Step n="1.3" title="กด “อนุมัติ + ล็อคเงินใน Escrow” (เซ็น 2 ครั้ง)">
            MetaMask จะเด้ง <b>2 รายการ</b>: (1) <b>Approve</b> ให้ contract ดึง {TOKEN_SYMBOL} (มาตรฐาน ERC-20) → (2) <b>ล็อกเงิน</b> เข้า escrow — กด Confirm ทั้งสอง
          </Step>
          <Note>หักค่าธรรมเนียมแพลตฟอร์ม 0.5% อัตโนมัติ · สถานะรายการจะเป็น “รอ AWB (Pending)”</Note>
        </Card>

        {/* Step 2 — A submit AWB */}
        <Card>
          <H icon={<FileUp size={18} className="text-indigo-600" />}>ขั้นที่ 2 — ผู้รับ (A) ผูกมัดเอกสาร AWB</H>
          <Step n="2.1" title="สลับเป็น wallet ของ A">
            ใน MetaMask สลับไปบัญชี Forwarder A (address ที่ B กรอกไว้) — หน้าเว็บจะอัปเดตเอง
          </Step>
          <Step n="2.2" title="เปิดรายการ แล้วอัปโหลดไฟล์ AWB">
            กดที่รายการเพื่อขยาย → ส่วน <b>“ผูกมัดเอกสาร AWB”</b> → <b>อัปโหลดไฟล์ AWB (PDF/รูป)</b> — ระบบจะคำนวณ keccak256 hash ของไฟล์ให้อัตโนมัติ (หรือพิมพ์ข้อความสำหรับทดสอบ)
          </Step>
          <Step n="2.3" title="กด “ผูกมัดเอกสาร (Commit AWB hash)” → Confirm">
            เก็บเฉพาะ hash บน blockchain — ตัวไฟล์จริงไม่ขึ้น chain (ความเป็นส่วนตัว) · สถานะเปลี่ยนเป็น “ส่ง AWB แล้ว”
          </Step>
          <Note tone="warn">
            ⚠️ การกดนี้เป็นธุรกรรม “เขียน hash” ไม่ได้ย้ายเงิน — MetaMask อาจขึ้น <b>“No changes / Review alert”</b> เป็นเรื่องปกติ กด Review alert → ยอมรับ → Confirm ได้เลย (wallet A ต้องมี Sepolia ETH ไว้จ่าย gas)
          </Note>
        </Card>

        {/* Step 3 — verify */}
        <Card>
          <H icon={<ShieldCheck size={18} className="text-indigo-600" />}>ขั้นที่ 3 — ตรวจสอบเอกสาร (ใครก็ตรวจได้)</H>
          <Step n="3.1" title="เทียบไฟล์กับ hash บน chain">
            ในรายการ ส่วน “เอกสาร AWB ผูกมัดบน blockchain แล้ว” → กด <b>“ตรวจสอบเอกสาร”</b> → อัปโหลดไฟล์ที่ได้รับ → ระบบเทียบ hash ให้
            <span className="text-green-700"> ✓ ตรง = ไม่ถูกแก้</span> / <span className="text-red-600">✗ ไม่ตรง = ถูกแก้/คนละฉบับ</span>
          </Step>
          <Note>พิสูจน์ “ความครบถ้วน (integrity)” ของเอกสาร — การปล่อยเงินจริงใช้สถานะ RCF จาก Oracle เป็นตัวตัดสิน</Note>
        </Card>

        {/* Step 4 — Oracle */}
        <Card>
          <H icon={<Radio size={18} className="text-sky-600" />}>ขั้นที่ 4 — Oracle ยืนยัน RCF → ปล่อยเงินอัตโนมัติ</H>
          <Step n="4.1" title="เปิด Oracle Panel">
            กดปุ่ม <b>“Oracle Panel”</b> มุมขวาบน (เปิดแท็บใหม่) — จำลองระบบสายการบินที่อ่านสถานะสินค้า
          </Step>
          <Step n="4.2" title="กด “ยืนยัน RCF” ที่รายการนั้น">
            ระบบ Oracle (ฝั่งเซิร์ฟเวอร์) จะเรียก <Code>attestRCF()</Code> — เมื่อครบ threshold (M-of-N) Smart Contract จะ <b>ปล่อยเงินทันที</b> (ผู้กดไม่เสีย gas — oracle wallet จ่ายเอง)
          </Step>
          <Note>สถานะเปลี่ยนเป็น “จ่ายเงินแล้ว (Completed)” — เงินถูกเครดิตเข้ายอดถอนของ A</Note>
        </Card>

        {/* Step 5 — withdraw */}
        <Card>
          <H icon={<Banknote size={18} className="text-green-600" />}>ขั้นที่ 5 — ผู้รับ (A) ถอนเงิน</H>
          <Step n="5.1" title="กด “ถอนเงิน (Withdraw)”">
            สลับเป็น wallet A → หน้ารายการจะมี <b>banner เขียว “คุณมีเงินที่ถอนได้”</b> → กดถอน → {TOKEN_SYMBOL} เข้ากระเป๋า A
          </Step>
          <Note>ใช้รูปแบบ “pull-over-push” (เครดิตไว้ก่อน แล้วผู้รับมากดถอนเอง) — ปลอดภัยกว่าการ push เงินอัตโนมัติ</Note>
        </Card>

        {/* Fallback — timeout */}
        <Card>
          <H icon={<RotateCcw size={18} className="text-amber-600" />}>กรณีมีปัญหา — คืนเงินอัตโนมัติ (Timeout 7 วัน)</H>
          <p className="text-sm leading-relaxed">
            ถ้าครบ <b>7 วัน</b> แล้วยังไม่มีการยืนยัน RCF (เช่น ของไม่ถึง หรืออีกฝ่ายเงียบหาย) — ผู้จ่าย (B) กดปุ่ม <b>“คืนเงิน (หมดเวลา 7 วัน)”</b> เพื่อรับเงินคืนเต็มจำนวนได้เอง
            <b> อัตโนมัติ ไม่ต้องมีคนกลางตัดสิน</b> (ระบบไม่มี dispute/arbiter โดยตั้งใจ เพื่อไม่ให้มีจุดรวมศูนย์)
          </p>
        </Card>

        {/* Owner */}
        <Card>
          <H icon={<TrendingUp size={18} className="text-purple-600" />}>สำหรับเจ้าของแพลตฟอร์ม (Owner)</H>
          <p className="text-sm leading-relaxed">
            เมื่อเชื่อม wallet ที่เป็น owner ของ contract → จะเห็น <b>แผงสีม่วง “รายได้ Platform”</b> (ค่าธรรมเนียม 0.5% สะสมเป็น {TOKEN_SYMBOL}) พร้อมปุ่ม <b>“ถอนค่าธรรมเนียม”</b> และเห็นมูลค่าทุกธุรกรรมได้ทั้งหมด
            <br /><span className="text-xs text-slate-500">หมายเหตุ: ค่า gas ไม่ใช่รายได้เจ้าของ — gas จ่ายให้เครือข่าย Ethereum</span>
          </p>
        </Card>

        {/* Troubleshooting */}
        <Card>
          <H icon={<AlertTriangle size={18} className="text-red-500" />}>แก้ปัญหาที่พบบ่อย</H>
          <Trouble q="MetaMask ขึ้น “Insufficient funds”">
            wallet นั้นไม่มี Sepolia ETH ไว้จ่าย gas → ขอจาก faucet (ขั้น 0.3) แล้วลองใหม่
          </Trouble>
          <Trouble q="ขึ้น “No changes / Review alert” ตอนกด commit">
            ปกติ — ธุรกรรมเขียน hash ไม่ขยับเงิน กด <b>Review alert → ยอมรับ → Confirm</b> ได้เลย
          </Trouble>
          <Trouble q={`${TOKEN_SYMBOL} ไม่โผล่ใน MetaMask`}>
            MetaMask ซ่อน token ยอด 0 → กด faucet ให้มียอดก่อน หรือใช้ปุ่ม “เพิ่มใน MetaMask” / ปิด “Hide tokens without balance”
          </Trouble>
          <Trouble q="ปุ่มหมุนค้าง">
            มีธุรกรรมค้างใน MetaMask → กด <b>Reject all</b> แล้วรีโหลดหน้า ทำใหม่ครั้งเดียว (อย่ากดซ้ำ)
          </Trouble>
        </Card>

        {/* Notes */}
        <Card>
          <H icon={<Info size={18} className="text-slate-500" />}>ข้อควรรู้</H>
          <ul className="list-disc ml-5 text-sm space-y-1">
            <li><b>ภาพรวม Vault (การ์ดด้านบน):</b> แสดง <u>ยอดรวมทั้งระบบ</u> — เงินที่ Lock อยู่, ค่าธรรมเนียมรวม, จำนวนรายการ รอ/สำเร็จ/คืนเงิน, มูลค่าที่จ่ายสำเร็จ · กดการ์ด “รอ / สำเร็จ / คืนเงิน” เพื่อกรองรายการด้านล่าง</li>
            <li><b>ความเป็นส่วนตัว:</b> คุณเห็น <u>เฉพาะรายการที่ wallet ตัวเองเกี่ยวข้อง</u> (เป็นผู้จ่าย/ผู้รับ) · ผู้อื่นเห็นได้แค่ <b>ยอดรวมใน Vault</b> ไม่เห็นรายการของคนอื่น · เจ้าของระบบ (owner) เห็นทั้งหมดเพื่อการตรวจสอบ</li>
            <li><b>ไม่มีคนกลางตัดสิน:</b> ระบบไม่มีการระงับข้อพิพาท (dispute/arbiter) โดยตั้งใจ — การปล่อยเงินใช้ Oracle RCF อัตโนมัติ และทางออกเดียวคือ “คืนเงินหมดเวลา 7 วัน” อัตโนมัติ</li>
            <li><b>ลบข้อมูลไม่ได้:</b> ข้อมูลบน blockchain แก้/ลบไม่ได้ (immutable) — เป็นคุณสมบัติเพื่อความน่าเชื่อถือ</li>
            <li><b>เครือข่าย:</b> Sepolia Testnet — เงิน/เหรียญทั้งหมดเป็นของทดสอบ ไม่มีมูลค่าจริง</li>
          </ul>
          <div className="mt-3 text-xs font-mono space-y-1 break-all">
            <p>Escrow: <a className="lnk" href={`https://sepolia.etherscan.io/address/${CONTRACT_ADDRESS}#code`} target="_blank" rel="noreferrer">{CONTRACT_ADDRESS}</a></p>
            <p>{TOKEN_SYMBOL} Token: <a className="lnk" href={`https://sepolia.etherscan.io/address/${TOKEN_ADDRESS}#code`} target="_blank" rel="noreferrer">{TOKEN_ADDRESS}</a></p>
          </div>
        </Card>

        <div className="text-center">
          <Link href="/" className="btn-primary inline-flex"><ArrowLeft size={14} /> เริ่มใช้งาน</Link>
        </div>
      </main>

      <style jsx global>{`.lnk{color:#2563eb;text-decoration:underline}.lnk:hover{color:#1d4ed8}`}</style>
    </div>
  );
}

function Card({ children }) {
  return <div className="card p-5 space-y-3">{children}</div>;
}
function H({ icon, children }) {
  return <h2 className="flex items-center gap-2 text-base font-bold text-slate-800">{icon}{children}</h2>;
}
function Step({ n, title, icon, children }) {
  return (
    <div className="flex gap-3">
      <div className="shrink-0 w-9 h-6 rounded-full bg-blue-100 text-blue-700 text-xs font-bold flex items-center justify-center">{n}</div>
      <div className="text-sm leading-relaxed">
        <p className="font-semibold text-slate-800 flex items-center gap-1">{icon}{title}</p>
        <div className="text-slate-600 mt-0.5">{children}</div>
      </div>
    </div>
  );
}
function Role({ color, name, sub }) {
  const c = { blue: "bg-blue-50 border-blue-200 text-blue-700", indigo: "bg-indigo-50 border-indigo-200 text-indigo-700", sky: "bg-sky-50 border-sky-200 text-sky-700" }[color];
  return (
    <div className={`border rounded-lg px-3 py-2 ${c}`}>
      <p className="font-bold">{name}</p>
      <p className="opacity-80">{sub}</p>
    </div>
  );
}
function Note({ children, tone }) {
  const c = tone === "warn" ? "bg-amber-50 border-amber-200 text-amber-800" : "bg-slate-50 border-slate-200 text-slate-600";
  return <div className={`text-xs border rounded-lg px-3 py-2 ${c}`}>{children}</div>;
}
function Trouble({ q, children }) {
  return (
    <div className="text-sm">
      <p className="font-semibold text-slate-800">• {q}</p>
      <p className="text-slate-600 ml-3">{children}</p>
    </div>
  );
}
function Code({ children }) {
  return <span className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded break-all">{children}</span>;
}
