import type { SyncPushRequest, SyncPushResponse, SyncPullResponse } from '@benixms/shared';

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  language: string;
  emailVerified: boolean;
  isPlatformAdmin?: boolean;
  memberships?: {
    businessId: string;
    businessName: string;
    role: string;
    customPermissions: string[] | null;
  }[];
}

export class ApiClientError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface ApiClientConfig {
  baseUrl: string;
  getTokens?: () => AuthTokens | null;
  onTokens?: (tokens: AuthTokens | null) => void;
  onUnauthorized?: () => void;
  fetchImpl?: typeof fetch;
  /** Abort stalled requests after this many milliseconds (default 2 minutes). */
  timeoutMs?: number;
}

interface RequestOptions {
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  auth?: boolean;
}

function buildQuery(query?: Record<string, string | number | boolean | undefined | null>): string {
  if (!query) return '';
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && v !== '') params.append(k, String(v));
  }
  const s = params.toString();
  return s ? `?${s}` : '';
}

export class BenixClient {
  private baseUrl: string;
  private fetchImpl: typeof fetch;
  private getTokens?: () => AuthTokens | null;
  private onTokens?: (tokens: AuthTokens | null) => void;
  private onUnauthorized?: () => void;
  private timeoutMs: number;
  private refreshInFlight: Promise<AuthTokens | null> | null = null;

