'use client'

import { Fragment, useEffect, useMemo, useState, type CSSProperties, type MouseEvent as RMouseEvent } from 'react'
import { subscribeHopDong, subscribeLichTraNo, setGocTraCoDinh, tinhHanMucKhaDung, tinhDuNoHienTai, deleteHopDong } from '@/lib/han-muc-store'
import { HopDongTinDung, KyTraNo, EntityType } from '@/lib/han-muc-types'
import HopDongForm from '@/components/han-muc/HopDongForm'
import LichTraNoTable from '@/components/han-muc/LichTraNoTable'
import LichTraNoTongHop from '@/components/han-muc/LichTraNoTongHop'
import CoCauDialog from '@/components/han-muc/CoCauDialog'
import { exportHopDongDaiHanExcel, exportDanhSachHopDongDaiHanExcel } from '@/lib/han-muc-excel-export'
import { useDonViTien } from '@/lib/don-vi-tien-context'
import { Pencil, Check, X, Trash2, FileSpreadsheet, ChevronDown, ChevronRight } from 'lucide-react'
import { useFillHeight, MiniStat, fillCard } from '@/components/han-muc/FillLayout'
import { subscribeCustomEntities } from '@/lib/han-muc-entities-store'
import SoTraNoTungLan from '@/components/han-muc/SoTraNoTungLan'
import { useCanDelete } from '@/lib/use-can-delete'
import { subscribeAllTraTungLan, type TraTungLan } from '@/lib/han-muc-tra-tung-lan-store'

// Pháp nhân mặc định. Pháp nhân tự thêm (VD: "Vay ngoài") lấy từ Firestore, tự hiện thêm sau "Cá nhân".
const VAY_NGOAI = 'Vay ngoài'   // tab riêng, tách khỏi Tín dụng dài hạn
const ENTITY_MAC_DINH: EntityType[] = ['SAP', 'SAHS', 'ĐTSA', 'YANA', 'Sao Việt', 'Cá nhân']

const HD_BADGE: Record<HopDongTinDung['trangThai'], string> = {
  'dang-vay': 'nh-b-blue', 'binh-thuong': 'nh-b-green', 'gan-dao-han': 'nh-b-amber',
  'qua-han': 'nh-b-red', 'tat-toan': 'nh-b-grey',
}
const HD_LABEL: Record<HopDongTinDung['trangThai'], string> = {
  'dang-vay': 'Đang vay', 'binh-thuong': 'Bình thường', 'gan-dao-han': 'Gần đáo hạn',
  'qua-han': 'Quá hạn', 'tat-toan': 'Tất toán',
}

const fmt = (n: number) => n.toLocaleString('vi-VN')
const fmtInput = (v: string) => {
  const num = v.replace(/\D/g, '')
  return num ? Number(num).toLocaleString('vi-VN') : ''
}
const parseInput = (v: string) => v.replace(/\D/g, '')

// ── Tính tổng kỳ gốc / kỳ lãi từ hợp đồng + rows ──────────
function calcTongKy(hd: HopDongTinDung, rows: KyTraNo[]) {
  const isLaiThangGocQuy = hd.kyTra === 'monthly' && hd.kyTraGoc === 'quarterly'
  if (isLaiThangGocQuy) {
    // lãi: mỗi tháng 1 kỳ → tongKyLai = tổng rows
    // gốc: mỗi quý 1 kỳ  → tongKyGoc = rows có gocTra > 0
    const tongKyLai = rows.length
    const tongKyGoc = rows.filter(k => k.gocTra > 0).length
    return { tongKyGoc, tongKyLai }
  }
  // Chế độ bình thường: mỗi kỳ đều có gốc
  return { tongKyGoc: rows.length, tongKyLai: rows.length }
}

const getPayStats = (rows: KyTraNo[] | undefined, hd: HopDongTinDung) => {
  const list   = rows ?? []
  const daTra  = list.filter(k => k.trangThai === 'da-tra')
  const goc    = daTra.reduce((s, k) => s + (k.gocThucTra ?? k.gocTra), 0)
  const lai    = daTra.reduce((s, k) => s + (k.laiThucTra ?? k.laiTra), 0)
  const conLai = Math.max(0, hd.soTienGiaiNgan - goc)
  // Đếm kỳ đã trả: gốc (kỳ có gocTra > 0) và lãi (mọi kỳ da-tra)
  const soKyGocDaTra = daTra.filter(k => (k.gocThucTra ?? k.gocTra) > 0).length
  const soKyLaiDaTra = daTra.length
  const { tongKyGoc, tongKyLai } = calcTongKy(hd, list)
  return { soKyGocDaTra, soKyLaiDaTra, tongKyGoc, tongKyLai, tongKy: list.length, goc, lai, conLai }
}

// ── Widget chỉnh gốc cứng inline ─────────────────────────────
function GocCungEditor({ hopDong, onSaved }: { hopDong: HopDongTinDung; onSaved: () => void }) {
  const [editing, setEditing] = useState(false)
  const [val, setVal]         = useState(hopDong.gocTraCoDinh ? String(hopDong.gocTraCoDinh) : '')
  const [saving, setSaving]   = useState(false)

  // Tính gốc lý thuyết
  const gocLyThuyet = useMemo(() => {
    const d1 = new Date(hopDong.ngayKy)
    const d2 = new Date(hopDong.ngayDaoHan)
    const months = (d2.getFullYear() - d1.getFullYear()) * 12 + (d2.getMonth() - d1.getMonth())
    if (months <= 0) return null
    const n = hopDong.kyTra === 'quarterly' ? Math.ceil(months / 3) : months
    return Math.floor(hopDong.soTienGiaiNgan / n)
  }, [hopDong])

  const handleSave = async () => {
    setSaving(true)
    try {
      const num = Number(val) || null
      await setGocTraCoDinh(hopDong.id, num)
      setEditing(false)
      onSaved()
    } finally {
      setSaving(false)
    }
  }

  if (!editing) {
    return (
      <div style={{
        display: 'inline-flex', alignItems: 'center', gap: 8,
        background: hopDong.gocTraCoDinh ? '#fffbf0' : '#f8fafc',
        border: `1px solid ${hopDong.gocTraCoDinh ? '#D4A64A' : '#e2e8f0'}`,
        borderRadius: 6, padding: '4px 10px', fontSize: 12,
      }}>
        <span style={{ color: '#6b7280' }}>Gốc/kỳ (NH):</span>
        <span style={{ fontWeight: 700, color: hopDong.gocTraCoDinh ? '#92600a' : '#94a3b8' }}>
          {hopDong.gocTraCoDinh ? `${fmt(hopDong.gocTraCoDinh)} đ` : 'Tự tính'}
        </span>
        <button
          onClick={() => { setVal(hopDong.gocTraCoDinh ? String(hopDong.gocTraCoDinh) : ''); setEditing(true) }}
          style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#6b7280', padding: 0, display: 'flex', alignItems: 'center' }}
          title="Chỉnh gốc cứng theo NH"
        >
          <Pencil size={12} />
        </button>
      </div>
    )
  }

  return (
    <div style={{
      display: 'inline-flex', alignItems: 'center', gap: 6,
      background: '#fffbf0', border: '1px solid #D4A64A',
      borderRadius: 6, padding: '4px 10px',
    }}>
      <span style={{ fontSize: 11, color: '#6b7280', whiteSpace: 'nowrap' }}>Gốc/kỳ (NH):</span>
      <input
        autoFocus
        value={fmtInput(val)}
        onChange={e => setVal(parseInput(e.target.value))}
        placeholder={gocLyThuyet ? `LT: ${fmt(gocLyThuyet)}` : 'nhập số tiền'}
        style={{
          width: 140, fontSize: 12, padding: '3px 6px',
          border: '1px solid #D4A64A77', borderRadius: 4,
          background: '#fff', color: '#92600a', fontWeight: 600,
        }}
      />
      {gocLyThuyet && val && (
        <span style={{ fontSize: 10, color: '#6b7280', whiteSpace: 'nowrap' }}>
          {(Number(val) - gocLyThuyet > 0 ? '+' : '')}{fmt(Number(val) - gocLyThuyet)}
        </span>
      )}
      <button
        onClick={() => { setEditing(false) }}
        style={{ border: '1px solid #d1d5db', borderRadius: 4, background: '#fff', cursor: 'pointer', padding: '2px 6px', display: 'flex', alignItems: 'center' }}
      >
        <X size={11} />
      </button>
      <button
        onClick={handleSave}
        disabled={saving}
        style={{
          border: 'none', borderRadius: 4,
          background: saving ? '#93aec8' : '#1C3557',
          color: '#fff', cursor: saving ? 'not-allowed' : 'pointer',
          padding: '2px 8px', fontSize: 11, fontWeight: 600,
          display: 'flex', alignItems: 'center', gap: 3,
        }}
      >
        <Check size={11} /> {saving ? '…' : 'Lưu & tính lại'}
      </button>
    </div>
  )
}

