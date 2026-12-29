
import React, { useState, useEffect, useCallback, useRef } from 'react';
import Sidebar from './components/Sidebar';
import Header from './components/Header';
import { TourGuide } from './components/TourGuide';
import BottomNav from './components/BottomNav';
import Dashboard from './pages/Dashboard';
import Transactions from './pages/Transactions';
import Investments from './pages/Investments';
import Agenda from './pages/Agenda';
import Goals from './pages/Goals';
import Reports from './pages/Reports';
import Settings from './pages/Settings';
import AIInsights from './pages/AIInsights';
import Admin from './pages/Admin';
import LoginPage from './pages/LoginPage';
import LandingPage from './pages/LandingPage';
import TransactionModal from './components/TransactionModal';
import TransferModal from './components/TransferModal';
import PlanSelectionModal from './components/PlanSelectionModal';
import { PersonalTransaction, Investment, User, Page, Theme, CalendarEvent, Plan, BillingCycle, TransactionType, Language, Currency, CreditCard, CreditTransaction, AiConversation, Subscription, SystemNotification, Goal, WishlistItem, MonthlyBudget } from './types';
import { api } from './services/api';
import { auth, db, handleFirestoreError, OperationType } from './services/firebase';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { collection, query, where, onSnapshot, getDocFromServer, doc, getDoc } from 'firebase/firestore';
import { WhatsAppModal } from './components/WhatsAppModal';
import { InstallAppModal } from './components/InstallAppModal';
import Toast, { ToastMessage } from './components/Toast';
import { CheckCircleIcon } from 'lucide-react';
import { translations } from './translations';
import Credits from './pages/Credits';
import Subscriptions from './pages/Subscriptions';
import Wishlist from './pages/Wishlist';
import SalaryBudget from './pages/SalaryBudget';
import {
  loadLocalCustomCategories,
  loadLocalCategoryRenames,
  saveLocalCategoryPrefs,
} from './utils/categories';
import {
  EMAIL_ALERT_DEDUP_KEY,
  EMAIL_SYS_NOTIF_DEDUP_KEY,
  PUSH_DEDUP_KEY,
  getAlreadySentToday,
  getPushDaysBefore,
  getUpcomingBillAlerts,
  isPushNotificationEnabled,
  markSentToday,
  showLocalPushNotification,
} from './utils/notifications';
import { PENDING_REFERRAL_STORAGE_KEY, normalizeReferralCode } from './utils/referrals';

