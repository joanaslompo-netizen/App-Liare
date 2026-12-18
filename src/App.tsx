import { stockReservations } from './utils/configurableKits';
import { applyProductionStageAdvances, type ProductionStageAdvance } from './utils/productionFlow';
import { planAutomaticConsumption, automaticStockMovements, validateAutomaticManufacturing } from './utils/automaticManufacturing';
import {serviceRetryDelay,syncFailureKind} from './services/syncRetryPolicy';
import { ModalFrame } from './components/ModalFrame';
import {canonicalJSON} from './services/workspaceRecordStore';
import { workspaceStorage as localStorage } from './utils/workspaceStorage';
import { getProductFinancialSplit } from "./utils/financials";
import { FinanceView } from "./components/FinanceView";
import { ConsignmentsView } from './components/ConsignmentsView';
import { ManagementView, isManagementTab } from './components/ManagementView';
import { DiscountCodesView } from './components/DiscountCodesView';
import { consignmentStock } from './utils/consignments';
import { planOrderLabel } from "./utils/orderProductionPlan";
import { OrderDetailView, type OrderFocus } from "./components/OrderDetailView";
import { applyFinanceCommand, emptyFinance, projectOrder, isActiveOrder, orderBalance, type FinanceCommand } from "./utils/financeLedger";
import { executeFinanceInCloud } from "./services/cloudSync";
import { saveWorkspaceSnapshot } from "./utils/storage";
import { purchaseFingerprint } from './utils/purchaseEditing';
import type { FinanceData, PurchasePayment, PurchaseEditOptions, StockMovement } from "./types";
import { ensureOrderNumbers, getHighestOrderNumber } from './utils/orderNumbers';
import { approveProjectRecipe } from './utils/projectSimulation';
import React, { useState, useEffect, useCallback, useMemo, useRef, useSyncExternalStore } from 'react';
import { 
  loadStoredData, 
  cascadeRecalculateAllProducts,
  getEmbeddedRecipeLaborCost,
  DEFAULT_TODOS,
  DEFAULT_SETTINGS
} from './utils/storage';
import { 
  Material, 
  Product, 
  Purchase, 
  Production,
  ProductionIngredientDeduction,
  Sale,
  SaleItem,
  Customer,
  Supplier, 
  AtelierSettings,
  TodoItem,
  ProductionProject,
  NavTab
} from './types';
import { formatNumber, getUnitConversionMultiplier, isBirthdayInMonth } from './utils/formatters';
import { AtelierPreset } from './utils/presets';
import { HomeView } from './components/HomeView';
import { MaterialModal } from './components/MaterialsView';
import { StockView } from './components/StockView';
import { ProductsView } from './components/ProductsView';
import { ProjectsView } from './components/ProjectsView';
import { PurchasesView } from './components/PurchasesView';
import { ProductionsView } from './components/ProductionsView';
import { NewProductionPage } from './components/NewProductionPage';
import { SalesView } from './components/SalesView';
import { CustomersView } from './components/CustomersView';
import { ReportsView } from './components/ReportsView';
import { SuppliersView } from './components/SuppliersView';
import { WixOrdersView } from './components/WixOrdersView';
import { changeAgreedDeliveryDate, saoPauloCalendarDate } from './utils/wixAgreedDelivery';
import { activeWixReservations } from './utils/wixStockReservations';
import { eligibleWixStockProduct, saveWixRecipeLink, wixStockLines } from './utils/wixOperationalOrders';
import { useWixOrders } from './hooks/useWixOrders';
import { SettingsModal } from './components/SettingsModal';
import { AtelierManagement } from './components/AtelierManagement';
import { ExampleSelectorModal } from './components/ExampleSelectorModal';
import { CloudSyncModal } from './components/CloudSyncModal';
import { 
  auth, 
  googleProvider, 
  signInWithPopup, 
  firebaseSignOut, 
  onAuthStateChanged, 
  User 
} from './lib/firebase';
import { 
  compactWorkspaceForCloud,
  uploadWorkspaceToCloud, 
  subscribeToWorkspace, 
  fetchWorkspaceFromCloud, 
  fetchPreviousWorkspaceFromCloud,
  optimizeWorkspaceRecords,
  mergeWorkspaceData,
  createWorkspaceSyncBase,
  WorkspaceData,
  WorkspaceSyncBase,
  CloudSyncStatus,
  CloudSyncConflictError,
  OrderSyncConflictError
} from './services/cloudSync';
import { withoutRecordPhotos } from './services/workspaceRecordStore';
import { CheckCircle2, X, ShoppingBag, Hammer, Package, Tag, LayoutDashboard, Plus, Settings, AlertTriangle, ClipboardList } from 'lucide-react';

const withDefaultDiscountCodes = (incoming: AtelierSettings): AtelierSettings => ({
  ...incoming,
  discountCodes:
    Array.isArray(incoming?.discountCodes)
      ? incoming.discountCodes
      : (DEFAULT_SETTINGS.discountCodes || []),
});

const wixOrdersOnly = (import.meta as ImportMeta & {env?:Record<string,string|undefined>}).env?.VITE_LIARE_WIX_ORDERS_ACTIVE === 'true';
const DRIVE_ONLY_KEY = 'atelie_drive_only_v1';
const CLOUD_SYNC_PENDING_KEY = 'atelie_cloud_sync_pending_v1';
const CLOUD_SYNC_BASE_KEY = 'atelie_cloud_sync_base_v1';
const CLOUD_SYNC_RECOVERY_KEY = 'atelie_cloud_sync_recovery_v1';
const AUTO_SYNC_INTERVAL_MS = 30 * 60 * 1000;

const readStoredCloudBase = (): WorkspaceSyncBase | null => {
  try {
    const stored = localStorage.getItem(CLOUD_SYNC_BASE_KEY);
    return stored ? JSON.parse(stored) : null;
  } catch {
    return null;
  }
};

const storeCloudBase = (base: WorkspaceSyncBase) => {
  try {
    localStorage.setItem(CLOUD_SYNC_BASE_KEY, JSON.stringify(base));
  } catch (error) {
    console.warn('Não foi possível guardar a base local da sincronização:', error);
  }
};

const storePendingSync = (pending: boolean) => {
  try {
    if (pending) localStorage.setItem(CLOUD_SYNC_PENDING_KEY, 'true');
    else localStorage.removeItem(CLOUD_SYNC_PENDING_KEY);
  } catch (error) {
    console.warn('Não foi possível atualizar o estado local da sincronização:', error);
  }
};