  constructor(config: ApiClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/$/, '');
    this.fetchImpl = config.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.getTokens = config.getTokens;
    this.onTokens = config.onTokens;
    this.onUnauthorized = config.onUnauthorized;
    this.timeoutMs = config.timeoutMs ?? 120000;
  }

  private async rawRequest(
    method: string,
    path: string,
    opts: RequestOptions = {},
    retry = true,
  ): Promise<Response> {
    const headers: Record<string, string> = {};
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts.auth !== false) {
      const token = this.getTokens?.()?.accessToken;
      if (token) headers.Authorization = `Bearer ${token}`;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl}${path}${buildQuery(opts.query)}`, {
        method,
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        credentials: 'include',
        signal: controller.signal,
      });
    } catch (err) {
      if (err instanceof Error && (err.name === 'AbortError' || err.message.toLowerCase().includes('aborted'))) {
        throw new ApiClientError(408, 'REQUEST_TIMEOUT', 'The server did not respond in time. Please check your connection and try again.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }

    if (res.status === 401 && opts.auth !== false && retry) {
      const refreshed = await this.refresh();
      if (refreshed) {
        return this.rawRequest(method, path, opts, false);
      }
      this.onUnauthorized?.();
    }
    return res;
  }

  private async request<T>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
    const res = await this.rawRequest(method, path, opts);
    const text = await res.text();
    let payload: any = null;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = null;
      }
    }
    if (!res.ok) {
      const htmlResponse = payload == null;
      const code =
        payload?.error?.code ??
        payload?.code ??
        (res.status >= 500 ? 'SERVER_ERROR' : 'REQUEST_FAILED');
      const message =
        payload?.error?.message ??
        payload?.message ??
        (res.status >= 500
          ? `Server error ${res.status}: ${res.statusText || 'the server did not respond correctly'}. Please try again or contact support.`
          : res.statusText || 'Request failed');
      throw new ApiClientError(res.status, code, message, {
        ...(payload?.error?.details ?? payload?.details ?? {}),
        ...(htmlResponse && res.status >= 500 ? { htmlResponse: true } : {}),
      });
    }
    return (payload?.data !== undefined ? payload.data : payload) as T;
  }

  /** Download a binary endpoint (e.g. PDF) as a Blob. */
  async download(path: string, query?: Record<string, string | number | undefined | null>): Promise<Blob> {
    const res = await this.rawRequest('GET', path, { query });
    if (!res.ok) {
      throw new ApiClientError(res.status, 'DOWNLOAD_FAILED', res.statusText);
    }
    return res.blob();
  }

  // ── Auth ────────────────────────────────────────────────────────────────
  async register(input: { name: string; email: string; password: string; language?: string }) {
    const data = await this.request<{ user: UserProfile; tokens: AuthTokens }>('POST', '/api/auth/register', {
      body: input,
      auth: false,
    });
    this.onTokens?.(data.tokens);
    return data;
  }

  async login(input: { email: string; password: string }) {
    const data = await this.request<{ user: UserProfile; tokens: AuthTokens }>('POST', '/api/auth/login', {
      body: input,
      auth: false,
    });
    this.onTokens?.(data.tokens);
    return data;
  }

  async refresh(): Promise<AuthTokens | null> {
    if (this.refreshInFlight) return this.refreshInFlight;
    const refreshToken = this.getTokens?.()?.refreshToken;
    if (!refreshToken) return null;
    this.refreshInFlight = (async () => {
      try {
        const data = await this.request<{ tokens: AuthTokens }>('POST', '/api/auth/refresh', {
          body: { refreshToken },
          auth: false,
        });
        this.onTokens?.(data.tokens);
        return data.tokens;
      } catch {
        return null;
      } finally {
        this.refreshInFlight = null;
      }
    })();
    return this.refreshInFlight;
  }

  async logout() {
    const refreshToken = this.getTokens?.()?.refreshToken;
    try {
      await this.request('POST', '/api/auth/logout', { body: { refreshToken } });
    } finally {
      this.onTokens?.(null);
    }
  }

  me() {
    return this.request<UserProfile>('GET', '/api/auth/me');
  }

  forgotPassword(email: string) {
    return this.request<{ queued: boolean; devLink?: string }>('POST', '/api/auth/forgot-password', {
      body: { email },
      auth: false,
    });
  }

  resetPassword(token: string, password: string) {
    return this.request<{ ok: boolean }>('POST', '/api/auth/reset-password', { body: { token, password }, auth: false });
  }

  verifyEmail(token: string) {
    return this.request<{ ok: boolean }>('POST', '/api/auth/verify-email', { body: { token }, auth: false });
  }

  // ── Businesses / branches / employees ──────────────────────────────────
  listBusinesses() {
    return this.request<any[]>('GET', '/api/businesses');
  }
  createBusiness(input: Record<string, unknown>) {
    return this.request<any>('POST', '/api/businesses', { body: input });
  }
  getBusiness(businessId: string) {
    return this.request<any>('GET', `/api/businesses/${businessId}`);
  }
  updateBusiness(businessId: string, input: Record<string, unknown>) {
    return this.request<any>('PATCH', `/api/businesses/${businessId}`, { body: input });
  }
  listBranches(businessId: string) {
    return this.request<any[]>('GET', `/api/businesses/${businessId}/branches`);
  }
  createBranch(businessId: string, input: Record<string, unknown>) {
    return this.request<any>('POST', `/api/businesses/${businessId}/branches`, { body: input });
  }
  listMembers(businessId: string) {
    return this.request<any[]>('GET', `/api/businesses/${businessId}/members`);
  }
  inviteMember(businessId: string, input: Record<string, unknown>) {
    return this.request<any>('POST', `/api/businesses/${businessId}/members`, { body: input });
  }
  updateMember(businessId: string, memberId: string, input: Record<string, unknown>) {
    return this.request<any>('PATCH', `/api/businesses/${businessId}/members/${memberId}`, { body: input });
  }

  // ── Products / inventory ────────────────────────────────────────────────
  listProducts(businessId: string, query?: Record<string, string | number | undefined | null>) {
    return this.request<any>('GET', `/api/businesses/${businessId}/products`, { query });
  }
  createProduct(businessId: string, input: Record<string, unknown>) {
    return this.request<any>('POST', `/api/businesses/${businessId}/products`, { body: input });
  }
  getProduct(businessId: string, productId: string) {
    return this.request<any>('GET', `/api/businesses/${businessId}/products/${productId}`);
  }
  updateProduct(businessId: string, productId: string, input: Record<string, unknown>) {
    return this.request<any>('PATCH', `/api/businesses/${businessId}/products/${productId}`, { body: input });
  }
  updateProductStockStatus(businessId: string, productId: string, input: Record<string, unknown>) {
    return this.request<any>('PATCH', `/api/businesses/${businessId}/products/${productId}/stock-status`, { body: input });
  }
  correctProductCost(businessId: string, productId: string, input: Record<string, unknown>) {
    return this.request<any>('POST', `/api/businesses/${businessId}/products/${productId}/cost-corrections`, { body: input });
  }
  productPurchaseCosts(businessId: string, productId: string) {
    return this.request<any>('GET', `/api/businesses/${businessId}/products/${productId}/purchase-costs`);
  }
  productProfitAnalytics(businessId: string, productId: string, query?: Record<string, string | number | undefined | null>) {
    return this.request<any>('GET', `/api/businesses/${businessId}/products/${productId}/profit-analytics`, { query });
  }
  incompleteRecords(businessId: string) {
    return this.request<any>('GET', `/api/businesses/${businessId}/analytics/incomplete-records`);
  }
  deleteProduct(businessId: string, productId: string) {
    return this.request<any>('DELETE', `/api/businesses/${businessId}/products/${productId}`);
  }
  adjustStock(businessId: string, input: Record<string, unknown>) {
    return this.request<any>('POST', `/api/businesses/${businessId}/stock/adjust`, { body: input });
  }
  transferStock(businessId: string, input: Record<string, unknown>) {
    return this.request<any>('POST', `/api/businesses/${businessId}/stock/transfer`, { body: input });
  }
  listStockMovements(businessId: string, query?: Record<string, string | number | undefined | null>) {
    return this.request<any>('GET', `/api/businesses/${businessId}/stock/movements`, { query });
  }
  listCategories(businessId: string) {
    return this.request<any[]>('GET', `/api/businesses/${businessId}/categories`);
  }
  createCategory(businessId: string, input: Record<string, unknown>) {
    return this.request<any>('POST', `/api/businesses/${businessId}/categories`, { body: input });
  }

  // ── Sales / POS ──────────────────────────────────────────────────────────
  listSales(businessId: string, query?: Record<string, string | number | undefined | null>) {
    return this.request<any>('GET', `/api/businesses/${businessId}/sales`, { query });
  }
  createSale(businessId: string, input: Record<string, unknown>) {
    return this.request<any>('POST', `/api/businesses/${businessId}/sales`, { body: input });
  }
  getSale(businessId: string, saleId: string) {
    return this.request<any>('GET', `/api/businesses/${businessId}/sales/${saleId}`);
  }
  updateSale(businessId: string, saleId: string, input: Record<string, unknown>) {
    return this.request<any>('PATCH', `/api/businesses/${businessId}/sales/${saleId}`, { body: input });
  }
  returnSale(businessId: string, saleId: string, input: Record<string, unknown>) {
    return this.request<any>('POST', `/api/businesses/${businessId}/sales/${saleId}/return`, { body: input });
  }
  emailInvoice(businessId: string, saleId: string, email?: string) {
    return this.request<any>('POST', `/api/businesses/${businessId}/sales/${saleId}/invoice/email`, { body: { email } });
  }
  whatsappInvoice(businessId: string, saleId: string, input: { phone?: string; message?: string } = {}) {
    return this.request<any>('POST', `/api/businesses/${businessId}/sales/${saleId}/invoice/whatsapp`, { body: input });
  }

  // ── Purchases ────────────────────────────────────────────────────────────
  listPurchases(businessId: string, query?: Record<string, string | number | undefined | null>) {
    return this.request<any>('GET', `/api/businesses/${businessId}/purchases`, { query });
  }
  createPurchase(businessId: string, input: Record<string, unknown>) {
    return this.request<any>('POST', `/api/businesses/${businessId}/purchases`, { body: input });
  }
  getPurchase(businessId: string, purchaseId: string) {
    return this.request<any>('GET', `/api/businesses/${businessId}/purchases/${purchaseId}`);
  }
  returnPurchase(businessId: string, purchaseId: string, input: Record<string, unknown>) {
    return this.request<any>('POST', `/api/businesses/${businessId}/purchases/${purchaseId}/return`, { body: input });
  }

  // ── Customers / suppliers ────────────────────────────────────────────────
  listCustomers(businessId: string, query?: Record<string, string | number | undefined | null>) {
    return this.request<any>('GET', `/api/businesses/${businessId}/customers`, { query });
  }
  createCustomer(businessId: string, input: Record<string, unknown>) {
    return this.request<any>('POST', `/api/businesses/${businessId}/customers`, { body: input });
  }
  updateCustomer(businessId: string, customerId: string, input: Record<string, unknown>) {
    return this.request<any>('PATCH', `/api/businesses/${businessId}/customers/${customerId}`, { body: input });
  }
  recordCustomerPayment(businessId: string, customerId: string, input: Record<string, unknown>) {
    return this.request<any>('POST', `/api/businesses/${businessId}/customers/${customerId}/payments`, { body: input });
  }
  debts(businessId: string, query?: Record<string, string | number | undefined | null>) {
    return this.request<{ customerDebts: any[]; supplierBalances: any[] }>('GET', `/api/businesses/${businessId}/debts`, {
      query,
    });
  }
  sendDebtReminder(businessId: string, input: Record<string, unknown>) {
    return this.request<any>('POST', `/api/businesses/${businessId}/debts/remind`, { body: input });
  }
  listSuppliers(businessId: string) {
    return this.request<any[]>('GET', `/api/businesses/${businessId}/suppliers`);
  }
  createSupplier(businessId: string, input: Record<string, unknown>) {
    return this.request<any>('POST', `/api/businesses/${businessId}/suppliers`, { body: input });
  }
  recordSupplierPayment(businessId: string, supplierId: string, input: Record<string, unknown>) {
    return this.request<any>('POST', `/api/businesses/${businessId}/suppliers/${supplierId}/payments`, { body: input });
  }

  // ── Expenses ─────────────────────────────────────────────────────────────
  listExpenses(businessId: string, query?: Record<string, string | number | undefined | null>) {
    return this.request<any>('GET', `/api/businesses/${businessId}/expenses`, { query });
  }
  createExpense(businessId: string, input: Record<string, unknown>) {
    return this.request<any>('POST', `/api/businesses/${businessId}/expenses`, { body: input });
  }

  // ── Reports & dashboard ──────────────────────────────────────────────────
  dashboard(businessId: string) {
    return this.request<any>('GET', `/api/businesses/${businessId}/reports/dashboard`);
  }
  report(businessId: string, query: Record<string, string | number | undefined | null>) {
    return this.request<any>('GET', `/api/businesses/${businessId}/reports/summary`, { query });
  }
  reportPdf(businessId: string, query: Record<string, string | number | undefined | null>) {
    return this.download(`/api/businesses/${businessId}/reports/summary.pdf`, query);
  }
  reportExcel(businessId: string, query: Record<string, string | number | undefined | null>) {
    return this.download(`/api/businesses/${businessId}/reports/summary.xlsx`, query);
  }
  emailReport(businessId: string, input: Record<string, unknown>) {
    return this.request<any>('POST', `/api/businesses/${businessId}/reports/email`, { body: input });
  }
  reportSchedules(businessId: string) {
    return this.request<any[]>('GET', `/api/businesses/${businessId}/report-schedules`);
  }
  createReportSchedule(businessId: string, input: Record<string, unknown>) {
    return this.request<any>('POST', `/api/businesses/${businessId}/report-schedules`, { body: input });
  }
  deleteReportSchedule(businessId: string, scheduleId: string) {
    return this.request<any>('DELETE', `/api/businesses/${businessId}/report-schedules/${scheduleId}`);
  }
  exportBusiness(businessId: string) {
    return this.download(`/api/businesses/${businessId}/export`);
  }
  listBackups(businessId: string) {
    return this.request<any[]>('GET', `/api/businesses/${businessId}/backups`);
  }

  // ── AI assistant ─────────────────────────────────────────────────────────
  aiChat(businessId: string, input: { conversationId?: string; message: string; language?: string }) {
    return this.request<any>('POST', `/api/businesses/${businessId}/ai/chat`, { body: input });
  }
  aiConversations(businessId: string) {
    return this.request<any[]>('GET', `/api/businesses/${businessId}/ai/conversations`);
  }
  aiMessages(businessId: string, conversationId: string) {
    return this.request<any[]>('GET', `/api/businesses/${businessId}/ai/conversations/${conversationId}/messages`);
  }
  aiConfirmDraft(businessId: string, draftId: string, confirmToken: string) {
    return this.request<any>('POST', `/api/businesses/${businessId}/ai/drafts/${draftId}/confirm`, {
      body: { confirmToken },
    });
  }
  aiCancelDraft(businessId: string, draftId: string) {
    return this.request<any>('POST', `/api/businesses/${businessId}/ai/drafts/${draftId}/cancel`, { body: {} });
  }
  aiParseDocument(businessId: string, input: { imageBase64: string; mimeType?: string; language?: string }) {
    return this.request<any>('POST', `/api/businesses/${businessId}/ai/documents/parse`, { body: input });
  }

  // ── Sync ─────────────────────────────────────────────────────────────────
  syncPush(businessId: string, input: SyncPushRequest) {
    return this.request<SyncPushResponse>('POST', `/api/businesses/${businessId}/sync/push`, { body: input });
  }
  syncPull(businessId: string, deviceId: string, since: string | null) {
    return this.request<SyncPullResponse>('GET', `/api/businesses/${businessId}/sync/pull`, {
      query: { deviceId, since: since ?? undefined },
    });
  }
  syncStatus(businessId: string, deviceId: string) {
    return this.request<any>('GET', `/api/businesses/${businessId}/sync/status`, { query: { deviceId } });
  }

  // ── Subscription & payments ──────────────────────────────────────────────
  getSubscription(businessId: string) {
    return this.request<any>('GET', `/api/businesses/${businessId}/subscription`);
  }
  listPlans() {
    return this.request<any[]>('GET', '/api/plans', { auth: false });
  }
  exchangeRates(base = 'RWF') {
    return this.request<{ base: string; rates: Record<string, number>; updatedAt?: string }>('GET', '/api/exchange-rates', {
      query: { base },
      auth: false,
    });
  }
  subscriptionQuote(businessId: string, query: { planId: string; months?: number; currency?: string }) {
    return this.request<any>('GET', `/api/businesses/${businessId}/subscription/quote`, { query });
  }
  initiateSubscriptionPayment(businessId: string, input: { planId: string; months?: number; currency?: string }) {
    return this.request<any>('POST', `/api/businesses/${businessId}/subscription/payments`, { body: input });
  }
  verifySubscriptionPayment(businessId: string, reference: string) {
    return this.request<any>('GET', `/api/businesses/${businessId}/subscription/payments/${reference}`);
  }

  // ── Support tickets ──────────────────────────────────────────────────────
  submitContactTicket(input: Record<string, unknown>) {
    return this.request<any>('POST', '/api/contact/tickets', { body: input, auth: false });
  }
  getContactTicket(ticketId: string, email: string) {
    return this.request<any>('GET', `/api/contact/tickets/${ticketId}`, { query: { email }, auth: false });
  }
  replyContactTicket(ticketId: string, input: Record<string, unknown>) {
    return this.request<any>('POST', `/api/contact/tickets/${ticketId}/reply`, { body: input, auth: false });
  }
  listSupportTickets(businessId: string) {
    return this.request<any[]>('GET', `/api/businesses/${businessId}/support/tickets`);
  }
  createSupportTicket(businessId: string, input: Record<string, unknown>) {
    return this.request<any>('POST', `/api/businesses/${businessId}/support/tickets`, { body: input });
  }
  getSupportTicket(businessId: string, ticketId: string) {
    return this.request<any>('GET', `/api/businesses/${businessId}/support/tickets/${ticketId}`);
  }
  replySupportTicket(businessId: string, ticketId: string, input: Record<string, unknown>) {
    return this.request<any>('POST', `/api/businesses/${businessId}/support/tickets/${ticketId}/reply`, { body: input });
  }

  // ── Notifications ────────────────────────────────────────────────────────
  listNotifications(businessId: string) {
    return this.request<any[]>('GET', `/api/businesses/${businessId}/notifications`);
  }
  markNotificationRead(businessId: string, notificationId: string) {
    return this.request<any>('POST', `/api/businesses/${businessId}/notifications/${notificationId}/read`, { body: {} });
  }
  markAllNotificationsRead(businessId: string) {
    return this.request<any>('POST', `/api/businesses/${businessId}/notifications/read-all`, { body: {} });
  }

  // ── Admin ────────────────────────────────────────────────────────────────
  adminOverview() {
    return this.request<any>('GET', '/api/admin/overview');
  }
  adminAiBalance() {
    return this.request<any>('GET', '/api/admin/ai/balance');
  }
  adminSupportTickets(status?: string) {
    return this.request<any[]>('GET', '/api/admin/support/tickets', { query: { status } });
  }
  adminReplySupportTicket(ticketId: string, input: Record<string, unknown>) {
    return this.request<any>('POST', `/api/admin/support/tickets/${ticketId}/reply`, { body: input });
  }
  adminUpdateSupportTicketStatus(ticketId: string, status: string) {
    return this.request<any>('PATCH', `/api/admin/support/tickets/${ticketId}/status`, { body: { status } });
  }
  adminListBusinesses(query?: Record<string, string | number | undefined | null>) {
    return this.request<any>('GET', '/api/admin/businesses', { query });
  }
  adminListUsers(query?: Record<string, string | number | undefined | null>) {
    return this.request<any[]>('GET', '/api/admin/users', { query });
  }
  adminUpdateUser(userId: string, input: Record<string, unknown>) {
    return this.request<any>('PATCH', `/api/admin/users/${userId}`, { body: input });
  }
  adminListPlans() {
    return this.request<any[]>('GET', '/api/admin/plans');
  }
  adminUpdateBusinessSubscription(businessId: string, input: Record<string, unknown>) {
    return this.request<any>('PATCH', `/api/admin/businesses/${businessId}/subscription`, { body: input });
  }
  adminCreateManualPayment(businessId: string, input: Record<string, unknown>) {
    return this.request<any>('POST', `/api/admin/businesses/${businessId}/payments/manual`, { body: input });
  }
  adminConfirmPayment(paymentId: string, input: Record<string, unknown>) {
    return this.request<any>('POST', `/api/admin/payments/${paymentId}/confirm`, { body: input });
  }
  adminCancelPayment(paymentId: string) {
    return this.request<any>('POST', `/api/admin/payments/${paymentId}/cancel`, { body: {} });
  }
  adminSendPaymentMessage(paymentId: string, input: Record<string, unknown>) {
    return this.request<any>('POST', `/api/admin/payments/${paymentId}/message`, { body: input });
  }
  adminWhatsAppLogs() {
    return this.request<any[]>('GET', '/api/admin/whatsapp/logs');
  }
  adminTestWhatsApp(input: { phone: string; message: string }) {
    return this.request<any>('POST', '/api/admin/whatsapp/test', { body: input });
  }
  adminCreatePlan(input: Record<string, unknown>) {
    return this.request<any>('POST', '/api/admin/plans', { body: input });
  }
  adminUpdatePlan(planId: string, input: Record<string, unknown>) {
    return this.request<any>('PATCH', `/api/admin/plans/${planId}`, { body: input });
  }
  adminPayments() {
    return this.request<any[]>('GET', '/api/admin/payments');
  }
  adminEmails() {
    return this.request<any[]>('GET', '/api/admin/emails');
  }
  adminAiUsage() {
    return this.request<any>('GET', '/api/admin/ai-usage');
  }
  adminAuditLogs() {
    return this.request<any[]>('GET', '/api/admin/audit-logs');
  }
  adminTestSmtp() {
    return this.request<any>('POST', '/api/admin/smtp/test', { body: {} });
  }
  adminSuspendBusiness(businessId: string, input: { suspended: boolean; reason?: string }) {
    return this.request<any>('PATCH', `/api/admin/businesses/${businessId}/suspend`, { body: input });
  }
  adminRetryEmail(emailLogId: string) {
    return this.request<any>('POST', `/api/admin/emails/${emailLogId}/retry`, { body: {} });
  }
}
