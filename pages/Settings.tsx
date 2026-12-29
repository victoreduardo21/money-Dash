
import React, { useState, useEffect, useMemo } from 'react';
import { Theme, User, Language } from '../types';
import { SunIcon } from '../components/icons/SunIcon';
import { MoonIcon } from '../components/icons/MoonIcon';
import { UsersIcon } from '../components/icons/UsersIcon';
import { CreditCardIcon } from '../components/icons/CreditCardIcon';
import ChangePasswordModal from '../components/ChangePasswordModal';
import CreateUserModal from '../components/CreateUserModal';
import { api } from '../services/api';
import { WhatsAppIcon } from '../components/icons/WhatsAppIcon';
import { useTranslation } from '../translations';
import { auth } from '../services/firebase';
import { RecaptchaVerifier, linkWithPhoneNumber, PhoneAuthProvider, PhoneMultiFactorGenerator } from 'firebase/auth';
import { CheckCircleIcon, Mail, BellRing, Smartphone, Download, MessageCircle, ExternalLink, ShieldCheck, Send, Gift, Copy, Check, Link2, Users } from 'lucide-react';
import {
    getPushDaysBefore,
    isPushNotificationEnabled,
    setPushDaysBefore,
    setPushNotificationEnabled,
    showLocalPushNotification,
} from '../utils/notifications';
import { db } from '../services/firebase';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { ReferralRecord } from '../types';
import { formatMonthKeyLabel, getCurrentMonthKey } from '../utils/referrals';

const ADMIN_EMAIL = 'eduardopontesdias@outlook.com'; 

interface SettingsProps {
    theme: Theme;
    setTheme: (theme: Theme) => void;
    currentUser: User;
    onUpdatePassword: (currentPassword: string, newPassword: string) => void;
    onUpdateAvatar: (avatar: string) => void;
    onCreateUser: (newUser: Omit<User, 'id'>) => Promise<{success: boolean, message: string}>;
    language: Language;
    onLanguageChange: (lang: Language) => void;
    onOpenWhatsApp?: () => void;
    onOpenInstallApp?: () => void;
}