export default function App({companyLogin = false, companyOwnerUid}: {companyLogin?: boolean; companyOwnerUid?: string} = {}) {
  // Load only this workspace’s device cache; a new cache starts empty.
  const [initialData] = useState(() => withoutRecordPhotos(loadStoredData()));
  const localStorageLimited = useSyncExternalStore(localStorage.subscribe, localStorage.isLimited, () => false);

  const [materials, setMaterials] = useState<Material[]>(initialData.materials);
  const [products, setProducts] = useState<Product[]>(initialData.products);
  const [purchases, setPurchases] = useState<Purchase[]>(initialData.purchases);
  const [productions, setProductions] = useState<Production[]>(initialData.productions || []);
  const [sales, setSales] = useState<Sale[]>(() => ensureOrderNumbers(initialData.sales, initialData.settings?.lastOrderNumber || 0));
  const [customers, setCustomers] = useState<Customer[]>(initialData.customers || []);
  const [paymentMethods, setPaymentMethods] = useState<string[]>(initialData.paymentMethods || ['offline', 'site']);
  const [customerForNewSale, setCustomerForNewSale] = useState<Customer | null>(null);
  const [suppliers, setSuppliers] = useState<Supplier[]>(initialData.suppliers);
  const [settings, setSettings] = useState<AtelierSettings>(() =>
    withDefaultDiscountCodes(initialData.settings)
  );
  const [todos, setTodos] = useState<TodoItem[]>(initialData.todos || DEFAULT_TODOS);
  const [finance, setFinance] = useState<FinanceData>(initialData.finance || emptyFinance());
  const [stockMovements, setStockMovements] = useState<StockMovement[]>(initialData.stockMovements || []);
  const [financeBusy, setFinanceBusy] = useState(false);
  const financeLock = useRef(false);
  const wixOrders = useWixOrders(wixOrdersOnly, companyOwnerUid);
  const [focusedWixOrderId, setFocusedWixOrderId] = useState('');
  const [workflowSaleId, setWorkflowSaleId] = useState<string | null>(null);
  const [workflowFocus, setWorkflowFocus] = useState<OrderFocus>('overview');
  const orderReturnScroll = useRef(0);
  const displaySales = useMemo(() => sales.filter(s => !s.consignmentLocationId).map(s => projectOrder(s, finance)), [sales, finance]);
  const [consignmentInitialLocation, setConsignmentInitialLocation] = useState<string | null>(null);
  const [initialProjectId, setInitialProjectId] = useState<string | null>(null);
  const [projects, setProjects] = useState<ProductionProject[]>(initialData.projects || []);

  // Cloud Sync & Auth State
  const [driveMode, setDriveMode] = useState(localStorage.getItem(DRIVE_ONLY_KEY) === 'true');
  const driveOnlyRef = useRef(driveMode);
  const [user, setUser] = useState<User | null>(null);
  const [syncStatus, setSyncStatus] = useState<CloudSyncStatus>('offline');
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [cloudRetryGeneration, setCloudRetryGeneration] = useState(0);
  const [isCloudSyncOpen, setIsCloudSyncOpen] = useState(false);
  const [syncNotification, setSyncNotification] = useState<{ message: string; type: 'success' | 'info' | 'error' } | null>(null);
  
  const isIncomingCloudSyncRef = useRef(false);
  const syncTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cloudRevisionRef = useRef<number | undefined>(undefined);
  const cloudWorkspaceRef = useRef<WorkspaceData | null>(null);
  const hasLoadedCloudRef = useRef(false);
  const hasLocalChangesRef = useRef(localStorage.getItem(CLOUD_SYNC_PENDING_KEY) === 'true');
  const [initialCloudBase] = useState(readStoredCloudBase);
  const cloudBaseRef = useRef(initialCloudBase);
  const workspaceRef = useRef<WorkspaceData>({
    materials, products, purchases, productions, sales, customers,
    paymentMethods, suppliers, settings, todos, projects, finance, stockMovements,
  });
  const localChangeVersionRef = useRef(0);
  const syncInFlightRef = useRef(false);
  const syncBlockedRef = useRef(false);
  const syncRetryAttemptRef = useRef(0);
  const performCloudSyncRef = useRef<(showFeedback?: boolean) => Promise<void>>(async () => {});
  const observedWorkspaceRef = useRef<WorkspaceData | null>(null);
  const nextAutomaticAtRef = useRef(0);
  const manualAfterConnectRef = useRef(false);
  const cancelAutomaticSync = useCallback(() => {
    if (syncTimeoutRef.current !== null) clearTimeout(syncTimeoutRef.current);
    syncTimeoutRef.current = null;
  }, []);
  const scheduleAutomaticSync = useCallback(() => {
    if (driveOnlyRef.current || !hasLocalChangesRef.current || syncBlockedRef.current || syncInFlightRef.current || syncTimeoutRef.current !== null) return;
    // Start a batch at the first change; subsequent edits must not postpone it.
    const now = Date.now();
    if (!nextAutomaticAtRef.current) nextAutomaticAtRef.current = now + AUTO_SYNC_INTERVAL_MS;
    syncTimeoutRef.current = setTimeout(() => {
      syncTimeoutRef.current = null;
      if (driveOnlyRef.current || !hasLocalChangesRef.current || syncBlockedRef.current || syncInFlightRef.current) return;
      if (hasLoadedCloudRef.current) void performCloudSyncRef.current(false);
      else setCloudRetryGeneration(generation => generation + 1);
    }, Math.max(0, nextAutomaticAtRef.current - now));
  }, []);
  const retryCloudConnection = useCallback((error: unknown) => {
    hasLoadedCloudRef.current = false;
    const kind = syncFailureKind(error);
    if (kind === 'blocked') { syncBlockedRef.current = true; cancelAutomaticSync(); return; }
    if (!hasLocalChangesRef.current) return;
    cancelAutomaticSync();
    nextAutomaticAtRef.current = Date.now() + AUTO_SYNC_INTERVAL_MS;
    scheduleAutomaticSync();
  }, [cancelAutomaticSync, scheduleAutomaticSync]);

  // Active navigation tab - default to 'home' (initial dashboard screen)
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [reportFromHome, setReportFromHome] = useState(false);
  const [filterLowStockInitial, setFilterLowStockInitial] = useState(false);
  const [homeSaleId, setHomeSaleId] = useState<string | null>(null);
  const [salesInitialFilter, setSalesInitialFilter] = useState<'all' | 'pending_delivery' | 'pending_payment'>('all');

  useEffect(() => {
    setWorkflowSaleId(null);
    if (activeTab !== 'reports') setReportFromHome(false);
  }, [activeTab]);

  // Modals state
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isExampleSelectorOpen, setIsExampleSelectorOpen] = useState(false);
  const [isQuickMoreOpen, setIsQuickMoreOpen] = useState(false);
  const [quickNewSaleSignal, setQuickNewSaleSignal] = useState(0);
  const [quickDialog, setQuickDialog] = useState<
    { type: 'purchase'; id?: string } | { type: 'production'; product?: Product } | { type: 'material' } | null
  >(null);
  const closeQuickDialog = useCallback((notice?: string) => {
    setQuickDialog(null);
    if (notice) setSyncNotification({ message: notice, type: 'success' });
  }, []);

  useEffect(() => {
    if (activeTab !== 'sales') setQuickNewSaleSignal(0);
  }, [activeTab]);

  const workspaceState = useMemo<WorkspaceData>(() => ({
    materials, products, purchases, productions, sales, customers,
    paymentMethods, suppliers, settings, todos, projects, finance, stockMovements,
  }), [materials, products, purchases, productions, sales, customers, paymentMethods, suppliers, settings, todos, projects, finance, stockMovements]);
  workspaceRef.current = workspaceState;

  const applyWorkspaceData = useCallback((workspace: WorkspaceData) => {
    workspace=withoutRecordPhotos(workspace);
    isIncomingCloudSyncRef.current = true;
    workspaceRef.current = workspace;
    saveWorkspaceSnapshot(workspace);
    setFinance(workspace.finance || emptyFinance());
    setStockMovements(workspace.stockMovements || []);
    setMaterials(workspace.materials || []);
    setProducts(workspace.products || []);
    setPurchases(workspace.purchases || []);
    setProductions(workspace.productions || []);
    setSales(ensureOrderNumbers(workspace.sales || [], workspace.settings?.lastOrderNumber || 0));
    setCustomers(workspace.customers || []);
    setPaymentMethods(workspace.paymentMethods || []);
    setSuppliers(workspace.suppliers || []);
    if (workspace.settings) setSettings(withDefaultDiscountCodes(workspace.settings));
    setTodos(workspace.todos || []);
    setProjects(workspace.projects || []);
  }, []);

  const protectCurrentWorkspace = useCallback(() => {
    try {
      localStorage.setItem(CLOUD_SYNC_RECOVERY_KEY, JSON.stringify({
        savedAt: new Date().toISOString(),
        workspace: workspaceRef.current,
      }));
    } catch (error) {
      console.warn('Não foi possível criar a cópia local de segurança:', error);
    }
  }, []);

  const handleFinanceAction = useCallback(async (command: FinanceCommand): Promise<boolean> => {
    if (wixOrdersOnly && (command.type === 'save_order' || command.type === 'consignment_check')) {
      alert('Os pedidos são registrados na Wix. Nenhuma venda foi criada no app.');
      return false;
    }
    // Creating and editing an order use the same durable local save. The cloud
    // merge refuses competing order/history changes before its revisioned commit.
    if (command.type === 'save_order') {
      if (financeLock.current) { alert('Aguarde a operação em andamento.'); return false; }
      financeLock.current = true;
      setFinanceBusy(true);
      try {
        const previous = workspaceRef.current;
        const updated = applyFinanceCommand(previous, command);
        if (!localStorage.getItem('atelie_finance_initial_backup_v1')) {
          localStorage.setItem('atelie_finance_initial_backup_v1', JSON.stringify(previous));
        }
        // Mark dirty before any await so an in-flight upload or late download
        // cannot acknowledge/replace this newer order with its older snapshot.
        localChangeVersionRef.current += 1;
        hasLocalChangesRef.current = true;
        storePendingSync(true);
        applyWorkspaceData(updated);
        setSyncStatus(user ? 'pending' : 'offline');
        const saved = await localStorage.setItemDurably('atelie_workspace_finance_v1', JSON.stringify(updated));
        const queued = await localStorage.setItemDurably(CLOUD_SYNC_PENDING_KEY, 'true');
        if (!saved || !queued) {
          alert('Não foi possível confirmar a cópia do pedido neste aparelho. Seus dados continuam nesta página; mantenha-a aberta e tente novamente ou exporte um backup nas Configurações.');
          return false;
        }
        setSyncNotification({ message: user
          ? 'Pedido salvo neste aparelho. Envio para a nuvem pendente.'
          : 'Pedido salvo neste aparelho.', type: 'success' });
        if (user) scheduleAutomaticSync();
        return true;
      } catch (error) {
        alert(error instanceof Error ? error.message : 'Não foi possível salvar o pedido.');
        return false;
      } finally { financeLock.current = false; setFinanceBusy(false); }
    }
    if (financeLock.current || syncInFlightRef.current) { alert('Aguarde a operação em andamento.'); return false; }
    financeLock.current = true; setFinanceBusy(true); syncInFlightRef.current = true;
    cancelAutomaticSync();
    try {
      if (user && (!hasLoadedCloudRef.current || !navigator.onLine)) throw new Error('Conecte a conta e aguarde a sincronização para registrar este movimento.');
      const updated = user ? await executeFinanceInCloud(user.uid, workspaceRef.current, cloudBaseRef.current, command, cloudRevisionRef.current) : applyFinanceCommand(workspaceRef.current, command);
      if (!localStorage.getItem("atelie_finance_initial_backup_v1")) localStorage.setItem("atelie_finance_initial_backup_v1", JSON.stringify(workspaceRef.current));
      saveWorkspaceSnapshot(updated);
      applyWorkspaceData(updated);
      if (user) {
        cloudWorkspaceRef.current = updated; cloudRevisionRef.current = updated.revision || 0;
        cloudBaseRef.current = createWorkspaceSyncBase(updated); storeCloudBase(cloudBaseRef.current);
        hasLocalChangesRef.current = false; nextAutomaticAtRef.current = 0; storePendingSync(false); setSyncStatus('synced'); setLastSyncedAt(new Date());
      } else { hasLocalChangesRef.current = true; storePendingSync(true); setSyncStatus('offline'); }
      return true;
    } catch (error) { alert(syncFailureKind(error) === 'quota' ? 'O Firebase não aceitou esta operação agora. Confira o registro antes de tentar novamente.' : error instanceof Error ? error.message : 'Não foi possível registrar.'); return false; }
    finally { financeLock.current = false; syncInFlightRef.current = false; setFinanceBusy(false); if (user) scheduleAutomaticSync(); }
  }, [user, applyWorkspaceData, cancelAutomaticSync, scheduleAutomaticSync]);

  // Auto-dismiss notification toast
  useEffect(() => {
    if (!syncNotification) return;
    const timer = setTimeout(() => {
      setSyncNotification(null);
    }, 6000);
    return () => clearTimeout(timer);
  }, [syncNotification]);

  const performCloudSync = useCallback(async (showFeedback = false) => {
    if (driveOnlyRef.current || !user || !hasLoadedCloudRef.current) return;
    if (!hasLocalChangesRef.current) {
      if (showFeedback) setSyncNotification({ message: 'Não há alterações locais para enviar.', type: 'info' });
      return;
    }
    if(showFeedback)syncBlockedRef.current=false;
    if(syncBlockedRef.current)return;

    if (syncInFlightRef.current) return;

    syncInFlightRef.current = true;
    cancelAutomaticSync();
    setSyncStatus('syncing');

    const startedAtVersion = localChangeVersionRef.current;
    const localSnapshot = workspaceRef.current;
    const mergeBase = cloudBaseRef.current;

    try {
      let uploaded: WorkspaceData | null = null;
      let lastConflict: CloudSyncConflictError | null = null;
      let cloud = cloudWorkspaceRef.current;

      for (let attempt = 0; attempt < 3 && !uploaded; attempt += 1) {
        if (!hasLocalChangesRef.current && cloud) {
          uploaded = cloud;
          break;
        }

        const workspaceToUpload = cloud
          ? mergeWorkspaceData(mergeBase || createWorkspaceSyncBase(cloud), localSnapshot, cloud)
          : localSnapshot;

        // Object identity changes alone must not trigger a database write.
        const business=(data:WorkspaceData)=>{const {version,revision,updatedAt,lastModifiedBy,...rest}=compactWorkspaceForCloud(data);return canonicalJSON(rest);};
        if(cloud && business(workspaceToUpload)===business(cloud)){uploaded=cloud;break;}
        try {
          uploaded = await uploadWorkspaceToCloud(
            user.uid,
            workspaceToUpload,
            'Web',
            cloud?.revision ?? cloudRevisionRef.current
          );
        } catch (error) {
          if (error instanceof CloudSyncConflictError) {
            lastConflict = error;
            if (error.cloudData) {
              cloud = error.cloudData;
              cloudWorkspaceRef.current = error.cloudData;
              cloudRevisionRef.current = error.cloudData.revision || 0;
              continue;
            }
          }
          throw error;
        }
      }

      if (!uploaded) throw lastConflict || new Error('Não foi possível concluir a sincronização.');

      syncRetryAttemptRef.current=0;
      nextAutomaticAtRef.current=0;
      syncBlockedRef.current=false;
      cloudWorkspaceRef.current = uploaded;
      cloudRevisionRef.current = uploaded.revision || 0;
      setLastSyncedAt(new Date());

      if (localChangeVersionRef.current === startedAtVersion) {
        hasLocalChangesRef.current = false;
        storePendingSync(false);
        cloudBaseRef.current = createWorkspaceSyncBase(uploaded);
        storeCloudBase(cloudBaseRef.current);
        applyWorkspaceData(uploaded);
        setSyncStatus('synced');
        if (showFeedback) {
          setSyncNotification({
            message: 'Alterações enviadas com segurança. A versão anterior foi preservada como backup.',
            type: 'success',
          });
        }
      } else {
        // Advance the base of our own successful upload while preserving edits
        // made during that upload and unrelated records accepted from the cloud.
        const rebased = mergeWorkspaceData(createWorkspaceSyncBase(compactWorkspaceForCloud(localSnapshot)), workspaceRef.current, uploaded);
        cloudBaseRef.current = createWorkspaceSyncBase(uploaded);
        storeCloudBase(cloudBaseRef.current);
        applyWorkspaceData(rebased);
        hasLocalChangesRef.current = true;
        storePendingSync(true);
        setSyncStatus('pending');
      }
    } catch (error) {
      console.warn('Erro ao enviar dados para a nuvem:', error);
      hasLocalChangesRef.current = true;
      storePendingSync(true);
      setSyncStatus(error instanceof CloudSyncConflictError ? 'pending' : 'error');
      setSyncNotification({
        message: error instanceof OrderSyncConflictError ? error.message : error instanceof CloudSyncConflictError
          ? 'Sua alteração continua salva neste aparelho e será enviada novamente automaticamente.'
          : 'Não foi possível acessar a nuvem agora. Sua alteração continua salva neste aparelho.',
        type: error instanceof CloudSyncConflictError ? 'info' : 'error',
      });
      const kind=syncFailureKind(error);
      const delay=serviceRetryDelay(kind,++syncRetryAttemptRef.current);
      syncBlockedRef.current=delay===null;
      if(delay!==null)nextAutomaticAtRef.current=Date.now()+Math.max(AUTO_SYNC_INTERVAL_MS,delay);
      if(kind==='quota')setSyncNotification({message:'O Firebase recusou este envio por limite de uso. Os dados continuam neste aparelho; o app tentará novamente sem enviar várias vezes seguidas.',type:'error'});
    } finally {
      syncInFlightRef.current = false;
        scheduleAutomaticSync();
    }
  }, [applyWorkspaceData, cancelAutomaticSync, scheduleAutomaticSync, user]);

  performCloudSyncRef.current = performCloudSync;

  // Firebase Auth State Listener & Cloud Sync Subscription
  useEffect(() => {
    let unsubscribeDoc: (() => void) | null = null;
    let disposed = false;
    let authGeneration = 0;

    const unsubscribeAuth = onAuthStateChanged(auth, async (authenticatedUser) => {
      const currentUser = !companyLogin || (authenticatedUser && authenticatedUser.uid === companyOwnerUid &&
        authenticatedUser.providerData.some(provider => provider.providerId === 'password')) ? authenticatedUser : null;
      const generation = ++authGeneration;
      const isCurrent = () => !disposed && generation === authGeneration && !driveOnlyRef.current;
      if (driveOnlyRef.current) {
        setUser(null);
        setSyncStatus('offline');
        return;
      }
      setUser(currentUser);

      if(unsubscribeDoc){unsubscribeDoc();unsubscribeDoc=null;}
      if (currentUser) {
        syncBlockedRef.current=false;
        hasLoadedCloudRef.current=false;
        setSyncStatus('syncing');
        // Display identity comes from Firebase Auth; opening the app does not
        // rewrite a Firestore profile or start the SDK's separate write queue.

        try {
          // Fetch user's cloud workspace
          const cloudData = await fetchWorkspaceFromCloud(currentUser.uid);
          if (!isCurrent()) return;

          if (cloudData) {
            cloudWorkspaceRef.current = cloudData;
            cloudRevisionRef.current = cloudData.revision || 0;
            hasLoadedCloudRef.current = true;

            if (hasLocalChangesRef.current) {
              // Existe trabalho local ainda não enviado: mantenha-o visível e use a
              // nuvem apenas como referência para a próxima mesclagem automática.
              if (!cloudBaseRef.current) {
                cloudBaseRef.current = createWorkspaceSyncBase(cloudData);
                storeCloudBase(cloudBaseRef.current);
              }
              setSyncStatus('pending');
              if (manualAfterConnectRef.current) {
                manualAfterConnectRef.current = false;
                void performCloudSyncRef.current(true);
              } else scheduleAutomaticSync();
            } else {
              cloudBaseRef.current = createWorkspaceSyncBase(cloudData);
              storeCloudBase(cloudBaseRef.current);
              applyWorkspaceData(cloudData);
              setSyncStatus('synced');
              setLastSyncedAt(new Date());
              setSyncNotification({
                message: `Conectado como ${currentUser.email}! Dados sincronizados com seu Notebook, Celular e Tablet.`,
                type: 'success',
              });
            }
          } else {
            cloudWorkspaceRef.current = null;
            cloudRevisionRef.current = undefined;
            hasLoadedCloudRef.current = true;
            setSyncStatus(hasLocalChangesRef.current ? 'pending' : 'synced');
            if (manualAfterConnectRef.current) {
              manualAfterConnectRef.current = false;
              void performCloudSyncRef.current(true);
            } else scheduleAutomaticSync();
          }
        } catch (err) {
          if (!isCurrent()) return;
          manualAfterConnectRef.current = false;
          console.warn('Erro ao carregar dados do usuário na nuvem:', err);
          setSyncStatus('error');
          if (syncFailureKind(err) === 'quota') {
            setSyncNotification({message:'O Firebase recusou esta consulta por limite de uso. Os dados deste aparelho foram preservados.',type:'error'});
            retryCloudConnection(err);
            return;
          }
          retryCloudConnection(err);
          return;
        }

        // Subscribe to real-time changes across devices (Notebook <-> Phone <-> Tablet)
        if (!isCurrent()) return;
        unsubscribeDoc = subscribeToWorkspace(
          currentUser.uid,
          (updatedData) => {
            if (!isCurrent()) return;
            if (updatedData) {
              cloudWorkspaceRef.current = updatedData;
              const incomingRevision = updatedData.revision || 0;
              if (incomingRevision === cloudRevisionRef.current && !hasLocalChangesRef.current) return;

              // Uma revisão recebida nunca substitui trabalho local ainda pendente.
              // A próxima sincronização fará a mesclagem automaticamente.
              if (hasLocalChangesRef.current) {
                hasLoadedCloudRef.current = true;
                if (!cloudBaseRef.current) {
                  cloudBaseRef.current = createWorkspaceSyncBase(updatedData);
                  storeCloudBase(cloudBaseRef.current);
                }
                setSyncStatus('pending');
                scheduleAutomaticSync();
                return;
              }
              cloudRevisionRef.current = incomingRevision;
              hasLoadedCloudRef.current = true;
              hasLocalChangesRef.current = false;
              storePendingSync(false);
              cloudBaseRef.current = createWorkspaceSyncBase(updatedData);
              storeCloudBase(cloudBaseRef.current);
              applyWorkspaceData(updatedData);
              setSyncStatus('synced');
              setLastSyncedAt(new Date());
            }
          },
          (error) => {
            if (!isCurrent()) return;
            console.warn('Erro na sincronização em tempo real:', error);
            const kind=syncFailureKind(error);
            if(kind==='quota') {
              if(unsubscribeDoc){unsubscribeDoc();unsubscribeDoc=null;}
              retryCloudConnection(error);
            } else if(kind==='blocked') {
              syncBlockedRef.current=true;
              cancelAutomaticSync();
            }
            setSyncStatus('error');
            setSyncNotification({message:kind==='quota'?'O Firebase recusou a sincronização por limite de uso. Seus dados locais foram preservados.':error.message,type:'error'});
          }
        );
      } else {
        manualAfterConnectRef.current = false;
        cloudWorkspaceRef.current = null;
        cloudRevisionRef.current = undefined;
        hasLoadedCloudRef.current = false;
        setSyncStatus('offline');
      }
    });

    return () => {
      disposed = true;
      authGeneration += 1;
      cancelAutomaticSync();
      unsubscribeAuth();
      if (unsubscribeDoc) unsubscribeDoc();
    };
  }, [applyWorkspaceData, cancelAutomaticSync, retryCloudConnection, scheduleAutomaticSync, cloudRetryGeneration, companyLogin, companyOwnerUid, driveMode]);

  // Alterações ficam salvas localmente na hora e entram em uma fila de envio.
  // Envia em lotes após 30 minutos, apenas se houver alterações pendentes.
  useEffect(() => {
    const observed = observedWorkspaceRef.current;
    observedWorkspaceRef.current = workspaceState;
    // Startup and a replay of the same state are not edits to back up.
    if (!observed || observed === workspaceState) return;

    // Skip re-upload if this state change was just triggered by an incoming cloud update
    if (isIncomingCloudSyncRef.current) {
      isIncomingCloudSyncRef.current = false;
      return;
    }

    localChangeVersionRef.current += 1;
    hasLocalChangesRef.current = true;
    storePendingSync(true);
    setSyncStatus(user ? 'pending' : 'offline');
    if (user) scheduleAutomaticSync();
  }, [workspaceState, user, scheduleAutomaticSync]);

  useEffect(() => { saveWorkspaceSnapshot(workspaceRef.current); }, [materials, products, purchases, productions, sales, customers, paymentMethods, suppliers, settings, todos, projects, finance, stockMovements]);

  // Auth Handlers
  const handleLoginGoogle = async () => {
    if (companyLogin) return;
    try {
      setSyncStatus('syncing');
      await signInWithPopup(auth, googleProvider);
      setIsCloudSyncOpen(false);
    } catch (err: any) {
      console.error('Erro ao autenticar com o Google:', err);
      setSyncStatus('offline');
      if (err?.code === 'auth/popup-blocked') {
        alert('O navegador bloqueou a janela pop-up do Google. Por favor, permita pop-ups para este site ou abra o aplicativo em uma nova aba.');
      } else if (err?.code !== 'auth/popup-closed-by-user') {
        alert('Não foi possível conectar com o Google: ' + (err?.message || 'Erro desconhecido.'));
      }
    }
  };

  const handleLogout = async () => {
    if (confirm(companyLogin ? 'Deseja sair da conta da empresa neste aparelho?' : 'Deseja desconectar sua conta Google deste aparelho? Seus dados continuarão salvos com segurança na nuvem.')) {
      try {
        await firebaseSignOut(auth);
        setUser(null);
        setSyncStatus('offline');
        setIsCloudSyncOpen(false);
        setSyncNotification({
          message: companyLogin ? 'Você saiu da conta da empresa.' : 'Você se desconectou da conta Google neste aparelho. O aplicativo agora opera no modo local.',
          type: 'info',
        });
      } catch (err: any) {
        alert('Erro ao desconectar: ' + err?.message);
      }
    }
  };

  const handleForceSync = async () => {
    if (!user) {
      handleLoginGoogle();
      return;
    }
    if (!hasLoadedCloudRef.current) {
      cancelAutomaticSync();
      manualAfterConnectRef.current = hasLocalChangesRef.current;
      setCloudRetryGeneration(generation=>generation+1);
      return;
    }
    await performCloudSync(true);
  };

  const handleOptimizeCloudRecords = async () => {
    if (!user || syncInFlightRef.current) return;
    const revision=cloudRevisionRef.current;
    if (!hasLoadedCloudRef.current || hasLocalChangesRef.current || !revision || !navigator.onLine) {
      alert('Sincronize as alterações deste aparelho antes de otimizar as fichas.');
      return;
    }
    if (!confirm('Remover as fotos do backup ativo e consolidar as fichas? O backup anterior será preservado. A operação usa cota da nuvem.')) return;
    syncInFlightRef.current=true;
    cancelAutomaticSync();
    setSyncStatus('syncing');
    try {
      const optimized=await optimizeWorkspaceRecords(user.uid,revision);
      if ((cloudRevisionRef.current || 0) <= (optimized.revision || 0)) {
        cloudWorkspaceRef.current=optimized;
        cloudRevisionRef.current=optimized.revision;
        if (!hasLocalChangesRef.current) {
          cloudBaseRef.current=createWorkspaceSyncBase(optimized);
          storeCloudBase(cloudBaseRef.current);
          applyWorkspaceData(optimized);
        }
      }
      setLastSyncedAt(new Date());
      setSyncStatus(hasLocalChangesRef.current?'pending':'synced');
      setSyncNotification({message:'Fichas otimizadas. O backup anterior foi preservado.',type:'success'});
    } catch (error) {
      setSyncStatus(hasLocalChangesRef.current?'pending':'error');
      setSyncNotification({message:syncFailureKind(error)==='quota'
        ?'O Firebase recusou a otimização por limite de uso. Nenhum backup ativo foi substituído.'
        :'Não foi possível confirmar a otimização. Confira a sincronização antes de tentar de novo.',type:'error'});
    } finally {
      syncInFlightRef.current=false;
      scheduleAutomaticSync();
    }
  };

  const handleImportFromCloud = async () => {
    if (!user) return;
    if (!confirm('Importar o backup atual da nuvem? Uma cópia temporária dos dados deste aparelho será guardada antes da substituição.')) return;
    if (syncInFlightRef.current) return;

    syncInFlightRef.current = true;
    cancelAutomaticSync();
    try {
      setSyncStatus('syncing');
      const cloud = await fetchWorkspaceFromCloud(user.uid);
      if (!cloud) throw new Error('Nenhum backup foi encontrado na nuvem.');

      protectCurrentWorkspace();
      cloudWorkspaceRef.current = cloud;
      cloudRevisionRef.current = cloud.revision || 0;
      cloudBaseRef.current = createWorkspaceSyncBase(cloud);
      storeCloudBase(cloudBaseRef.current);
      hasLocalChangesRef.current = false;
      nextAutomaticAtRef.current = 0;
      storePendingSync(false);
      applyWorkspaceData(cloud);
      setSyncStatus('synced');
      setLastSyncedAt(new Date());
      setSyncNotification({ message: 'Backup da nuvem importado com segurança.', type: 'success' });
    } catch (error: any) {
      setSyncStatus('error');
      alert('Erro ao importar da nuvem: ' + (error?.message || 'erro desconhecido'));
    } finally {
      syncInFlightRef.current = false;
      scheduleAutomaticSync();
    }
  };

  const handleRestorePreviousCloudBackup = async () => {
    if (!user) return;
    if (!confirm('Restaurar o backup anterior? O backup atual será preservado como a nova versão anterior, permitindo desfazer esta restauração.')) return;
    if (syncInFlightRef.current) return;

    syncInFlightRef.current = true;
    cancelAutomaticSync();
    try {
      setSyncStatus('syncing');
      const [previous, current] = await Promise.all([
        fetchPreviousWorkspaceFromCloud(user.uid),
        fetchWorkspaceFromCloud(user.uid),
      ]);
      if (!previous) throw new Error('Ainda não existe um backup anterior para restaurar.');

      protectCurrentWorkspace();
      const restored = await uploadWorkspaceToCloud(
        user.uid,
        previous,
        'Restauração',
        current?.revision
      );
      cloudWorkspaceRef.current = restored;
      cloudRevisionRef.current = restored.revision || 0;
      cloudBaseRef.current = createWorkspaceSyncBase(restored);
      storeCloudBase(cloudBaseRef.current);
      hasLocalChangesRef.current = false;
      nextAutomaticAtRef.current = 0;
      storePendingSync(false);
      applyWorkspaceData(restored);
      setSyncStatus('synced');
      setLastSyncedAt(new Date());
      setSyncNotification({ message: 'Backup anterior restaurado com sucesso.', type: 'success' });
    } catch (error: any) {
      setSyncStatus('error');
      alert('Erro ao restaurar o backup anterior: ' + (error?.message || 'erro desconhecido'));
    } finally {
      syncInFlightRef.current = false;
      scheduleAutomaticSync();
    }
  };

  // Low stock counter
  const lowStockCount = materials.filter((m) => !m.isVirtualRecipe && m.usageType !== 'durable' && !m.isPaused && m.minStock > 0 && m.currentStock <= m.minStock).length;

  // Birthday customers count for this month
  const birthdayCustomersCount = useMemo(() => {
    return customers.filter((c) => isBirthdayInMonth(c.birthdate)).length;
  }, [customers]);

  // ----------------------------------------------------
  // Material Handlers
  // ----------------------------------------------------
  const handleSaveMaterial = useCallback((mat: Material) => {
    setMaterials((prev) => {
      const idx = prev.findIndex((m) => m.id === mat.id);
      let updated: Material[];
      if (idx >= 0) {
        updated = [...prev];
        updated[idx] = mat;
      } else {
        updated = [mat, ...prev];
      }

      // Cascade recalculate all products that might use this material!
      setProducts((currentProducts) => {
        return cascadeRecalculateAllProducts(updated, currentProducts);
      });

      return updated;
    });
  }, []);

  const handleDeleteMaterial = useCallback((id: string) => {
    // Check if any product recipe uses this material
    const usedIn = products.filter((p) => p.items.some((it) => it.type === 'material' && it.targetId === id));
    if (usedIn.length > 0) {
      alert(`Este material é utilizado nas receitas de: ${usedIn.map((p) => p.name).join(', ')}. Remova-o das receitas antes de excluir.`);
      return;
    }

    setMaterials((prev) => prev.filter((m) => m.id !== id));
  }, [products]);

  const handleQuickStockChange = useCallback((id: string, delta: number) => { void handleFinanceAction({type:'stock_adjust',materialId:id,delta,date:new Date().toLocaleDateString('sv-SE'),id:crypto.randomUUID()}); }, [handleFinanceAction]);

  const handleInventoryStockSave = useCallback((kind: 'product' | 'material', id: string, quantity: number, monthlyCheck: boolean) => {
    const date = new Date().toLocaleDateString('sv-SE');
    if (kind === 'material') {
      const current = workspaceRef.current.materials.find(item => item.id === id);
      if (!current) return;
      const previousQuantity = Number(current.currentStock || 0);
      setMaterials(previous => previous.map(item => item.id === id ? {
        ...item,
        currentStock: quantity,
        ...(monthlyCheck ? { lastStocktakeAt: date } : {}),
        updatedAt: date,
      } : item));
      if (previousQuantity !== quantity) setStockMovements(previous => [...previous, {
        id: crypto.randomUUID(), date, targetId: id, type: 'material',
        quantity: quantity - previousQuantity,
        reason: monthlyCheck ? 'Conferência geral' : 'Ajuste de estoque',
        note: `${previousQuantity} → ${quantity}`,
      }]);
      return;
    }
    const current = workspaceRef.current.products.find(item => item.id === id);
    if (!current) return;
    const previousQuantity = Number(current.currentStock || 0);
    setProducts(previous => previous.map(item => item.id === id ? {
      ...item,
      currentStock: quantity,
      ...(monthlyCheck ? { lastStocktakeAt: date } : {}),
      updatedAt: date,
    } : item));
    if (previousQuantity !== quantity) setStockMovements(previous => [...previous, {
      id: crypto.randomUUID(), date, targetId: id, type: 'product',
      quantity: quantity - previousQuantity,
      reason: monthlyCheck ? 'Conferência geral' : 'Ajuste de estoque',
      note: `${previousQuantity} → ${quantity}`,
    }]);
  }, []);

  const handleResetStocktake = useCallback(() => {
    // Reset only the checklist metadata. Keep stock balances, movements and inclusion settings.
    const clearCheck = <T extends { lastStocktakeAt?: string },>(item: T): T => {
      if (!item.lastStocktakeAt) return item;
      const { lastStocktakeAt, ...rest } = item;
      return rest as T;
    };
    setMaterials(previous => previous.map(clearCheck));
    setProducts(previous => previous.map(clearCheck));
  }, []);

  const handleToggleMonthlyStocktake = useCallback((kind: 'product' | 'material', id: string, enabled: boolean) => {
    const date = new Date().toLocaleDateString('sv-SE');
    if (kind === 'material') {
      setMaterials(previous => previous.map(item => item.id === id
        ? { ...item, monthlyStocktakeEnabled: enabled, updatedAt: date }
        : item));
      return;
    }
    setProducts(previous => previous.map(item => item.id === id
      ? { ...item, monthlyStocktakeEnabled: enabled, updatedAt: date }
      : item));
  }, []);


  // Produz um lote de um material feito no ateliê: consome os ingredientes
  // da receita e adiciona o rendimento ao estoque do próprio material.
  const handleProduceMaterial = useCallback((materialId: string, batchCount: number) => {
    const prev=workspaceRef.current.materials;
      const target = prev.find((m) => m.id === materialId);
      if (!target?.isMadeInAtelier || !target.recipeItems?.length || !target.batchYield) {
        alert('Este material não possui uma receita válida de produção no ateliê.');
        return;
      }

      if (target.isVirtualRecipe) {
        alert('Esta é uma receita virtual: ela é preparada automaticamente durante a produção da peça e não possui estoque próprio.');
        return;
      }

      const plan = planAutomaticConsumption(target.recipeItems, prev, workspaceRef.current.products, batchCount);
      if (plan.errors.length) { alert(plan.errors[0]); return; }
      if (plan.hasStockShortage) { alert('Estoque insuficiente dos materiais necessários para fabricar este item.'); return; }
      try { validateAutomaticManufacturing(plan.automaticManufacturing, workspaceRef.current.productions); }
      catch (failure) { alert(failure instanceof Error ? failure.message : 'Não foi possível produzir.'); return; }
      const today = new Date().toLocaleDateString('sv-SE');
      const operationId = crypto.randomUUID();
      setMaterials(current => current.map(material => {
        const deduction = plan.deductions.find(item => item.type === 'material' && item.targetId === material.id);
        const quantity = (material.id === materialId ? target.batchYield! * batchCount : 0) - (deduction?.quantityTotal || 0);
        return quantity ? {...material,currentStock:Number((material.currentStock+quantity).toFixed(4)),updatedAt:today} : material;
      }));
      setProducts(current => current.map(product => {
        const deduction = plan.deductions.find(item => item.type === 'product' && item.targetId === product.id);
        return deduction ? {...product,currentStock:Number(((product.currentStock||0)-deduction.quantityTotal).toFixed(4))} : product;
      }));
      setStockMovements(moves => [...moves, ...plan.deductions.map((item,index)=>({id:`${operationId}_ingredient_${index}`,date:today,targetId:item.targetId,type:item.type,quantity:-item.quantityTotal,reason:'Produção de material interno',referenceId:materialId})), ...automaticStockMovements(plan.automaticManufacturing,operationId,today,materialId), {id:operationId,date:today,targetId:materialId,type:'material' as const,quantity:target.batchYield!*batchCount,reason:'Material interno finalizado'}]);
  }, []);

  // ----------------------------------------------------
  // Product Handlers
  // ----------------------------------------------------
  const canConvertToKit = useCallback((prod: Product) => {
    const ws = workspaceRef.current;
    return (prod.currentStock || 0) === 0 && !prod.isCustomRecipe &&
      !ws.sales.some(order => order.productId === prod.id || order.items?.some(row =>
        row.productId === prod.id || row.customProductId === prod.id ||
        row.kitComponents?.some(c=>c.productId===prod.id) ||
        row.customRecipeItems?.some(r=>r.type==='product' && r.targetId===prod.id))) &&
      !ws.productions.some(batch => batch.productId === prod.id) &&
      !ws.products.some(p => p.id!==prod.id && (p.parentRecipeId===prod.id ||
        p.items.some(row=>row.type==='product' && row.targetId===prod.id))) &&
      !ws.materials.some(m=>m.recipeItems?.some(row=>row.type==='product' && row.targetId===prod.id));
  }, []);
  const handleSaveProduct = useCallback((prod: Product) => {
    const current = workspaceRef.current.products.find(p=>p.id===prod.id);
    if (prod.kitSlots?.length && current && !current.kitSlots?.length && !canConvertToKit(current)) {
      alert('Esta receita tem estoque, vínculos ou histórico. Crie um novo kit para preservar os registros.');
      return false;
    }
    setProducts((prev) => {
      const idx = prev.findIndex((p) => p.id === prod.id);
      let updated: Product[];
      if (idx >= 0) {
        updated = [...prev];
        updated[idx] = prod;
      } else {
        updated = [prod, ...prev];
      }

      if (prod.isFamilyMother && !prod.parentRecipeId && prod.productFamily?.trim()) {
        updated = updated.map((p) =>
          p.id !== prod.id && !p.isCustomRecipe && !p.isFamilyMother && !p.parentRecipeId
          && p.productFamily?.trim() === prod.productFamily.trim()
            ? { ...p, parentRecipeId: prod.id }
            : p
        );
      }

      // Cascade recalculate other products that might use this product as a sub-product (component)!
      return cascadeRecalculateAllProducts(materials, updated);
    });
  }, [materials, canConvertToKit]);

  const handleDeleteProduct = useCallback((id: string) => {
    if (activeWixReservations(workspaceRef.current.settings).some(row=>row.productId===id)) {
      alert('Há peças reservadas deste produto. Resolva as reservas antes de excluir a receita.');
      return;
    }
    setProducts((prev) => prev.filter((p) => p.id !== id).map((p) =>
      p.parentRecipeId === id ? { ...p, parentRecipeId: undefined } : p
    ));
  }, []);

  const handleDuplicateProduct = useCallback((prod: Product) => {
    const copy: Product = {
      ...prod,
      id: `prod_${Date.now()}`,
      parentRecipeId: prod.isCustomRecipe ? undefined : (prod.parentRecipeId || prod.id),
      isFamilyMother: false,
      name: `${prod.name} (Cópia)`,
      customName: `${prod.name} (Cópia)`,
      currentStock: 0,
      createdAt: new Date().toISOString().split('T')[0],
      updatedAt: new Date().toISOString().split('T')[0],
    };
    handleSaveProduct(copy);
  }, [handleSaveProduct]);

  const handleQuickProductStockChange = useCallback((id: string, delta: number) => {
    setProducts((prev) =>
      prev.map((p) => {
        if (p.id === id) {
          const currentStock = p.currentStock ?? 0;
          const newStock = Math.max(0, currentStock + delta);
          return {
            ...p,
            currentStock: newStock,
            updatedAt: new Date().toISOString().split('T')[0],
          };
        }
        return p;
      })
    );
  }, []);

  const handleOpenProductionFromProduct = useCallback((prod: Product) => {
    setQuickDialog({ type: 'production', product: prod });
  }, []);

  // ----------------------------------------------------
  // Purchase Handlers
  // ----------------------------------------------------
  const handleSavePurchase = useCallback(async (purchase: Purchase, updateStock: boolean, payment?: PurchasePayment, edit?: PurchaseEditOptions) => {
    const values = { purchase, updateStock, paidNow: payment?.paidNow ?? false, dueDate: payment?.dueDate || purchase.date,
      account: payment?.account || 'Principal', cardId: payment?.cardId, installments: payment?.installments };
    return handleFinanceAction(edit ? { ...values, ...edit, type: 'edit_purchase', date: new Date().toLocaleDateString('sv-SE') } : { ...values, type: 'purchase' });
  }, [handleFinanceAction]);

  const handleReceivePurchase = useCallback((purchase: Purchase, itemIds: string[]) =>
    handleFinanceAction({ type: 'receive_purchase', purchaseId: purchase.id,
      date: new Date().toLocaleDateString('sv-SE'), expectedFingerprint: purchaseFingerprint(purchase), itemIds }), [handleFinanceAction]);

  const handleDeletePurchase = useCallback((id: string) => { if(confirm('Cancelar a compra? Se já entrou no estoque, a entrada será revertida. O histórico será preservado.')) void handleFinanceAction({type:'cancel_purchase',purchaseId:id,date:new Date().toLocaleDateString('sv-SE')}); }, [handleFinanceAction]);

  // ----------------------------------------------------
  // Production Handlers (Baixa de Insumos & Entrada no Estoque)
  // ----------------------------------------------------
  const handleSaveProduction = useCallback((production: Production, updateStock: boolean) => {
    if(workspaceRef.current.productions?.some(p=>p.id===production.id))return;
    if(updateStock) validateAutomaticManufacturing(production.automaticManufacturing, workspaceRef.current.productions);
    if(updateStock) setStockMovements(prev=>[...prev,...automaticStockMovements(production.automaticManufacturing, production.id, production.date),...production.deductedItems.map(d=>({id:`${production.id}_${d.targetId}`,date:production.date,targetId:d.targetId,type:d.type,quantity:-d.quantityTotal,reason:'Produção',referenceId:production.id})),...(production.quantityProduced>0?[{id:`${production.id}_finished`,date:production.date,targetId:production.productId,type:'product' as const,quantity:production.quantityProduced,reason:'Produto finalizado',referenceId:production.id}]:[])]);
    setProductions((prev) => [production, ...prev]);

    if (updateStock) {
      // 1. Aumenta o estoque do produto acabado / receita produzida
      setProducts((prevProducts) => {
        return prevProducts.map((p) => {
          if (p.id === production.productId) {
            const current = p.currentStock ?? 0;
            return {
              ...p,
              currentStock: current + production.quantityProduced,
              inventoryBusinessCost: production.quantityProduced>0 ? (current*(p.inventoryBusinessCost ?? getProductFinancialSplit(p).businessCostPerUnit)+production.quantityProduced*Math.max(0,production.costPerUnit-getProductFinancialSplit(p).laborRemunerationPerUnit))/(current+production.quantityProduced) : p.inventoryBusinessCost,
              inventoryLaborCost: production.quantityProduced>0 ? (current*(p.inventoryLaborCost ?? getProductFinancialSplit(p).laborRemunerationPerUnit)+production.quantityProduced*getProductFinancialSplit(p).laborRemunerationPerUnit)/(current+production.quantityProduced) : p.inventoryLaborCost,
              updatedAt: new Date().toISOString().split('T')[0],
            };
          }
          return p;
        });
      });

      // 2. Baixa os materiais consumidos
      const materialDeductions = production.deductedItems.filter((it) => it.type === 'material');
      if (materialDeductions.length > 0) {
        setMaterials((prevMaterials) => {
          return prevMaterials.map((mat) => {
            const deduction = materialDeductions.find((it) => it.targetId === mat.id);
            if (deduction && mat.usageType !== 'durable') {
              const newStock = Math.max(0, Number((mat.currentStock - deduction.quantityTotal).toFixed(4)));
              return {
                ...mat,
                currentStock: newStock,
                updatedAt: new Date().toISOString().split('T')[0],
              };
            }
            return mat;
          });
        });
      }

      // 3. Baixa sub-produtos / componentes intermediários consumidos (se houver)
      const productDeductions = production.deductedItems.filter((it) => it.type === 'product');
      if (productDeductions.length > 0) {
        setProducts((prevProducts) => {
          return prevProducts.map((p) => {
            const deduction = productDeductions.find((it) => it.targetId === p.id);
            if (deduction && p.id !== production.productId) {
              const current = p.currentStock ?? 0;
              const newStock = Math.max(0, Number((current - deduction.quantityTotal).toFixed(4)));
              return {
                ...p,
                currentStock: newStock,
                updatedAt: new Date().toISOString().split('T')[0],
              };
            }
            return p;
          });
        });
      }
    }
  }, []);

  const handleAdvanceProductionStages = useCallback((advances: ProductionStageAdvance[]) => {
    const updated = applyProductionStageAdvances(workspaceRef.current, advances);
    if (updated === workspaceRef.current) return;
    workspaceRef.current = updated;
    setProductions(updated.productions);
    setProducts(updated.products);
    setMaterials(updated.materials);
    setStockMovements(updated.stockMovements || []);
  }, []);

  const handleDeleteProduction = useCallback((id: string, revertStock: boolean) => {
    setProductions((prev) => {
      const prodToRevert = prev.find((p) => p.id === id);
      if (revertStock && prodToRevert && prodToRevert.stockTrackingEnabled !== false) {
        // Estorna o produto produzido (diminui)
        setProducts((prevProducts) => {
          return prevProducts.map((p) => {
            if (p.id === prodToRevert.productId) {
              const current = p.currentStock ?? 0;
              return {
                ...p,
                currentStock: Math.max(0, current - prodToRevert.quantityProduced),
                updatedAt: new Date().toISOString().split('T')[0],
              };
            }
            return p;
          });
        });

        // Devolve os materiais consumidos ao estoque
        const materialDeductions = prodToRevert.deductedItems.filter((it) => it.type === 'material');
        if (materialDeductions.length > 0) {
          setMaterials((prevMaterials) => {
            return prevMaterials.map((mat) => {
              const deduction = materialDeductions.find((it) => it.targetId === mat.id);
              if (deduction && mat.usageType !== 'durable') {
                const quantityActuallyDeducted = Math.max(
                  0,
                  Number((deduction.stockBefore - Math.max(0, deduction.stockAfter)).toFixed(4))
                );
                return {
                  ...mat,
                  currentStock: Number((mat.currentStock + quantityActuallyDeducted).toFixed(4)),
                  updatedAt: new Date().toISOString().split('T')[0],
                };
              }
              return mat;
            });
          });
        }

        // Devolve os sub-produtos consumidos ao estoque
        const productDeductions = prodToRevert.deductedItems.filter((it) => it.type === 'product');
        if (productDeductions.length > 0) {
          setProducts((prevProducts) => {
            return prevProducts.map((p) => {
              const deduction = productDeductions.find((it) => it.targetId === p.id);
              if (deduction && p.id !== prodToRevert.productId) {
                const current = p.currentStock ?? 0;
                const quantityActuallyDeducted = Math.max(
                  0,
                  Number((deduction.stockBefore - Math.max(0, deduction.stockAfter)).toFixed(4))
                );
                return {
                  ...p,
                  currentStock: Number((current + quantityActuallyDeducted).toFixed(4)),
                  updatedAt: new Date().toISOString().split('T')[0],
                };
              }
              return p;
            });
          });
        }
      }

      return prev.filter((p) => p.id !== id);
    });
  }, []);

  // ----------------------------------------------------
  // Produção de Item Personalizado
  // Cria/atualiza uma receita separada, registra a produção,
  // baixa os insumos reais e coloca +1 unidade em estoque.
  // ----------------------------------------------------
  const handleProduceCustomItem = useCallback((
    saleId: string,
    item: SaleItem,
    customer?: { id?: string; name?: string }
  ): { productId: string; productionId: string; producedQuantity: number; unitCost: number } | null => {
    if (!item.isCustom || !item.id) {
      alert('Não foi possível identificar este item personalizado.');
      return null;
    }
    if (!item.customRecipeItems?.length) {
      alert('Preencha os insumos/composição do item antes de produzir.');
      return null;
    }

    type PendingDeduction = {
      id: string;
      targetId: string;
      type: 'material' | 'product';
      name: string;
      unit: string;
      quantityTotal: number;
      unitCost: number;
    };

    const aggregated = new Map<string, PendingDeduction>();

    const addDeduction = (
      id: string,
      targetId: string,
      type: 'material' | 'product',
      name: string,
      unit: string,
      quantity: number,
      unitCost: number
    ) => {
      const key = `${type}:${targetId}`;
      const existing = aggregated.get(key);
      if (existing) {
        existing.quantityTotal += quantity;
        return;
      }
      aggregated.set(key, {
        id,
        targetId,
        type,
        name,
        unit,
        quantityTotal: quantity,
        unitCost,
      });
    };

    const plannedConsumption = planAutomaticConsumption(item.customRecipeItems, materials, products);
    const expanded = {...plannedConsumption, leaves: plannedConsumption.deductions.map(deduction => ({...deduction,quantity:deduction.quantityTotal}))};
    if (expanded.errors.length) { alert(expanded.errors[0]); return null; }
    try { validateAutomaticManufacturing(expanded.automaticManufacturing, workspaceRef.current.productions); }
    catch (failure) { alert(failure instanceof Error ? failure.message : 'Não foi possível produzir.'); return null; }
    for (const ingredient of expanded.leaves) {
      addDeduction(ingredient.id, ingredient.targetId, ingredient.type, ingredient.name,
        ingredient.unit, ingredient.quantity, ingredient.unitCost);
    }

    const pending = Array.from(aggregated.values());

    const deductedItems: ProductionIngredientDeduction[] = pending.map((deduction) => {
      const stockBefore = deduction.type === 'material'
        ? (materials.find((m) => m.id === deduction.targetId)?.currentStock ?? 0)
        : (products.find((p) => p.id === deduction.targetId)?.currentStock ?? 0);
      const stockAfter = Math.max(0, Number((stockBefore - deduction.quantityTotal).toFixed(4)));
      return {
        id: deduction.id,
        targetId: deduction.targetId,
        type: deduction.type,
        name: deduction.name,
        unit: deduction.unit,
        quantityPerBatch: deduction.quantityTotal,
        quantityTotal: deduction.quantityTotal,
        unitCost: deduction.unitCost,
        totalCost: deduction.unitCost * deduction.quantityTotal,
        stockBefore,
        stockAfter,
      };
    });

    const shortages = deductedItems.filter(deduction => deduction.quantityTotal - deduction.stockBefore > 0.0001);
    const shortageDetails = shortages.map(deduction =>
      `• ${deduction.name}: necessário ${formatNumber(deduction.quantityTotal, 4)} ${deduction.unit}; disponível ${formatNumber(Math.max(0, deduction.stockBefore), 4)} ${deduction.unit}; faltam ${formatNumber(deduction.quantityTotal - Math.max(0, deduction.stockBefore), 4)} ${deduction.unit}.`
    ).join('\n');
    if (shortages.length && !confirm(
      `Estoque insuficiente para produzir "${item.productName}":\n\n${shortageDetails}\n\nAo continuar, os saldos desses itens serão ajustados para zero e a produção será registrada normalmente. Deseja produzir mesmo assim?`
    )) return null;

    const today = new Date().toISOString().split('T')[0];
    const now = Date.now();
    const existingCustomProduct = item.customProductId
      ? products.find((p) => p.id === item.customProductId)
      : undefined;
    const productId = existingCustomProduct?.id || `custom_prod_${now}_${Math.random().toString(36).slice(2, 6)}`;
    const productionId = `production_custom_${now}_${Math.random().toString(36).slice(2, 6)}`;
    const materialsCost = deductedItems.reduce((sum, d) => sum + d.totalCost, 0)
      + expanded.preparationCost;
    const unitCost = materialsCost;
    const embeddedLaborCost = getEmbeddedRecipeLaborCost(item.customRecipeItems, materials, products);
    const customBusinessCost =
      materialsCost - embeddedLaborCost +
      (existingCustomProduct?.fixedCost ?? 0) +
      (existingCustomProduct?.otherCosts ?? 0);
    const customLaborRemuneration = (existingCustomProduct?.laborCost ?? 0) + embeddedLaborCost;

    const customProduct: Product = {
      id: productId,
      name: item.productName,
      category: 'Personalizadas',
      description: customer?.name ? `Receita personalizada criada para ${customer.name}.` : 'Receita personalizada criada a partir de um pedido.',
      isIntermediate: false,
      items: item.customRecipeItems.map((ri) => ({ ...ri })),
      materialsCost,
      embeddedLaborCost,
      productionTimeMinutes: existingCustomProduct?.productionTimeMinutes ?? 0,
      hourlyRate: existingCustomProduct?.hourlyRate ?? 0,
      laborCost: existingCustomProduct?.laborCost ?? 0,
      fixedCostPercent: existingCustomProduct?.fixedCostPercent ?? 0,
      fixedCost: existingCustomProduct?.fixedCost ?? 0,
      otherCosts: existingCustomProduct?.otherCosts ?? 0,
      totalCost: unitCost,
      profitMarginPercent: existingCustomProduct?.profitMarginPercent ?? 0,
      suggestedPrice: existingCustomProduct?.suggestedPrice ?? item.unitPrice,
      actualPrice: item.unitPrice,
      calculatedMarginPercent: item.unitPrice > 0 ? ((item.unitPrice - customBusinessCost) / item.unitPrice) * 100 : 0,
      netProfit: item.unitPrice - customBusinessCost,
      batchYield: 1,
      unitCostFromBatch: unitCost,
      currentStock: (existingCustomProduct?.currentStock ?? 0) + 1,
      minStock: 0,
      standardStock: 0,
      notes: existingCustomProduct?.notes,
      isCustomRecipe: true,
      sourceSaleId: saleId,
      sourceSaleItemId: item.id,
      sourceCustomerId: customer?.id,
      sourceCustomerName: customer?.name,
      createdAt: existingCustomProduct?.createdAt || today,
      updatedAt: today,
    };

    const production: Production = {
      id: productionId,
      date: today,
      productId,
      productName: item.productName,
      productCategory: 'Personalizadas',
      automaticManufacturing: expanded.automaticManufacturing,
      isIntermediate: false,
      batchYield: 1,
      batchCount: 1,
      quantityProduced: 1,
      costPerUnit: unitCost,
      totalCost: unitCost,
      deductedItems,
      notes: (customer?.name
        ? `Item personalizado do pedido de ${customer.name}.`
        : 'Item personalizado produzido a partir de pedido.') +
        (shortages.length ? `\nProdução autorizada com estoque insuficiente:\n${shortageDetails}` : ''),
      createdAt: today,
    };

    setMaterials((prev) =>
      prev.map((mat) => {
        const deduction = deductedItems.find((d) => d.type === 'material' && d.targetId === mat.id);
        if (!deduction) return mat;
        return {
          ...mat,
          currentStock: Math.max(0, Number((mat.currentStock - deduction.quantityTotal).toFixed(4))),
          updatedAt: today,
        };
      })
    );

    setProducts((prev) => {
      let next = prev.map((prod) => {
        const componentDeduction = deductedItems.find(
          (d) => d.type === 'product' && d.targetId === prod.id && prod.id !== productId
        );
        if (componentDeduction) {
          return {
            ...prod,
            currentStock: Math.max(0, Number(((prod.currentStock ?? 0) - componentDeduction.quantityTotal).toFixed(4))),
            updatedAt: today,
          };
        }
        return prod;
      });

      const idx = next.findIndex((prod) => prod.id === productId);
      if (idx >= 0) {
        next = [...next];
        next[idx] = customProduct;
        return next;
      }
      return [customProduct, ...next];
    });

    setStockMovements(moves => [...moves, ...deductedItems.map((deduction,index)=>({id:`${productionId}_ingredient_${index}`,date:today,targetId:deduction.targetId,type:deduction.type,quantity:-Math.max(0, Number((deduction.stockBefore-deduction.stockAfter).toFixed(4))),reason:'Produção personalizada',referenceId:productionId})).filter(movement => movement.quantity !== 0), ...automaticStockMovements(expanded.automaticManufacturing,productionId,today), {id:productionId,date:today,targetId:productId,type:'product' as const,quantity:1,reason:'Produto personalizado finalizado',referenceId:productionId}]);
    setProductions((prev) => [production, ...prev]);

    const producedQuantity = (item.customProducedQuantity ?? 0) + 1;
    setSales((prev) =>
      prev.map((sale) => {
        if (sale.id !== saleId || !sale.items) return sale;

        const updatedItems = sale.items.map((saleItem) =>
          saleItem.id === item.id
            ? {
                ...saleItem,
                customProductId: productId,
                customProductionId: productionId,
                customProducedAt: today,
                customProducedQuantity: producedQuantity,
                reservedQuantity: Math.min(
                  saleItem.quantity,
                  (saleItem.reservedQuantity || 0) + 1
                ),
                unitCost,
                unitBusinessCost: customBusinessCost,
                unitLaborRemuneration: customLaborRemuneration,
                totalCost: unitCost * saleItem.quantity,
              }
            : saleItem
        );
        const saleRevenue = updatedItems.reduce(
          (sum, saleItem) => sum + (saleItem.subtotal ?? saleItem.quantity * saleItem.unitPrice),
          0
        );
        const saleCost = updatedItems.reduce((sum, saleItem) => sum + saleItem.totalCost, 0);
        const saleBusinessCost = updatedItems.reduce(
          (sum, saleItem) => sum + (saleItem.unitBusinessCost ?? saleItem.unitCost) * saleItem.quantity,
          0
        );
        const saleLaborRemuneration = updatedItems.reduce(
          (sum, saleItem) => sum + (saleItem.unitLaborRemuneration ?? 0) * saleItem.quantity,
          0
        );
        const saleProfit = saleRevenue - saleBusinessCost;
        const commercialProfit = saleProfit - saleLaborRemuneration;

        return {
          ...sale,
          items: updatedItems,
          totalCost: saleCost,
          totalBusinessCost: saleBusinessCost,
          totalLaborRemuneration: saleLaborRemuneration,
          commercialProfit,
          totalProfit: saleProfit,
          marginPercent: saleRevenue > 0 ? (saleProfit / saleRevenue) * 100 : 0,
        };
      })
    );

    return { productId, productionId, producedQuantity, unitCost };
  }, [materials, products]);

  // ----------------------------------------------------
  // Reservas de estoque para pedidos
  // A reserva não altera o estoque físico: apenas separa a peça para um pedido.
  // ----------------------------------------------------
  const handleReserveSaleItem = useCallback((saleId: string, itemId: string): number | null => {
    const sale = sales.find((s) => s.id === saleId);
    const item = sale?.items?.find((saleItem) => saleItem.id === itemId);
    if (!sale || !item || item.kitComponents?.length) return null;

    if (sale.deliveryStatus === 'entregue') {
      alert('Este pedido já foi entregue.');
      return null;
    }

    const stockProductId = item.isCustom ? item.customProductId : item.productId;
    if (!stockProductId) {
      alert('Este item ainda não possui uma peça produzida em estoque para reservar.');
      return null;
    }

    const stockProduct = products.find((p) => p.id === stockProductId);
    if (!stockProduct) {
      alert('Não foi possível localizar este produto no estoque.');
      return null;
    }

    const reservedAcrossOrders = sales.reduce((total, currentSale) => {
      if (currentSale.deliveryStatus === 'entregue' || !currentSale.items) return total;
      return total + currentSale.items.reduce((sum, currentItem) => {
        return stockReservations(currentItem).reduce((n,[id,qty])=>n+(id===stockProductId?qty:0),sum);
      }, 0);
    }, 0);

    const physicalStock = stockProduct.currentStock ?? 0;
    const available = Math.max(0, physicalStock - reservedAcrossOrders);
    const alreadyReserved = item.reservedQuantity || 0;
    const missing = Math.max(0, item.quantity - alreadyReserved);
    const amountToReserve = Math.min(missing, available);

    if (amountToReserve <= 0) {
      if (missing <= 0) {
        alert('Este item já está totalmente reservado para o pedido.');
      } else {
        alert('Não há unidades disponíveis para reservar no momento.');
      }
      return alreadyReserved;
    }

    const newReserved = alreadyReserved + amountToReserve;
    setSales((prev) =>
      prev.map((currentSale) => {
        if (currentSale.id !== saleId || !currentSale.items) return currentSale;
        return {
          ...currentSale,
          items: currentSale.items.map((currentItem) =>
            currentItem.id === itemId
              ? { ...currentItem, reservedQuantity: newReserved }
              : currentItem
          ),
        };
      })
    );

    return newReserved;
  }, [sales, products]);

  const handleReleaseSaleItemReservation = useCallback((saleId: string, itemId: string): number | null => {
    const sale = sales.find((s) => s.id === saleId);
    const item = sale?.items?.find((saleItem) => saleItem.id === itemId);
    if (!sale || !item || item.kitComponents?.length) return null;

    if (sale.deliveryStatus === 'entregue') {
      alert('Não é possível liberar uma reserva de um pedido já entregue.');
      return null;
    }

    setSales((prev) =>
      prev.map((currentSale) => {
        if (currentSale.id !== saleId || !currentSale.items) return currentSale;
        return {
          ...currentSale,
          items: currentSale.items.map((currentItem) =>
            currentItem.id === itemId
              ? { ...currentItem, reservedQuantity: 0 }
              : currentItem
          ),
        };
      })
    );

    return 0;
  }, [sales]);

  // ----------------------------------------------------
  // Sale Handlers
  // ----------------------------------------------------
  const orderNumberCounter = useRef(0);
  orderNumberCounter.current = Math.max(orderNumberCounter.current, settings.lastOrderNumber || 0, getHighestOrderNumber(sales));
  useEffect(() => {
    const highest = getHighestOrderNumber(sales);
    if (highest > (settings.lastOrderNumber || 0)) {
      setSettings(prev => ({ ...prev, lastOrderNumber: Math.max(prev.lastOrderNumber || 0, highest) }));
    }
  }, [sales, settings.lastOrderNumber]);

  const handleSaveSale = useCallback(async (sale: Sale): Promise<boolean> => {
    const existing = workspaceRef.current.sales.find(s => s.id === sale.id);
    const initialPaymentCents = !existing ? Math.round((sale.amountPaid || 0) * 100) : undefined;
    const success = await handleFinanceAction({ type: 'save_order', sale, initialPaymentCents, initialMethod: sale.initialReceipt?.method || sale.paymentMethod });
    if (success) { setWorkflowFocus('overview'); setWorkflowSaleId(sale.id); }
    return success;
  }, [handleFinanceAction]);

  const openOrderDetail = useCallback((id: string, focus: OrderFocus = 'overview', keepReportOpen = false) => {
    if (wixOrdersOnly && id.startsWith('wix:')) {
      setFocusedWixOrderId(id.slice(4));setWorkflowSaleId(null);setActiveTab('sales');window.scrollTo(0,0);return;
    }
    const consignment = workspaceRef.current.sales.find(sale => sale.id === id)?.consignmentLocationId;
    if (consignment && !keepReportOpen) { setWorkflowSaleId(null); setConsignmentInitialLocation(consignment); setActiveTab('consignments'); setIsQuickMoreOpen(false); window.scrollTo(0,0); return; }
    orderReturnScroll.current = window.scrollY;
    setWorkflowFocus(focus);
    setWorkflowSaleId(id);
    setIsQuickMoreOpen(false);
    window.scrollTo(0, 0);
  }, []);
  const closeOrderDetail = useCallback(() => {
    setWorkflowSaleId(null);
    requestAnimationFrame(() => window.scrollTo(0, orderReturnScroll.current));
  }, []);
  const handleDeleteSale = useCallback((id: string) => { openOrderDetail(id); }, [openOrderDetail]);

  // ----------------------------------------------------
  // Project Handlers
  // ----------------------------------------------------
  const handleSaveProject = useCallback((project: ProductionProject, approvalLineId?: string) => {
    if (approvalLineId) {
      try {
        const approval = approveProjectRecipe(project, approvalLineId, workspaceRef.current.materials);
        project = approval.project;
        if (approval.newMaterials.length) {
          setMaterials(current => [...approval.newMaterials.filter(material => !current.some(value => value.id === material.id)), ...current]);
        }
      } catch (error) {
        alert(error instanceof Error ? error.message : 'Não foi possível aprovar a receita.');
        return false;
      }
    }
    setProjects((prev) => {
      const idx = prev.findIndex((p) => p.id === project.id);
      if (idx >= 0) {
        const updated = [...prev];
        updated[idx] = project;
        return updated;
      }
      return [project, ...prev];
    });
    return project;
  }, []);

  const handleDeleteProject = useCallback((id: string) => {
    setProjects((prev) => prev.filter((project) => project.id !== id));
  }, []);

  // ----------------------------------------------------
  // Supplier Handlers
  // ----------------------------------------------------
  const handleSaveSupplier = useCallback((sup: Supplier) => {
    setSuppliers((prev) => {
      const idx = prev.findIndex((s) => s.id === sup.id);
      if (idx >= 0) {
        const updated = [...prev];
        updated[idx] = sup;
        return updated;
      }
      return [sup, ...prev];
    });
  }, []);

  const handleDeleteSupplier = useCallback((id: string) => {
    setSuppliers((prev) => prev.filter((s) => s.id !== id));
  }, []);

  const handleSelectSupplierMaterials = useCallback((supplierName: string) => {
    setActiveTab('materials');
    // We can also let the materials view filter
  }, []);

  // ----------------------------------------------------
  // Customer Handlers & Payment Methods
  // ----------------------------------------------------
  const handleSaveCustomer = useCallback((cust: Customer) => {
    setCustomers((prev) => {
      const idx = prev.findIndex((c) => c.id === cust.id);
      if (idx >= 0) {
        const updated = [...prev];
        updated[idx] = cust;
        return updated;
      }
      return [cust, ...prev];
    });
  }, []);

  const handleDeleteCustomer = useCallback((id: string) => {
    if (workspaceRef.current.sales.some(s => s.customerId === id) || workspaceRef.current.finance?.entries.some(e => e.customerId === id)) { alert("Este cliente tem histórico de pedidos ou financeiro. Preserve o cadastro."); return; }
    setCustomers((prev) => prev.filter((c) => c.id !== id));
  }, []);

  const handleAddPaymentMethod = useCallback((method: string) => {
    const trimmed = method.trim();
    if (!trimmed) return;
    setPaymentMethods((prev) => {
      if (prev.some((p) => p.toLowerCase() === trimmed.toLowerCase())) return prev;
      return [...prev, trimmed];
    });
  }, []);

  const handleCreateSaleForCustomer = useCallback((customer: Customer) => {
    setCustomerForNewSale(customer);
    setSalesInitialFilter('all');
    setActiveTab('sales');
  }, []);

  // ----------------------------------------------------
  // Restore Data / Backup / Presets
  // ----------------------------------------------------
  const handleRestoreAllData = useCallback((data: any) => {
    protectCurrentWorkspace();
    data=withoutRecordPhotos(data);
    setFinance(data.finance || emptyFinance()); setStockMovements(data.stockMovements || []);
    saveWorkspaceSnapshot({ ...workspaceRef.current, ...data, finance: data.finance || emptyFinance(), stockMovements: data.stockMovements || [] });
    if (data.materials) setMaterials(data.materials);
    if (data.products) setProducts(data.products);
    if (data.purchases) setPurchases(data.purchases);
    if (data.productions) setProductions(data.productions);
    if (data.sales) setSales(ensureOrderNumbers(data.sales, data.settings?.lastOrderNumber || 0));
    if (data.customers) setCustomers(data.customers);
    if (data.paymentMethods) setPaymentMethods(data.paymentMethods);
    if (data.suppliers) setSuppliers(data.suppliers);
    if (data.settings) setSettings(withDefaultDiscountCodes(data.settings));
    if (data.todos) setTodos(data.todos);
    if (data.projects) setProjects(data.projects);
  }, []);

  const handleRestoreDrive = useCallback(async (data: WorkspaceData) => {
    if(syncInFlightRef.current || financeLock.current) throw new Error('Aguarde a operação em andamento antes de importar.');
    const original=workspaceRef.current;
    const recovery=await localStorage.setItemDurably(CLOUD_SYNC_RECOVERY_KEY, JSON.stringify({savedAt:new Date().toISOString(),workspace:original}));
    if(!recovery)throw new Error('Não consegui proteger os dados deste aparelho. O backup não foi importado.');
    if(syncInFlightRef.current || financeLock.current || workspaceRef.current!==original) throw new Error('O app foi atualizado enquanto o backup era conferido. Tente novamente.');
    const stored=await localStorage.setItemDurably(DRIVE_ONLY_KEY,'true');
    if(!stored)throw new Error('Não consegui salvar o modo Drive neste aparelho. Os dados não foram substituídos.');
    driveOnlyRef.current=true;
    cancelAutomaticSync();
    setDriveMode(true);
    setUser(null);
    setSyncStatus('offline');
    const safe = withoutRecordPhotos(data);
    if(!await localStorage.setItemDurably('atelie_workspace_finance_v1',JSON.stringify(safe)))
      throw new Error('A importação não pôde ser gravada neste aparelho. A cópia de segurança foi mantida.');
    applyWorkspaceData(safe);
    hasLocalChangesRef.current=true;
    storePendingSync(true);
  }, [applyWorkspaceData,cancelAutomaticSync]);

  const handleResumeFirebase = useCallback(async () => {
    if(!confirm('Voltar a carregar e sincronizar com o Firebase neste aparelho? O Drive não mescla dados com o Firebase.'))return;
    if(!await localStorage.setItemDurably(DRIVE_ONLY_KEY,'false')) {alert('Não foi possível alterar a configuração neste aparelho.');return;}
    driveOnlyRef.current=false;
    setDriveMode(false);
  }, []);

  const handleSelectPreset = useCallback((preset: AtelierPreset) => {
    setMaterials(preset.materials);
    setProducts(preset.products);
    setPurchases(preset.purchases);
    setSales(ensureOrderNumbers(preset.sales));
    setSuppliers(preset.suppliers);
    setSettings(withDefaultDiscountCodes(preset.settings));
  }, []);

  const handleSaveProductionBatch = (batch: Production[]) => {
    batch.forEach(production => {
      if (production.stockTrackingEnabled !== false) {
        validateAutomaticManufacturing(production.automaticManufacturing, workspaceRef.current.productions);
      }
    });
    batch.forEach(production => handleSaveProduction(
      production, production.stockTrackingEnabled !== false && production.status !== 'in_progress'
    ));
  };

  const wixOrdersPanel = wixOrdersOnly && (activeTab === 'home' || activeTab === 'sales') ? (
    <WixOrdersView
      source={wixOrders}
      agreedDeliveryDates={settings.wixAgreedDeliveryDates}
      internalDeliveries={settings.wixInternalDeliveries}
      recipeLinks={settings.wixRecipeLinks}
      stockReservations={activeWixReservations(settings)}
      legacySales={sales}
      onRecipeLink={(orderId,itemId,productId,remember) => {
        const order=wixOrders.orders.find(row=>row.id===orderId);
        const item=order&&wixStockLines(order).find(row=>row.item.id===itemId)?.item;
        if (!item||item.packingGift===true ||
          (productId&&!products.some(product=>product.id===productId&&eligibleWixStockProduct(product)))) return;
        setSettings(current=>{
          const reserved=activeWixReservations(current).find(row=>row.orderId===orderId&&row.itemId===itemId);
          if(reserved&&(!remember||reserved.productId!==productId))return current;
          const previous=current.wixRecipeLinks||{};
          const links=saveWixRecipeLink(previous,orderId,item,productId,remember);
          return links===previous?current:{...current,wixRecipeLinks:links};
        });
      }}
      onReserve={async (orderId,itemId,productId,quantity)=>{
        const order=wixOrders.orders.find(row=>row.id===orderId);
        if (!order) throw new Error('O pedido não está mais na lista de abertos.');
        if (!await handleFinanceAction({type:'wix_reserve',id:crypto.randomUUID(),date:saoPauloCalendarDate(),order,itemId,productId,quantity}))
          throw new Error('A reserva não foi registrada. Confira o aviso e tente novamente.');
      }}
      onRelease={async (orderId,itemId,quantity,disposition='shelf')=>{
        if (!await handleFinanceAction({type:'wix_reservation_release',id:crypto.randomUUID(),date:saoPauloCalendarDate(),orderId,itemId,quantity,disposition}))
          throw new Error('A reserva não foi alterada. Confira o aviso e tente novamente.');
      }}
      onRegisterInternalDelivery={async (orderId, request) => {
        const order=wixOrders.orders.find(row=>row.id===orderId);
        if (!order) throw new Error('O pedido não está mais na lista de abertos.');
        if(!await handleFinanceAction({type:'wix_internal_delivery',order,request,today:saoPauloCalendarDate()}))
          throw new Error('A entrega não foi registrada. Confira o aviso e tente novamente.');
      }}
      onSaveAgreedDeliveryDate={(orderId, date) => setSettings(previous => {
        const dates = changeAgreedDeliveryDate(previous.wixAgreedDeliveryDates, orderId, date);
        return dates === previous.wixAgreedDeliveryDates ? previous : { ...previous, wixAgreedDeliveryDates: dates };
      })}
      products={products}
      materials={materials}
      projects={projects}
      initialOrderId={activeTab === 'sales' ? focusedWixOrderId : undefined}
      onSaveProject={project => {
        handleSaveProject(project);
        setSyncNotification({ message: 'Planejamento salvo em Projetos.', type: 'success' });
      }}
      onOpenProject={id => {
        setInitialProjectId(id);
        setActiveTab('projects');
        window.scrollTo(0, 0);
      }}
    />
  ) : null;

  return (
    <div className="min-h-screen bg-[#f6f0e9] text-stone-900 flex flex-col font-sans antialiased selection:bg-[#ead0c3] selection:text-stone-900">
      {/* Sync Status Banner Notification if active */}
      {syncNotification && (
        <div className="bg-emerald-600 text-white px-4 py-2.5 text-xs font-medium flex items-center justify-between shadow-xs animate-in slide-in-from-top-2 duration-200">
          <div className="max-w-7xl mx-auto w-full flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-200 shrink-0" />
              <span>{syncNotification.message}</span>
            </div>
            <button
              onClick={() => setSyncNotification(null)}
              className="p-1 hover:bg-emerald-700 rounded-md transition-colors text-emerald-100 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Minimal app header: atelier name is the Home shortcut */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#eadfd6] shadow-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              setWorkflowSaleId(null);
              setActiveTab('home');
              setFilterLowStockInitial(false);
              setIsQuickMoreOpen(false);
            }}
            className="min-w-0 text-left cursor-pointer group"
            title="Voltar ao Início"
            aria-label="Voltar ao Início"
          >
            <span className="block text-sm sm:text-base font-bold text-[#352f2b] group-hover:text-[#a86149] transition-colors truncate max-w-[65vw] sm:max-w-none">
              {settings.atelierName || 'Liare'}
            </span>
          </button>

          <div className="flex items-center gap-2 shrink-0">
            <button onClick={() => setActiveTab('finance')} className="rounded-xl border bg-white px-3 py-2 text-xs font-semibold">Financeiro</button>
            {lowStockCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setActiveTab('materials');
                  setFilterLowStockInitial(true);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[#e8c7b7] bg-[#fbf1eb] text-[#9a5b43] text-xs font-bold cursor-pointer"
                title="Ver itens com estoque baixo"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>{lowStockCount}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              className="p-2 rounded-xl text-[#6f655f] hover:text-[#352f2b] hover:bg-[#f4ece6] transition-colors cursor-pointer"
              title="Configurações"
              aria-label="Configurações"
            >
              <Settings className="w-4.5 h-4.5" />
            </button>
          </div>
        </div>
      </header>

      {localStorageLimited && <div role="alert" className="mx-auto mt-3 w-full max-w-7xl rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
        {syncStatus === 'synced'
          ? 'Dados sincronizados na nuvem. O navegador está sem espaço para guardar uma cópia neste aparelho.'
          : 'Não foi possível salvar uma cópia neste aparelho. Mantenha esta página aberta até sincronizar com a nuvem ou baixe um backup nas Configurações antes de fechar.'}
      </div>}

      {/* Main Workspace Canvas */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-28">
        {workflowSaleId && sales.find(sale => sale.id === workflowSaleId)?.consignmentLocationId && <ConsignmentsView
          key={workflowSaleId} products={products} sales={sales} finance={finance} stockMovements={stockMovements} onAction={handleFinanceAction}
          initialLocationId={sales.find(sale => sale.id === workflowSaleId)!.consignmentLocationId}
          selectedReportSaleId={workflowSaleId} onBackToReport={closeOrderDetail}
        />}
        {workflowSaleId && sales.some(sale => sale.id === workflowSaleId && !sale.consignmentLocationId) && <OrderDetailView
          key={workflowSaleId} sale={sales.find(sale => sale.id === workflowSaleId)!}
          finance={finance} products={products} customers={customers} settings={settings} paymentMethods={paymentMethods}
          onAction={handleFinanceAction} onSave={handleSaveSale} onBack={closeOrderDetail}
          onProduceCustomItem={handleProduceCustomItem}
          materials={materials} sales={sales}
          onSaveProductionProject={project => {
            handleSaveProject(project);
            setInitialProjectId(project.id);
            setWorkflowSaleId(null);
            setActiveTab('projects');
            window.scrollTo(0, 0);
          }}
          focus={workflowFocus} onProduce={product => {
            setQuickDialog({ type: 'production', product: product || undefined });
          }}
        />}
        <div hidden={!!workflowSaleId}>
        {activeTab === 'home' && (
          <HomeView
            consignmentSales={sales.filter(sale => !!sale.consignmentLocationId)}
            consignmentReceivableCents={sales.filter(sale => sale.consignmentLocationId && isActiveOrder(sale)).reduce((sum,sale) => sum + orderBalance(sale,finance),0)}
            consignmentLocationsCount={finance.consignmentLocations?.length || 0}
            consignmentPieces={(finance.consignmentLocations || []).reduce((sum,location) => sum + consignmentStock(stockMovements,location.id).reduce((n,row) => n + row.quantity,0),0)}
            artisanName={settings.artisanName}
            atelierName={settings.atelierName}
            materials={materials}
            products={products}
            purchases={purchases}
            sales={wixOrdersOnly ? [] : displaySales}
            todos={todos}
            onUpdateTodos={setTodos}
            onNavigate={(tab, filter) => {
              if (tab === 'reports') { setReportFromHome(true); window.scrollTo(0, 0); }
              if (tab === 'consignments') setConsignmentInitialLocation(null);
              setActiveTab(tab);
              setFilterLowStockInitial(tab === 'materials' && filter === 'low_stock');
              if (tab === 'sales' && (filter === 'pending_delivery' || filter === 'pending_payment' || filter === 'all')) {
                setSalesInitialFilter(filter);
              } else if (tab === 'sales') {
                setSalesInitialFilter('all');
              }
            }}
            onOpenNewProduct={() => {
              setActiveTab('products');
            }}
            onOpenNewMaterial={() => {
              setActiveTab('materials');
            }}
            wixOrdersOnly={wixOrdersOnly}
            openOrdersPanel={wixOrdersPanel}
            onOpenNewSale={wixOrdersOnly ? undefined : () => {
              setCustomerForNewSale(null);
              setSalesInitialFilter('all');
              setQuickNewSaleSignal(value => value + 1);
              setActiveTab('sales');
            }}
            onOpenPurchase={id => setQuickDialog({ type: 'purchase', id })}
            onOpenNewPurchase={() => setQuickDialog({ type: 'purchase' })}
            onOpenProduction={product => setQuickDialog({ type: 'production', product: product || undefined })}
            onOpenSale={(saleId, focus) => openOrderDetail(saleId, focus)}
            onOpenSettings={() => setIsSettingsOpen(true)}
          />
        )}

        {activeTab === 'materials' && (
          <StockView
            products={products}
            stockMovements={stockMovements}
            materials={materials}
            defaultHourlyRate={settings.defaultHourlyRate}
            suppliers={suppliers}
            onSaveMaterial={handleSaveMaterial}
            onDeleteMaterial={handleDeleteMaterial}
            onQuickStockChange={handleQuickStockChange}
            onProduceMaterial={handleProduceMaterial}
            onOpenPurchaseHistory={() => setActiveTab('purchases')}
            filterLowStockInitial={filterLowStockInitial}
            onSaveStock={handleInventoryStockSave}
            onResetStocktake={handleResetStocktake}
            onToggleMonthlyStocktake={handleToggleMonthlyStocktake}
            onOpenProducts={() => setActiveTab('products')}
          />
        )}

        {activeTab === 'products' && (
          <ProductsView
            products={products}
            materials={materials}
            defaultHourlyRate={settings.defaultHourlyRate}
            defaultFixedCostPercent={settings.defaultFixedCostPercent}
            defaultProfitMargin={settings.defaultProfitMargin}
            onSaveProduct={handleSaveProduct}
            canConvertToKit={canConvertToKit}
            onDeleteProduct={handleDeleteProduct}
            onDuplicateProduct={handleDuplicateProduct}
            onQuickStockChange={handleQuickProductStockChange}
            onOpenProduction={handleOpenProductionFromProduct}
            onOpenProductionHistory={() => setActiveTab('productions')}
          />
        )}

        {activeTab === 'projects' && (
          <ProjectsView
            projects={projects}
            products={products}
            materials={materials}
            linkedOrderLabel={saleId => {
              const sale = sales.find(value=>value.id===saleId);
              return sale ? planOrderLabel(sale) : undefined;
            }}
            onOpenLinkedOrder={openOrderDetail}
            initialProjectId={initialProjectId}
            onClearInitialProject={() => setInitialProjectId(null)}
            onSaveProject={handleSaveProject}
            onDeleteProject={handleDeleteProject}
          />
        )}

        {activeTab === 'purchases' && (
          <PurchasesView
            finance={finance}
            purchases={purchases}
            materials={materials}
            suppliers={suppliers}
            onSavePurchase={handleSavePurchase}
            onReceivePurchase={handleReceivePurchase}
            onQuickSaveMaterial={handleSaveMaterial}
            draftScope={user?.uid || 'offline'}
            onDeletePurchase={handleDeletePurchase}
            onOpenSuppliers={() => setActiveTab('suppliers')}
          />
        )}

        {activeTab === 'productions' && (
          <ProductionsView
            productions={productions}
            products={products}
            materials={materials}
            onSaveProduction={handleSaveProduction}
            onSaveProductions={handleSaveProductionBatch}
            onAdvanceProductionStages={handleAdvanceProductionStages}
            onDeleteProduction={handleDeleteProduction}
            onNavigateToProducts={() => setActiveTab('products')}
          />
        )}

        {activeTab === 'sales' && wixOrdersPanel}
        {activeTab === 'sales' && !wixOrdersOnly && (
          <SalesView
            finance={finance}
            settings={settings}
            sales={displaySales}
            products={products}
            materials={materials}
            customers={customers}
            paymentMethods={paymentMethods}
            discountCodes={settings.discountCodes || []}
            onSaveSale={handleSaveSale}
            onOpenWorkflow={openOrderDetail}
            onReserveSaleItem={handleReserveSaleItem}
            onReleaseSaleItemReservation={handleReleaseSaleItemReservation}
            onProduceCustomItem={handleProduceCustomItem}
            onDeleteSale={handleDeleteSale}
            onSaveCustomer={handleSaveCustomer}
            onAddPaymentMethod={handleAddPaymentMethod}
            initialSaleId={homeSaleId}
            onClearInitialSale={() => setHomeSaleId(null)}
            initialFilter={salesInitialFilter}
            initialCustomerForNewOrder={customerForNewSale}
            onClearInitialCustomer={() => setCustomerForNewSale(null)}
            openNewSaleSignal={quickNewSaleSignal}
            onOpenCustomers={() => setActiveTab('customers')}
          />
        )}

        {activeTab === 'customers' && (
          <CustomersView
            customers={customers}
            sales={displaySales}
            products={products}
            discountCodes={settings.discountCodes || []}
            onSaveCustomer={handleSaveCustomer}
            finance={finance}
            onOpenFinance={() => setActiveTab('finance')}
            onDeleteCustomer={handleDeleteCustomer}
            onNavigateToNewOrderWithCustomer={wixOrdersOnly ? undefined : handleCreateSaleForCustomer}
          />
        )}

        {wixOrdersOnly && (activeTab === 'reports' || activeTab === 'finance') && (
          <p className="mb-4 rounded-xl border border-stone-200 bg-stone-50 p-3 text-sm text-stone-700">
            Histórico do ateliê. Estes totais não incluem vendas da Wix.
          </p>
        )}
        {activeTab === 'reports' && (
          <ReportsView
            sales={sales}
            stockMovements={stockMovements}
            purchases={purchases}
            products={products}
            finance={finance}
            onOpenSale={id => openOrderDetail(id, 'overview', true)}
            backLabel={reportFromHome ? 'Início' : 'Gestão'}
            onBack={() => { setActiveTab(reportFromHome ? 'home' : 'management'); window.scrollTo(0, 0); }}
            onOpenFinance={() => setActiveTab('finance')}
            onOpenPurchaseHistory={() => setActiveTab('purchases')}
          />
        )}

        {activeTab !== 'reports' && isManagementTab(activeTab) && <ManagementView section={activeTab === 'management' ? null : activeTab} onSelect={section => {
          if (section === 'consignments') setConsignmentInitialLocation(null);
          setActiveTab(section || 'management');
          if (section === 'reports') window.scrollTo(0, 0);
        }}>
        {activeTab === 'finance' && <FinanceView onSaveCustomer={handleSaveCustomer} sales={sales} customers={customers} finance={finance} creditOrigins={settings.creditOrigins} onSaveCreditOrigins={origins => setSettings(previous => ({ ...previous, creditOrigins: origins }))} onAction={handleFinanceAction} onOpenOrder={id => openOrderDetail(id, 'payment')} />}


        {activeTab === 'consignments' && <ConsignmentsView key={consignmentInitialLocation || 'list'} initialLocationId={consignmentInitialLocation} products={products} sales={sales} finance={finance} stockMovements={stockMovements} onAction={handleFinanceAction} />}
        {activeTab === 'atelier-management' && (
          <AtelierManagement settings={settings} onSaveSettings={setSettings} allCurrentData={workspaceRef.current}
            onRestoreAllData={handleRestoreAllData} onOpenExamplePresets={() => setIsExampleSelectorOpen(true)} companyLogin={companyLogin} />
        )}
        {activeTab === 'discount-codes' && (
          <DiscountCodesView
            codes={settings.discountCodes || []}
            onChange={discountCodes => setSettings(previous => ({ ...previous, discountCodes }))}
          />
        )}
        </ManagementView>}

        {activeTab === 'suppliers' && (
          <SuppliersView
            suppliers={suppliers}
            materials={materials}
            purchases={purchases}
            onSaveSupplier={handleSaveSupplier}
            onDeleteSupplier={handleDeleteSupplier}
            onSelectSupplierMaterials={handleSelectSupplierMaterials}
          />
        )}
        </div>
      </main>

      {/* Quick dialogs never navigate: their originating view remains mounted. */}
      {quickDialog?.type === 'purchase' && (
        <PurchasesView
          key={`${user?.uid || 'offline'}:${quickDialog.id || 'new'}`}
          finance={finance}
          purchases={purchases}
          materials={materials}
          suppliers={suppliers}
          onSavePurchase={handleSavePurchase}
          onReceivePurchase={handleReceivePurchase}
          onQuickSaveMaterial={handleSaveMaterial}
          draftScope={user?.uid || 'offline'}
          initialPurchaseId={quickDialog.id}
          onDeletePurchase={handleDeletePurchase}
          onCloseQuickDialog={closeQuickDialog}
        />
      )}
      {quickDialog?.type === 'production' && (
        <ModalFrame onClose={() => closeQuickDialog()} className="liare-form-dialog bg-stone-900/60 p-4">
          <div className="w-full max-w-4xl rounded-2xl bg-[#fbf8f5] p-4 sm:p-6">
            <NewProductionPage
              products={products}
              materials={materials}
              presetProduct={quickDialog.product}
              closeLabel="Fechar"
              onClose={() => closeQuickDialog()}
              onSaveBatch={batch => {
                handleSaveProductionBatch(batch);
                setSyncNotification({ message: 'Produção registrada.', type: 'success' });
              }}
            />
          </div>
        </ModalFrame>
      )}
      {quickDialog?.type === 'material' && (
        <MaterialModal isOpen material={null}
          materials={materials} suppliers={suppliers} defaultHourlyRate={settings.defaultHourlyRate}
          existingCategories={Array.from(new Set(materials.map(m => m.category).filter(Boolean))).sort()}
          onClose={() => closeQuickDialog()}
          onSave={material => { handleSaveMaterial(material); closeQuickDialog('Material cadastrado.'); }}
        />
      )}

      {/* Central quick action menu */}
      {isQuickMoreOpen && (
        <ModalFrame
          onClose={() => setIsQuickMoreOpen(false)}
          className="liare-quick-menu bg-stone-900/20 backdrop-blur-[1px]"
          onClick={() => setIsQuickMoreOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-3xl border border-[#eadfd6] bg-white shadow-2xl p-3"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="liare-modal-header flex items-center justify-between px-1 pb-2">
              <h3 className="text-sm font-semibold">Ações rápidas</h3>
              <button type="button" aria-label="Fechar ações rápidas" onClick={() => setIsQuickMoreOpen(false)}><X className="h-5 w-5" /></button>
            </header>
            <div className="liare-modal-body grid grid-cols-2 gap-2">
              <button type="button" onClick={() => { setWorkflowSaleId(null); setConsignmentInitialLocation(null); setActiveTab('consignments'); setIsQuickMoreOpen(false); }} className="flex items-center gap-2.5 rounded-2xl border border-[#eadfd6] bg-[#fbf7f2] px-3 py-3 text-left text-xs font-semibold text-[#4f4640]"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#eef1e6] text-[#66704f]"><ShoppingBag className="h-4 w-4" /></span>Consignações</button>
              <button
                type="button"
                onClick={() => {
                  setCustomerForNewSale(null);
                  setSalesInitialFilter('all');
                  setActiveTab('sales');
                  if(!wixOrdersOnly)setQuickNewSaleSignal((value) => value + 1);
                  setIsQuickMoreOpen(false);
                }}
                className="flex items-center gap-2.5 rounded-2xl bg-[#fbf7f2] border border-[#eadfd6] px-3 py-3 text-left text-xs font-semibold text-[#4f4640] active:scale-[0.98]"
              >
                <span className="w-9 h-9 rounded-full bg-[#f5e8df] text-[#a86149] flex items-center justify-center shrink-0">
                  <ShoppingBag className="w-4 h-4" />
                </span>
                {wixOrdersOnly ? 'Pedidos da Wix' : 'Novo pedido'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('productions');
                  setIsQuickMoreOpen(false);
                }}
                className="flex items-center gap-2.5 rounded-2xl bg-[#fbf7f2] border border-[#eadfd6] px-3 py-3 text-left text-xs font-semibold text-[#4f4640] active:scale-[0.98]"
              >
                <span className="w-9 h-9 rounded-full bg-[#eef1e6] text-[#66704f] flex items-center justify-center shrink-0">
                  <Hammer className="w-4 h-4" />
                </span>
                Produções
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsQuickMoreOpen(false);
                  setQuickDialog({ type: 'material' });
                }}
                className="flex items-center gap-2.5 rounded-2xl bg-[#fbf7f2] border border-[#eadfd6] px-3 py-3 text-left text-xs font-semibold text-[#4f4640] active:scale-[0.98]"
              >
                <span className="w-9 h-9 rounded-full bg-[#f5eee8] text-[#9a654d] flex items-center justify-center shrink-0">
                  <Package className="w-4 h-4" />
                </span>
                Novo material
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('projects');
                  setIsQuickMoreOpen(false);
                }}
                className="flex items-center gap-2.5 rounded-2xl bg-[#fbf7f2] border border-[#eadfd6] px-3 py-3 text-left text-xs font-semibold text-[#4f4640] active:scale-[0.98]"
              >
                <span className="w-9 h-9 rounded-full bg-[#f0ece8] text-[#6f655f] flex items-center justify-center shrink-0">
                  <ClipboardList className="w-4 h-4" />
                </span>
                Projetos
              </button>
            </div>
          </div>
        </ModalFrame>
      )}

      {/* Above quick actions (40), below modal overlays (50). */}
      <nav
        className="fixed inset-x-0 bottom-0 z-[45] border-t border-[#eadfd6] bg-white/96 backdrop-blur-xl shadow-[0_-4px_18px_rgba(83,62,49,0.05)]"
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 0.35rem)' }}
        aria-label="Navegação principal"
      >
        <div className="mx-auto grid min-h-[72px] max-w-2xl grid-cols-5 items-start px-3 pt-2">
          <button
            type="button"
            onClick={() => {
              setActiveTab('products');
              setIsQuickMoreOpen(false);
            }}
            className={`flex min-h-14 flex-col items-center justify-start pt-1 gap-0.5 text-[10px] sm:text-xs font-semibold transition-colors ${activeTab === 'products' ? 'text-[#b96f55]' : 'text-[#8a817a]'}`}
          >
            <Tag className="w-5 h-5" />
            <span>Receitas</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSalesInitialFilter('all');
              setActiveTab('sales');
              setIsQuickMoreOpen(false);
            }}
            className={`flex min-h-14 flex-col items-center justify-start pt-1 gap-0.5 text-[10px] sm:text-xs font-semibold transition-colors ${activeTab === 'sales' || activeTab === 'customers' ? 'text-[#b96f55]' : 'text-[#8a817a]'}`}
          >
            <ShoppingBag className="w-5 h-5" />
            <span>Pedidos</span>
          </button>

          <div className="flex items-end justify-center">
            <button
              type="button"
              aria-label={isQuickMoreOpen ? 'Fechar atalhos rápidos' : 'Abrir atalhos rápidos'}
              onClick={() => setIsQuickMoreOpen((open) => !open)}
              className={`-mt-4 flex h-15 w-15 sm:h-16 sm:w-16 items-center justify-center rounded-full bg-[#b96f55] text-white shadow-[0_4px_12px_rgba(83,62,49,0.14)] border-[3px] border-white transition-transform active:scale-95 ${isQuickMoreOpen ? 'rotate-45' : ''}`}
            >
              <Plus className="w-7 h-7" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setActiveTab('materials');
              setFilterLowStockInitial(false);
              setIsQuickMoreOpen(false);
            }}
            className={`flex min-h-14 flex-col items-center justify-start pt-1 gap-0.5 text-[10px] sm:text-xs font-semibold transition-colors ${activeTab === 'materials' || activeTab === 'purchases' || activeTab === 'suppliers' ? 'text-[#b96f55]' : 'text-[#8a817a]'}`}
          >
            <Package className="w-5 h-5" />
            <span>Estoque</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('management');
              setIsQuickMoreOpen(false);
            }}
            aria-current={isManagementTab(activeTab) ? 'page' : undefined}
            className={`flex min-h-14 flex-col items-center justify-start pt-1 gap-0.5 text-[10px] sm:text-xs font-semibold transition-colors ${isManagementTab(activeTab) ? 'text-[#b96f55]' : 'text-[#8a817a]'}`}
          >
            <LayoutDashboard className="w-5 h-5" />
            <span>Gestão</span>
          </button>
        </div>
      </nav>

      {financeBusy && <div role="status" className="fixed inset-0 z-[80] flex items-center justify-center bg-stone-900/30"><p className="rounded-xl bg-white p-5 font-semibold">Registrando com segurança…</p></div>}
      {/* Settings & Backup Modal */}
      <SettingsModal
        companyLogin={companyLogin}
        isOpen={isSettingsOpen}
        user={user}
        onClose={() => setIsSettingsOpen(false)}
        onRestoreAllData={handleRestoreAllData}
        driveMode={driveMode}
        onRestoreDrive={handleRestoreDrive}
        onResumeFirebase={handleResumeFirebase}
        onOpenCloudSync={() => setIsCloudSyncOpen(true)}
        allCurrentData={{
          materials,
          products,
          purchases,
          productions,
          sales,
          customers,
          paymentMethods,
          suppliers,
          settings,
          todos,
          projects, finance, stockMovements,
        }}
      />

      {/* Cloud Sync & Google Login Modal */}
      <CloudSyncModal
        isOpen={isCloudSyncOpen}
        onClose={() => setIsCloudSyncOpen(false)}
        user={user}
        syncStatus={syncStatus}
        lastSyncedAt={lastSyncedAt}
        onLoginGoogle={handleLoginGoogle}
        companyLogin={companyLogin}
        onLogout={handleLogout}
        onForceSync={handleForceSync}
        onOptimizeRecords={handleOptimizeCloudRecords}
        onImportFromCloud={handleImportFromCloud}
        onRestorePreviousBackup={handleRestorePreviousCloudBackup}
        itemCounts={{
          materials: materials.length,
          products: products.length,
          purchases: purchases.length,
          productions: productions.length,
          projects: projects.length,
          sales: sales.length,
          customers: customers.length,
        }}
      />

      {/* Example Presets Selector Modal */}
      <ExampleSelectorModal
        isOpen={isExampleSelectorOpen}
        onClose={() => setIsExampleSelectorOpen(false)}
        onSelectPreset={handleSelectPreset}
      />

      {/* Footer */}
      <footer className="bg-white border-t border-stone-200 py-5 text-center text-xs text-stone-500 mt-auto">
        <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>
            © {new Date().getFullYear()} {settings.atelierName} • Gestor de Custos & Precificação Artesanal
          </span>
          <span className="text-stone-400">
            Fichas Técnicas • Sub-produtos • Margem de Lucro • Histórico de Compras & Relatórios
          </span>
        </div>
      </footer>
    </div>
  );
}
