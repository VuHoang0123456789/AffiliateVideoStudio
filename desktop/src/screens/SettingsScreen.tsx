import React, { useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, Save } from 'lucide-react';
import { studioApi, StudioSettings } from '../api/client';

export const SettingsScreen: React.FC = () => {
  const [form, setForm] = useState<StudioSettings | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    studioApi.getSettings().then(setForm).catch(console.error);
  }, []);

  if (!form) {
    return <div className="p-8 text-sm text-slate-400">Đang tải cấu hình...</div>;
  }

  const handleSave = async () => {
    setSaved(false);
    const res = await studioApi.saveSettings(form);
    setForm(res);
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  };

  return (
    <div className="h-full overflow-y-auto p-6 bg-slate-950">
      <div className="max-w-3xl mx-auto space-y-6">
        <div>
          <h2 className="text-xl font-extrabold text-slate-100">
            Cài đặt AI & Tài khoản Affiliate API
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Tất cả khóa API được lưu cục bộ trong <code>workspace/settings.json</code> trên máy tính của bạn.
          </p>
        </div>

        {/* Section 1: AI Script Provider */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
          <h3 className="text-sm font-extrabold text-amber-400">
            1. AI Viết Kịch Bản (Tiết kiệm token — chỉ gửi Text sản phẩm)
          </h3>

          <div className="grid grid-cols-2 gap-3">
            <button
              onClick={() => setForm({ ...form, llm_provider: 'gemini' })}
              className={`p-3 rounded-xl border text-left text-xs font-bold transition ${
                form.llm_provider === 'gemini'
                  ? 'bg-amber-500/15 border-amber-500 text-amber-300'
                  : 'bg-slate-950 border-slate-800 text-slate-400'
              }`}
            >
              Google Gemini API (Khuyên dùng — Có Free Tier)
            </button>
            <button
              onClick={() => setForm({ ...form, llm_provider: 'openai' })}
              className={`p-3 rounded-xl border text-left text-xs font-bold transition ${
                form.llm_provider === 'openai'
                  ? 'bg-sky-500/15 border-sky-500 text-sky-300'
                  : 'bg-slate-950 border-slate-800 text-slate-400'
              }`}
            >
              OpenAI / DeepSeek / Groq / OpenRouter Compatible
            </button>
          </div>

          {form.llm_provider === 'gemini' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="text-slate-400 block mb-1">Gemini API Key</label>
                <input
                  type="password"
                  value={form.gemini_api_key}
                  onChange={(e) => setForm({ ...form, gemini_api_key: e.target.value })}
                  placeholder="AIzaSy..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-slate-100"
                />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Gemini Model</label>
                <input
                  type="text"
                  value={form.gemini_model}
                  onChange={(e) => setForm({ ...form, gemini_model: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-slate-100"
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="text-slate-400 block mb-1">Base URL</label>
                <input
                  type="text"
                  value={form.openai_base_url}
                  onChange={(e) => setForm({ ...form, openai_base_url: e.target.value })}
                  placeholder="https://api.openai.com/v1"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-slate-100"
                />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">API Key</label>
                <input
                  type="password"
                  value={form.openai_api_key}
                  onChange={(e) => setForm({ ...form, openai_api_key: e.target.value })}
                  placeholder="sk-..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-slate-100"
                />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Model</label>
                <input
                  type="text"
                  value={form.openai_model}
                  onChange={(e) => setForm({ ...form, openai_model: e.target.value })}
                  placeholder="gpt-4o-mini"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-slate-100"
                />
              </div>
            </div>
          )}
        </div>

        {/* Section 2: Affiliate API Credentials (Mode 2) */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
          <h3 className="text-sm font-extrabold text-emerald-400 flex items-center gap-2">
            <KeyRound className="w-4 h-4" />
            2. Tài khoản Affiliate Open API (Dùng cho Chế độ "Có tài khoản" khi tìm SP)
          </h3>
          <p className="text-xs text-slate-400">
            Không bắt buộc! Nếu để trống, bạn vẫn dùng chế độ <b>Không cần tài khoản (Trình duyệt sàn trực tiếp)</b> bình thường.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="text-slate-400 block mb-1">Shopee Affiliate App ID</label>
              <input
                type="text"
                value={form.shopee_app_id}
                onChange={(e) => setForm({ ...form, shopee_app_id: e.target.value })}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-slate-100"
              />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Shopee Affiliate Secret</label>
              <input
                type="password"
                value={form.shopee_app_secret}
                onChange={(e) => setForm({ ...form, shopee_app_secret: e.target.value })}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-slate-100"
              />
            </div>
            <div className="md:col-span-2">
              <label className="text-slate-400 block mb-1">
                AccessTrade / TikTok Shop Datafeed API Token
              </label>
              <input
                type="password"
                value={form.accesstrade_token}
                onChange={(e) => setForm({ ...form, accesstrade_token: e.target.value })}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-slate-100"
              />
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={handleSave}
            className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs px-5 py-3 rounded-xl flex items-center gap-2"
          >
            <Save className="w-4 h-4" />
            Lưu toàn bộ cài đặt
          </button>
          {saved && (
            <span className="text-xs font-bold text-emerald-400 flex items-center gap-1">
              <CheckCircle2 className="w-4 h-4" />
              Đã lưu thành công!
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