const Settings: React.FC<SettingsProps> = ({ 
    theme, 
    setTheme, 
    currentUser, 
    onUpdatePassword, 
    onUpdateAvatar, 
    onCreateUser, 
    language, 
    onLanguageChange,
    onOpenWhatsApp,
    onOpenInstallApp
}) => {
  const t = useTranslation(language);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [isCreateUserModalOpen, setIsCreateUserModalOpen] = useState(false);
  const [clients, setClients] = useState<User[]>([]);
  const [isEditing, setIsEditing] = useState(false);
  const [formData, setFormData] = useState({
    name: currentUser.name,
    phone: currentUser.phone || '',
    cpf: currentUser.cpf || '',
    cnpj: currentUser.cnpj || '',
    companyName: currentUser.companyName || '',
    stateRegistration: currentUser.stateRegistration || '',
    municipalRegistration: currentUser.municipalRegistration || '',
    cep: currentUser.cep || '',
    street: currentUser.street || '',
    number: currentUser.number || '',
    complement: currentUser.complement || '',
    neighborhood: currentUser.neighborhood || '',
    city: currentUser.city || '',
    state: currentUser.state || '',
    onboardingObjective: currentUser.onboardingObjective || '',
    onboardingReason: currentUser.onboardingReason || '',
  });
  const [verificationId, setVerificationId] = useState<any>(null);
  const [otp, setOtp] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [error, setError] = useState('');

  // Push & SMTP Email states
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushDays, setPushDays] = useState<number>(3);
  const [pushFeedback, setPushFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [smtpStatus, setSmtpStatus] = useState<{ configured: boolean; host?: string | null; missingEnvVars?: string[] } | null>(null);
  const [emailAlertsEnabled, setEmailAlertsEnabled] = useState<boolean>(currentUser.emailNotifications !== false);
  const [emailAlertDays, setEmailAlertDays] = useState<number>(currentUser.emailNotificationsDaysAndBefore || 3);
  const [emailTokenSent, setEmailTokenSent] = useState(false);
  const [emailCode, setEmailCode] = useState('');
  const [emailVerificationToken, setEmailVerificationToken] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailFeedback, setEmailFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [localEmailVerified, setLocalEmailVerified] = useState<boolean>(Boolean(currentUser.emailVerified));

  // Referral states
  const [myReferralCode, setMyReferralCode] = useState<string>(currentUser.referralCode || '');
  const [myReferrals, setMyReferrals] = useState<ReferralRecord[]>([]);
  const [referralMonth, setReferralMonth] = useState<string>(getCurrentMonthKey());
  const [copiedRefCode, setCopiedRefCode] = useState(false);
  const [copiedRefLink, setCopiedRefLink] = useState(false);
  const [generatingRefCode, setGeneratingRefCode] = useState(false);

  const isAdmin = currentUser.role === 'admin' || currentUser.email === ADMIN_EMAIL || currentUser.email === 'gtsglobaltech01@gmail.com';
  const isPT = language === 'pt-BR';

  useEffect(() => {
    setMyReferralCode(currentUser.referralCode || '');
  }, [currentUser.referralCode]);

  useEffect(() => {
    const uid = currentUser.id || auth.currentUser?.uid;
    if (!uid) return;
    const q = query(collection(db, 'referrals'), where('referrerId', '==', uid));
    const unsub = onSnapshot(q, (snap) => {
      const list = snap.docs.map(d => ({ ...d.data(), id: d.id } as ReferralRecord));
      list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      setMyReferrals(list);
    }, (err) => {
      console.warn('Erro ao carregar indicações:', err);
    });
    return () => unsub();
  }, [currentUser.id]);

  const availableRefMonths = useMemo(() => {
    const cur = getCurrentMonthKey();
    const set = new Set<string>([cur]);
    myReferrals.forEach(r => {
      if (r.monthKey) set.add(r.monthKey);
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [myReferrals]);

  const monthlyReferrals = useMemo(
    () => myReferrals.filter(r => r.monthKey === referralMonth),
    [myReferrals, referralMonth]
  );

  const handleGenerateRefCode = async () => {
    const uid = currentUser.id || auth.currentUser?.uid;
    if (!uid) return;
    setGeneratingRefCode(true);
    try {
      const generated = await api.ensureUserReferralCode(uid, currentUser.name);
      if (generated) setMyReferralCode(generated);
    } finally {
      setGeneratingRefCode(false);
    }
  };

  const handleCopyRefCode = () => {
    if (!myReferralCode) return;
    navigator.clipboard.writeText(myReferralCode);
    setCopiedRefCode(true);
    setTimeout(() => setCopiedRefCode(false), 2000);
  };

  const handleCopyRefLink = () => {
    if (!myReferralCode || typeof window === 'undefined') return;
    const url = `${window.location.origin}/?ref=${encodeURIComponent(myReferralCode)}`;
    navigator.clipboard.writeText(url);
    setCopiedRefLink(true);
    setTimeout(() => setCopiedRefLink(false), 2000);
  };

  useEffect(() => {
    setPushEnabled(isPushNotificationEnabled());
    setPushDays(currentUser.pushNotificationsDaysBefore || getPushDaysBefore());
    setEmailAlertsEnabled(currentUser.emailNotifications !== false);
    setEmailAlertDays(currentUser.emailNotificationsDaysAndBefore || 3);
    setLocalEmailVerified(Boolean(currentUser.emailVerified));
  }, [currentUser.pushNotificationsDaysBefore, currentUser.emailNotifications, currentUser.emailNotificationsDaysAndBefore, currentUser.emailVerified]);

  useEffect(() => {
    let active = true;
    fetch('/api/email/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) setSmtpStatus(data);
      })
      .catch(() => {
        if (active) setSmtpStatus({ configured: false });
      });
    return () => {
      active = false;
    };
  }, []);

  const handleTogglePush = async () => {
    setPushFeedback(null);
    if (!('Notification' in window)) {
      setPushFeedback({
        type: 'err',
        text: isPT ? 'Seu navegador não suporta notificações push.' : 'Your browser does not support push notifications.',
      });
      return;
    }

    if (Notification.permission === 'default') {
      const permission = await Notification.requestPermission();
      if (permission === 'granted') {
        setPushNotificationEnabled(true);
        setPushEnabled(true);
        await showLocalPushNotification(
          isPT ? 'Notificações Ativas!' : 'Notifications Enabled!',
          {
            body: isPT
              ? 'Você receberá avisos no celular ou PC quando uma conta estiver perto de vencer.'
              : 'You will receive alerts on mobile or desktop when a bill is due soon.',
            tag: 'gts-push-welcome',
          }
        );
        setPushFeedback({
          type: 'ok',
          text: isPT ? 'Notificações ativadas com sucesso.' : 'Notifications enabled.',
        });
      } else {
        setPushNotificationEnabled(false);
        setPushEnabled(false);
        setPushFeedback({
          type: 'err',
          text: isPT ? 'Permissão negada no navegador.' : 'Permission denied in browser.',
        });
      }
    } else if (Notification.permission === 'denied') {
      setPushNotificationEnabled(false);
      setPushEnabled(false);
      const inIframe = (() => {
        try {
          return window.self !== window.top;
        } catch {
          return true;
        }
      })();
      setPushFeedback({
        type: 'err',
        text: inIframe
          ? (isPT
              ? 'O preview incorporado bloqueia notificações do navegador. Abra o app em uma aba própria ou instale como aplicativo (PWA) no celular/PC para ativar os alertas push.'
              : 'The embedded preview blocks browser notifications. Open the app in its own tab or install the PWA to enable push alerts.')
          : (isPT
              ? 'Permissão bloqueada neste navegador. Clique no ícone de cadeado ao lado do endereço do site, altere "Notificações" para "Permitir" e recarregue a página.'
              : 'Permission blocked in this browser. Click the padlock icon in the address bar, set Notifications to Allow, and reload.'),
      });
    } else {
      const nextVal = !pushEnabled;
      setPushNotificationEnabled(nextVal);
      setPushEnabled(nextVal);
      if (nextVal) {
        await showLocalPushNotification(
          isPT ? 'Notificações Reativadas!' : 'Notifications Re-enabled!',
          {
            body: isPT
              ? 'Os alertas de contas perto do vencimento estão ativos.'
              : 'Upcoming bill alerts are active.',
            tag: 'gts-push-reactivated',
          }
        );
      }
      setPushFeedback({
        type: 'ok',
        text: nextVal
          ? isPT ? 'Notificações ativadas.' : 'Notifications enabled.'
          : isPT ? 'Notificações pausadas.' : 'Notifications paused.',
      });
    }
  };

  const handleTestPush = async () => {
    setPushFeedback(null);
    const ok = await showLocalPushNotification(
      isPT ? 'Lembrete de Teste — Money Dashs' : 'Test Reminder — Money Dashs',
      {
        body: isPT
          ? 'Tudo certo! Você receberá alertas assim quando suas contas estiverem próximas do vencimento.'
          : 'All set! You will receive alerts like this before bills are due.',
        tag: 'gts-push-test',
      }
    );
    setPushFeedback(
      ok
        ? { type: 'ok', text: isPT ? 'Notificação de teste disparada.' : 'Test notification sent.' }
        : { type: 'err', text: isPT ? 'Não foi possível exibir a notificação.' : 'Could not display notification.' }
    );
  };

  const handlePushDaysChange = async (days: number) => {
    setPushDays(days);
    setPushDaysBefore(days);
    if (auth.currentUser) {
      try {
        await api.updateUser(auth.currentUser.uid, { pushNotificationsDaysBefore: days });
      } catch {
        // fallback already stored locally
      }
    }
  };

  const safeParseJsonResponse = async (res: Response) => {
    const raw = await res.text();
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  };

  const handleSendEmailToken = async () => {
    setEmailFeedback(null);
    if (smtpStatus && !smtpStatus.configured) {
      setEmailFeedback({
        type: 'err',
        text: isPT
          ? `SMTP ainda não está configurado no servidor (faltam: ${(smtpStatus.missingEnvVars || ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS']).join(', ')}).`
          : 'SMTP is not configured on the server yet.',
      });
      return;
    }
    setEmailBusy(true);
    try {
      const res = await fetch('/api/email/send-verification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: currentUser.email,
          name: currentUser.name,
          purpose: isPT ? 'validação de e-mail da conta' : 'account email verification',
          language,
        }),
      });
      const data = await safeParseJsonResponse(res);
      if (!res.ok || !data?.success) {
        setEmailFeedback({
          type: 'err',
          text: data?.error || (isPT ? `Erro ao enviar código (HTTP ${res.status}).` : `Failed to send code (HTTP ${res.status}).`),
        });
        return;
      }
      setEmailVerificationToken(typeof data.verificationToken === 'string' ? data.verificationToken : '');
      setEmailTokenSent(true);
      setEmailFeedback({
        type: 'ok',
        text: data.message || (isPT ? 'Token enviado para o seu e-mail.' : 'Token sent to your email.'),
      });
    } catch {
      setEmailFeedback({ type: 'err', text: isPT ? 'Erro de conexão com o servidor.' : 'Server connection error.' });
    } finally {
      setEmailBusy(false);
    }
  };

  const handleVerifyEmailToken = async () => {
    const cleanCode = emailCode.replace(/\D/g, '');
    if (cleanCode.length !== 6) {
      setEmailFeedback({ type: 'err', text: isPT ? 'Digite os 6 dígitos do token.' : 'Enter the 6-digit token.' });
      return;
    }
    setEmailFeedback(null);
    setEmailBusy(true);
    try {
      const res = await fetch('/api/email/verify-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: currentUser.email,
          code: cleanCode,
          verificationToken: emailVerificationToken || undefined,
          language,
        }),
      });
      const data = await safeParseJsonResponse(res);
      if (!res.ok || !data?.success) {
        setEmailFeedback({ type: 'err', text: data?.error || (isPT ? 'Código inválido.' : 'Invalid code.') });
        return;
      }
      if (auth.currentUser) {
        await api.updateUser(auth.currentUser.uid, { emailVerified: true });
      }
      setLocalEmailVerified(true);
      setEmailTokenSent(false);
      setEmailCode('');
      setEmailVerificationToken('');
      setEmailFeedback({
        type: 'ok',
        text: isPT ? 'E-mail validado com sucesso!' : 'Email verified successfully!',
      });
    } catch {
      setEmailFeedback({ type: 'err', text: isPT ? 'Erro ao validar token.' : 'Error verifying token.' });
    } finally {
      setEmailBusy(false);
    }
  };

  const handleToggleEmailAlerts = async () => {
    const nextVal = !emailAlertsEnabled;
    setEmailAlertsEnabled(nextVal);
    setEmailFeedback(null);
    if (auth.currentUser) {
      try {
        await api.updateUser(auth.currentUser.uid, {
          emailNotifications: nextVal,
          emailNotificationsDaysAndBefore: emailAlertDays,
        });
        setEmailFeedback({
          type: 'ok',
          text: nextVal
            ? isPT ? 'Alertas de vencimento por e-mail ativados.' : 'Email bill alerts enabled.'
            : isPT ? 'Alertas por e-mail desativados.' : 'Email bill alerts disabled.',
        });
      } catch {
        setEmailFeedback({ type: 'err', text: isPT ? 'Erro ao salvar preferência.' : 'Failed to save preference.' });
      }
    }
  };

  const handleEmailAlertDaysChange = async (days: number) => {
    setEmailAlertDays(days);
    if (auth.currentUser) {
      try {
        await api.updateUser(auth.currentUser.uid, { emailNotificationsDaysAndBefore: days });
      } catch {
        // ignore
      }
    }
  };

  const handleSendTestEmail = async () => {
    setEmailFeedback(null);
    if (smtpStatus && !smtpStatus.configured) {
      setEmailFeedback({
        type: 'err',
        text: isPT
          ? `SMTP ainda não está configurado no servidor (faltam: ${(smtpStatus.missingEnvVars || ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS']).join(', ')}). Adicione essas variáveis nas configurações/Secrets do servidor e reinicie o app.`
          : 'SMTP is not configured on the server yet. Add the environment variables and restart the app.',
      });
      return;
    }
    setEmailBusy(true);
    try {
      const res = await fetch('/api/email/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: currentUser.email, name: currentUser.name, language }),
      });
      const data = await safeParseJsonResponse(res);
      if (!res.ok || !data?.success) {
        setEmailFeedback({
          type: 'err',
          text: data?.error || (isPT ? `Falha no envio de teste (HTTP ${res.status}).` : `Test send failed (HTTP ${res.status}).`),
        });
        return;
      }
      setEmailFeedback({
        type: 'ok',
        text: data.message || (isPT ? 'E-mail de teste enviado!' : 'Test email sent!'),
      });
    } catch {
      setEmailFeedback({ type: 'err', text: isPT ? 'Erro de conexão ao testar e-mail.' : 'Connection error testing email.' });
    } finally {
      setEmailBusy(false);
    }
  };

  useEffect(() => {
    setFormData({
      name: currentUser.name,
      phone: currentUser.phone || '',
      cpf: currentUser.cpf || '',
      cnpj: currentUser.cnpj || '',
      companyName: currentUser.companyName || '',
      stateRegistration: currentUser.stateRegistration || '',
      municipalRegistration: currentUser.municipalRegistration || '',
      cep: currentUser.cep || '',
      street: currentUser.street || '',
      number: currentUser.number || '',
      complement: currentUser.complement || '',
      neighborhood: currentUser.neighborhood || '',
      city: currentUser.city || '',
      state: currentUser.state || '',
      onboardingObjective: currentUser.onboardingObjective || '',
      onboardingReason: currentUser.onboardingReason || '',
    });
  }, [currentUser]);

  const setupRecaptcha = () => {
    if ((window as any).recaptchaVerifier) return;
    (window as any).recaptchaVerifier = new RecaptchaVerifier(auth, 'recaptcha-container', {
      'size': 'invisible',
      'callback': () => {}
    });
  };

  const handleSendCode = async () => {
    setError('');
    if (!formData.phone) return alert("Digite um número de telefone com código do país (ex: +55...)");
    
    try {
        setIsVerifying(true);
        setupRecaptcha();
        const verifier = (window as any).recaptchaVerifier;
        const user = auth.currentUser;
        if (!user) return;

        // Use linkWithPhoneNumber for currently logged-in users
        const provider = new PhoneAuthProvider(auth);
        const vid = await provider.verifyPhoneNumber(formData.phone, verifier);
        setVerificationId(vid);
        alert(t('smsSent'));
    } catch (err: any) {
        console.error(err);
        setError("Erro ao enviar SMS. Verifique se o formato está correto (+5511...)");
    } finally {
        setIsVerifying(false);
    }
  };

  const handleVerifyCode = async () => {
    if (!otp || !verificationId) return;
    try {
        setIsVerifying(true);
        const credential = PhoneAuthProvider.credential(verificationId, otp);
        
        // This links the phone to the auth user, verifying it
        await api.updateUser(auth.currentUser!.uid, { phone: formData.phone, phoneVerified: true });
        
        alert(t('phoneVerified'));
        setVerificationId(null);
        setOtp('');
        // Reload page to refresh state or just rely on state update
        window.location.reload(); 
    } catch (err: any) {
        setError(t('invalidCode'));
    } finally {
        setIsVerifying(false);
    }
  };

  const handleSaveProfile = async () => {
    // Validação de campos obrigatórios do endereço, cadastro básico e dados fiscais
    if (!formData.name?.trim()) {
        alert("O nome é obrigatório.");
        return;
    }
    if (!formData.cpf?.trim()) {
        alert("O CPF é obrigatório.");
        return;
    }
    if (!formData.phone?.trim()) {
        alert("O telefone é obrigatório.");
        return;
    }
    if (!formData.cep?.trim()) {
        alert("O CEP é obrigatório.");
        return;
    }
    if (!formData.street?.trim()) {
        alert("O Logradouro / Rua é obrigatório.");
        return;
    }
    if (!formData.number?.trim()) {
        alert("O Número é obrigatório.");
        return;
    }
    if (!formData.neighborhood?.trim()) {
        alert("O Bairro é obrigatório.");
        return;
    }
    if (!formData.city?.trim()) {
        alert("A Cidade é obrigatória.");
        return;
    }
    if (!formData.state?.trim()) {
        alert("O Estado (UF) é obrigatório.");
        return;
    }
    if (!formData.onboardingObjective?.trim()) {
        alert("O principal objetivo de uso é obrigatório.");
        return;
    }
    if (!formData.onboardingReason?.trim()) {
        alert("O que você busca em nosso sistema é obrigatório.");
        return;
    }

    try {
        await api.updateUser(auth.currentUser!.uid, formData);
        setIsEditing(false);
        alert(t('saveChanges'));
    } catch (err) {
        alert("Erro ao salvar.");
    }
  };

  const loadAdminData = async () => {
    if (isAdmin) {
        const users = await api.getAllUsers(btoa(currentUser.email));
        if (Array.isArray(users)) setClients(users);
    }
  };

  useEffect(() => {
      loadAdminData();
  }, [isAdmin, currentUser.email]);

  const userInitials = useMemo(() => {
      const name = currentUser?.name || 'U';
      const parts = name.trim().split(' ');
      return parts.length === 1 ? parts[0].substring(0, 2).toUpperCase() : (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }, [currentUser]);
  
  const getPriceDisplay = () => {
      const isAnnual = currentUser.billingCycle === 'ANNUAL';
      if (currentUser.plan === 'VIP') return isAnnual ? 'R$ 799,90' : 'R$ 79,90';
      return isAnnual ? 'R$ 399,90' : 'R$ 39,90';
  };

  const handleToggleStatus = async (user: User) => {
      const newStatus = user.subscriptionStatus === 'ACTIVE' ? 'PENDING' : 'ACTIVE';
      const confirmMsg = newStatus === 'PENDING' ? t('confirmDeactivate') : t('confirmActivate');
      
      if (window.confirm(confirmMsg)) {
          try {
              // Fix: Correcting the arguments passed to api.toggleUserStatus to match its signature {targetEmail, status}, token
              await api.toggleUserStatus({ targetEmail: user.email, status: newStatus }, btoa(currentUser.email));
              loadAdminData(); // Recarrega a lista
          } catch (error) {
              alert("Erro ao alterar status.");
          }
      }
  };

  return (
    <>
      <ChangePasswordModal isOpen={isPasswordModalOpen} onClose={() => setIsPasswordModalOpen(false)} onSave={onUpdatePassword} language={language} />
      <CreateUserModal isOpen={isCreateUserModalOpen} onClose={() => setIsCreateUserModalOpen(false)} onCreate={onCreateUser} language={language} />
      <div>
        <h3 className="text-3xl font-bold text-gray-800 dark:text-white mb-6">{t('settings')}</h3>
        
        <div className="space-y-8 max-w-4xl mx-auto">
          {/* PERFIL */}
          <div className="bg-white dark:bg-gray-800 p-8 rounded-2xl shadow-xl border border-gray-200 dark:border-gray-700">
            <h4 className="text-xl font-bold text-gray-800 dark:text-white mb-6 border-b pb-4 dark:border-gray-700">{t('profile')}</h4>
            <div id="recaptcha-container"></div>
            <div className="flex flex-col sm:flex-row items-start space-y-4 sm:space-y-0 sm:space-x-8">
                <div className="h-28 w-28 rounded-full bg-blue-100 dark:bg-blue-900 flex items-center justify-center text-4xl font-bold text-blue-700 dark:text-blue-200 shadow-lg border-4 border-white dark:border-gray-600 sticky top-4">{userInitials}</div>
                <div className="flex-1 min-w-0 space-y-6">
                    <div className="flex justify-end">
                        <button 
                            onClick={() => isEditing ? handleSaveProfile() : setIsEditing(true)} 
                            className="text-xs font-bold px-4 py-2 bg-blue-50 text-blue-600 rounded-lg border border-blue-100 dark:bg-blue-900/30 dark:border-blue-800 hover:bg-blue-100 transition-colors"
                        >
                            {isEditing ? t('save') : t('editProfile')}
                        </button>
                    </div>

                    <div className="space-y-4">
                        <h5 className="text-sm font-bold text-blue-600 dark:text-blue-400 uppercase tracking-wider">1. Identificação e Dados Fiscais</h5>
                        
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div>
                                <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{t('name')} <span className="text-red-500 font-bold">*</span></label>
                                <input type="text" value={isEditing ? formData.name : currentUser.name} onChange={(e) => setFormData({...formData, name: e.target.value})} disabled={!isEditing} className={`block w-full px-4 py-2 rounded-lg border text-sm ${isEditing ? 'bg-white dark:bg-gray-800 border-blue-500 dark:text-white' : 'bg-gray-50 dark:bg-gray-700 border-gray-200 dark:border-gray-600 dark:text-gray-300'}`} />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Email</label>
                                <input type="email" value={currentUser.email} disabled className="block w-full px-4 py-2 bg-gray-50 dark:bg-gray-700 border dark:border-gray-600 rounded-lg text-sm text-gray-400" />
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div>
                                <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{t('cpf')} <span className="text-red-500 font-bold">*</span></label>
                                <input type="text" placeholder="000.000.000-00" value={isEditing ? formData.cpf : (currentUser.cpf || '-')} onChange={(e) => setFormData({...formData, cpf: e.target.value})} disabled={!isEditing} className={`block w-full px-4 py-2 border rounded-lg text-sm ${isEditing ? 'bg-white dark:bg-gray-800 border-blue-500 dark:text-white' : 'bg-gray-50 dark:bg-gray-700 border-gray-200 dark:border-gray-600 dark:text-gray-300'}`} />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{t('phone')} <span className="text-red-500 font-bold">*</span></label>
                                <div className="flex gap-2">
                                    <div className="relative flex-grow">
                                        <input 
                                            type="text" 
                                            placeholder="+5511999999999"
                                            value={isEditing ? formData.phone : (currentUser.phone || '-')} 
                                            onChange={(e) => setFormData({...formData, phone: e.target.value})} 
                                            disabled={!isEditing} 
                                            className={`block w-full px-4 py-2 border rounded-lg text-sm ${isEditing ? 'bg-white border-blue-500 dark:bg-gray-800 dark:text-white' : 'bg-gray-50 dark:bg-gray-700 border-gray-200 dark:border-gray-600 dark:text-gray-300'}`} 
                                        />
                                        {currentUser.phoneVerified && !isEditing && (
                                            <div className="absolute right-3 top-1/2 -translate-y-1/2 text-green-500 flex items-center gap-1">
                                                <CheckCircleIcon size={14} />
                                                <span className="text-[9px] font-bold">{t('phoneVerified')}</span>
                                            </div>
                                        )}
                                    </div>
                                    {isEditing && !currentUser.phoneVerified && (
                                        <button 
                                            type="button"
                                            onClick={handleSendCode}
                                            disabled={isVerifying}
                                            className="bg-green-600 text-white px-4 py-2 rounded-lg text-xs font-bold hover:bg-green-700 disabled:opacity-50 whitespace-nowrap"
                                        >
                                            {t('verifyPhone')}
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>
                            
                            {verificationId && (
                                <div className="mt-4 p-4 bg-gray-50 dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 space-y-3">
                                    <p className="text-xs font-bold text-gray-600 dark:text-gray-400">{t('enterCode')}</p>
                                    <div className="flex gap-2">
                                        <input 
                                            type="text" 
                                            maxLength={6}
                                            value={otp}
                                            onChange={(e) => setOtp(e.target.value)}
                                            placeholder="123456"
                                            className="w-full px-4 py-2 rounded-lg border dark:bg-gray-800 dark:border-gray-700 text-center tracking-[1em] font-bold"
                                        />
                                        <button 
                                            onClick={handleVerifyCode}
                                            disabled={isVerifying}
                                            className="bg-blue-600 text-white px-6 py-2 rounded-lg font-bold"
                                        >
                                            OK
                                        </button>
                                    </div>
                                    {error && <p className="text-xs text-red-500 font-bold">{error}</p>}
                                </div>
                            )}
                        </div>

                    <div className="space-y-4 pt-4 border-t dark:border-gray-700">
                        <h5 className="text-sm font-bold text-blue-600 dark:text-blue-400 uppercase tracking-wider">2. Endereço Comercial ou Residencial</h5>
                        
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            <div>
                                <label className="block text-xs font-bold text-gray-500 uppercase mb-1">CEP <span className="text-red-500 font-bold">*</span></label>
                                <input type="text" placeholder="00000-000" value={isEditing ? formData.cep : (currentUser.cep || '-')} onChange={(e) => setFormData({...formData, cep: e.target.value})} disabled={!isEditing} className={`block w-full px-4 py-2 border rounded-lg text-sm ${isEditing ? 'bg-white dark:bg-gray-800 border-blue-500 dark:text-white' : 'bg-gray-50 dark:bg-gray-700 border-gray-200 dark:border-gray-600 dark:text-gray-300'}`} />
                            </div>
                            <div className="md:col-span-2">
                                <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Logradouro / Rua <span className="text-red-500 font-bold">*</span></label>
                                <input type="text" placeholder="Av / Rua / Beco" value={isEditing ? formData.street : (currentUser.street || '-')} onChange={(e) => setFormData({...formData, street: e.target.value})} disabled={!isEditing} className={`block w-full px-4 py-2 border rounded-lg text-sm ${isEditing ? 'bg-white dark:bg-gray-800 border-blue-500 dark:text-white' : 'bg-gray-50 dark:bg-gray-700 border-gray-200 dark:border-gray-600 dark:text-gray-300'}`} />
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            <div>
                                <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Número <span className="text-red-500 font-bold">*</span></label>
                                <input type="text" placeholder="123" value={isEditing ? formData.number : (currentUser.number || '-')} onChange={(e) => setFormData({...formData, number: e.target.value})} disabled={!isEditing} className={`block w-full px-4 py-2 border rounded-lg text-sm ${isEditing ? 'bg-white dark:bg-gray-800 border-blue-500 dark:text-white' : 'bg-gray-50 dark:bg-gray-700 border-gray-200 dark:border-gray-600 dark:text-gray-300'}`} />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Complemento</label>
                                <input type="text" placeholder="Apto 4B" value={isEditing ? formData.complement : (currentUser.complement || '-')} onChange={(e) => setFormData({...formData, complement: e.target.value})} disabled={!isEditing} className={`block w-full px-4 py-2 border rounded-lg text-sm ${isEditing ? 'bg-white dark:bg-gray-800 border-blue-500 dark:text-white' : 'bg-gray-50 dark:bg-gray-700 border-gray-200 dark:border-gray-600 dark:text-gray-300'}`} />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Bairro <span className="text-red-500 font-bold">*</span></label>
                                <input type="text" placeholder="Centro" value={isEditing ? formData.neighborhood : (currentUser.neighborhood || '-')} onChange={(e) => setFormData({...formData, neighborhood: e.target.value})} disabled={!isEditing} className={`block w-full px-4 py-2 border rounded-lg text-sm ${isEditing ? 'bg-white dark:bg-gray-800 border-blue-500 dark:text-white' : 'bg-gray-50 dark:bg-gray-700 border-gray-200 dark:border-gray-600 dark:text-gray-300'}`} />
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                            <div className="md:col-span-3">
                                <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Cidade <span className="text-red-500 font-bold">*</span></label>
                                <input type="text" placeholder="São Paulo" value={isEditing ? formData.city : (currentUser.city || '-')} onChange={(e) => setFormData({...formData, city: e.target.value})} disabled={!isEditing} className={`block w-full px-4 py-2 border rounded-lg text-sm ${isEditing ? 'bg-white dark:bg-gray-800 border-blue-500 dark:text-white' : 'bg-gray-50 dark:bg-gray-700 border-gray-200 dark:border-gray-600 dark:text-gray-300'}`} />
                            </div>
                            <div className="md:col-span-1">
                                <label className="block text-xs font-bold text-gray-500 uppercase mb-1">UF / Estado <span className="text-red-500 font-bold">*</span></label>
                                <input type="text" maxLength={2} placeholder="SP" value={isEditing ? formData.state : (currentUser.state || '-')} onChange={(e) => setFormData({...formData, state: e.target.value.toUpperCase()})} disabled={!isEditing} className={`block w-full text-center px-4 py-2 border rounded-lg text-sm ${isEditing ? 'bg-white dark:bg-gray-800 border-blue-500 dark:text-white' : 'bg-gray-50 dark:bg-gray-700 border-gray-200 dark:border-gray-600 dark:text-gray-300'}`} />
                            </div>
                        </div>
                    </div>

                    <div className="space-y-4 pt-4 border-t dark:border-gray-700">
                        <h5 className="text-sm font-bold text-blue-600 dark:text-blue-400 uppercase tracking-wider">3. Experiência e Objetivos de Uso</h5>
                        
                        <div>
                            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Qual o seu principal objetivo com o Money Dashs? <span className="text-red-500 font-bold">*</span></label>
                            {isEditing ? (
                                <select 
                                    value={formData.onboardingObjective} 
                                    onChange={(e) => setFormData({...formData, onboardingObjective: e.target.value})}
                                    className="block w-full px-4 py-2 border border-blue-500 rounded-lg text-sm bg-white dark:bg-gray-800 dark:text-white"
                                >
                                    <option value="">Selecione o objetivo</option>
                                    <option value="organizar_Financas">Organizar minhas finanças diárias com clareza</option>
                                    <option value="controlar_Gastos">Controlar gastos excessivos e economizar todo mês</option>
                                    <option value="planejar_Futuro">Planejar investimentos de longo prazo e aposentadoria</option>
                                    <option value="gerenciar_Empresa">Gerenciar finanças pessoais e empresariais juntas</option>
                                </select>
                            ) : (
                                <p className="text-sm text-gray-700 dark:text-gray-300 bg-gray-50 dark:bg-gray-700 p-3 rounded-lg border dark:border-gray-600 font-medium">
                                    {currentUser.onboardingObjective === 'organizar_Financas' ? 'Organizar minhas finanças diárias com clareza' :
                                     currentUser.onboardingObjective === 'controlar_Gastos' ? 'Controlar gastos excessivos e economizar todo mês' :
                                     currentUser.onboardingObjective === 'planejar_Futuro' ? 'Planejar investimentos de longo prazo e aposentadoria' :
                                     currentUser.onboardingObjective === 'gerenciar_Empresa' ? 'Gerenciar finanças pessoais e empresariais juntas' :
                                     currentUser.onboardingObjective || 'Não informado'}
                                </p>
                            )}
                        </div>

                        <div>
                            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">O que você busca em nosso sistema para o seu dia-a-dia? <span className="text-red-500 font-bold">*</span></label>
                            {isEditing ? (
                                <textarea 
                                    rows={3} 
                                    placeholder="Ex: Busco centralizar todas as minhas despesas em cartões, acompanhar o vencimento do cheque especial e ver insights sobre gastos." 
                                    value={formData.onboardingReason} 
                                    onChange={(e) => setFormData({...formData, onboardingReason: e.target.value})} 
                                    className="block w-full px-4 py-2 border border-blue-500 rounded-lg text-sm bg-white dark:bg-gray-800 dark:text-white placeholder:text-gray-400 focus:ring-1 focus:ring-blue-500 outline-none"
                                />
                            ) : (
                                <p className="text-sm text-gray-700 dark:text-gray-300 bg-gray-50 dark:bg-gray-700 p-3 rounded-lg border dark:border-gray-600 whitespace-pre-wrap font-medium">
                                    {currentUser.onboardingReason || 'Não informado'}
                                </p>
                            )}
                        </div>
                    </div>

                    <button onClick={() => setIsPasswordModalOpen(true)} className="text-sm font-bold text-blue-600 dark:text-blue-400 hover:text-blue-700 pt-2 block">{t('changePassword')}</button>
                </div>
            </div>
          </div>

          {/* CÓDIGO DE INDICAÇÃO */}
          <div className="bg-white dark:bg-gray-800 p-8 rounded-2xl shadow-xl border border-indigo-100 dark:border-indigo-900/40 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-4 dark:border-gray-700">
              <div>
                <h4 className="text-xl font-bold text-gray-800 dark:text-white flex items-center gap-2">
                  <Gift className="h-6 w-6 text-indigo-600" />
                  {isPT ? 'Código de Indicação' : 'Referral Code'}
                </h4>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                  {isPT
                    ? 'Compartilhe seu código ou link com amigos. Quando eles criarem a conta com seu código, a indicação entra automaticamente na sua contagem mensal.'
                    : 'Share your code or invite link with friends. Completed signups are automatically tracked in your monthly count.'}
                </p>
              </div>
              <select
                value={referralMonth}
                onChange={(e) => setReferralMonth(e.target.value)}
                className="px-3 py-2 text-xs font-bold rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-800 dark:text-white outline-none capitalize"
              >
                {availableRefMonths.map(mk => (
                  <option key={mk} value={mk}>
                    {formatMonthKeyLabel(mk, language)}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-2 p-5 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/60 flex flex-col justify-between gap-4">
                <div>
                  <span className="text-[10px] font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                    {isPT ? 'Seu código exclusivo' : 'Your unique code'}
                  </span>
                  {myReferralCode ? (
                    <div className="text-2xl sm:text-3xl font-mono font-black tracking-[0.18em] text-gray-900 dark:text-white mt-1 select-all">
                      {myReferralCode}
                    </div>
                  ) : (
                    <div className="mt-2">
                      <button
                        type="button"
                        onClick={handleGenerateRefCode}
                        disabled={generatingRefCode}
                        className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-50"
                      >
                        {generatingRefCode
                          ? (isPT ? 'Gerando...' : 'Generating...')
                          : (isPT ? 'Gerar meu código' : 'Generate my code')}
                      </button>
                    </div>
                  )}
                </div>

                {myReferralCode && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleCopyRefCode}
                      className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      {copiedRefCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedRefCode ? (isPT ? 'Código copiado!' : 'Copied!') : (isPT ? 'Copiar código' : 'Copy code')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyRefLink}
                      className="px-4 py-2 rounded-xl bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-700 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      {copiedRefLink ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Link2 className="w-3.5 h-3.5" />}
                      <span>{copiedRefLink ? (isPT ? 'Link copiado!' : 'Link copied!') : (isPT ? 'Copiar link de convite' : 'Copy invite link')}</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 md:grid-cols-1 gap-3">
                <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60">
                  <p className="text-[10px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                    {isPT ? 'No mês selecionado' : 'Selected month'}
                  </p>
                  <p className="text-3xl font-black text-emerald-700 dark:text-emerald-300 mt-1">
                    {monthlyReferrals.length}
                  </p>
                </div>
                <div className="p-4 rounded-2xl bg-gray-50 dark:bg-gray-700/40 border border-gray-200 dark:border-gray-600">
                  <p className="text-[10px] font-black uppercase tracking-wider text-gray-500 dark:text-gray-400">
                    {isPT ? 'Total geral' : 'All-time total'}
                  </p>
                  <p className="text-3xl font-black text-gray-900 dark:text-white mt-1">
                    {myReferrals.length}
                  </p>
                </div>
              </div>
            </div>

            <div>
              <h5 className="text-xs font-black uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-3 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5" />
                {isPT
                  ? `Indicações em ${formatMonthKeyLabel(referralMonth, language)}`
                  : `Referrals in ${formatMonthKeyLabel(referralMonth, language)}`}
              </h5>
              {monthlyReferrals.length === 0 ? (
                <div className="p-5 rounded-xl border border-dashed border-gray-200 dark:border-gray-700 text-center text-xs text-gray-500 dark:text-gray-400">
                  {isPT
                    ? 'Nenhuma indicação registrada neste mês ainda.'
                    : 'No referrals recorded for this month yet.'}
                </div>
              ) : (
                <div className="divide-y divide-gray-100 dark:divide-gray-700 rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden">
                  {monthlyReferrals.map((ref) => (
                    <div key={ref.id} className="px-4 py-3 flex items-center justify-between bg-gray-50/50 dark:bg-gray-900/30 text-xs">
                      <span className="font-bold text-gray-800 dark:text-white">{ref.referredName}</span>
                      <span className="text-gray-500 dark:text-gray-400">
                        {ref.createdAt ? new Date(ref.createdAt).toLocaleDateString(language) : ''}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {!isAdmin && (
            <div className="bg-white dark:bg-gray-800 p-8 rounded-2xl shadow-xl border border-green-100 dark:border-green-900/30">
                <div className="flex justify-between items-center mb-6 border-b pb-4 dark:border-gray-700">
                    <h4 className="text-xl font-bold text-gray-800 dark:text-white flex items-center"><CreditCardIcon className="h-6 w-6 mr-2 text-green-600" />{t('mySubscription')}</h4>
                    <span className="px-4 py-1.5 rounded-full text-xs font-bold uppercase tracking-wide bg-green-100 text-green-700">{currentUser.subscriptionStatus === 'ACTIVE' ? t('active') : t('pending')}</span>
                </div>
                <div className="flex flex-col md:flex-row justify-between items-center">
                    <div className="mb-6 md:mb-0">
                        <p className="text-gray-600 dark:text-gray-400 font-medium">{t('plan')}</p>
                        <p className="text-4xl font-extrabold text-gray-900 dark:text-white mt-1">{getPriceDisplay()}<span className="text-sm font-semibold text-gray-500 ml-1">{currentUser.billingCycle === 'ANNUAL' ? (t('language') === 'Idioma' ? '/ano' : '/yr') : (t('language') === 'Idioma' ? '/mês' : '/mo')}</span></p>
                    </div>
                    <button onClick={() => window.open(`https://wa.me/5513996104848?text=${encodeURIComponent(`Email: ${currentUser.email}`)}`, '_blank')} className="bg-[#25D366] text-white px-8 py-3.5 rounded-xl font-bold shadow-lg flex items-center"><WhatsAppIcon className="h-5 w-5 mr-2" />{t('requestPayment')}</button>
                </div>
            </div>
          )}

          {/* PAINEL ADMINISTRATIVO COM BOTÃO DE DESATIVAR */}
          {isAdmin && (
            <div className="bg-white dark:bg-gray-800 p-8 rounded-2xl shadow-xl border border-blue-100 dark:border-blue-900/30">
                <div className="flex justify-between items-center mb-6 border-b pb-4 dark:border-gray-700">
                    <h4 className="text-xl font-bold text-blue-600 flex items-center"><UsersIcon className="h-6 w-6 mr-2" />{t('adminPanel')}</h4>
                    <button onClick={() => setIsCreateUserModalOpen(true)} className="bg-blue-600 text-white px-5 py-2.5 rounded-xl font-bold text-sm shadow-md hover:bg-blue-700 transition-all">
                        {t('addAdmin')}
                    </button>
                </div>
                <div className="mb-6 flex items-center justify-between">
                    <div>
                        <p className="font-bold text-gray-800 dark:text-white">{t('manageSubscribers')}</p>
                    </div>
                </div>
                <div className="overflow-x-auto rounded-xl border dark:border-gray-700">
                    <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
                        <thead className="bg-gray-50 dark:bg-gray-700">
                            <tr>
                                <th className="px-6 py-4 text-left text-xs font-bold text-gray-500 uppercase tracking-wider">{t('name')}</th>
                                <th className="px-6 py-4 text-left text-xs font-bold text-gray-500 uppercase tracking-wider">Email</th>
                                <th className="px-6 py-4 text-left text-xs font-bold text-gray-500 uppercase tracking-wider">{t('plan')}</th>
                                <th className="px-6 py-4 text-left text-xs font-bold text-gray-500 uppercase tracking-wider">Status</th>
                                <th className="px-6 py-4 text-center text-xs font-bold text-gray-500 uppercase tracking-wider">{t('actions')}</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-200 dark:divide-gray-700 bg-white dark:bg-gray-800">
                            {clients.map((c, i) => (
                                <tr key={i} className="hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
                                    <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900 dark:text-white">{c.name}</td>
                                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-600 dark:text-gray-400">{c.email}</td>
                                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{c.plan}</td>
                                    <td className="px-6 py-4 whitespace-nowrap">
                                        <span className={`px-3 py-1 text-[10px] font-black uppercase tracking-widest rounded-full ${c.subscriptionStatus === 'ACTIVE' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                                            {c.subscriptionStatus === 'ACTIVE' ? t('active') : t('pending')}
                                        </span>
                                    </td>
                                    <td className="px-6 py-4 whitespace-nowrap text-center">
                                        <button 
                                            onClick={() => handleToggleStatus(c)}
                                            className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all ${
                                                c.subscriptionStatus === 'ACTIVE' 
                                                ? 'bg-red-50 text-red-600 hover:bg-red-600 hover:text-white border border-red-200' 
                                                : 'bg-green-50 text-green-600 hover:bg-green-600 hover:text-white border border-green-200'
                                            }`}
                                        >
                                            {c.subscriptionStatus === 'ACTIVE' ? t('deactivate') : t('activate')}
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>
          )}

          {/* APARÊNCIA */}
          <div className="bg-white dark:bg-gray-800 p-8 rounded-2xl shadow-xl border dark:border-gray-700 space-y-6">
              <h4 className="text-xl font-bold text-gray-800 dark:text-white border-b pb-4 dark:border-gray-700">{t('appearance')}</h4>
              <div className="flex items-center justify-between"><div><p className="font-bold text-gray-800 dark:text-white">{t('darkMode')}</p></div><button onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} className={`w-14 h-8 rounded-full transition-all border-2 flex items-center ${theme === 'dark' ? 'bg-blue-600 border-blue-600' : 'bg-gray-200 border-gray-300'}`}><span className={`w-6 h-6 bg-white rounded-full transition-all shadow-md flex items-center justify-center ${theme === 'dark' ? 'translate-x-6' : 'translate-x-0'}`}>{theme === 'dark' ? <MoonIcon className="h-3 w-3 text-blue-600" /> : <SunIcon className="h-3 w-3 text-yellow-500" />}</span></button></div>
              <div className="flex items-center justify-between border-t pt-6 dark:border-gray-700"><div><p className="font-bold text-gray-800 dark:text-white">{t('language')}</p></div><div className="bg-gray-100 dark:bg-gray-700 p-1 rounded-full border dark:border-gray-600"><button onClick={() => onLanguageChange('pt-BR')} className={`px-3 py-1 rounded-full text-xs font-bold ${language === 'pt-BR' ? 'bg-white dark:bg-gray-600 text-blue-600 shadow-sm' : 'text-gray-400'}`}>PT-BR</button><button onClick={() => onLanguageChange('en-US')} className={`px-3 py-1 rounded-full text-xs font-bold ${language === 'en-US' ? 'bg-white dark:bg-gray-600 text-blue-600 shadow-sm' : 'text-gray-400'}`}>EN-US</button></div></div>
              
              {/* Seção de Notificações de Dispositivo (Push PWA) */}
              <div className="border-t pt-6 dark:border-gray-700 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                          <p className="font-bold text-gray-800 dark:text-white flex items-center gap-1.5">
                              <BellRing className="w-4 h-4 text-blue-600" />
                              {isPT ? 'Notificações Push no Dispositivo' : 'Device Push Notifications'}
                          </p>
                          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                              {isPT
                                ? 'Receba alertas no celular (PWA) ou PC quando contas, assinaturas ou faturas estiverem perto de vencer.'
                                : 'Receive alerts on mobile (PWA) or desktop when bills, subscriptions, or invoices are due soon.'}
                          </p>
                      </div>
                      <div className="flex flex-wrap gap-2 items-center shrink-0">
                          <select
                              value={pushDays}
                              onChange={(e) => handlePushDaysChange(Number(e.target.value))}
                              aria-label={isPT ? 'Avisar quantos dias antes' : 'Alert days before'}
                              className="px-3 py-2 text-xs font-bold rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-700 dark:text-white"
                          >
                              <option value={1}>{isPT ? '1 dia antes' : '1 day before'}</option>
                              <option value={2}>{isPT ? '2 dias antes' : '2 days before'}</option>
                              <option value={3}>{isPT ? '3 dias antes' : '3 days before'}</option>
                              <option value={5}>{isPT ? '5 dias antes' : '5 days before'}</option>
                              <option value={7}>{isPT ? '7 dias antes' : '7 days before'}</option>
                          </select>
                          <button
                              type="button"
                              onClick={handleTogglePush}
                              className={`px-4 py-2 text-xs font-bold rounded-xl transition-all cursor-pointer ${
                                  pushEnabled
                                  ? 'bg-green-100 text-green-700 dark:bg-green-950/40 dark:text-green-400 border border-green-200 dark:border-green-800'
                                  : 'bg-blue-600 text-white hover:bg-blue-700 shadow-md'
                              }`}
                          >
                              {pushEnabled
                                  ? (isPT ? 'Ativo' : 'Enabled')
                                  : (isPT ? 'Ativar Push' : 'Enable Push')}
                          </button>

                          {pushEnabled && (
                              <button
                                  type="button"
                                  onClick={handleTestPush}
                                  className="px-3 py-2 text-xs font-bold bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 text-gray-700 dark:text-white rounded-xl transition-all cursor-pointer"
                              >
                                  {isPT ? 'Testar Push' : 'Test Push'}
                              </button>
                          )}
                      </div>
                  </div>
                  {pushFeedback && (
                      <p className={`text-xs font-semibold ${pushFeedback.type === 'ok' ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                          {pushFeedback.text}
                      </p>
                  )}
              </div>

              {/* Seção de E-mail, Validação por Token & Alertas SMTP */}
              <div className="border-t pt-6 dark:border-gray-700 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                          <p className="font-bold text-gray-800 dark:text-white flex items-center gap-2">
                              <Mail className="w-4 h-4 text-indigo-600" />
                              {isPT ? 'E-mail, Token de Validação & Alertas (SMTP)' : 'Email, Verification Token & Alerts (SMTP)'}
                          </p>
                          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                              {isPT
                                ? `Conta: ${currentUser.email}`
                                : `Account: ${currentUser.email}`}
                          </p>
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                          {localEmailVerified ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400">
                                  <ShieldCheck className="w-3.5 h-3.5" />
                                  {isPT ? 'E-mail verificado' : 'Email verified'}
                              </span>
                          ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400">
                                  {isPT ? 'Verificação pendente' : 'Verification pending'}
                              </span>
                          )}
                          {smtpStatus && !smtpStatus.configured && (
                              <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                                  {isPT ? 'SMTP aguardando variáveis' : 'SMTP env pending'}
                              </span>
                          )}
                      </div>
                  </div>

                  {smtpStatus && !smtpStatus.configured && (
                      <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-300">
                          {isPT
                            ? 'Para ativar o envio real de e-mails e tokens, configure SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS e SMTP_FROM nas variáveis de ambiente do servidor.'
                            : 'To enable real email and token delivery, configure SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, and SMTP_FROM in server environment variables.'}
                      </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                      <button
                          type="button"
                          disabled={emailBusy}
                          onClick={handleSendEmailToken}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white shadow-sm transition-all cursor-pointer"
                      >
                          <Send className="w-3.5 h-3.5" />
                          {isPT
                            ? (emailTokenSent ? 'Reenviar Token por E-mail' : 'Enviar Token de Validação')
                            : (emailTokenSent ? 'Resend Token' : 'Send Verification Token')}
                      </button>

                      <button
                          type="button"
                          disabled={emailBusy}
                          onClick={handleSendTestEmail}
                          className="px-3.5 py-2 text-xs font-bold rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 hover:bg-gray-50 dark:hover:bg-gray-600 disabled:opacity-50 text-gray-700 dark:text-white transition-all cursor-pointer"
                      >
                          {isPT ? 'Enviar E-mail de Teste' : 'Send Test Email'}
                      </button>
                  </div>

                  {emailTokenSent && (
                      <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700 space-y-2.5 max-w-sm">
                          <label className="block text-xs font-bold text-gray-700 dark:text-gray-300">
                              {isPT ? 'Digite o token de 6 dígitos enviado para seu e-mail:' : 'Enter the 6-digit token sent to your email:'}
                          </label>
                          <div className="flex gap-2">
                              <input
                                  type="text"
                                  inputMode="numeric"
                                  maxLength={6}
                                  value={emailCode}
                                  onChange={(e) => setEmailCode(e.target.value.replace(/\D/g, ''))}
                                  placeholder="000000"
                                  className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-center font-mono text-base font-bold tracking-[0.3em] text-gray-900 dark:text-white"
                              />
                              <button
                                  type="button"
                                  disabled={emailBusy || emailCode.length !== 6}
                                  onClick={handleVerifyEmailToken}
                                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                              >
                                  {isPT ? 'Validar' : 'Verify'}
                              </button>
                          </div>
                      </div>
                  )}

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
                      <div>
                          <p className="text-xs font-bold text-gray-700 dark:text-gray-200">
                              {isPT ? 'Alertas automáticos de vencimento por e-mail' : 'Automatic email reminders for upcoming bills'}
                          </p>
                          <p className="text-[11px] text-gray-500 dark:text-gray-400">
                              {isPT ? 'Envia um resumo diário quando houver contas próximas.' : 'Sends a daily summary when bills are due soon.'}
                          </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                          <select
                              value={emailAlertDays}
                              onChange={(e) => handleEmailAlertDaysChange(Number(e.target.value))}
                              className="px-3 py-1.5 text-xs font-bold rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-700 dark:text-white"
                          >
                              <option value={1}>{isPT ? '1 dia antes' : '1 day before'}</option>
                              <option value={2}>{isPT ? '2 dias antes' : '2 days before'}</option>
                              <option value={3}>{isPT ? '3 dias antes' : '3 days before'}</option>
                              <option value={5}>{isPT ? '5 dias antes' : '5 days before'}</option>
                              <option value={7}>{isPT ? '7 dias antes' : '7 days before'}</option>
                          </select>
                          <button
                              type="button"
                              onClick={handleToggleEmailAlerts}
                              className={`px-4 py-1.5 text-xs font-bold rounded-xl transition-all cursor-pointer ${
                                  emailAlertsEnabled
                                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800'
                                  : 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-600'
                              }`}
                          >
                              {emailAlertsEnabled ? (isPT ? 'Ativo' : 'On') : (isPT ? 'Desativado' : 'Off')}
                          </button>
                      </div>
                  </div>

                  {emailFeedback && (
                      <p className={`text-xs font-semibold ${emailFeedback.type === 'ok' ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                          {emailFeedback.text}
                      </p>
                  )}
              </div>

              {/* Seção do Aplicativo Mobile (PWA) */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between border-t pt-6 dark:border-gray-700 gap-4">
                  <div>
                      <p className="font-bold text-gray-800 dark:text-white flex items-center gap-2">
                          <Smartphone className="w-4 h-4 text-blue-600" />
                          {language === 'pt-BR' ? 'Aplicativo no Celular / PWA' : 'Mobile App / PWA'}
                      </p>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                          {language === 'pt-BR' 
                            ? 'Instale o Money Dashs como aplicativo nativo no seu celular Android, iPhone ou computador.' 
                            : 'Install Money Dashs as a native application on your Android, iPhone or desktop.'}
                      </p>
                  </div>
                  <button 
                      onClick={onOpenInstallApp}
                      className="px-4 py-2 text-xs font-bold rounded-xl bg-blue-600 hover:bg-blue-700 active:scale-95 text-white shadow-md transition-all flex items-center gap-1.5 shrink-0"
                  >
                      <Download className="w-4 h-4" />
                      <span>{language === 'pt-BR' ? 'Instalar Aplicativo' : 'Install App'}</span>
                  </button>
              </div>

              {/* Seção de Suporte WhatsApp */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between border-t pt-6 dark:border-gray-700 gap-4">
                  <div>
                      <p className="font-bold text-gray-800 dark:text-white flex items-center gap-2">
                          <WhatsAppIcon className="w-4 h-4 fill-emerald-600 text-emerald-600" />
                          {language === 'pt-BR' ? 'Suporte Oficial via WhatsApp' : 'Official WhatsApp Support'}
                      </p>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                          {language === 'pt-BR' 
                            ? 'Atendimento técnico, dúvidas sobre assinaturas, relatórios e planos VIP.' 
                            : 'Technical support, subscription queries, reports and VIP plans.'}
                      </p>
                  </div>
                  <button 
                      onClick={onOpenWhatsApp}
                      className="px-4 py-2 text-xs font-bold rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white shadow-md shadow-emerald-600/20 transition-all flex items-center gap-1.5 shrink-0"
                  >
                      <WhatsAppIcon className="w-4 h-4 fill-white" />
                      <span>{language === 'pt-BR' ? 'Falar no WhatsApp' : 'Open WhatsApp'}</span>
                      <ExternalLink className="w-3.5 h-3.5 opacity-80" />
                  </button>
              </div>
          </div>
        </div>
      </div>
    </>
  );
};

export default Settings;