const App: React.FC = () => {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [activePage, setActivePage] = useState<Page>('Dashboard');
  const [transactions, setTransactions] = useState<PersonalTransaction[]>([]);
  const [investments, setInvestments] = useState<Investment[]>([]);
  const [tasks, setTasks] = useState<CalendarEvent[]>([]);
  const [creditCards, setCreditCards] = useState<CreditCard[]>([]);
  const [creditTransactions, setCreditTransactions] = useState<CreditTransaction[]>([]);
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [wishlistItems, setWishlistItems] = useState<WishlistItem[]>([]);
  const [monthlyBudgets, setMonthlyBudgets] = useState<MonthlyBudget[]>([]);
  const [systemNotifications, setSystemNotifications] = useState<SystemNotification[]>([]);
  const [aiConversation, setAiConversation] = useState<AiConversation | null>(null);
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem('theme') as Theme) || 'light');
  const [language, setLanguage] = useState<Language>(() => (localStorage.getItem('language') as Language) || 'pt-BR');
  const [selectedCurrency, setSelectedCurrency] = useState<Currency>(() => (localStorage.getItem('selected_currency') as Currency) || 'BRL');
  const [searchQuery, setSearchQuery] = useState('');
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoginScreen, setIsLoginScreen] = useState(false);
  const [preSelectRegister, setPreSelectRegister] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<Plan>('PRO');
  const [selectedBillingCycle, setSelectedBillingCycle] = useState<BillingCycle>('MONTHLY');
  const [isPlanModalOpen, setIsPlanModalOpen] = useState(false);
  const [isTransactionModalOpen, setIsTransactionModalOpen] = useState(false);
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [editingTransaction, setEditingTransaction] = useState<PersonalTransaction | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [isTourOpen, setIsTourOpen] = useState(false);
  const [isWhatsAppModalOpen, setIsWhatsAppModalOpen] = useState(false);
  const [isInstallAppModalOpen, setIsInstallAppModalOpen] = useState(false);
  const [customCategories, setCustomCategories] = useState<string[]>(() => loadLocalCustomCategories());
  const [categoryRenames, setCategoryRenames] = useState<Record<string, string>>(() => loadLocalCategoryRenames());
  const currentUserRef = useRef<User | null>(null);
  currentUserRef.current = currentUser;
  const inFlightSysEmailIdsRef = useRef<Set<string>>(new Set());
  const inFlightBillAlertRef = useRef<boolean>(false);
  const ensuredReferralForUidRef = useRef<string | null>(null);

  // Capture ?ref=CODE from invite links and open signup when present
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const refParam = normalizeReferralCode(params.get('ref') || '');
      if (refParam && refParam.length >= 4) {
        sessionStorage.setItem(PENDING_REFERRAL_STORAGE_KEY, refParam);
        setPreSelectRegister(true);
        setIsLoginScreen(true);
      }
    } catch {
      // ignore
    }
  }, []);

  // Auto-start onboarding tour for new users on log in
  useEffect(() => {
    if (token && isAuthReady) {
        const completed = localStorage.getItem('tour_completed_v1');
        if (!completed) {
            const timer = setTimeout(() => {
                setActivePage('Dashboard');
                setIsTourOpen(true);
            }, 1500);
            return () => clearTimeout(timer);
        }
    }
  }, [token, isAuthReady]);

  const handleStartTour = () => {
    setActivePage('Dashboard');
    setIsTourOpen(true);
  };

  useEffect(() => {
    if (theme === 'dark') document.documentElement.classList.add('dark');
    else document.documentElement.classList.remove('dark');
    localStorage.setItem('theme', theme);
  }, [theme]);

  // Test connection
  useEffect(() => {
    const testConnection = async () => {
      try {
        await getDocFromServer(doc(db, 'test', 'connection'));
      } catch (error: any) {
        if (error.message && error.message.includes('the client is offline')) {
          console.error("Please check your Firebase configuration.");
        }
      }
    };
    testConnection();
  }, []);

  useEffect(() => {
    let unsubProfile: (() => void) | null = null;

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user) {
        setToken(user.uid);
        
        // Ensure user document exists in Firestore
        const userRef = doc(db, 'users', user.uid);
        const userSnap = await getDoc(userRef);
        if (!userSnap.exists()) {
            const newUser: User = {
                name: user.displayName || 'Usuário',
                email: user.email || '',
                plan: 'PRO',
                subscriptionStatus: 'ACTIVE', // Default to active for trial/demo purposes
                role: 'user',
                billingCycle: 'MONTHLY',
                language: 'pt-BR',
                createdAt: new Date().toISOString()
            };
            await api.createUser(newUser, user.uid);
        }

        // Use onSnapshot for real-time profile updates (approval/deactivation)
        unsubProfile = onSnapshot(userRef, (docSnap) => {
            if (docSnap.exists()) {
                const userData = { ...docSnap.data(), id: docSnap.id } as User;
                setCurrentUser(userData);
                if (userData.language) setLanguage(userData.language);
                if (Array.isArray(userData.customCategories)) {
                  setCustomCategories(userData.customCategories);
                  saveLocalCategoryPrefs(
                    userData.customCategories,
                    userData.categoryRenames || loadLocalCategoryRenames()
                  );
                }
                if (userData.categoryRenames && typeof userData.categoryRenames === 'object') {
                  setCategoryRenames(userData.categoryRenames);
                  saveLocalCategoryPrefs(
                    Array.isArray(userData.customCategories) ? userData.customCategories : loadLocalCustomCategories(),
                    userData.categoryRenames
                  );
                }
                if (!userData.referralCode && ensuredReferralForUidRef.current !== user.uid) {
                  ensuredReferralForUidRef.current = user.uid;
                  api.ensureUserReferralCode(user.uid, userData.name || user.displayName || undefined);
                }
            }
        });
      } else {
        if (unsubProfile) unsubProfile();
        setToken(null);
        setCurrentUser(null);
        setTransactions([]);
        setInvestments([]);
        setTasks([]);
        setCreditCards([]);
        setCreditTransactions([]);
        setSubscriptions([]);
        setWishlistItems([]);
        setMonthlyBudgets([]);
        setSystemNotifications([]);
      }
      setIsAuthReady(true);
    });
    return () => {
        unsubscribe();
        if (unsubProfile) unsubProfile();
    };
  }, []);

  useEffect(() => {
    if (!token || !isAuthReady) {
        // Reset data if token is lost
        if (isAuthReady && !token) {
            setTransactions([]);
            setInvestments([]);
            setTasks([]);
            setCreditCards([]);
            setCreditTransactions([]);
            setWishlistItems([]);
            setMonthlyBudgets([]);
            setSystemNotifications([]);
        }
        return;
    };

    const qT = query(collection(db, 'transactions'), where('userId', '==', token));
    const unsubT = onSnapshot(qT, (snap) => {
      const fetched = snap.docs.map(d => ({ ...d.data(), id: d.id } as PersonalTransaction));
      // Sort by date descending, then by document id for stability
      const sorted = fetched.sort((a, b) => {
          const dateA = new Date(a.date).getTime();
          const dateB = new Date(b.date).getTime();
          if (dateB !== dateA) return dateB - dateA;
          return b.id.localeCompare(a.id);
      });
      setTransactions(sorted);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'transactions');
    });

    const qI = query(collection(db, 'investments'), where('userId', '==', token));
    const unsubI = onSnapshot(qI, (snap) => {
      setInvestments(snap.docs.map(d => ({ ...d.data(), id: d.id } as Investment)));
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'investments');
    });

    const qC = query(collection(db, 'calendar'), where('userId', '==', token));
    const unsubC = onSnapshot(qC, (snap) => {
      setTasks(snap.docs.map(d => ({ ...d.data(), id: d.id } as CalendarEvent)));
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'calendar');
    });

    const qCC = query(collection(db, 'credit_cards'), where('userId', '==', token));
    const unsubCC = onSnapshot(qCC, (snap) => {
      setCreditCards(snap.docs.map(d => ({ ...d.data(), id: d.id } as CreditCard)));
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'credit_cards');
    });

    const qCT = query(collection(db, 'credit_transactions'), where('userId', '==', token));
    const unsubCT = onSnapshot(qCT, (snap) => {
      setCreditTransactions(snap.docs.map(d => ({ ...d.data(), id: d.id } as CreditTransaction)));
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'credit_transactions');
    });

    const qSub = query(collection(db, 'subscriptions'), where('userId', '==', token));
    const unsubSub = onSnapshot(qSub, (snap) => {
      setSubscriptions(snap.docs.map(d => ({ ...d.data(), id: d.id } as Subscription)));
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'subscriptions');
    });

    const qGoals = query(collection(db, 'goals'), where('userId', '==', token));
    const unsubGoals = onSnapshot(qGoals, (snap) => {
      const list = snap.docs.map(d => {
        const data = d.data();
        return {
          ...data,
          id: d.id,
          title: String(data.title || '').trim(),
          description: String(data.description || ''),
          category: String(data.category || 'Reserva'),
          targetAmount: Number(data.targetAmount) || 0,
          currentAmount: Number(data.currentAmount) || 0,
          currency: ((data.currency || 'BRL').toUpperCase() === 'USD' ? 'USD' : 'BRL') as Currency,
          targetMonths: Number(data.targetMonths) || 6,
          startDate: String(data.startDate || ''),
          deadlineDate: String(data.deadlineDate || ''),
          distributionType: data.distributionType === 'CUSTOM' ? 'CUSTOM' : 'EQUAL',
          status: (Number(data.currentAmount) || 0) >= (Number(data.targetAmount) || 1) ? 'COMPLETED' : (data.status || 'IN_PROGRESS'),
          milestones: Array.isArray(data.milestones) ? data.milestones.map((m: any, idx: number) => ({
            ...m,
            id: String(m.id || `m_${idx + 1}`),
            monthNumber: Number(m.monthNumber) || (idx + 1),
            monthLabel: String(m.monthLabel || `Mês ${idx + 1}`),
            targetAmount: Number(m.targetAmount) || 0,
            savedAmount: Number(m.savedAmount) || 0,
            isCompleted: Boolean(m.isCompleted || ((Number(m.savedAmount) || 0) >= (Number(m.targetAmount) || 1) && Number(m.targetAmount) > 0))
          })) : [],
          contributions: Array.isArray(data.contributions) ? data.contributions : []
        } as Goal;
      });

      // Self-heal: If local cache had higher saved amounts that failed to reach Firestore earlier, heal them!
      if (token) {
        try {
          const cachedRaw = localStorage.getItem(`cached_goals_${token}`);
          if (cachedRaw) {
            const cachedList: Goal[] = JSON.parse(cachedRaw);
            for (const cg of cachedList) {
              const matched = list.find(g => g.id === cg.id);
              if (matched && Number(cg.currentAmount) > Number(matched.currentAmount)) {
                matched.currentAmount = Number(cg.currentAmount);
                matched.milestones = cg.milestones || matched.milestones;
                matched.contributions = cg.contributions || matched.contributions;
                matched.status = matched.currentAmount >= matched.targetAmount ? 'COMPLETED' : matched.status;
                // Asynchronously update Firestore to heal the document
                api.createGoal(matched, token);
                api.syncGoalInvestment(matched, token);
              } else if (!matched && cg.id && cg.id.startsWith('local_')) {
                list.push(cg);
                api.createGoal(cg, token);
              }
            }
          }
        } catch (e) {
          console.warn("Error reconciling cached goals:", e);
        }
      }

      setGoals(list);
      if (token) localStorage.setItem(`cached_goals_${token}`, JSON.stringify(list));
    }, (error) => {
      console.warn('Goals snapshot warning:', error);
      if (token) {
        const cached = localStorage.getItem(`cached_goals_${token}`);
        if (cached) {
          try {
            setGoals(JSON.parse(cached));
          } catch (e) {}
        }
      }
    });

    const mirrorSystemNotificationEmail = (notifId: string, title: string, message: string) => {
      const userSnapshot = currentUserRef.current;
      const targetEmail = (userSnapshot?.email || auth.currentUser?.email || '').trim().toLowerCase();
      if (!targetEmail || userSnapshot?.emailNotifications === false) return;
      if (inFlightSysEmailIdsRef.current.has(notifId)) return;

      const sentIds = getAlreadySentToday(EMAIL_SYS_NOTIF_DEDUP_KEY);
      if (sentIds.includes(notifId)) return;

      inFlightSysEmailIdsRef.current.add(notifId);
      fetch('/api/email/send-notification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: targetEmail,
          name: userSnapshot?.name || auth.currentUser?.displayName || '',
          title,
          message,
          language: userSnapshot?.language || 'pt-BR',
        }),
      })
        .then(async (res) => {
          if (res.ok) {
            markSentToday(EMAIL_SYS_NOTIF_DEDUP_KEY, [notifId]);
          } else {
            const errText = await res.text().catch(() => '');
            console.warn('[Email Notification] Failed to send:', res.status, errText);
          }
        })
        .catch((err) => {
          console.warn('[Email Notification] Network error:', err);
        })
        .finally(() => {
          inFlightSysEmailIdsRef.current.delete(notifId);
        });
    };

    let isInitialNotifLoad = true;
    const qNotif = query(collection(db, 'notifications'), where('userId', 'in', ['all', token]));
    const unsubNotif = onSnapshot(qNotif, (snap) => {
      const loadedNotifs = snap.docs.map(d => ({ ...d.data(), id: d.id } as SystemNotification));
      setSystemNotifications(loadedNotifs);

      if (!isInitialNotifLoad) {
        snap.docChanges().forEach((change) => {
          if (change.type === 'added') {
            const data = change.doc.data();
            const title = data.title || 'Novo Alerta do Sistema';
            const message = data.message || '';

            if (isPushNotificationEnabled()) {
              showLocalPushNotification(title, {
                body: message,
                tag: `gts-sys-${change.doc.id}`,
              });
            }

            mirrorSystemNotificationEmail(change.doc.id, title, message);
          }
        });
      }
      isInitialNotifLoad = false;
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'notifications');
    });

    const qWishlist = query(collection(db, 'wishlist'), where('userId', '==', token));
    const unsubWishlist = onSnapshot(qWishlist, (snap) => {
      const list = snap.docs.map(d => ({
        ...d.data(),
        id: d.id,
        price: Number(d.data().price) || 0,
        currency: ((d.data().currency || 'BRL').toUpperCase() === 'USD' ? 'USD' : 'BRL') as Currency,
        status: d.data().status === 'PURCHASED' ? 'PURCHASED' : 'PENDING',
        link: typeof d.data().link === 'string' ? d.data().link : '',
      } as WishlistItem));
      setWishlistItems(list);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'wishlist');
    });

    const qBudgets = query(collection(db, 'monthly_budgets'), where('userId', '==', token));
    const unsubBudgets = onSnapshot(qBudgets, (snap) => {
      const list = snap.docs.map(d => ({
        ...d.data(),
        id: d.id,
        salary: Number(d.data().salary) || 0,
        currency: ((d.data().currency || 'BRL').toUpperCase() === 'USD' ? 'USD' : 'BRL') as Currency,
        extraIncomes: Array.isArray(d.data().extraIncomes) ? d.data().extraIncomes : [],
        expenses: Array.isArray(d.data().expenses) ? d.data().expenses : [],
      } as MonthlyBudget));
      setMonthlyBudgets(list);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'monthly_budgets');
    });

    const unsubAI = onSnapshot(doc(db, 'ai_conversations', token), (snap) => {
      if (snap.exists()) {
        setAiConversation({ ...snap.data(), id: snap.id } as AiConversation);
      } else {
        setAiConversation(null);
      }
    }, (error) => {
      handleFirestoreError(error, OperationType.GET, `ai_conversations/${token}`);
    });

    return () => {
      unsubT();
      unsubI();
      unsubC();
      unsubCC();
      unsubCT();
      unsubSub();
      unsubGoals();
      unsubWishlist();
      unsubBudgets();
      unsubAI();
      unsubNotif();
    };
  }, [token, isAuthReady]);

  const handleLogin = (user: User, authToken: string) => {
    setCurrentUser(user);
    setToken(authToken);
    setIsLoginScreen(false);
  };

  const handleLogout = async () => {
    try {
      await signOut(auth);
      // State cleanup will be handled by onAuthStateChanged
      setIsLoginScreen(false);
      setActivePage('Dashboard');
    } catch (error) {
      console.error("Erro ao sair:", error);
    }
  };

  const handleSaveTransfer = async (data: { fromCurrency: Currency, toCurrency: Currency, amountFrom: number, amountTo: number, rate: number }) => {
    if (!token) return;
    try {
        const date = new Date().toISOString().split('T')[0];
        
        // 1. Débito da conta de origem
        await api.createTransaction({
            description: `Transferência (Saída) p/ ${data.toCurrency}`,
            amount: data.amountFrom,
            currency: data.fromCurrency,
            date,
            type: TransactionType.Despesa,
            category: 'Câmbio/Transferência'
        }, token);

        // 2. Crédito na conta de destino
        await api.createTransaction({
            description: `Transferência (Entrada) de ${data.fromCurrency}`,
            amount: data.amountTo,
            currency: data.toCurrency,
            date,
            type: TransactionType.Receita,
            category: 'Câmbio/Transferência'
        }, token);

        setToast({ id: Date.now().toString(), message: "Transferência realizada com sucesso!", type: 'success' });
    } catch (error) {
        setToast({ id: Date.now().toString(), message: "Erro ao realizar transferência.", type: 'error' });
    }
  };

  const handleUpdatePlan = async (plan: Plan, billing: BillingCycle) => {
    if (!token) return;
    try {
        await api.updateUser(token, { plan, billingCycle: billing });
        setCurrentUser(prev => prev ? { ...prev, plan, billingCycle: billing } : null);
        setToast({ id: Date.now().toString(), message: `Plano atualizado para ${plan}!`, type: 'success' });
        setIsPlanModalOpen(false);
    } catch (error) {
        setToast({ id: Date.now().toString(), message: "Erro ao atualizar plano.", type: 'error' });
    }
  };

  // Auto-sync all existing goals into the investments collection so historical/existing goals are registered as investments
  useEffect(() => {
    if (!token || !isAuthReady || goals.length === 0) return;

    const syncExistingGoals = async () => {
      for (const g of goals) {
        const invId = `goal_inv_${g.id}`;
        const existingInv = investments.find(
          i => i.id === invId || i.goalId === g.id
        );
        const gAmount = Number(g.currentAmount) || 0;
        if (!existingInv || Math.abs((existingInv.currentValue || 0) - gAmount) > 0.01) {
          try {
            const res = await api.syncGoalInvestment(g, token);
            if (res && !res.error && res.investment) {
              setInvestments(prev => {
                const filtered = prev.filter(i => i.id !== res.investment.id && i.goalId !== g.id);
                return [res.investment, ...filtered];
              });
            }
          } catch (e) {
            console.warn("Auto-sync goal warning:", e);
          }
        }
      }
    };

    syncExistingGoals();
  }, [token, isAuthReady, goals]);

  const handleSaveGoal = async (goalData: Omit<Goal, 'id'> & { id?: string }, initialDeductFromBalance: boolean = false) => {
    try {
      const isNew = !goalData.id;
      const res = await api.createGoal(goalData, token || '');
      const savedGoalId = goalData.id || res?.id || ('local_goal_' + Date.now());
      const fullGoal = (res?.goal || { ...goalData, id: savedGoalId }) as Goal;

      // ATUALIZAÇÃO INSTANTÂNEA NO ESTADO DE METAS
      setGoals(prev => {
        const filtered = prev.filter(g => g.id !== savedGoalId);
        return [fullGoal, ...filtered];
      });

      // Se tiver valor inicial guardado na criação da meta e o usuário optou por deduzir do saldo
      const initAmount = Number(goalData.currentAmount) || 0;
      if (isNew && initAmount > 0 && initialDeductFromBalance) {
        await api.createTransaction({
          description: `Aporte Inicial Meta: ${goalData.title}`,
          amount: initAmount,
          type: TransactionType.Despesa,
          category: 'Investimento',
          currency: goalData.currency || 'BRL',
          date: new Date().toISOString().slice(0, 10),
        }, token || '');
      }

      // Sincroniza e REGISTRA IMEDIATAMENTE como Investimento no Firestore e no estado local!
      if (token && savedGoalId) {
        const syncRes = await api.syncGoalInvestment(fullGoal, token);
        if (syncRes && !syncRes.error && syncRes.investment) {
          setInvestments(prev => {
            const filtered = prev.filter(i => i.id !== syncRes.investment.id && i.goalId !== savedGoalId);
            return [syncRes.investment, ...filtered];
          });
        }
      }

      setToast({ 
        id: Date.now().toString(), 
        message: language === 'pt-BR' ? 'Meta salva e registrada em Investimentos!' : 'Goal saved and registered in Investments!', 
        type: 'success' 
      });
    } catch (err) {
      setToast({ 
        id: Date.now().toString(), 
        message: language === 'pt-BR' ? 'Erro ao salvar meta.' : 'Error saving goal.', 
        type: 'error' 
      });
    }
  };

  const handleDeleteGoal = async (id: string) => {
    try {
      // Remove do estado local imediatamente
      setGoals(prev => prev.filter(g => g.id !== id));
      setInvestments(prev => prev.filter(i => i.goalId !== id && i.id !== `goal_inv_${id}`));

      await api.deleteGoal(id, token || '');
      if (token) {
        await api.deleteGoalInvestment(id, token);
      }
      setToast({ 
        id: Date.now().toString(), 
        message: language === 'pt-BR' ? 'Meta e investimento removidos com sucesso.' : 'Goal and investment deleted.', 
        type: 'info' 
      });
    } catch (err) {
      setToast({ 
        id: Date.now().toString(), 
        message: language === 'pt-BR' ? 'Erro ao excluir meta.' : 'Error deleting goal.', 
        type: 'error' 
      });
    }
  };

  const handleDepositToGoal = async (
    goalId: string,
    amount: number,
    milestoneId?: string,
    deductFromBalance?: boolean,
    date?: string,
    note?: string
  ) => {
    const goal = goals.find(g => g.id === goalId);
    if (!goal) return;

    try {
      const numAmount = Number(amount) || 0;
      if (numAmount <= 0) return;

      const newCurrent = Number(((Number(goal.currentAmount) || 0) + numAmount).toFixed(2));
      
      let remainingToAllocate = numAmount;
      const updatedMilestones = (goal.milestones || []).map((m, idx) => {
        if (milestoneId) {
          if (m.id === milestoneId) {
            const currentSaved = Number(m.savedAmount) || 0;
            const newSaved = Number((currentSaved + numAmount).toFixed(2));
            const isCompleted = newSaved >= m.targetAmount;
            return {
              ...m,
              savedAmount: newSaved,
              isCompleted,
              completedAt: isCompleted ? (m.completedAt || new Date().toISOString()) : ''
            };
          }
          return m;
        } else {
          // If no specific milestone is provided, allocate sequentially to incomplete or partial milestones
          if (remainingToAllocate <= 0) return m;
          const currentSaved = Number(m.savedAmount) || 0;
          const needed = Math.max(0, m.targetAmount - currentSaved);
          if (needed <= 0 && m.isCompleted) return m;

          const alloc = Math.min(remainingToAllocate, needed > 0 ? needed : remainingToAllocate);
          remainingToAllocate -= alloc;
          const newSaved = Number((currentSaved + alloc).toFixed(2));
          const isCompleted = newSaved >= m.targetAmount;
          return {
            ...m,
            savedAmount: newSaved,
            isCompleted,
            completedAt: isCompleted ? (m.completedAt || new Date().toISOString()) : ''
          };
        }
      });

      const updatedGoal: Goal = {
        ...goal,
        currentAmount: newCurrent,
        status: newCurrent >= goal.targetAmount ? 'COMPLETED' : goal.status,
        milestones: updatedMilestones,
        contributions: [
          ...(goal.contributions || []),
          {
            id: 'c_' + Date.now(),
            amount: numAmount,
            date: date || new Date().toISOString().slice(0, 10),
            milestoneId: milestoneId || '',
            note: note || '',
            deductFromBalance: Boolean(deductFromBalance),
            createdAt: new Date().toISOString()
          }
        ]
      };

      // ATUALIZAÇÃO INSTANTÂNEA NO ESTADO DE METAS
      setGoals(prev => prev.map(g => g.id === goalId ? updatedGoal : g));

      const res = await api.createGoal(updatedGoal, token || '');
      const savedGoal = (res?.goal || updatedGoal) as Goal;
      const actualGoalId = savedGoal.id || goalId;
      setGoals(prev => prev.map(g => (g.id === goalId || g.id === actualGoalId) ? savedGoal : g));

      // Sincroniza imediatamente o dinheiro guardado na meta para a carteira de Investimentos!
      if (token) {
        const syncRes = await api.syncGoalInvestment(savedGoal, token);
        if (syncRes && syncRes.investment) {
          setInvestments(prev => {
            const filtered = prev.filter(i => i.id !== syncRes.investment.id && i.goalId !== actualGoalId);
            return [syncRes.investment, ...filtered];
          });
        }
      }

      if (deductFromBalance) {
        await api.createTransaction({
          description: `Aporte Meta: ${goal.title}${note ? ` (${note})` : ''}`,
          amount: numAmount,
          type: TransactionType.Despesa,
          category: 'Investimento',
          currency: goal.currency || 'BRL',
          date: date || new Date().toISOString().slice(0, 10)
        }, token || '');
      }

      setToast({ 
        id: Date.now().toString(), 
        message: newCurrent >= goal.targetAmount 
          ? (language === 'pt-BR' ? '🎉 Parabéns! Você atingiu sua meta! Valor alocado em Investimentos.' : '🎉 Congratulations! Goal reached! Added to Investments.')
          : (language === 'pt-BR' ? `Aporte de R$ ${numAmount.toFixed(2)} registrado e guardado na meta!` : `Deposit of $${numAmount.toFixed(2)} recorded and saved to goal!`), 
        type: 'success' 
      });
    } catch (err) {
      console.error(err);
      setToast({ 
        id: Date.now().toString(), 
        message: language === 'pt-BR' ? 'Erro ao registrar aporte.' : 'Error recording deposit.', 
        type: 'error' 
      });
    }
  };

  const handleWithdrawGoal = async (goalId: string, withdrawAmount?: number) => {
    const goal = goals.find(g => g.id === goalId);
    if (!goal) return;
    const amountToWithdraw = withdrawAmount || goal.currentAmount;
    if (amountToWithdraw <= 0) return;

    try {
      const newCurrent = Number(Math.max(0, (Number(goal.currentAmount) || 0) - amountToWithdraw).toFixed(2));
      const updatedGoal: Goal = {
        ...goal,
        currentAmount: newCurrent,
        status: newCurrent >= goal.targetAmount ? 'COMPLETED' : 'IN_PROGRESS'
      };

      // ATUALIZAÇÃO INSTANTÂNEA NO ESTADO DE METAS
      setGoals(prev => prev.map(g => g.id === goalId ? updatedGoal : g));

      const res = await api.createGoal(updatedGoal, token || '');
      const savedGoal = (res?.goal || updatedGoal) as Goal;
      const actualGoalId = savedGoal.id || goalId;
      setGoals(prev => prev.map(g => (g.id === goalId || g.id === actualGoalId) ? savedGoal : g));

      // Atualiza o valor correspondente em Investimentos
      if (token) {
        const syncRes = await api.syncGoalInvestment(savedGoal, token);
        if (syncRes && syncRes.investment) {
          setInvestments(prev => {
            const filtered = prev.filter(i => i.id !== syncRes.investment.id && i.goalId !== actualGoalId);
            return [syncRes.investment, ...filtered];
          });
        }
      }

      // Devolve o valor resgatado para o saldo da conta corrente
      await api.createTransaction({
        description: `Resgate Meta: ${goal.title}`,
        amount: amountToWithdraw,
        type: TransactionType.Receita,
        category: 'Resgate',
        currency: goal.currency || 'BRL',
        date: new Date().toISOString().slice(0, 10),
      }, token || '');

      setToast({
        id: Date.now().toString(),
        message: language === 'pt-BR' 
          ? `Resgate de R$ ${amountToWithdraw.toFixed(2)} realizado! Valor creditado no saldo e atualizado em Investimentos.`
          : `Withdrawal of $${amountToWithdraw.toFixed(2)} completed! Added to balance and updated in Investments.`,
        type: 'success'
      });
    } catch (err) {
      console.error(err);
      setToast({ 
        id: Date.now().toString(), 
        message: language === 'pt-BR' ? 'Erro ao realizar resgate da meta.' : 'Error withdrawing from goal.', 
        type: 'error' 
      });
    }
  };

  const handleToggleMilestoneQuick = async (goalId: string, milestoneId: string) => {
    const goal = goals.find(g => g.id === goalId);
    if (!goal) return;

    try {
      const ms = goal.milestones.find(m => m.id === milestoneId);
      if (!ms) return;

      const isCompleted = ms.isCompleted || ((ms.savedAmount || 0) >= ms.targetAmount && ms.targetAmount > 0);
      const willBeCompleted = !isCompleted;
      const currentSaved = Number(ms.savedAmount) || 0;
      const diff = willBeCompleted ? Math.max(0, ms.targetAmount - currentSaved) : -currentSaved;
      const newCurrent = Number(Math.max(0, (Number(goal.currentAmount) || 0) + diff).toFixed(2));

      const updatedMilestones = goal.milestones.map(m => {
        if (m.id === milestoneId) {
          return {
            ...m,
            isCompleted: willBeCompleted,
            savedAmount: willBeCompleted ? m.targetAmount : 0,
            completedAt: willBeCompleted ? new Date().toISOString() : ''
          };
        }
        return m;
      });

      const updatedGoal: Goal = {
        ...goal,
        currentAmount: newCurrent,
        status: newCurrent >= goal.targetAmount ? 'COMPLETED' : 'IN_PROGRESS',
        milestones: updatedMilestones
      };

      // ATUALIZAÇÃO INSTANTÂNEA NO ESTADO DE METAS
      setGoals(prev => prev.map(g => g.id === goalId ? updatedGoal : g));

      const res = await api.createGoal(updatedGoal, token || '');
      const savedGoal = (res?.goal || updatedGoal) as Goal;
      const actualGoalId = savedGoal.id || goalId;
      setGoals(prev => prev.map(g => (g.id === goalId || g.id === actualGoalId) ? savedGoal : g));

      if (token) {
        const syncRes = await api.syncGoalInvestment(savedGoal, token);
        if (syncRes && syncRes.investment) {
          setInvestments(prev => {
            const filtered = prev.filter(i => i.id !== syncRes.investment.id && i.goalId !== actualGoalId);
            return [syncRes.investment, ...filtered];
          });
        }
      }

      setToast({ 
        id: Date.now().toString(), 
        message: willBeCompleted 
          ? (language === 'pt-BR' ? `Parcela de ${ms.monthLabel} guardada e sincronizada em Investimentos!` : `Installment marked as saved and synced to Investments!`)
          : (language === 'pt-BR' ? `Parcela de ${ms.monthLabel} reaberta e atualizada em Investimentos.` : `Installment reopened and updated in Investments.`), 
        type: 'info' 
      });
    } catch (err) {
      console.error(err);
    }
  };

  const handleSaveWishlistItem = async (itemData: Omit<WishlistItem, 'id'> & { id?: string }) => {
    try {
      await api.saveWishlistItem(itemData, token || '');
      setToast({
        id: Date.now().toString(),
        message: itemData.id
          ? (language === 'pt-BR' ? 'Item atualizado na sua lista!' : 'Item updated!')
          : (language === 'pt-BR' ? 'Item adicionado ao seu carrinho de desejos!' : 'Item added to your wishlist!'),
        type: 'success'
      });
    } catch (err) {
      console.error(err);
      setToast({
        id: Date.now().toString(),
        message: language === 'pt-BR' ? 'Erro ao salvar item.' : 'Error saving item.',
        type: 'error'
      });
    }
  };

  const handleDeleteWishlistItem = async (id: string) => {
    try {
      await api.deleteWishlistItem(id, token || '');
      setToast({
        id: Date.now().toString(),
        message: language === 'pt-BR' ? 'Item removido do carrinho.' : 'Item removed.',
        type: 'info'
      });
    } catch (err) {
      console.error(err);
      setToast({
        id: Date.now().toString(),
        message: language === 'pt-BR' ? 'Erro ao excluir item.' : 'Error deleting item.',
        type: 'error'
      });
    }
  };

  const handleToggleWishlistPurchased = async (item: WishlistItem) => {
    const nextStatus = item.status === 'PURCHASED' ? 'PENDING' : 'PURCHASED';
    const updatedItem: WishlistItem = {
      ...item,
      status: nextStatus,
      purchasedAt: nextStatus === 'PURCHASED' ? new Date().toISOString() : ''
    };
    try {
      await api.saveWishlistItem(updatedItem, token || '');
      setToast({
        id: Date.now().toString(),
        message: nextStatus === 'PURCHASED'
          ? (language === 'pt-BR' ? `🎉 Parabéns! "${item.name}" marcado como Conquistado!` : `🎉 "${item.name}" marked as Conquered!`)
          : (language === 'pt-BR' ? `"${item.name}" voltou para o carrinho.` : `"${item.name}" returned to cart.`),
        type: nextStatus === 'PURCHASED' ? 'success' : 'info'
      });
    } catch (err) {
      console.error(err);
      setToast({
        id: Date.now().toString(),
        message: language === 'pt-BR' ? 'Erro ao atualizar status.' : 'Error updating status.',
        type: 'error'
      });
    }
  };

  const handleRecordWishlistExpense = async (item: WishlistItem) => {
    try {
      await api.createTransaction({
        description: `Compra Conquistada: ${item.name}`,
        amount: Number(item.price) || 0,
        type: TransactionType.Despesa,
        category: item.category || 'Compras',
        currency: item.currency || 'BRL',
        date: new Date().toISOString().slice(0, 10)
      }, token || '');
      setToast({
        id: Date.now().toString(),
        message: language === 'pt-BR' ? `Despesa "${item.name}" lançada no seu extrato!` : `Expense recorded in transactions!`,
        type: 'success'
      });
    } catch (err) {
      console.error(err);
      setToast({
        id: Date.now().toString(),
        message: language === 'pt-BR' ? 'Erro ao lançar despesa.' : 'Error recording expense.',
        type: 'error'
      });
    }
  };

  const handleSaveMonthlyBudget = async (budgetData: Omit<MonthlyBudget, 'id'> & { id?: string }) => {
    try {
      const res = await api.saveMonthlyBudget(budgetData, token || '');
      if (res && !res.error && res.budget) {
        setMonthlyBudgets(prev => {
          const filtered = prev.filter(b => b.id !== res.budget!.id && b.currency !== res.budget!.currency);
          return [...filtered, res.budget!];
        });
      }
    } catch (err) {
      console.error(err);
      setToast({
        id: Date.now().toString(),
        message: language === 'pt-BR' ? 'Erro ao salvar orçamento do mês.' : 'Error saving monthly budget.',
        type: 'error'
      });
    }
  };

  const handleAddCustomCategory = useCallback(async (newName: string) => {
    const clean = String(newName || '').trim().slice(0, 60);
    if (!clean) return;
    setCustomCategories((prev) => {
      if (prev.some((c) => c.toLowerCase() === clean.toLowerCase())) return prev;
      const next = [...prev, clean];
      saveLocalCategoryPrefs(next, categoryRenames);
      if (token) {
        api.updateUser(token, { customCategories: next }).catch(() => {});
      }
      return next;
    });
    setToast({
      id: Date.now().toString(),
      message: language === 'pt-BR' ? `Categoria "${clean}" adicionada!` : `Category "${clean}" added!`,
      type: 'success',
    });
  }, [categoryRenames, token, language]);

  const handleRenameCategory = useCallback(async (oldName: string, newName: string) => {
    const oldClean = String(oldName || '').trim();
    const newClean = String(newName || '').trim().slice(0, 60);
    if (!oldClean || !newClean || oldClean === newClean) return;

    const isCustom = customCategories.some((c) => c.toLowerCase() === oldClean.toLowerCase());
    let nextCustom = customCategories;
    let nextRenames = { ...categoryRenames };

    if (isCustom) {
      nextCustom = customCategories.map((c) =>
        c.toLowerCase() === oldClean.toLowerCase() ? newClean : c
      );
      setCustomCategories(nextCustom);
    } else {
      const originalKey =
        Object.keys(categoryRenames).find((k) => categoryRenames[k] === oldClean) || oldClean;
      nextRenames[originalKey] = newClean;
      setCategoryRenames(nextRenames);
    }

    saveLocalCategoryPrefs(nextCustom, nextRenames);
    if (token) {
      api.updateUser(token, {
        customCategories: nextCustom,
        categoryRenames: nextRenames,
      }).catch(() => {});
    }

    setToast({
      id: Date.now().toString(),
      message: language === 'pt-BR'
        ? `Categoria "${oldClean}" renomeada para "${newClean}".`
        : `Category "${oldClean}" renamed to "${newClean}".`,
      type: 'success',
    });
  }, [customCategories, categoryRenames, token, language]);

  // Automatic daily-deduplicated push & email alerts for upcoming bills and recent system notifications
  useEffect(() => {
    if (!token || !isAuthReady || !currentUser) return;

    const targetEmail = (currentUser.email || auth.currentUser?.email || '').trim().toLowerCase();
    const isPT = language === 'pt-BR';

    // 0. Ensure recent system notifications (last 24h) that were not yet emailed are mirrored once
    if (targetEmail && currentUser.emailNotifications !== false && systemNotifications.length > 0) {
      const sentIds = getAlreadySentToday(EMAIL_SYS_NOTIF_DEDUP_KEY);
      let dismissed: string[] = [];
      try {
        const raw = localStorage.getItem('gts_agenda_checked_virtuals');
        if (raw) dismissed = JSON.parse(raw);
      } catch {
        // ignore
      }
      const cutoffMs = Date.now() - 24 * 60 * 60 * 1000;
      systemNotifications.forEach((notif) => {
        if (!notif.id || sentIds.includes(notif.id) || inFlightSysEmailIdsRef.current.has(notif.id)) return;
        if (dismissed.includes(`sys-${notif.id}`)) return;
        const createdMs = notif.createdAt ? new Date(notif.createdAt).getTime() : 0;
        if (!Number.isFinite(createdMs) || createdMs < cutoffMs) return;

        inFlightSysEmailIdsRef.current.add(notif.id);
        fetch('/api/email/send-notification', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: targetEmail,
            name: currentUser.name,
            title: notif.title || 'Novo Alerta do Sistema',
            message: notif.message || '',
            language,
          }),
        })
          .then(async (res) => {
            if (res.ok) {
              markSentToday(EMAIL_SYS_NOTIF_DEDUP_KEY, [notif.id!]);
            } else {
              const errText = await res.text().catch(() => '');
              console.warn('[Email Notification Backfill] Failed:', res.status, errText);
            }
          })
          .catch((err) => {
            console.warn('[Email Notification Backfill] Network error:', err);
          })
          .finally(() => {
            inFlightSysEmailIdsRef.current.delete(notif.id!);
          });
      });
    }

    const hasItems =
      tasks.length > 0 ||
      subscriptions.length > 0 ||
      creditCards.length > 0 ||
      creditTransactions.length > 0;
    if (!hasItems) return;

    // 1. Device / Mobile Push Notifications
    if (isPushNotificationEnabled()) {
      const daysBefore = currentUser.pushNotificationsDaysBefore || getPushDaysBefore();
      const alerts = getUpcomingBillAlerts({
        tasks,
        subscriptions,
        creditCards,
        creditTransactions,
        daysBefore,
        language,
      });
      const alreadySent = getAlreadySentToday(PUSH_DEDUP_KEY);
      const pending = alerts.filter((a) => !alreadySent.includes(a.id));

      if (pending.length > 0) {
        markSentToday(PUSH_DEDUP_KEY, pending.map((p) => p.id));
        const first = pending[0];
        const whenText =
          first.daysLeft < 0
            ? isPT ? 'atrasada' : 'overdue'
            : first.daysLeft === 0
              ? isPT ? 'vence hoje' : 'due today'
              : isPT ? `vence em ${first.daysLeft} dia(s)` : `due in ${first.daysLeft} day(s)`;

        const title =
          pending.length === 1
            ? isPT ? `Conta perto de pagar: ${first.title}` : `Upcoming bill: ${first.title}`
            : isPT
              ? `Você tem ${pending.length} contas perto do vencimento`
              : `You have ${pending.length} upcoming bills`;

        const body =
          pending.length === 1
            ? `${first.title} — ${whenText}${first.amountLabel ? ` (${first.amountLabel})` : ''}.`
            : `${first.title} (${whenText})${pending.length > 1 ? ` +${pending.length - 1} outra(s)` : ''}.`;

        showLocalPushNotification(title, {
          body,
          tag: 'gts-upcoming-bills',
          data: { url: '/' },
        });
      }
    }

    // 2. Daily Email Summary Alert via SMTP (enabled by default unless user explicitly disables)
    if (currentUser.emailNotifications !== false && targetEmail && !inFlightBillAlertRef.current) {
      const emailDays = currentUser.emailNotificationsDaysAndBefore || currentUser.pushNotificationsDaysBefore || getPushDaysBefore() || 3;
      const emailAlerts = getUpcomingBillAlerts({
        tasks,
        subscriptions,
        creditCards,
        creditTransactions,
        daysBefore: emailDays,
        language,
      });
      const alreadyEmailed = getAlreadySentToday(EMAIL_ALERT_DEDUP_KEY);
      const pendingEmail = emailAlerts.filter((a) => !alreadyEmailed.includes(a.id));

      if (pendingEmail.length > 0) {
        inFlightBillAlertRef.current = true;
        fetch('/api/email/send-bill-alert', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: targetEmail,
            name: currentUser.name,
            items: pendingEmail.map((a) => ({
              title: a.title,
              dueDate: a.dueDate,
              daysLeft: a.daysLeft,
              amountLabel: a.amountLabel || '',
            })),
            language,
          }),
        })
          .then(async (res) => {
            if (res.ok) {
              markSentToday(EMAIL_ALERT_DEDUP_KEY, pendingEmail.map((p) => p.id));
            } else {
              const errText = await res.text().catch(() => '');
              console.warn('[Bill Alert Email] Failed to send:', res.status, errText);
            }
          })
          .catch((err) => {
            console.warn('[Bill Alert Email] Network error:', err);
          })
          .finally(() => {
            inFlightBillAlertRef.current = false;
          });
      }
    }
  }, [
    token,
    isAuthReady,
    currentUser?.email,
    currentUser?.name,
    currentUser?.emailNotifications,
    currentUser?.emailNotificationsDaysAndBefore,
    currentUser?.pushNotificationsDaysBefore,
    systemNotifications,
    tasks,
    subscriptions,
    creditCards,
    creditTransactions,
    language,
  ]);

  if (!isAuthReady) return (
      <div className="flex items-center justify-center h-screen bg-slate-900">
          <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-blue-500"></div>
      </div>
  );

  if (!token) {
      if (isLoginScreen) return <LoginPage onLogin={handleLogin} onBack={() => setIsLoginScreen(false)} initialMode={preSelectRegister ? 'register' : 'login'} selectedPlan={selectedPlan} selectedBillingCycle={selectedBillingCycle} />;
      return <LandingPage onLogin={() => setIsLoginScreen(true)} onRegister={(p, c) => { setSelectedPlan(p); setSelectedBillingCycle(c); setPreSelectRegister(true); setIsLoginScreen(true); }} />;
  }

  return (
    <div className="flex h-screen w-full max-w-[100vw] bg-[#f8fafc] dark:bg-slate-900 relative overflow-hidden">
       {toast && <Toast toast={toast} onClose={() => setToast(null)} />}
       
      <Sidebar 
        isOpen={isSidebarOpen} 
        setIsOpen={setIsSidebarOpen} 
        activePage={activePage} 
        setActivePage={setActivePage} 
        currentUser={currentUser} 
        language={language} 
        onUpgrade={() => setIsPlanModalOpen(true)}
        onOpenWhatsApp={() => setIsWhatsAppModalOpen(true)}
        onOpenInstallApp={() => setIsInstallAppModalOpen(true)}
      />

      <div className="flex-1 flex flex-col w-full min-w-0 h-full max-w-full overflow-hidden">
        <Header 
            onLogout={handleLogout} 
            onNewTransaction={() => { setEditingTransaction(null); setIsTransactionModalOpen(true); }} 
            currentUser={currentUser} 
            setActivePage={setActivePage} 
            onSearch={setSearchQuery} 
            tasks={tasks} 
            language={language} 
            onLanguageChange={setLanguage}
            toggleSidebar={() => setIsSidebarOpen(!isSidebarOpen)}
            subscriptions={subscriptions}
            creditCards={creditCards}
            creditTransactions={creditTransactions}
            onStartTour={handleStartTour}
            systemNotifications={systemNotifications}
            onOpenWhatsApp={() => setIsWhatsAppModalOpen(true)}
            onOpenInstallApp={() => setIsInstallAppModalOpen(true)}
        />

        <main className="flex-1 overflow-x-hidden overflow-y-auto w-full p-4 md:p-6 lg:p-8 pb-28 md:pb-8 no-scrollbar max-w-full">
            {activePage === 'Dashboard' && <Dashboard transactions={transactions} creditTransactions={creditTransactions} subscriptions={subscriptions} investments={investments} goals={goals} setActivePage={setActivePage} onEditTransaction={(t) => { setEditingTransaction(t); setIsTransactionModalOpen(true); }} onDeleteTransaction={async (id) => { await api.deleteTransaction(id, token); }} onNewTransaction={() => setIsTransactionModalOpen(true)} onOpenTransfer={() => setIsTransferModalOpen(true)} searchQuery={searchQuery} language={language} selectedCurrency={selectedCurrency} onCurrencyChange={setSelectedCurrency} currentUser={currentUser} />}
            {activePage === 'Transações' && <Transactions transactions={transactions} onOpenModal={(t) => { setEditingTransaction(t); setIsTransactionModalOpen(true); }} onDeleteTransaction={async (id) => { await api.deleteTransaction(id, token); }} searchQuery={searchQuery} language={language} selectedCurrency={selectedCurrency} onCurrencyChange={setSelectedCurrency} currentUser={currentUser} customCategories={customCategories} categoryRenames={categoryRenames} />}
            {activePage === 'Metas' && (
                <Goals 
                    goals={goals} 
                    onSaveGoal={handleSaveGoal} 
                    onDeleteGoal={handleDeleteGoal} 
                    onDepositToGoal={handleDepositToGoal} 
                    onToggleMilestoneQuick={handleToggleMilestoneQuick} 
                    language={language} 
                    selectedCurrency={selectedCurrency} 
                    onCurrencyChange={setSelectedCurrency} 
                    currentUser={currentUser} 
                />
            )}
            {activePage === 'Investimentos' && <Investments 
                investments={investments} 
                setInvestments={setInvestments} 
                goals={goals}
                onSaveInvestment={async (inv) => { 
                    try {
                        const isNew = !inv.id;
                        await api.createInvestment(inv, token || ''); 
                        
                        // User Rule: Investment exits account balance
                        if (isNew) {
                            await api.createTransaction({
                                description: `Aporte: ${inv.name}`,
                                amount: inv.initialAmount,
                                type: 'Despesa' as any,
                                category: 'Investimento',
                                currency: inv.currency,
                                date: new Date().toISOString().slice(0, 10),
                            }, token || '');
                        }

                        setToast({ id: Date.now().toString(), message: "Investimento salvo!", type: 'success' });
                    } catch (err: any) {
                        setToast({ id: Date.now().toString(), message: "Erro ao salvar investimento.", type: 'error' });
                    }
                }} 
                onDeleteInvestment={async (id) => { await api.deleteInvestment(id, token || ''); }} 
                onWithdrawInvestment={async (id) => { 
                    const inv = investments.find(i => i.id === id);
                    if (!inv) return;
                    try {
                        await api.withdrawInvestment(id, token || ''); 
                        
                        // User Rule: Return to account balance
                        await api.createTransaction({
                            description: `Resgate: ${inv.name}`,
                            amount: inv.currentValue,
                            type: 'Receita' as any,
                            category: 'Resgate',
                            currency: inv.currency,
                            date: new Date().toISOString().slice(0, 10),
                        }, token || '');

                        setToast({ id: Date.now().toString(), message: "Resgate realizado com sucesso!", type: 'success' });
                    } catch (err: any) {
                        setToast({ id: Date.now().toString(), message: "Erro ao realizar resgate.", type: 'error' });
                    }
                }} 
                onDepositToGoal={handleDepositToGoal}
                onWithdrawGoal={handleWithdrawGoal}
                onSaveGoal={handleSaveGoal}
                onDeleteGoal={handleDeleteGoal}
                setActivePage={setActivePage}
                language={language} 
            />}
            {activePage === 'Agenda' && (
                <Agenda 
                    tasks={tasks} 
                    subscriptions={subscriptions}
                    creditCards={creditCards}
                    creditTransactions={creditTransactions}
                    onAddTask={async (t) => { await api.createCalendarEvent(t, token); }} 
                    onToggleTask={async (id, d) => { await api.toggleCalendarEvent(id, d, token); }} 
                    onDeleteTask={async (id) => { await api.deleteCalendarEvent(id, token); }} 
                    language={language} 
                />
            )}
            {activePage === 'Relatórios' && <Reports transactions={transactions} creditTransactions={creditTransactions} investments={investments} goals={goals} subscriptions={subscriptions} language={language} selectedCurrency={selectedCurrency} onCurrencyChange={setSelectedCurrency} currentUser={currentUser} />}
            {activePage === 'Insights' && <AIInsights transactions={transactions} investments={investments} creditCards={creditCards} creditTransactions={creditTransactions} currentUser={currentUser} aiConversation={aiConversation} token={token || ''} />}
            {activePage === 'Créditos' && <Credits creditCards={creditCards} creditTransactions={creditTransactions} language={language} selectedCurrency={selectedCurrency} onCurrencyChange={setSelectedCurrency} token={token || ''} currentUser={currentUser} customCategories={customCategories} categoryRenames={categoryRenames} onAddCustomCategory={handleAddCustomCategory} onRenameCategory={handleRenameCategory} />}
            {activePage === 'Assinaturas' && <Subscriptions subscriptions={subscriptions} language={language} selectedCurrency={selectedCurrency} token={token || ''} customCategories={customCategories} categoryRenames={categoryRenames} onAddCustomCategory={handleAddCustomCategory} onRenameCategory={handleRenameCategory} />}
            {activePage === 'Lista de Desejos' && (
              <Wishlist
                items={wishlistItems}
                transactions={transactions}
                investments={investments}
                goals={goals}
                onSaveItem={handleSaveWishlistItem}
                onDeleteItem={handleDeleteWishlistItem}
                onTogglePurchased={handleToggleWishlistPurchased}
                onRecordExpense={handleRecordWishlistExpense}
                language={language}
                selectedCurrency={selectedCurrency}
                onCurrencyChange={setSelectedCurrency}
                customCategories={customCategories}
                categoryRenames={categoryRenames}
                onAddCustomCategory={handleAddCustomCategory}
                onRenameCategory={handleRenameCategory}
              />
            )}
            {activePage === 'Salário & Custos' && (
              <SalaryBudget
                budgets={monthlyBudgets}
                subscriptions={subscriptions}
                onSaveBudget={handleSaveMonthlyBudget}
                language={language}
                selectedCurrency={selectedCurrency}
                onCurrencyChange={setSelectedCurrency}
                customCategories={customCategories}
                categoryRenames={categoryRenames}
                onAddCustomCategory={handleAddCustomCategory}
                onRenameCategory={handleRenameCategory}
              />
            )}
            {activePage === 'Configurações' && currentUser && (
              <Settings 
                theme={theme} 
                setTheme={setTheme} 
                currentUser={currentUser} 
                onUpdatePassword={async (c, n) => { await api.updatePassword({currentPassword: c, newPassword: n}, token); }} 
                onUpdateAvatar={async (a) => { await api.updateAvatar({avatar: a}, token); }} 
                onCreateUser={async (u) => { const r = await api.createUser(u); return r; }} 
                language={language} 
                onLanguageChange={setLanguage} 
                onOpenWhatsApp={() => setIsWhatsAppModalOpen(true)}
                onOpenInstallApp={() => setIsInstallAppModalOpen(true)}
              />
            )}
            {activePage === 'Admin' && (currentUser?.role === 'admin' || currentUser?.email === 'eduardopontesdias@outlook.com' || currentUser?.email === 'gtsglobaltech01@gmail.com') && <Admin token={token || ''} />}
        </main>
      </div>

      {(currentUser?.subscriptionStatus === 'INACTIVE') && (
          <div className="fixed inset-0 z-[100] bg-white dark:bg-slate-950 flex items-center justify-center p-6 text-center">
              <div className="max-w-md space-y-6">
                  <div className="flex justify-center">
                      <div className="p-6 rounded-full dark:bg-opacity-20 bg-red-100 dark:bg-red-900/30">
                          <CheckCircleIcon size={64} className="text-red-600 dark:text-red-400" />
                      </div>
                  </div>
                  <h2 className="text-3xl font-black text-gray-900 dark:text-white uppercase tracking-tight">
                    {translations[language].inactiveAccount}
                  </h2>
                  <p className="text-gray-500 dark:text-gray-400 font-medium leading-relaxed">
                    {translations[language].inactiveAccountDesc}
                  </p>
                  <div className="p-4 bg-blue-50 dark:bg-blue-900/20 rounded-xl border border-blue-100 dark:border-blue-800">
                      <p className="text-sm font-bold text-blue-600 dark:text-blue-400">
                        {translations[language].contactSupport}
                      </p>
                  </div>
                  <button onClick={handleLogout} className="w-full py-4 bg-[#020617] dark:bg-white dark:text-[#020617] text-white rounded-xl font-bold hover:opacity-90 transition-all shadow-xl">
                    {translations[language].logout.toUpperCase()}
                  </button>
              </div>
          </div>
      )}

      <BottomNav activePage={activePage} setActivePage={setActivePage} language={language} isFreePlan={false} />
      <TransactionModal 
        isOpen={isTransactionModalOpen} 
        onClose={() => setIsTransactionModalOpen(false)} 
        onSave={async (t) => { 
            try {
                await api.createTransaction(t, token || ''); 
                setIsTransactionModalOpen(false);
                setToast({ id: Date.now().toString(), message: "Transação salva com sucesso!", type: 'success' });
            } catch (err: any) {
                console.error("Erro ao salvar transação:", err);
                setToast({ id: Date.now().toString(), message: "Erro ao salvar transação. Verifique sua permissão.", type: 'error' });
            }
        }} 
        transaction={editingTransaction} 
        language={language}
        customCategories={customCategories}
        categoryRenames={categoryRenames}
        onAddCustomCategory={handleAddCustomCategory}
        onRenameCategory={handleRenameCategory}
      />
      <TransferModal isOpen={isTransferModalOpen} onClose={() => setIsTransferModalOpen(false)} onSaveTransfer={handleSaveTransfer} />
      <PlanSelectionModal isOpen={isPlanModalOpen} onClose={() => setIsPlanModalOpen(false)} onConfirmUpgrade={handleUpdatePlan} currentPlan={currentUser?.plan === 'VIP' ? 'VIP' : 'PRO'} />
      <WhatsAppModal isOpen={isWhatsAppModalOpen} onClose={() => setIsWhatsAppModalOpen(false)} language={language} />
      <InstallAppModal isOpen={isInstallAppModalOpen} onClose={() => setIsInstallAppModalOpen(false)} language={language} />
      <TourGuide isOpen={isTourOpen} onClose={() => setIsTourOpen(false)} language={language} />
    </div>
  );
};

export default App;