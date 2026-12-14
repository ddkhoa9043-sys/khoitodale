import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DATA_DIR = path.join(__dirname, 'data');
export const DB_PATH = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(DATA_DIR, 'smarking.db');
export const SCHEMA_PATH = path.resolve(__dirname, '..', 'database', 'schema_17_tables.sql');

let dbInstance: DatabaseSync | null = null;
let demoOffsetMinutes = 0;

export function getDemoOffsetMinutes(): number {
  return demoOffsetMinutes;
}

export function setDemoOffsetMinutes(minutes: number): void {
  demoOffsetMinutes = minutes;
}

export function advanceDemoMinutes(delta: number): number {
  demoOffsetMinutes += delta;
  return demoOffsetMinutes;
}

export function getNow(): Date {
  return new Date(Date.now() + demoOffsetMinutes * 60_000);
}

export function toSqlDateTime(d: Date = getNow()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function toSqlDate(d: Date = getNow()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function hashPassword(plain: string): string {
  return crypto.createHash('sha256').update(`smarking-salt::${plain}`).digest('hex');
}

export function makeId(prefix: string): string {
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  const stamp = String(Date.now()).slice(-4);
  return `${prefix}-${stamp}${rand}`.slice(0, 20);
}

export function maskLicensePlate(plate: string): string {
  const cleaned = plate.trim().toUpperCase();
  if (cleaned.length <= 5) return cleaned;
  const dashIdx = cleaned.indexOf('-');
  if (dashIdx > 0 && cleaned.length > dashIdx + 3) {
    return `${cleaned.slice(0, dashIdx + 1)}***${cleaned.slice(-2)}`;
  }
  return `${cleaned.slice(0, 3)}***${cleaned.slice(-2)}`;
}

function ensureSchemaMigrations(db: DatabaseSync): void {
  const cols = db.prepare(`PRAGMA table_info(DAT_CHO)`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === 'ThoiLuongDuKienGio')) {
    db.exec(`ALTER TABLE DAT_CHO ADD COLUMN ThoiLuongDuKienGio INTEGER NULL DEFAULT 2;`);
  }
}

export function getDb(customPath?: string): DatabaseSync {
  if (customPath) {
    const dir = path.dirname(customPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const db = new DatabaseSync(customPath);
    db.exec('PRAGMA foreign_keys = ON;');
    const schema = fs.readFileSync(SCHEMA_PATH, 'utf8');
    db.exec(schema);
    ensureSchemaMigrations(db);
    return db;
  }
  if (!dbInstance) {
    const dbDir = path.dirname(DB_PATH);
    if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true });
    dbInstance = new DatabaseSync(DB_PATH);
    dbInstance.exec('PRAGMA foreign_keys = ON;');
    dbInstance.exec('PRAGMA journal_mode = WAL;');
    const schema = fs.readFileSync(SCHEMA_PATH, 'utf8');
    dbInstance.exec(schema);
    ensureSchemaMigrations(dbInstance);
  }
  return dbInstance;
}

export function resetDatabaseFile(db: DatabaseSync): void {
  db.exec('PRAGMA foreign_keys = OFF;');
  const tables = [
    'NHAT_KI_HE_THONG',
    'BAO_TRI',
    'SU_CO',
    'QUYEN_RA',
    'GIAO_DICH_THANH_TOAN',
    'YEU_CAU_THANH_TOAN',
    'QUY_TAC_TINH_PHI',
    'BIEU_PHI',
    'LICH_SU_DOI_O',
    'VE_QR',
    'LUOT_GUI_XE',
    'DAT_CHO',
    'THIET_BI',
    'O_DO_XE',
    'NHAN_VIEN',
    'PHUONG_TIEN_DANG_KI',
    'TAI_KHOAN',
  ];
  for (const t of tables) {
    db.exec(`DROP TABLE IF EXISTS ${t};`);
  }
  db.exec('PRAGMA foreign_keys = ON;');
  const schema = fs.readFileSync(SCHEMA_PATH, 'utf8');
  db.exec(schema);
  demoOffsetMinutes = 0;
}

export function writeAuditLog(
  db: DatabaseSync,
  params: {
    loaiSuKien: string;
    hanhDong: string;
    doiTuongTacDong?: string | null;
    maDoiTuong?: string | null;
    noiDungChiTiet?: string | null;
    ketQuaThaoTac?: string;
    loaiTacNhan: string;
    maNV?: string | null;
    maTK?: string | null;
  }
): string {
  const id = makeId('NK');
  db.prepare(
    `INSERT INTO NHAT_KI_HE_THONG
      (MaNhatKi, LoaiSuKien, HanhDong, DoiTuongTacDong, MaDoiTuong, NoiDungChiTiet, ThoiDiemGhiNhan, KetQuaThaoTac, LoaiTacNhan, MaNV, MaTK)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    params.loaiSuKien,
    params.hanhDong,
    params.doiTuongTacDong ?? null,
    params.maDoiTuong ?? null,
    params.noiDungChiTiet ?? null,
    toSqlDateTime(),
    params.ketQuaThaoTac ?? 'THANH_CONG',
    params.loaiTacNhan,
    params.maNV ?? null,
    params.maTK ?? null
  );
  return id;
}

export const ALL_17_TABLES = [
  'TAI_KHOAN',
  'PHUONG_TIEN_DANG_KI',
  'NHAN_VIEN',
  'O_DO_XE',
  'THIET_BI',
  'DAT_CHO',
  'LUOT_GUI_XE',
  'VE_QR',
  'LICH_SU_DOI_O',
  'BIEU_PHI',
  'QUY_TAC_TINH_PHI',
  'YEU_CAU_THANH_TOAN',
  'GIAO_DICH_THANH_TOAN',
  'QUYEN_RA',
  'SU_CO',
  'BAO_TRI',
  'NHAT_KI_HE_THONG',
] as const;
