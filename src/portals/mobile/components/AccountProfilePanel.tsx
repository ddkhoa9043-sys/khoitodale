import React, { useEffect, useState } from 'react';
import { Check, Eye, EyeOff, KeyRound, Mail, Phone, ShieldCheck, User } from 'lucide-react';
import { apiRequest } from '../../../lib/api';

export interface CustomerAccountInfo {
  MaTK: string;
  HoTen: string;
  SDT: string;
  Email: string | null;
  NgayTao?: string | null;
}

export function AccountProfilePanel({
  account,
  onUpdated,
  onNotify,
}: {
  account: CustomerAccountInfo;
  onUpdated: () => Promise<void> | void;
  onNotify: (type: 'ok' | 'err', msg: string) => void;
}) {
  const [hoTen, setHoTen] = useState(account.HoTen);
  const [email, setEmail] = useState(account.Email ?? '');
  const [profileBusy, setProfileBusy] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [pwBusy, setPwBusy] = useState(false);
  const [pwFeedback, setPwFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  useEffect(() => {
    setHoTen(account.HoTen);
    setEmail(account.Email ?? '');
  }, [account.MaTK, account.HoTen, account.Email]);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    const trimmedName = hoTen.trim();
    if (!trimmedName) {
      onNotify('err', 'Vui lòng nhập họ và tên.');
      return;
    }
    setProfileBusy(true);
    try {
      await apiRequest(`/api/customer/${encodeURIComponent(account.MaTK)}/profile`, {
        method: 'PATCH',
        body: {
          hoTen: trimmedName,
          email: email.trim(),
        },
      });
      await onUpdated();
      onNotify('ok', 'Đã lưu thay đổi thông tin cá nhân.');
    } catch (err: any) {
      onNotify('err', err?.message || 'Không thể cập nhật thông tin tài khoản.');
    } finally {
      setProfileBusy(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwFeedback(null);

    if (!currentPassword || !newPassword) {
      setPwFeedback({ ok: false, msg: 'Vui lòng nhập đầy đủ mật khẩu hiện tại và mật khẩu mới.' });
      return;
    }
    if (newPassword.length < 6) {
      setPwFeedback({ ok: false, msg: 'Mật khẩu mới cần có ít nhất 6 ký tự.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwFeedback({ ok: false, msg: 'Mật khẩu xác nhận chưa trùng khớp với mật khẩu mới.' });
      return;
    }

    setPwBusy(true);
    try {
      await apiRequest(`/api/customer/${encodeURIComponent(account.MaTK)}/password`, {
        method: 'POST',
        body: {
          currentPassword,
          newPassword,
        },
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwFeedback({ ok: true, msg: 'Đổi mật khẩu thành công. Sử dụng mật khẩu mới cho lần đăng nhập sau.' });
      onNotify('ok', 'Đã cập nhật mật khẩu đăng nhập.');
    } catch (err: any) {
      const msg = err?.message || 'Không thể đổi mật khẩu. Vui lòng kiểm tra lại mật khẩu hiện tại.';
      setPwFeedback({ ok: false, msg });
      onNotify('err', msg);
    } finally {
      setPwBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Panel 1: Thông tin cá nhân */}
      <form
        onSubmit={handleSaveProfile}
        className="rounded-2xl border border-[var(--border-subtle)] bg-white p-5 space-y-4"
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] pb-3.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--surface-subtle)] text-[var(--wayfinding-dark)]">
            <User className="h-4.5 w-4.5" />
          </span>
          <div>
            <h3 className="text-[15.5px] font-bold text-[var(--text-primary)]">Thông tin cá nhân</h3>
            <p className="text-[12px] text-[var(--text-secondary)]">
              Dùng để liên hệ khi cần hỗ trợ tại tầng hầm
            </p>
          </div>
        </div>

        {/* Thông tin chỉ đọc */}
        <div className="grid grid-cols-2 gap-3 rounded-xl bg-[var(--surface-page)] p-3.5 border border-[var(--border-subtle)]/80">
          <div>
            <div className="flex items-center gap-1 text-[11px] font-medium text-[var(--text-secondary)]">
              <Phone className="h-3 w-3" />
              Số điện thoại đăng nhập
            </div>
            <div className="mt-1 font-mono-code text-[13.5px] font-bold text-[var(--text-primary)]">
              {account.SDT}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-medium text-[var(--text-secondary)]">
              {account.NgayTao ? 'Ngày tạo tài khoản' : 'Mã tài khoản'}
            </div>
            <div className="mt-1 font-mono-code text-[13.5px] font-medium text-[var(--text-primary)]">
              {account.NgayTao || account.MaTK}
            </div>
          </div>
        </div>

        <div>
          <label
            htmlFor="profile-hoten"
            className="mb-1.5 block text-[12.5px] font-semibold text-[var(--text-primary)]"
          >
            Họ và tên *
          </label>
          <input
            id="profile-hoten"
            type="text"
            required
            value={hoTen}
            onChange={(e) => setHoTen(e.target.value)}
            placeholder="Nhập họ và tên chủ xe"
            className="h-12 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-page)] px-3.5 text-[16px] text-[var(--text-primary)] outline-none transition-colors focus:border-[var(--wayfinding-dark)] focus:bg-white"
          />
        </div>

        <div>
          <label
            htmlFor="profile-email"
            className="mb-1.5 flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--text-primary)]"
          >
            <Mail className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
            <span>Email nhận thông báo</span>
          </label>
          <input
            id="profile-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="VD: nguyenvana@gmail.com"
            className="h-12 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-page)] px-3.5 text-[16px] text-[var(--text-primary)] outline-none transition-colors focus:border-[var(--wayfinding-dark)] focus:bg-white"
          />
        </div>

        <button
          type="submit"
          disabled={profileBusy}
          className="btn-press flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[var(--action-primary)] text-[14.5px] font-semibold text-[var(--text-primary)] hover:bg-[var(--action-primary-pressed)] disabled:opacity-60"
        >
          <Check className="h-4 w-4" />
          <span>{profileBusy ? 'Đang lưu thông tin...' : 'Lưu thay đổi hồ sơ'}</span>
        </button>
      </form>

      {/* Panel 2: Bảo mật & Đổi mật khẩu */}
      <form
        onSubmit={handleChangePassword}
        className="rounded-2xl border border-[var(--border-subtle)] bg-white p-5 space-y-4"
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] pb-3.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--wayfinding-dark)] text-[var(--action-primary)]">
            <KeyRound className="h-4.5 w-4.5" />
          </span>
          <div>
            <h3 className="text-[15.5px] font-bold text-[var(--text-primary)]">Bảo mật &amp; Mật khẩu</h3>
            <p className="text-[12px] text-[var(--text-secondary)]">
              Cập nhật mật khẩu định kỳ để bảo vệ tài khoản gửi xe
            </p>
          </div>
        </div>

        <div>
          <label
            htmlFor="pw-current"
            className="mb-1.5 block text-[12.5px] font-semibold text-[var(--text-primary)]"
          >
            Mật khẩu hiện tại *
          </label>
          <div className="relative">
            <input
              id="pw-current"
              type={showCurrent ? 'text' : 'password'}
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Nhập mật khẩu đang dùng"
              className="h-12 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-page)] pl-3.5 pr-12 text-[16px] text-[var(--text-primary)] outline-none transition-colors focus:border-[var(--wayfinding-dark)] focus:bg-white"
            />
            <button
              type="button"
              onClick={() => setShowCurrent((v) => !v)}
              aria-label="Hiện hoặc ẩn mật khẩu hiện tại"
              className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              {showCurrent ? <Eye className="h-4.5 w-4.5" /> : <EyeOff className="h-4.5 w-4.5" />}
            </button>
          </div>
        </div>

        <div>
          <label
            htmlFor="pw-new"
            className="mb-1.5 block text-[12.5px] font-semibold text-[var(--text-primary)]"
          >
            Mật khẩu mới *
          </label>
          <div className="relative">
            <input
              id="pw-new"
              type={showNew ? 'text' : 'password'}
              required
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Tối thiểu 6 ký tự"
              className="h-12 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-page)] pl-3.5 pr-12 text-[16px] text-[var(--text-primary)] outline-none transition-colors focus:border-[var(--wayfinding-dark)] focus:bg-white"
            />
            <button
              type="button"
              onClick={() => setShowNew((v) => !v)}
              aria-label="Hiện hoặc ẩn mật khẩu mới"
              className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              {showNew ? <Eye className="h-4.5 w-4.5" /> : <EyeOff className="h-4.5 w-4.5" />}
            </button>
          </div>
        </div>

        <div>
          <label
            htmlFor="pw-confirm"
            className="mb-1.5 block text-[12.5px] font-semibold text-[var(--text-primary)]"
          >
            Nhập lại mật khẩu mới *
          </label>
          <div className="relative">
            <input
              id="pw-confirm"
              type={showConfirm ? 'text' : 'password'}
              required
              minLength={6}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Nhập lại mật khẩu mới"
              className="h-12 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-page)] pl-3.5 pr-12 text-[16px] text-[var(--text-primary)] outline-none transition-colors focus:border-[var(--wayfinding-dark)] focus:bg-white"
            />
            <button
              type="button"
              onClick={() => setShowConfirm((v) => !v)}
              aria-label="Hiện hoặc ẩn xác nhận mật khẩu mới"
              className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              {showConfirm ? <Eye className="h-4.5 w-4.5" /> : <EyeOff className="h-4.5 w-4.5" />}
            </button>
          </div>
        </div>

        {pwFeedback && (
          <div
            className={`rounded-xl px-3.5 py-2.5 text-[12.5px] font-medium ${
              pwFeedback.ok
                ? 'bg-[#DCFCE7] text-[#15803D]'
                : 'bg-[#FEE2E2] text-[#B91C1C]'
            }`}
          >
            {pwFeedback.msg}
          </div>
        )}

        <button
          type="submit"
          disabled={pwBusy}
          className="btn-press flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[var(--wayfinding-dark)] text-[14.5px] font-semibold text-white hover:bg-[var(--wayfinding-panel)] disabled:opacity-60"
        >
          <ShieldCheck className="h-4 w-4 text-[var(--action-primary)]" />
          <span>{pwBusy ? 'Đang cập nhật...' : 'Đổi mật khẩu'}</span>
        </button>
      </form>
    </div>
  );
}