// ── Bộ lọc & sắp xếp bảng Vay ngoài ──
type SortKey = '' | 'ngayVay' | 'daoHan' | 'ten' | 'nguoi' | 'hanMuc' | 'giaiNgan' | 'laiSuat' | 'duNo'
const SORT_LABEL: Record<Exclude<SortKey, ''>, string> = {
  ngayVay: 'Ngày vay', daoHan: 'Ngày đáo hạn', ten: 'Số hợp đồng', nguoi: 'Tên người vay',
  hanMuc: 'Hạn mức', giaiNgan: 'Giải ngân', laiSuat: 'Lãi suất', duNo: 'Dư nợ gốc còn lại',
}
// "2026_Ms Hiền (CC)_3.000" → "Ms Hiền" (bỏ năm, số tiền, ghi chú trong ngoặc)
const tenNguoiVay = (so: string) => {
  const m = /^\d{4}\s*[_-]\s*(.+?)(?:\s*_\s*[\d.,]+)?\s*$/.exec((so || '').trim())
  return (m ? m[1] : so || '').replace(/\s*\(.*?\)\s*/g, ' ').replace(/\s+/g, ' ').trim()
}
const cong = (iso: string, n: number) => { const d = new Date(iso); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) }

const fmtNgay = (d?: string) => {
  if (!d) return '—'
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : d
}

