import { useState } from 'react';
import { Check, Plus, ShieldCheck } from 'lucide-react';
import { CEFR_LEVELS } from '../domain/curriculum';
import { UI_COPY } from '../domain/i18n';
import type {
  CefrLevel,
  ModerationReport,
  ThemeMode,
  UiLanguage,
  UserProfile,
  VocabWord,
} from '../domain/types';

interface ProfileViewProps {
  lang: UiLanguage;
  theme: ThemeMode;
  profile: UserProfile;
  isSignedIn: boolean;
  onUpdateProfile: (updates: Partial<UserProfile>) => Promise<void>;
  onChangeLanguage: (lang: UiLanguage) => void;
  onChangeTheme: (theme: ThemeMode) => void;
}

export function ProfileView({
  lang,
  theme,
  profile,
  isSignedIn,
  onUpdateProfile,
  onChangeLanguage,
  onChangeTheme,
}: ProfileViewProps) {
  const t = UI_COPY[lang];
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [level, setLevel] = useState<CefrLevel>(profile.level);
  const [dailyGoalMinutes, setDailyGoalMinutes] = useState<5 | 10 | 15>(profile.dailyGoalMinutes);
  const [nativeLanguage, setNativeLanguage] = useState(profile.nativeLanguage);
  const [savedNotice, setSavedNotice] = useState(false);
  const [billingNotice, setBillingNotice] = useState(false);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    await onUpdateProfile({
      displayName: displayName.trim() || profile.displayName,
      level,
      dailyGoalMinutes,
      nativeLanguage,
    });
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2500);
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-50">{t.profileTitle}</h1>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleSave}
          className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
        >
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              {lang === 'ar' ? 'الاسم' : 'Display Name'}
            </label>
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                {t.currentLevel}
              </label>
              <select
                value={level}
                onChange={(e) => setLevel(e.target.value as CefrLevel)}
                className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {CEFR_LEVELS.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.code} — {lang === 'ar' ? l.labelAr : l.labelEn}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                {t.dailyGoal}
              </label>
              <select
                value={dailyGoalMinutes}
                onChange={(e) => setDailyGoalMinutes(Number(e.target.value) as 5 | 10 | 15)}
                className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value={5}>5 min</option>
                <option value={10}>10 min</option>
                <option value={15}>15 min</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                {lang === 'ar' ? 'لغة الواجهة' : 'Interface Language'}
              </label>
              <select
                value={lang}
                onChange={(e) => onChangeLanguage(e.target.value as UiLanguage)}
                className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="ar">العربية (RTL)</option>
                <option value="en">English (LTR)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                {lang === 'ar' ? 'المظهر' : 'Theme'}
              </label>
              <select
                value={theme}
                onChange={(e) => onChangeTheme(e.target.value as ThemeMode)}
                className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="light">{lang === 'ar' ? 'فاتح' : 'Light'}</option>
                <option value="dark">{lang === 'ar' ? 'داكن' : 'Dark'}</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              {lang === 'ar' ? 'اللغة الأم' : 'Native Language'}
            </label>
            <input
              type="text"
              value={nativeLanguage}
              onChange={(e) => setNativeLanguage(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex items-center justify-between pt-2">
            <span className="text-xs text-slate-500">
              {isSignedIn
                ? lang === 'ar' ? 'مرتبط بقاعدة البيانات السحابية' : 'Synced with your account'
                : lang === 'ar' ? 'محفوظ محليًا حتى تسجيل الدخول' : 'Saved locally until sign in'}
            </span>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
            >
              {savedNotice && <Check className="w-4 h-4" />}
              <span>{savedNotice ? (lang === 'ar' ? 'تم الحفظ' : 'Saved') : (lang === 'ar' ? 'حفظ الإعدادات' : 'Save Changes')}</span>
            </button>
          </div>
        </form>

        {/* Subscription Plans */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {lang === 'ar' ? 'الباقة الحالية' : 'Current Plan'}: <strong className="text-slate-900 dark:text-slate-100 uppercase">{profile.planTier}</strong>
          </div>

          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
            <div className="font-bold text-slate-900 dark:text-slate-100">
              {lang === 'ar' ? 'الباقة المجانية' : 'Free Plan'}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {lang === 'ar'
                ? 'منهج A1–C2، مكتبة الفيديوهات، غرف المحادثة، و25 رسالة AI يوميًا.'
                : 'A1–C2 vocabulary curriculum, shadowing library, live rooms, and 25 AI turns/day.'}
            </p>
          </div>

          <div className="p-4 rounded-xl border border-teal-600/40 bg-teal-50/40 dark:bg-teal-950/20 space-y-3">
            <div className="flex items-center justify-between">
              <div className="font-bold text-slate-900 dark:text-slate-100">
                {lang === 'ar' ? 'باقة Lisan Pro' : 'Lisan Pro'}
              </div>
              <span className="font-mono-tabular text-sm font-bold text-teal-700 dark:text-teal-400">$12/mo</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {lang === 'ar'
                ? '200 محادثة ذكاء اصطناعي يوميًا، استيراد غير محدود للفيديوهات، وتقييم نطق متقدم.'
                : '200 AI tutor turns/day, unlimited video imports, and full pronunciation diagnostics.'}
            </p>
            <button
              type="button"
              onClick={() => setBillingNotice(true)}
              className="w-full py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
            >
              {lang === 'ar' ? 'تفعيل الترقية (بوابة الدفع)' : 'Configure Billing Provider'}
            </button>
            {billingNotice && (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                {lang === 'ar'
                  ? 'التفعيل المدفوع يتطلب ربط مزود دفع حقيقي (مثل Stripe) في متغيرات الخادم.'
                  : 'Pro activation requires connecting a verified payment gateway (e.g., Stripe webhook) in server configuration.'}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

interface AdminViewProps {
  lang: UiLanguage;
  isAdmin: boolean;
  words: VocabWord[];
  reports: ModerationReport[];
  onAddWord: (word: Omit<VocabWord, 'imageUrl' | 'accentTone'>) => Promise<void>;
  onResolveReport: (reportId: string, status: 'resolved' | 'dismissed') => Promise<void>;
}

export function AdminView({
  lang,
  isAdmin,
  words,
  reports,
  onAddWord,
  onResolveReport,
}: AdminViewProps) {
  const t = UI_COPY[lang];
  const [wordText, setWordText] = useState('');
  const [ipa, setIpa] = useState('');
  const [level, setLevel] = useState<CefrLevel>('A1');
  const [translationAr, setTranslationAr] = useState('');
  const [definitionEn, setDefinitionEn] = useState('');
  const [exampleEn, setExampleEn] = useState('');
  const [exampleAr, setExampleAr] = useState('');
  const [saving, setSaving] = useState(false);

  if (!isAdmin) {
    return (
      <div className="max-w-xl mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-3">
        <ShieldCheck className="w-8 h-8 mx-auto text-teal-600" />
        <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
          {lang === 'ar' ? 'صلاحية الإدارة مطلوبة' : 'Admin Access Required'}
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          {lang === 'ar'
            ? 'سجّل الدخول بحساب المدير المصرح له لإدارة الدروس ونشر الكلمات ومراجعة البلاغات.'
            : 'Sign in with an authorized administrator account to publish lessons and review moderation reports.'}
        </p>
      </div>
    );
  }

  async function handlePublishWord(e: React.FormEvent) {
    e.preventDefault();
    if (!wordText.trim() || saving) return;
    setSaving(true);
    try {
      const cleanId = `w_adm_${wordText.toLowerCase().replace(/[^a-z0-9]/g, '')}_${Date.now().toString(36)}`;
      await onAddWord({
        id: cleanId,
        word: wordText.trim(),
        ipa: ipa.trim() || '/.../',
        level,
        chapterId: `${level.toLowerCase()}-custom`,
        chapterTitleEn: 'Custom Lessons',
        chapterTitleAr: 'دروس مخصصة',
        translationAr: translationAr.trim(),
        definitionEn: definitionEn.trim(),
        exampleEn: exampleEn.trim(),
        exampleAr: exampleAr.trim(),
        published: true,
      });
      setWordText('');
      setIpa('');
      setTranslationAr('');
      setDefinitionEn('');
      setExampleEn('');
      setExampleAr('');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-50">{t.adminTitle}</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 font-mono-tabular">
          {words.length} {lang === 'ar' ? 'كلمة منشورة' : 'published words'} · {reports.filter((r) => r.status === 'open').length} {lang === 'ar' ? 'بلاغات مفتوحة' : 'open reports'}
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handlePublishWord}
          className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-3"
        >
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            {lang === 'ar' ? 'نشر كلمة جديدة في المنهج' : 'Publish New Curriculum Word'}
          </h2>
          <div className="grid grid-cols-3 gap-3">
            <input
              type="text"
              required
              dir="ltr"
              value={wordText}
              onChange={(e) => setWordText(e.target.value)}
              placeholder="Word (e.g. lantern)"
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              type="text"
              dir="ltr"
              value={ipa}
              onChange={(e) => setIpa(e.target.value)}
              placeholder="IPA (/ˈlæn.tən/)"
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <select
              value={level}
              onChange={(e) => setLevel(e.target.value as CefrLevel)}
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              {CEFR_LEVELS.map((l) => (
                <option key={l.code} value={l.code}>{l.code}</option>
              ))}
            </select>
          </div>
          <input
            type="text"
            required
            value={translationAr}
            onChange={(e) => setTranslationAr(e.target.value)}
            placeholder={lang === 'ar' ? 'الترجمة العربية' : 'Arabic translation'}
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <input
            type="text"
            required
            dir="ltr"
            value={definitionEn}
            onChange={(e) => setDefinitionEn(e.target.value)}
            placeholder="English definition"
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <input
            type="text"
            required
            dir="ltr"
            value={exampleEn}
            onChange={(e) => setExampleEn(e.target.value)}
            placeholder="Example English sentence"
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <input
            type="text"
            required
            value={exampleAr}
            onChange={(e) => setExampleAr(e.target.value)}
            placeholder={lang === 'ar' ? 'ترجمة المثال بالعربية' : 'Example Arabic translation'}
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
          >
            <Plus className="w-4 h-4" />
            <span>{saving ? (lang === 'ar' ? 'جارٍ النشر...' : 'Publishing...') : (lang === 'ar' ? 'نشر الكلمة' : 'Publish Word')}</span>
          </button>
        </form>

        <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            {lang === 'ar' ? 'طابور مراجعة البلاغات' : 'Moderation Reports Queue'}
          </h2>
          {reports.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              {lang === 'ar' ? 'لا توجد بلاغات مسجلة.' : 'No moderation reports found.'}
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {reports.map((r) => (
                <div key={r.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {r.targetType} · {r.targetId}
                    </div>
                    <div className="text-xs text-slate-500">{r.reason} · {r.status}</div>
                  </div>
                  {r.status === 'open' && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => onResolveReport(r.id, 'resolved')}
                        className="px-2.5 py-1 text-xs font-semibold bg-emerald-700 text-white rounded-md"
                      >
                        Resolve
                      </button>
                      <button
                        type="button"
                        onClick={() => onResolveReport(r.id, 'dismissed')}
                        className="px-2.5 py-1 text-xs font-medium bg-slate-200 dark:bg-slate-800 rounded-md"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