export function TabHanMuc({ mode = 'dai-han' }: { mode?: 'dai-han' | 'vay-ngoai' }) {
  const vayNgoai = mode === 'vay-ngoai'
  const canDelete = useCanDelete()   // chỉ tài khoản admin
  const { fmtTien } = useDonViTien()
  const [entityFilter, setEntityFilter] = useState<'all' | EntityType>('all')
  const [hopDongsAll, setHopDongs]      = useState<HopDongTinDung[]>([])
  // Tín dụng dài hạn: bỏ "Vay ngoài" · Tab Vay ngoài: chỉ lấy "Vay ngoài"
  const hopDongs = useMemo(
    () => hopDongsAll.filter(h => (vayNgoai ? h.entity === VAY_NGOAI : h.entity !== VAY_NGOAI)),
    [hopDongsAll, vayNgoai],
  )
  const [selected, setSelected]         = useState<HopDongTinDung | null>(null)
  const [kyList, setKyList]             = useState<KyTraNo[]>([])
  const [formOpen, setFormOpen]         = useState(false)
  const [editing, setEditing]           = useState<HopDongTinDung | null>(null)
  const [coCauOpen, setCoCauOpen]       = useState(false)
  const [kyMap, setKyMap]               = useState<Record<string, KyTraNo[]>>({})
  const [presetKhungId, setPresetKhungId] = useState<string | undefined>(undefined)
  const [deletingId, setDeletingId]     = useState<string | null>(null)
  const [khungOpen, setKhungOpen]       = useState(false)
  const [view, setView]                 = useState<'ds' | 'tong-hop'>('ds')
  const [customEntities, setCustomEntities] = useState<string[]>([])
  useEffect(() => subscribeCustomEntities(rows => setCustomEntities(rows.map(r => r.ten))), [])
  const ENTITY_TABS = useMemo<('all' | EntityType)[]>(() => {
    const them = customEntities.filter(c => !ENTITY_MAC_DINH.includes(c) && c !== VAY_NGOAI)
    const dangChon = entityFilter !== 'all' && !ENTITY_MAC_DINH.includes(entityFilter) && !them.includes(entityFilter) ? [entityFilter] : []
    return ['all', ...ENTITY_MAC_DINH, ...them, ...dangChon]
  }, [customEntities, entityFilter])

  // Vay ngoài: số liệu "đã trả" lấy từ sổ trả từng lần (không dùng lịch kỳ)
  const [tungLanAll, setTungLanAll] = useState<TraTungLan[]>([])
  useEffect(() => (vayNgoai ? subscribeAllTraTungLan(setTungLanAll) : undefined), [vayNgoai])
  const tungLanMap = useMemo(() => {
    const m: Record<string, { goc: number; lai: number; n: number; nGoc: number; nLai: number }> = {}
    tungLanAll.forEach(r => {
      const x = m[r.hopDongId] ?? (m[r.hopDongId] = { goc: 0, lai: 0, n: 0, nGoc: 0, nLai: 0 })
      x.goc += r.goc; x.lai += r.lai; x.n++; if (r.goc > 0) x.nGoc++; if (r.lai > 0) x.nLai++
    })
    return m
  }, [tungLanAll])
  const psOf = (h: HopDongTinDung) => {
    if (!vayNgoai) return getPayStats(kyMap[h.id], h)
    const t = tungLanMap[h.id] ?? { goc: 0, lai: 0, n: 0, nGoc: 0, nLai: 0 }
    return {
      soKyGocDaTra: t.nGoc, soKyLaiDaTra: t.nLai, tongKyGoc: t.n, tongKyLai: t.n, tongKy: t.n,
      goc: t.goc, lai: t.lai, conLai: Math.max(0, h.soTienGiaiNgan - t.goc),
    }
  }

  const handleDelete = async (h: HopDongTinDung) => {
    if (!canDelete) return
    const label = h.soBoHoSo || h.soHopDong
    if (!confirm(`Xoá hợp đồng "${label}"? Toàn bộ lịch trả nợ liên quan sẽ bị xoá vĩnh viễn.`)) return
    setDeletingId(h.id)
    try {
      await deleteHopDong(h.id)
      if (selected?.id === h.id) setSelected(null)
    } finally {
      setDeletingId(null)
    }
  }

  useEffect(() => subscribeHopDong(setHopDongs, vayNgoai ? 'all' : entityFilter), [entityFilter, vayNgoai])

  useEffect(() => {
    const unsubs = hopDongs.map(h =>
      subscribeLichTraNo(h.id, rows => setKyMap(prev => ({ ...prev, [h.id]: rows })))
    )
    return () => unsubs.forEach(u => u && u())
  }, [hopDongs])

  useEffect(() => {
    if (!selected) { setKyList([]); return }
    return subscribeLichTraNo(selected.id, setKyList)
  }, [selected])

  useEffect(() => {
    if (!selected) return
    const fresh = hopDongs.find(h => h.id === selected.id)
    if (fresh) setSelected(fresh)
  }, [hopDongs]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Hạn mức khung: tách riêng, không tính lẫn vào các KPI/bảng của HĐ vay thông thường ──
  const khungList    = useMemo(() => hopDongs.filter(h => h.loaiHD === 'han-muc-khung'), [hopDongs])
  const nonKhungList = useMemo(() => hopDongs.filter(h => h.loaiHD !== 'han-muc-khung'), [hopDongs])
  // khungId → hạn mức khả dụng (tổng / đã dùng / còn lại)
  const khaDungMap = useMemo(() => {
    const map: Record<string, ReturnType<typeof tinhHanMucKhaDung>> = {}
    khungList.forEach(k => {
      const conCua = hopDongs.filter(h => h.hanMucKhungId === k.id)
      map[k.id] = tinhHanMucKhaDung(k, conCua, kyMap)
    })
    return map
  }, [khungList, hopDongs, kyMap])

  // Hạn mức tổng = HĐ vay độc lập + hạn mức khung (KHÔNG cộng thêm các bộ hồ sơ con — đã nằm trong khung)
  const tongHanMuc = useMemo(
    () => hopDongs.filter(h => !h.hanMucKhungId).reduce((s, h) => s + h.hanMuc, 0),
    [hopDongs],
  )
  const tongDuNo       = useMemo(() => nonKhungList.reduce((s, h) => s + h.soTienGiaiNgan, 0), [nonKhungList])
  const tongDuNoConLai = useMemo(
    () => nonKhungList.reduce((s, h) => s + psOf(h).conLai, 0),
    [nonKhungList, kyMap, tungLanMap, vayNgoai], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const laiSuatBQ = useMemo(() => {
    if (!nonKhungList.length) return 0
    return nonKhungList.reduce((s, h) => s + h.laiSuat, 0) / nonKhungList.length
  }, [nonKhungList])
  const soQuaHan = nonKhungList.filter(h => h.trangThai === 'qua-han').length

  // ── Bộ lọc / sắp xếp / nhóm (chỉ áp dụng tab Vay ngoài) ──
  const [fSearch, setFSearch]   = useState('')
  const [fNguoi, setFNguoi]     = useState('')
  const [fTT, setFTT]           = useState('')
  const [fTu, setFTu]           = useState('')   // ngày vay từ
  const [fDen, setFDen]         = useState('')   // ngày vay đến
  const [fDaoHan, setFDaoHan]   = useState<'' | '7' | '30' | 'qua'>('')
  const [fConNo, setFConNo]     = useState(false)
  // Sắp xếp nhiều cấp (tối đa 3): cấp 1 ưu tiên nhất, bằng nhau thì xét cấp 2, 3
  const MAX_SORT = 3
  type SortLv = { k: Exclude<SortKey, ''>; d: 'asc' | 'desc' }
  const [sorts, setSorts]       = useState<SortLv[]>([])
  const [sortOpen, setSortOpen] = useState(false)
  const [groupBy, setGroupBy]   = useState(false)
  const dangLoc = !!(fSearch || fNguoi || fTT || fTu || fDen || fDaoHan || fConNo)
  const resetLoc = () => { setFSearch(''); setFNguoi(''); setFTT(''); setFTu(''); setFDen(''); setFDaoHan(''); setFConNo(false) }
  const dirMacDinh = (k: Exclude<SortKey, ''>): 'asc' | 'desc' => (k === 'ten' || k === 'nguoi' || k === 'ngayVay' || k === 'daoHan' ? 'asc' : 'desc')
  // Bấm tiêu đề: sắp xếp theo cột đó (bấm lại = đảo chiều). Shift+bấm: thêm làm tiêu chí phụ.
  const clickSort = (k: Exclude<SortKey, ''>, shift: boolean) => setSorts(cur => {
    const i = cur.findIndex(x => x.k === k)
    if (shift) {
      if (i >= 0) return cur.map((x, j) => (j === i ? { ...x, d: x.d === 'asc' ? 'desc' : 'asc' } : x))
      return cur.length >= MAX_SORT ? [...cur.slice(0, MAX_SORT - 1), { k, d: dirMacDinh(k) }] : [...cur, { k, d: dirMacDinh(k) }]
    }
    if (i === 0) return cur.map((x, j) => (j === 0 ? { ...x, d: x.d === 'asc' ? 'desc' : 'asc' } : x))
    return [{ k, d: dirMacDinh(k) }]
  })
  const setLevel = (i: number, k: SortKey) => setSorts(cur => {
    if (!k) return cur.filter((_, j) => j !== i)
    const rest = cur.filter((x, j) => j !== i && x.k !== k)   // 1 cột chỉ xuất hiện 1 lần
    const lv: SortLv = { k, d: cur[i]?.d ?? dirMacDinh(k) }
    const at = Math.min(i, rest.length)
    return [...rest.slice(0, at), lv, ...rest.slice(at)].slice(0, MAX_SORT)
  })
  const toggleDir = (i: number) => setSorts(cur => cur.map((x, j) => (j === i ? { ...x, d: x.d === 'asc' ? 'desc' : 'asc' } : x)))
  const nguoiList = useMemo(
    () => Array.from(new Set(hopDongs.map(h => tenNguoiVay(h.soHopDong)))).sort((a, b) => a.localeCompare(b, 'vi')),
    [hopDongs],
  )
  const hienThi = useMemo(() => {
    if (!vayNgoai) return hopDongs
    const today = new Date().toISOString().slice(0, 10)
    const q = fSearch.trim().toLowerCase()
    let list = hopDongs.filter(h => {
      if (q && !`${h.soHopDong} ${h.nganHang ?? ''}`.toLowerCase().includes(q)) return false
      if (fNguoi && tenNguoiVay(h.soHopDong) !== fNguoi) return false
      if (fTT && h.trangThai !== fTT) return false
      const nv = (h.ngayKy ?? '').slice(0, 10), dh = (h.ngayDaoHan ?? '').slice(0, 10)
      if (fTu && (!nv || nv < fTu)) return false
      if (fDen && (!nv || nv > fDen)) return false
      if (fDaoHan === '7'  && !(dh && dh >= today && dh <= cong(today, 7)))  return false
      if (fDaoHan === '30' && !(dh && dh >= today && dh <= cong(today, 30))) return false
      if (fDaoHan === 'qua' && !(dh && dh < today && psOf(h).conLai > 0)) return false
      if (fConNo && psOf(h).conLai <= 0) return false
      return true
    })
    const val = (h: HopDongTinDung, k: SortKey): string | number => {
      switch (k) {
        case 'ngayVay':  return (h.ngayKy ?? '').slice(0, 10)
        case 'daoHan':   return (h.ngayDaoHan ?? '').slice(0, 10)
        case 'ten':      return h.soHopDong ?? ''
        case 'nguoi':    return tenNguoiVay(h.soHopDong)
        case 'hanMuc':   return h.hanMuc
        case 'giaiNgan': return h.soTienGiaiNgan
        case 'laiSuat':  return h.laiSuat
        case 'duNo':     return psOf(h).conLai
        default:         return ''
      }
    }
    const cmp = (a: string | number, b: string | number) =>
      typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'vi')
    if (sorts.length || groupBy) {
      list = [...list].sort((a, b) => {
        if (groupBy) {
          const g = tenNguoiVay(a.soHopDong).localeCompare(tenNguoiVay(b.soHopDong), 'vi')
          if (g) return g
        }
        for (const { k, d } of sorts) {
          const va = val(a, k), vb = val(b, k)
          if (va === vb) continue
          if (va === '') return 1           // ô trống luôn xuống cuối
          if (vb === '') return -1
          const c = cmp(va, vb)
          if (c) return d === 'asc' ? c : -c
        }
        return 0
      })
    }
    return list
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hopDongs, vayNgoai, fSearch, fNguoi, fTT, fTu, fDen, fDaoHan, fConNo, sorts, groupBy, kyMap, tungLanMap])
  // Subtotal theo người vay (khi bật "Nhóm theo người vay")
  const nhomSub = useMemo(() => {
    const m: Record<string, { n: number; gn: number; goc: number; lai: number; con: number }> = {}
    hienThi.forEach(h => {
      const k = tenNguoiVay(h.soHopDong), ps = psOf(h)
      const x = m[k] ?? (m[k] = { n: 0, gn: 0, goc: 0, lai: 0, con: 0 })
      x.n++; x.gn += h.soTienGiaiNgan; x.goc += ps.goc; x.lai += ps.lai; x.con += ps.conLai
    })
    return m
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hienThi, kyMap, tungLanMap])

  const kyDaTra        = kyList.filter(k => k.trangThai === 'da-tra')
  const soKyLaiDaTra   = kyDaTra.length
  const soKyGocDaTra   = kyDaTra.filter(k => (k.gocThucTra ?? k.gocTra) > 0).length
  const tongGocDaTra   = kyDaTra.reduce((s, k) => s + (k.gocThucTra ?? k.gocTra), 0)
  const tongLaiDaTra   = kyDaTra.reduce((s, k) => s + (k.laiThucTra ?? k.laiTra), 0)
  const kyConLai       = kyList.filter(k => k.trangThai !== 'da-tra').length
  const dunNoGocConLai = selected ? Math.max(0, selected.soTienGiaiNgan - tongGocDaTra) : 0
  const { tongKyGoc: detailTongKyGoc, tongKyLai: detailTongKyLai } =
    selected ? calcTongKy(selected, kyList) : { tongKyGoc: 0, tongKyLai: 0 }

  const { ref: fillRef, h: fillH } = useFillHeight([!!selected, khungOpen])
  const rootStyle = { display: 'flex', flexDirection: 'column', height: fillH, gap: 8, minHeight: 0 } as const
  const strip = { display: 'flex', flexWrap: 'wrap', gap: '8px 28px', padding: '8px 12px', borderTop: '1px solid #e2e8f0', alignItems: 'flex-start' } as const

  if (selected) {
    const khungCha = selected.hanMucKhungId ? hopDongs.find(h => h.id === selected.hanMucKhungId) : undefined
    const kdCha    = khungCha ? khaDungMap[khungCha.id] : null
    return (
      <div ref={fillRef} style={rootStyle}>
        {/* ── Header cố định: tiêu đề + chỉ số ── */}
        <div className="nh-card" style={{ marginBottom: 0, flex: '0 0 auto' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', flexWrap: 'wrap' }}>
            <button className="btn-ghost" onClick={() => setSelected(null)} style={{ fontSize: 12, padding: '4px 10px' }}>← Quay lại</button>
            <span className="nh-card-title">{selected.soBoHoSo || selected.soHopDong}</span>
            <span className={`nh-badge ${HD_BADGE[selected.trangThai]}`}>{HD_LABEL[selected.trangThai]}</span>
            <span style={{ fontSize: 11.5, color: 'var(--nh-muted)' }}>
              {selected.entity} · {selected.nganHang}{selected.chiNhanh ? ` · ${selected.chiNhanh}` : ''}
              {selected.nguoiVay ? ` · ${selected.nguoiVay}` : ''}
            </span>
            <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              {!vayNgoai && <GocCungEditor hopDong={selected} onSaved={() => {/* Firestore listener tự refresh */}} />}
              <button className="btn-ghost" style={{ padding: '4px 10px' }} onClick={() => { setEditing(selected); setFormOpen(true) }}>Sửa hợp đồng</button>
              {!vayNgoai && (
                <>
                  <button className="btn-ghost" style={{ padding: '4px 10px' }} onClick={() => exportHopDongDaiHanExcel(selected, kyList)}>
                    <FileSpreadsheet size={13} style={{ marginRight: 4, verticalAlign: -2 }} />Xuất Excel
                  </button>
                  <button className="btn-primary" style={{ padding: '4px 12px' }} onClick={() => setCoCauOpen(true)}>↻ Cơ cấu nợ</button>
                </>
              )}
              {canDelete && (
              <button className="btn-danger" style={{ padding: '4px 10px' }} disabled={deletingId === selected.id}
                onClick={() => handleDelete(selected)} title="Xoá hợp đồng">
                <Trash2 size={13} style={{ marginRight: 4, verticalAlign: -2 }} />{deletingId === selected.id ? 'Đang xoá...' : 'Xoá'}
              </button>
              )}
            </div>
          </div>

          {khungCha && (
            <div style={{ fontSize: 11.5, color: '#92600a', background: '#fffbf0', borderTop: '1px solid #D4A64A55', padding: '5px 12px' }}>
              🏦 Bộ hồ sơ giải ngân thuộc hạn mức khung <b>{khungCha.soHopDong}</b>
              {kdCha && ` · khả dụng: ${fmt(kdCha.khaDung)} đ / ${fmt(kdCha.tongHanMuc)} đ`}
            </div>
          )}

          {/* Vay ngoài: số vay / lãi suất / hạn trả hết đã hiện trong SoTraNoTungLan → không lặp ở đây */}
          {!vayNgoai && (<div style={strip}>
            <MiniStat label="Hạn mức" value={fmtTien(selected.hanMuc)} />
            <MiniStat label="Giải ngân" value={fmtTien(selected.soTienGiaiNgan)} />
            {selected.laiSuatLoai === 'tha-noi' ? (
              <>
                <MiniStat label="Lãi ưu đãi" value={`${selected.laiSuat}%/năm`} sub={`${selected.soThangUuDai} tháng`} />
                <MiniStat label="Lãi sau ưu đãi" value={`${selected.laiSuatSauUuDai}%/năm`} sub="thả nổi" />
              </>
            ) : (
              <MiniStat label="Lãi suất" value={`${selected.laiSuat}%/năm`} sub="cố định" />
            )}
            {!vayNgoai && <MiniStat label="Kỳ trả" value={selected.kyTra === 'monthly' ? 'Hàng tháng' : 'Hàng quý'} />}
            <MiniStat label="Đáo hạn" value={selected.ngayDaoHan} />
            {selected.gocTraCoDinh && <MiniStat label="Gốc cứng/kỳ (NH)" value={`${fmt(selected.gocTraCoDinh)} đ`} />}
          </div>)}

          {!vayNgoai && kyList.length > 0 && (
            <div style={{ ...strip, background: '#f8fafc' }}>
              <MiniStat label="Số kỳ đã trả" value={`Gốc ${soKyGocDaTra}/${detailTongKyGoc}`}
                sub={`Lãi ${soKyLaiDaTra}/${detailTongKyLai}${kyConLai > 0 ? ` · còn ${kyConLai}` : ' · hết'}`} color="#1C3557" />
              <MiniStat label="Gốc đã trả" value={fmtTien(tongGocDaTra)}
                sub={`${((tongGocDaTra / selected.soTienGiaiNgan) * 100 || 0).toFixed(1)}% dư nợ gốc`} color="#1C3557" />
              <MiniStat label="Dư nợ gốc còn lại" value={fmtTien(dunNoGocConLai)} color="#b91c1c" />
              <MiniStat label="Lãi đã trả" value={fmtTien(tongLaiDaTra)} sub={`Tổng đã trả ${fmtTien(tongGocDaTra + tongLaiDaTra)}`} color="#b45309" />
            </div>
          )}
        </div>

        {/* ── Lịch trả nợ: chỉ vùng này cuộn ── */}
        <div className="nh-card" style={fillCard}>
          {vayNgoai ? (
            <div style={{ flex: '1 1 0', minHeight: 0, overflow: 'auto' }}>
              <SoTraNoTungLan hopDong={selected} />
            </div>
          ) : (
            <div style={{ flex: '1 1 0', minHeight: 0, position: 'relative' }}>
              <LichTraNoTable hopDong={selected} rows={kyList} fill />
            </div>
          )}
        </div>

        <HopDongForm
          key={editing?.id ?? 'new'} open={formOpen}
          onClose={() => { setFormOpen(false); setEditing(null); setPresetKhungId(undefined) }}
          editing={editing} khungList={khungList} khaDungMap={khaDungMap} presetHanMucKhungId={presetKhungId} defaultEntity={vayNgoai ? VAY_NGOAI : undefined}
        />
        <CoCauDialog open={coCauOpen} onClose={() => setCoCauOpen(false)} hopDong={selected} kyList={kyList} />
      </div>
    )
  }

  // Tổng cộng cho dòng cuối bảng (chỉ HĐ vay thật, không tính khung — khớp KPI)
  const hienThiNK = hienThi.filter(h => h.loaiHD !== 'han-muc-khung')
  const tot = hienThiNK.reduce((a, h) => {
    const ps = psOf(h)
    a.gn += h.soTienGiaiNgan; a.goc += ps.goc; a.lai += ps.lai; a.con += ps.conLai; a.hm += h.hanMucKhungId ? 0 : h.hanMuc; a.ls += h.laiSuat
    return a
  }, { gn: 0, goc: 0, lai: 0, con: 0, hm: 0, ls: 0 })
  const khungTong = khungList.reduce((a, k) => {
    const kd = khaDungMap[k.id]
    if (kd) { a.hm += kd.tongHanMuc; a.dung += kd.daSuDung; a.kha += kd.khaDung }
    return a
  }, { hm: 0, dung: 0, kha: 0 })
  const sortTh = (k: Exclude<SortKey, ''>, style?: CSSProperties) =>
    vayNgoai ? { onClick: (e: RMouseEvent) => clickSort(k, e.shiftKey), style: { cursor: 'pointer', userSelect: 'none' as const, ...style }, title: 'Bấm để sắp xếp · Shift+bấm để thêm tiêu chí phụ' } : { style }
  const ind = (k: Exclude<SortKey, ''>) => {
    const i = sorts.findIndex(x => x.k === k)
    return vayNgoai && i >= 0 ? ` ${sorts[i].d === 'asc' ? '▲' : '▼'}${sorts.length > 1 ? i + 1 : ''}` : ''
  }
  const fInp = (extra?: CSSProperties): CSSProperties =>
    ({ font: 'inherit', fontSize: 12, padding: '4px 6px', border: '1px solid #cbd5e1', borderRadius: 6, background: '#fff', ...extra })

  return (
    <div ref={fillRef} style={rootStyle}>
      {/* ── Chỉ số tổng quan (1 dải gọn) ── */}
      <div className="nh-card" style={{ marginBottom: 0, flex: '0 0 auto' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 36px', padding: '8px 14px', alignItems: 'center' }}>
          <MiniStat label="Số hợp đồng" value={hopDongs.length} sub="Đang theo dõi" />
          <MiniStat label="Tổng hạn mức" value={fmtTien(tongHanMuc)} sub="Trên các hợp đồng" color="#1C3557" />
          <MiniStat label="Tổng dư nợ giải ngân" value={fmtTien(tongDuNo)} sub="Đã giải ngân" />
          <MiniStat label="Dư nợ gốc còn lại" value={fmtTien(tongDuNoConLai)} sub="Sau khi trừ gốc đã trả" color="#b91c1c" />
          <MiniStat label="Lãi suất bình quân" value={`${laiSuatBQ.toFixed(2)}%`}
            sub={soQuaHan > 0 ? `${soQuaHan} hợp đồng quá hạn` : 'Trung bình các HĐ'} color={soQuaHan > 0 ? '#8C1F1F' : undefined} />
        </div>
      </div>

      {khungList.length > 0 && (
        <div className="nh-card" style={{ marginBottom: 0, flex: '0 0 auto' }}>
          <button
            onClick={() => setKhungOpen(o => !o)}
            style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '7px 12px', border: 'none', background: '#fff', cursor: 'pointer', textAlign: 'left', flexWrap: 'wrap' }}
          >
            {khungOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            <span style={{ fontWeight: 700, fontSize: 13, color: 'var(--nh-navy)' }}>🏦 Hạn mức khung ({khungList.length})</span>
            <span style={{ fontSize: 12, color: 'var(--nh-muted)' }}>
              Tổng {fmtTien(khungTong.hm)} · Đã dùng <b style={{ color: '#b45309' }}>{fmtTien(khungTong.dung)}</b> · Khả dụng <b style={{ color: '#15803d' }}>{fmtTien(khungTong.kha)}</b>
            </span>
            <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--nh-muted)' }}>{khungOpen ? 'Thu gọn' : 'Mở rộng'}</span>
          </button>
          {khungOpen && (
        <div style={{ display: 'grid', gap: 10, padding: 10, borderTop: '1px solid #e2e8f0', maxHeight: '42vh', overflow: 'auto' }}>
          {khungList.map(k => {
            const kd = khaDungMap[k.id] ?? { tongHanMuc: k.hanMuc, daSuDung: 0, khaDung: k.hanMuc, soBoDangVay: 0 }
            const pct = kd.tongHanMuc > 0 ? Math.min(100, Math.round((kd.daSuDung / kd.tongHanMuc) * 100)) : 0
            const conCua = hopDongs.filter(h => h.hanMucKhungId === k.id)
            return (
              <div key={k.id} className="nh-card">
                <div className="nh-card-head">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 16 }}>🏦</span>
                    <span className="nh-card-title">{k.soHopDong} — Hạn mức khung</span>
                    <span style={{ fontSize: 11.5, color: 'var(--nh-muted)' }}>
                      {k.entity} · {k.nganHang}{k.chiNhanh ? ` · ${k.chiNhanh}` : ''}
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button className="btn-ghost" onClick={() => { setEditing(k); setFormOpen(true) }}>Sửa hạn mức</button>
                    <button
                      className="btn-primary"
                      onClick={() => { setPresetKhungId(k.id); setEditing(null); setFormOpen(true) }}
                    >
                      + Giải ngân bộ hồ sơ mới
                    </button>
                  </div>
                </div>
                <div className="nh-card-body">
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8, marginBottom: 10 }}>
                    <PayStat label="Tổng hạn mức" value={fmtTien(kd.tongHanMuc)} sub={`Hết hiệu lực: ${k.ngayDaoHan}`} color="#1C3557" />
                    <PayStat label="Đã sử dụng" value={fmtTien(kd.daSuDung)} sub={`${kd.soBoDangVay} bộ hồ sơ đang vay`} color="#b45309" />
                    <PayStat
                      label="Khả dụng"
                      value={fmtTien(kd.khaDung)}
                      sub={pct >= 90 ? '⚠️ Gần chạm hạn mức' : 'Có thể giải ngân tiếp'}
                      color={pct >= 90 ? '#b91c1c' : '#15803d'}
                    />
                  </div>
                  <div style={{ height: 8, background: '#e2e8f0', borderRadius: 4, overflow: 'hidden', marginBottom: 12 }}>
                    <div style={{ width: `${pct}%`, height: '100%', background: pct >= 90 ? '#b91c1c' : '#D4A64A', transition: 'width .3s' }} />
                  </div>
                  {conCua.length === 0 ? (
                    <div style={{ fontSize: 12, color: 'var(--nh-muted2)', padding: '8px 0' }}>
                      Chưa có bộ hồ sơ giải ngân nào — bấm “+ Giải ngân bộ hồ sơ mới” để bắt đầu rút vốn.
                    </div>
                  ) : (
                    <div style={{ overflowX: 'auto' }}>
                      <table className="nh-tbl" style={{ minWidth: 640 }}>
                        <thead>
                          <tr>
                            <th>Bộ hồ sơ</th>
                            <th>Ngày giải ngân</th>
                            <th>Ngày đáo hạn</th>
                            <th className="r">Giải ngân</th>
                            <th className="r">Dư nợ hiện tại</th>
                            <th>Trạng thái</th>
                          </tr>
                        </thead>
                        <tbody>
                          {conCua.map(bo => {
                            const duNo = tinhDuNoHienTai(kyMap[bo.id] ?? [])
                            return (
                              <tr key={bo.id} style={{ cursor: 'pointer' }} onClick={() => setSelected(bo)}>
                                <td style={{ fontWeight: 700, color: 'var(--nh-navy)' }}>{bo.soBoHoSo || bo.soHopDong}</td>
                                <td>{bo.ngayKy}</td>
                                <td>{bo.ngayDaoHan}</td>
                                <td className="r">{fmtTien(bo.soTienGiaiNgan)}</td>
                                <td className="r" style={{ fontWeight: 700, color: duNo > 0 ? '#b91c1c' : '#15803d' }}>
                                  {fmtTien(duNo)}
                                </td>
                                <td><span className={`nh-badge ${HD_BADGE[bo.trangThai]}`}>{HD_LABEL[bo.trangThai]}</span></td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
          )}
        </div>
      )}

      <div style={{ display: 'flex', gap: 6, flex: '0 0 auto' }}>
        <button
          className="btn-ghost"
          onClick={() => setView('ds')}
          style={view === 'ds' ? { background: 'var(--nh-navy)', color: '#fff', borderColor: 'var(--nh-navy)' } : undefined}
        >
          Danh sách hợp đồng
        </button>
        <button
          className="btn-ghost"
          onClick={() => setView('tong-hop')}
          style={view === 'tong-hop' ? { background: 'var(--nh-navy)', color: '#fff', borderColor: 'var(--nh-navy)' } : undefined}
        >
          Lịch trả nợ tổng hợp
        </button>
      </div>

      {view === 'tong-hop' && (
        <div className="nh-card" style={{ ...fillCard, padding: 10 }}>
          <LichTraNoTongHop
            hopDongs={nonKhungList}
            kyMap={kyMap}
            fmtTien={fmtTien}
            onOpenHopDong={h => setSelected(h)}
          />
        </div>
      )}

      {view === 'ds' && (
      <div className="nh-card" style={fillCard}>
        <div className="nh-card-head" style={{ flex: '0 0 auto' }}>
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
            {vayNgoai ? (
              <span style={{ fontWeight: 700, fontSize: 13, color: 'var(--nh-navy)' }}>🤝 Các khoản Vay ngoài ({dangLoc ? `${hienThi.length}/${hopDongs.length}` : hopDongs.length})</span>
            ) : ENTITY_TABS.map(t => (
              <button
                key={t}
                onClick={() => setEntityFilter(t)}
                className="btn-ghost"
                style={entityFilter === t ? { background: 'var(--nh-navy)', color: '#fff', borderColor: 'var(--nh-navy)' } : undefined}
              >
                {t === 'all' ? 'Tất cả' : t}
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              className="btn-ghost"
              disabled={hienThi.length === 0}
              onClick={() => exportDanhSachHopDongDaiHanExcel(
                hienThi, kyMap, undefined,
                Object.fromEntries(hienThi.map(h => [h.id, psOf(h)])),
                vayNgoai
                  ? tungLanAll.reduce<Record<string, Record<string, unknown>[]>>((m, r) => {
                      (m[r.hopDongId] ??= []).push(r as unknown as Record<string, unknown>); return m
                    }, {})
                  : undefined,
              )}
            >
              <FileSpreadsheet size={13} style={{ marginRight: 4, verticalAlign: -2 }} />
              Xuất Excel
            </button>
            <button className="btn-primary" onClick={() => { setEditing(null); setFormOpen(true) }}>+ Thêm hợp đồng</button>
          </div>
        </div>
        {vayNgoai && (
          <div style={{ flex: '0 0 auto', display: 'flex', flexWrap: 'wrap', gap: '6px 10px', alignItems: 'center', padding: '6px 12px', borderBottom: '1px solid #e2e8f0', background: '#f8fafc', fontSize: 12 }}>
            <input value={fSearch} onChange={e => setFSearch(e.target.value)} placeholder="🔍 Tìm số hợp đồng..." style={fInp({ width: 170 })} />
            <select value={fNguoi} onChange={e => setFNguoi(e.target.value)} style={fInp()}>
              <option value="">Tất cả người vay</option>
              {nguoiList.map(n => <option key={n} value={n}>{n}</option>)}
            </select>
            <select value={fTT} onChange={e => setFTT(e.target.value)} style={fInp()}>
              <option value="">Mọi trạng thái</option>
              {(Object.keys(HD_LABEL) as (keyof typeof HD_LABEL)[]).map(k => <option key={k} value={k}>{HD_LABEL[k]}</option>)}
            </select>
            <span style={{ color: '#64748b' }}>Ngày vay</span>
            <input type="date" value={fTu} onChange={e => setFTu(e.target.value)} style={fInp()} />
            <span style={{ color: '#64748b' }}>→</span>
            <input type="date" value={fDen} onChange={e => setFDen(e.target.value)} style={fInp()} />
            <select value={fDaoHan} onChange={e => setFDaoHan(e.target.value as '' | '7' | '30' | 'qua')} style={fInp()}>
              <option value="">Đáo hạn: tất cả</option>
              <option value="7">Đáo hạn trong 7 ngày</option>
              <option value="30">Đáo hạn trong 30 ngày</option>
              <option value="qua">Đã quá hạn còn nợ</option>
            </select>
            <label style={{ display: 'flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
              <input type="checkbox" checked={fConNo} onChange={e => setFConNo(e.target.checked)} /> Còn dư nợ
            </label>
            <span style={{ borderLeft: '1px solid #cbd5e1', height: 18 }} />
            <button className="btn-ghost" onClick={() => setSortOpen(o => !o)}
              style={sorts.length ? { borderColor: '#1C3557', color: '#1C3557', fontWeight: 700 } : undefined}>
              ⇅ Sắp xếp{sorts.length ? ` (${sorts.length})` : ''}
            </button>
            {sortOpen && [0, 1, 2].map(i => {
              if (i > sorts.length) return null   // chỉ hiện cấp kế tiếp khi cấp trước đã chọn
              const cur = sorts[i]
              return (
                <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <span style={{ color: '#64748b' }}>{i === 0 ? 'Theo' : 'rồi theo'}</span>
                  <select value={cur?.k ?? ''} onChange={e => setLevel(i, e.target.value as SortKey)} style={fInp()}>
                    <option value="">{i === 0 ? '— không —' : '— thêm tiêu chí —'}</option>
                    {(Object.keys(SORT_LABEL) as Exclude<SortKey, ''>[]).map(k => <option key={k} value={k}>{SORT_LABEL[k]}</option>)}
                  </select>
                  {cur && <button className="btn-ghost" onClick={() => toggleDir(i)} title="Đổi chiều">{cur.d === 'asc' ? '↑ Tăng' : '↓ Giảm'}</button>}
                </span>
              )
            })}
            {sorts.length > 0 && <button className="btn-ghost" onClick={() => setSorts([])}>✕ Bỏ sắp xếp</button>}
            <label style={{ display: 'flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
              <input type="checkbox" checked={groupBy} onChange={e => setGroupBy(e.target.checked)} /> Nhóm theo người vay
            </label>
            {dangLoc && <button className="btn-ghost" onClick={resetLoc}>✕ Xoá lọc</button>}
          </div>
        )}
        <div className="nh-card-body nhp-stick" style={{ padding: 0, flex: '1 1 0', minHeight: 0, overflow: 'auto' }}>
          <table className="nh-tbl" style={{ minWidth: 1100 }}>
            <thead>
              <tr>
                <th {...sortTh('ten')}>Số hợp đồng{ind('ten')}</th>
                <th>Pháp nhân</th>
                <th>Ngân hàng</th>
                <th className="r" {...sortTh('hanMuc')}>Hạn mức{ind('hanMuc')}</th>
                <th className="r" {...sortTh('giaiNgan')}>Giải ngân{ind('giaiNgan')}</th>
                <th className="r" {...sortTh('laiSuat')}>Lãi suất{ind('laiSuat')}</th>
                <th className="r" style={{ whiteSpace: 'nowrap' }}>
                  <div>Kỳ gốc đã trả</div>
                  <div style={{ fontWeight: 400, opacity: 0.7, fontSize: 10 }}>/ Kỳ lãi đã trả</div>
                </th>
                <th className="r">Gốc đã trả</th>
                <th className="r">Lãi đã trả</th>
                <th className="r" {...sortTh('duNo')}>Dư nợ gốc còn lại{ind('duNo')}</th>
                <th {...sortTh('ngayVay', { whiteSpace: 'nowrap' })}>Ngày vay{ind('ngayVay')}</th>
                <th {...sortTh('daoHan', { whiteSpace: 'nowrap' })}>Đáo hạn{ind('daoHan')}</th>
                <th>Trạng thái</th>
                <th style={{ whiteSpace: 'nowrap' }}>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {hienThi.map((h, i) => {
                const ps = psOf(h)
                const nguoi = tenNguoiVay(h.soHopDong)
                const dauNhom = vayNgoai && groupBy && (i === 0 || tenNguoiVay(hienThi[i - 1].soHopDong) !== nguoi)
                const sub = nhomSub[nguoi]
                return (
                  <Fragment key={h.id}>
                  {dauNhom && sub && (
                    <tr style={{ background: '#eef2f7', fontWeight: 700, color: '#1C3557' }}>
                      <td colSpan={5}>👤 {nguoi} <span style={{ fontWeight: 400, color: '#64748b' }}>· {sub.n} hợp đồng</span></td>
                      <td></td><td></td>
                      <td className="r" style={{ whiteSpace: 'nowrap' }}>{fmtTien(sub.goc)}</td>
                      <td className="r" style={{ whiteSpace: 'nowrap', color: '#b45309' }}>{fmtTien(sub.lai)}</td>
                      <td className="r" style={{ whiteSpace: 'nowrap', color: '#b91c1c' }}>{fmtTien(sub.con)}</td>
                      <td colSpan={4}></td>
                    </tr>
                  )}
                  <tr style={{ cursor: 'pointer' }} onClick={() => setSelected(h)}>
                    <td style={{ fontWeight: 700, color: 'var(--nh-navy)' }}>
                      {h.soHopDong}
                      {h.gocTraCoDinh && (
                        <span style={{ marginLeft: 4, fontSize: 10, color: '#92600a', background: '#fffbf0', border: '1px solid #D4A64A55', borderRadius: 4, padding: '1px 4px' }}>
                          🏦 cứng
                        </span>
                      )}
                    </td>
                    <td>{h.entity}</td>
                    <td>{h.nganHang}{h.chiNhanh ? ` · ${h.chiNhanh}` : ''}</td>
                    <td className="r">{fmtTien(h.hanMuc)}</td>
                    <td className="r">{fmtTien(h.soTienGiaiNgan)}</td>
                    <td className="r">
                      {h.laiSuat}%
                      {h.laiSuatLoai === 'tha-noi' && h.laiSuatSauUuDai != null && (
                        <div style={{ fontSize: 10, color: 'var(--nh-muted)', whiteSpace: 'nowrap' }}>
                          → {h.laiSuatSauUuDai}% sau {h.soThangUuDai}th
                        </div>
                      )}
                    </td>
                    <td className="r" style={{ whiteSpace: 'nowrap' }}>
                      {vayNgoai ? (
                        ps.tongKy > 0 ? <div style={{ fontWeight: 700, color: '#1C3557', fontSize: 12 }}>{ps.tongKy} lần</div> : '—'
                      ) : ps.tongKy > 0 ? (
                        <>
                          <div style={{ fontWeight: 700, color: '#1C3557', fontSize: 12 }}>
                            {ps.soKyGocDaTra} / {ps.tongKyGoc}
                          </div>
                          <div style={{ fontSize: 10.5, color: '#6b7280' }}>
                            lãi: {ps.soKyLaiDaTra} / {ps.tongKyLai}
                          </div>
                        </>
                      ) : '—'}
                    </td>
                    <td className="r" style={{ whiteSpace: 'nowrap', color: '#1C3557', fontWeight: 600 }}>
                      {ps.soKyGocDaTra > 0 ? fmtTien(ps.goc) : '—'}
                    </td>
                    <td className="r" style={{ whiteSpace: 'nowrap', color: '#b45309', fontWeight: 600 }}>
                      {ps.soKyLaiDaTra > 0 ? fmtTien(ps.lai) : '—'}
                    </td>
                    <td className="r" style={{ whiteSpace: 'nowrap', color: '#b91c1c', fontWeight: 700 }}>
                      {fmtTien(ps.conLai)}
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>{fmtNgay(h.ngayKy)}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{fmtNgay(h.ngayDaoHan)}</td>
                    <td><span className={`nh-badge ${HD_BADGE[h.trangThai]}`}>{HD_LABEL[h.trangThai]}</span></td>
                    <td onClick={e => e.stopPropagation()}>
                      {canDelete && (
                      <button
                        className="btn-danger"
                        disabled={deletingId === h.id}
                        onClick={() => handleDelete(h)}
                        title="Xoá hợp đồng"
                        style={{ padding: '4px 8px' }}
                      >
                        <Trash2 size={13} />
                      </button>
                      )}
                    </td>
                  </tr>
                  </Fragment>
                )
              })}
              {hienThi.length === 0 && (
                <tr><td colSpan={14} style={{ textAlign: 'center', color: 'var(--nh-muted2)', padding: 24 }}>
                  {hopDongs.length > 0 ? 'Không có hợp đồng nào khớp bộ lọc.' : 'Chưa có hợp đồng tín dụng nào.'}
                </td></tr>
              )}
            </tbody>
            {hienThi.length > 0 && (
              <tfoot>
                <tr>
                  <td colSpan={3} style={{ textAlign: 'right', color: 'var(--nh-muted)', paddingRight: 12 }}>
                    Tổng cộng{dangLoc ? ' (đã lọc)' : ''} ({hienThiNK.length} hợp đồng vay{khungList.length > 0 && !dangLoc ? ` · ${khungList.length} khung` : ''})
                  </td>
                  <td className="r" style={{ whiteSpace: 'nowrap' }}>{fmtTien(tot.hm)}</td>
                  <td className="r" style={{ whiteSpace: 'nowrap' }}>{fmtTien(tot.gn)}</td>
                  <td className="r">{(hienThiNK.length ? tot.ls / hienThiNK.length : 0).toFixed(2)}%<div style={{ fontSize: 10, fontWeight: 400, color: 'var(--nh-muted)' }}>bình quân</div></td>
                  <td></td>
                  <td className="r" style={{ whiteSpace: 'nowrap', color: '#1C3557' }}>{fmtTien(tot.goc)}</td>
                  <td className="r" style={{ whiteSpace: 'nowrap', color: '#b45309' }}>{fmtTien(tot.lai)}</td>
                  <td className="r" style={{ whiteSpace: 'nowrap', color: '#b91c1c' }}>{fmtTien(tot.con)}</td>
                  <td colSpan={4}></td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
      )}

      <HopDongForm
        key={editing?.id ?? 'new'} open={formOpen}
        onClose={() => { setFormOpen(false); setEditing(null); setPresetKhungId(undefined) }}
        editing={editing} khungList={khungList} khaDungMap={khaDungMap} presetHanMucKhungId={presetKhungId} defaultEntity={vayNgoai ? VAY_NGOAI : undefined}
      />
    </div>
  )
}

function PayStat({ label, value, sub, color }: { label: string; value: string; sub: string; color: string }) {
  return (
    <div style={{
      background: '#f8fafc',
      border: '1px solid #e2e8f0',
      borderRadius: 8,
      padding: '10px 14px',
    }}>
      <div style={{ fontSize: 10.5, color: 'var(--nh-muted)', marginBottom: 3, fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
        {label}
      </div>
      <div style={{ fontSize: 14, fontWeight: 700, color, lineHeight: 1.3 }}>{value}</div>
      <div style={{ fontSize: 11, color: 'var(--nh-muted)', marginTop: 2 }}>{sub}</div>
    </div>
  )
}